import pool from "./db";
import { parseProfileId } from "./db/validation";
import { encryptSecret, decryptSecret } from "@/lib/calendar-crypto";
import { getEntitlements } from "./db/subscriptions";
import { listWeeklyPlanOccurrencesRange, ensureWeeklyPlanSeriesSchema } from "./db/weekly-plans-series";
import type { WeeklyPlanItem } from "@/types";

/**
 * Motor de sincronização Google Calendar (Premium).
 *
 * - PUSH: reconcilia os planos do energyOS (ocorrências de weekly_plan) com
 *   eventos no calendário dedicado "energyOS". Cada ocorrência vira UM evento
 *   simples (sem RRULE): edições/exclusões propagam por ocorrência. Itens sem
 *   data ou recorrências são expandidos pelo range query — documentado:
 *   escolhemos "evento por ocorrência" em vez de RRULE porque o mapping
 *   energyos_item_id ↔ google_event_id fica estável e deletes são triviais.
 * - PULL: incremental via syncToken no calendário "primary" do usuário;
 *   410 → full resync. Eventos do Google são cacheados em
 *   external_calendar_events e exibidos read-only no Planejamento.
 */

const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE = "https://oauth2.googleapis.com/revoke";
const CALENDAR_API = "https://www.googleapis.com/calendar/v3";
const USERINFO_API = "https://openidconnect.googleapis.com/v1/userinfo";

/** Escopos mínimos: eventos + calendarlist (para criar o calendário dedicado). */
export const GOOGLE_CALENDAR_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.calendarlist",
].join(" ");

export interface CalendarConnection {
  profile_id: string;
  google_email: string | null;
  refresh_token_enc: string;
  access_token_enc: string | null;
  access_token_expires_at: string | null;
  calendar_id: string | null;
  sync_token: string | null;
  sync_enabled: boolean;
  sync_dirty: boolean;
  last_sync_at: string | null;
  last_sync_error: string | null;
}

export function googleOAuthConfig() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI;
  return { clientId, clientSecret, redirectUri };
}

export function buildAuthUrl(state: string): string | null {
  const { clientId, redirectUri } = googleOAuthConfig();
  if (!clientId || !redirectUri) return null;
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GOOGLE_CALENDAR_SCOPES,
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `${GOOGLE_AUTH}?${params}`;
}

export async function exchangeCode(code: string): Promise<{
  accessToken: string;
  refreshToken?: string;
  expiresIn: number;
  email?: string;
}> {
  const { clientId, clientSecret, redirectUri } = googleOAuthConfig();
  if (!clientId || !clientSecret || !redirectUri) throw new Error("Google OAuth não configurado.");
  const res = await fetch(GOOGLE_TOKEN, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });
  const data = (await res.json()) as {
    access_token?: string; refresh_token?: string; expires_in?: number; error?: string;
  };
  if (!res.ok || !data.access_token) {
    throw new Error(`Falha na troca do código Google: ${data.error ?? res.status}`);
  }
  let email: string | undefined;
  try {
    const me = await fetch(USERINFO_API, {
      headers: { authorization: `Bearer ${data.access_token}` },
    });
    if (me.ok) email = ((await me.json()) as { email?: string }).email;
  } catch { /* email é opcional */ }
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresIn: data.expires_in ?? 3600,
    email,
  };
}

export async function upsertConnection(
  profileId: string,
  tokens: { accessToken: string; refreshToken?: string; expiresIn: number; email?: string },
  existingRefreshEnc?: string | null,
): Promise<void> {
  parseProfileId(profileId);
  const refreshEnc = tokens.refreshToken
    ? encryptSecret(tokens.refreshToken)
    : existingRefreshEnc;
  if (!refreshEnc) throw new Error("Google não retornou refresh_token — revogue o acesso em myaccount.google.com e conecte novamente.");
  const accessExp = new Date(Date.now() + tokens.expiresIn * 1000);
  await pool.query(
    `insert into calendar_connections
       (profile_id, google_email, refresh_token_enc, access_token_enc,
        access_token_expires_at, sync_enabled, sync_dirty, updated_at)
     values ($1, $2, $3, $4, $5, true, true, now())
     on conflict (profile_id) do update set
       google_email = coalesce(excluded.google_email, calendar_connections.google_email),
       refresh_token_enc = excluded.refresh_token_enc,
       access_token_enc = excluded.access_token_enc,
       access_token_expires_at = excluded.access_token_expires_at,
       sync_enabled = true,
       sync_dirty = true,
       last_sync_error = null,
       updated_at = now()`,
    [
      profileId,
      tokens.email ?? null,
      refreshEnc,
      encryptSecret(tokens.accessToken),
      accessExp,
    ],
  );
}

export async function getConnection(profileId: string): Promise<CalendarConnection | null> {
  parseProfileId(profileId);
  const res = await pool.query<CalendarConnection>(
    `select * from calendar_connections where profile_id = $1`,
    [profileId],
  );
  return res.rows[0] ?? null;
}

/** Marca sync pendente — chamado pelas rotas de mutação de planos/tarefas. */
export async function markCalendarDirty(profileId: string): Promise<void> {
  await pool.query(
    `update calendar_connections set sync_dirty = true, updated_at = now()
     where profile_id = $1 and sync_enabled = true`,
    [profileId],
  ).catch(() => {});
}

export async function setSyncEnabled(profileId: string, enabled: boolean): Promise<void> {
  await pool.query(
    `update calendar_connections set sync_enabled = $2, sync_dirty = $2, updated_at = now()
     where profile_id = $1`,
    [profileId, enabled],
  );
}

export async function disconnectCalendar(profileId: string): Promise<void> {
  parseProfileId(profileId);
  const conn = await getConnection(profileId);
  if (conn?.access_token_enc) {
    try {
      const token = decryptSecret(conn.access_token_enc);
      await fetch(`${GOOGLE_REVOKE}?token=${encodeURIComponent(token)}`, { method: "POST" });
    } catch { /* revoke é best-effort */ }
  }
  await pool.query(`delete from calendar_event_map where profile_id = $1`, [profileId]);
  await pool.query(`delete from external_calendar_events where profile_id = $1`, [profileId]);
  await pool.query(`delete from calendar_connections where profile_id = $1`, [profileId]);
}

/* ------------------------------------------------------------------ */
/*  Sync engine                                                        */
/* ------------------------------------------------------------------ */

interface GoogleEvent {
  id?: string;
  iCalUID?: string;
  status?: string;
  summary?: string;
  description?: string;
  start?: { dateTime?: string; date?: string; timeZone?: string };
  end?: { dateTime?: string; date?: string; timeZone?: string };
  recurrence?: string[];
  htmlLink?: string;
  extendedProperties?: { private?: Record<string, string> };
}

async function validAccessToken(conn: CalendarConnection): Promise<string> {
  const { clientId, clientSecret } = googleOAuthConfig();
  const stillValid =
    conn.access_token_enc &&
    conn.access_token_expires_at &&
    new Date(conn.access_token_expires_at).getTime() > Date.now() + 60_000;
  if (stillValid) return decryptSecret(conn.access_token_enc!);
  if (!clientId || !clientSecret) throw new Error("Google OAuth não configurado.");
  const refreshToken = decryptSecret(conn.refresh_token_enc);
  const res = await fetch(GOOGLE_TOKEN, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const data = (await res.json()) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !data.access_token) {
    throw new Error(`Refresh token Google falhou: ${data.error ?? res.status}`);
  }
  const enc = encryptSecret(data.access_token);
  const exp = new Date(Date.now() + (data.expires_in ?? 3600) * 1000);
  await pool.query(
    `update calendar_connections set access_token_enc = $2, access_token_expires_at = $3, updated_at = now()
     where profile_id = $1`,
    [conn.profile_id, enc, exp],
  );
  conn.access_token_enc = enc;
  conn.access_token_expires_at = exp.toISOString();
  return data.access_token;
}

async function ensureEnergyOSCalendar(conn: CalendarConnection, accessToken: string): Promise<string> {
  if (conn.calendar_id) return conn.calendar_id;
  const res = await fetch(`${CALENDAR_API}/users/me/calendarList`, {
    method: "POST",
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
    body: JSON.stringify({ summary: "energyOS", description: "Eventos criados pelo energyOS" }),
  });
  if (!res.ok) throw new Error(`calendarList.insert falhou: ${res.status}`);
  const cal = (await res.json()) as { id: string };
  await pool.query(`update calendar_connections set calendar_id = $2, updated_at = now() where profile_id = $1`, [
    conn.profile_id, cal.id,
  ]);
  conn.calendar_id = cal.id;
  return cal.id;
}

/** Converte planDate + "HH:MM" (America/Sao_Paulo) em ISO UTC; allDay se sem hora. */
function planToEventTime(item: WeeklyPlanItem): { start: Record<string, string>; end: Record<string, string> } {
  const date = item.planDate ?? "";
  const tz = "America/Sao_Paulo";
  if (!item.startTime) {
    const next = new Date(`${date}T12:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    return {
      start: { date },
      end: { date: next.toISOString().slice(0, 10) },
    };
  }
  const [sh, sm] = item.startTime.split(":").map(Number);
  const duration = item.endTime
    ? (() => {
        const [eh, em] = item.endTime.split(":").map(Number);
        return Math.max(15, (eh * 60 + em) - (sh * 60 + sm));
      })()
    : (item.durationMinutes ?? 60);
  // Constrói ISO no fuso de SP via offset fixo calculado com Intl.
  const spOffset = (() => {
    const d = new Date(`${date}T12:00:00`);
    const utc = new Date(d.toLocaleString("en-US", { timeZone: "UTC" }));
    const sp = new Date(d.toLocaleString("en-US", { timeZone: tz }));
    return sp.getTime() - utc.getTime();
  })();
  const startUtc = new Date(Date.UTC(
    Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)),
    sh, sm,
  ).getTime() - spOffset);
  const endUtc = startUtc + duration * 60_000;
  const iso = (ms: number) => new Date(ms).toISOString();
  return {
    start: { dateTime: iso(startUtc), timeZone: tz },
    end: { dateTime: iso(endUtc), timeZone: tz },
  };
}

function desiredEventBody(item: WeeklyPlanItem) {
  const times = planToEventTime(item);
  const completed = !!item.completedAt;
  return {
    summary: `${completed ? "✓ " : ""}${item.title}`,
    description: item.note ?? undefined,
    ...times,
    extendedProperties: { private: { energyos_item: `${item.id}`, energyos_completed: completed ? "1" : "0" } },
    reminders: { useDefault: false, overrides: [] },
  };
}

async function pushReconcile(conn: CalendarConnection, accessToken: string, calendarId: string): Promise<void> {
  await ensureWeeklyPlanSeriesSchema();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const from = new Date(Date.now() - 90 * 86400_000).toISOString().slice(0, 10);
  const [y, m, d] = today.split("-").map(Number);
  const toDate = new Date(Date.UTC(y, m - 1, d + 370));
  const to = toDate.toISOString().slice(0, 10);
  const items = await listWeeklyPlanOccurrencesRange(conn.profile_id, from < today ? from : today, to);
  const desired = new Map<string, WeeklyPlanItem>();
  for (const item of items) {
    if (!item.planDate) continue; // sem data → não vira evento no Google
    desired.set(`weekly_plan:${item.id}`, item);
  }

  const mapRes = await pool.query<{ energyos_id: string; google_event_id: string; status: string }>(
    `select energyos_id, google_event_id, status from calendar_event_map
     where profile_id = $1 and energyos_kind = 'weekly_plan'`,
    [conn.profile_id],
  );
  const mapped = new Map(mapRes.rows.map((r) => [`weekly_plan:${r.energyos_id}`, r]));

  // Criar/atualizar.
  for (const [key, item] of desired) {
    const existing = mapped.get(key);
    const body = desiredEventBody(item);
    try {
      if (!existing || existing.status === "deleted") {
        const res = await fetch(`${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events`, {
          method: "POST",
          headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        if (!res.ok) throw new Error(`events.insert ${res.status}`);
        const ev = (await res.json()) as GoogleEvent;
        await pool.query(
          `insert into calendar_event_map (profile_id, energyos_kind, energyos_id, google_event_id, google_ical_uid, direction, status, updated_at)
           values ($1, 'weekly_plan', $2, $3, $4, 'push', 'synced', now())
           on conflict (profile_id, energyos_kind, energyos_id)
           do update set google_event_id = excluded.google_event_id, google_ical_uid = excluded.google_ical_uid,
                         status = 'synced', last_error = null, updated_at = now()`,
          [conn.profile_id, String(item.id), ev.id, ev.iCalUID ?? null],
        );
      } else {
        const res = await fetch(`${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events/${existing.google_event_id}`, {
          method: "PATCH",
          headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        if (res.status === 404 || res.status === 410) {
          // Evento sumiu no Google → recria.
          await pool.query(`update calendar_event_map set status = 'deleted', updated_at = now()
            where profile_id = $1 and energyos_kind = 'weekly_plan' and energyos_id = $2`,
            [conn.profile_id, String(item.id)]);
          continue;
        }
        if (!res.ok) throw new Error(`events.patch ${res.status}`);
        await pool.query(
          `update calendar_event_map set status = 'synced', last_error = null, updated_at = now()
           where profile_id = $1 and energyos_kind = 'weekly_plan' and energyos_id = $2`,
          [conn.profile_id, String(item.id)],
        );
      }
    } catch (error) {
      await pool.query(
        `insert into calendar_event_map (profile_id, energyos_kind, energyos_id, google_event_id, direction, status, last_error, updated_at)
         values ($1, 'weekly_plan', $2, $3, 'push', 'error', $4, now())
         on conflict (profile_id, energyos_kind, energyos_id)
         do update set status = 'error', last_error = excluded.last_error, updated_at = now()`,
        [conn.profile_id, String(item.id), existing?.google_event_id ?? `pending-${item.id}`, String(error).slice(0, 300)],
      ).catch(() => {});
    }
  }

  // Deletar o que não existe mais no energyOS.
  for (const [key, row] of mapped) {
    if (desired.has(key) || row.status === "deleted") continue;
    try {
      await fetch(`${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events/${row.google_event_id}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${accessToken}` },
      });
    } catch { /* best-effort */ }
    await pool.query(
      `update calendar_event_map set status = 'deleted', updated_at = now()
       where profile_id = $1 and energyos_kind = 'weekly_plan' and energyos_id = $2`,
      [conn.profile_id, key.slice("weekly_plan:".length)],
    );
  }
}

async function pullEvents(conn: CalendarConnection, accessToken: string): Promise<string | null> {
  const params = new URLSearchParams({
    maxResults: "2500",
    showDeleted: "true",
    singleEvents: "true",
    timeMin: new Date(Date.now() - 366 * 86400_000).toISOString(),
    timeMax: new Date(Date.now() + 366 * 86400_000).toISOString(),
  });
  if (conn.sync_token) params.set("syncToken", conn.sync_token);
  const res = await fetch(`${CALENDAR_API}/calendars/primary/events?${params}`, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 410) {
    // syncToken expirado → full resync.
    await pool.query(`update calendar_connections set sync_token = null where profile_id = $1`, [conn.profile_id]);
    conn.sync_token = null;
    return pullEvents(conn, accessToken);
  }
  if (!res.ok) throw new Error(`events.list ${res.status}`);
  const data = (await res.json()) as { items?: GoogleEvent[]; nextSyncToken?: string };
  const seen = new Set<string>();
  for (const ev of data.items ?? []) {
    if (!ev.id) continue;
    seen.add(ev.id);
    if (ev.status === "cancelled") {
      await pool.query(`delete from external_calendar_events where profile_id = $1 and google_event_id = $2`, [
        conn.profile_id, ev.id,
      ]);
      continue;
    }
    // Ignora eventos criados pelo próprio push (defesa extra).
    if (ev.extendedProperties?.private?.energyos_item) continue;
    const allDay = !!ev.start?.date && !ev.start?.dateTime;
    await pool.query(
      `insert into external_calendar_events
         (profile_id, google_event_id, calendar_id, title, description, start_at, end_at, is_all_day, recurrence, html_link, status, raw, updated_at)
       values ($1,$2,'primary',$3,$4,$5,$6,$7,$8,$9,$10,$11,now())
       on conflict (profile_id, google_event_id) do update set
         title = excluded.title, description = excluded.description,
         start_at = excluded.start_at, end_at = excluded.end_at,
         is_all_day = excluded.is_all_day, recurrence = excluded.recurrence,
         html_link = excluded.html_link, status = excluded.status,
         raw = excluded.raw, updated_at = now()`,
      [
        conn.profile_id, ev.id,
        ev.summary ?? "(sem título)",
        ev.description ?? null,
        ev.start?.dateTime ?? (ev.start?.date ? `${ev.start.date}T00:00:00Z` : null),
        ev.end?.dateTime ?? (ev.end?.date ? `${ev.end.date}T00:00:00Z` : null),
        allDay,
        ev.recurrence ?? null,
        ev.htmlLink ?? null,
        ev.status ?? "confirmed",
        JSON.stringify(ev),
      ],
    );
  }
  // Full resync (sem syncToken): remove o que não veio mais.
  if (!conn.sync_token) {
    await pool.query(
      `delete from external_calendar_events where profile_id = $1 and not (google_event_id = any($2::text[]))`,
      [conn.profile_id, [...seen]],
    );
  }
  return data.nextSyncToken ?? conn.sync_token;
}

export interface SyncResult {
  ok: boolean;
  error?: string;
  pushed?: number;
  pulled?: number;
}

export async function runSync(profileId: string, opts?: { force?: boolean }): Promise<SyncResult> {
  parseProfileId(profileId);
  const conn = await getConnection(profileId);
  if (!conn) return { ok: false, error: "not_connected" };
  const ent = await getEntitlements(profileId);
  if (!ent.canSyncGoogleCalendar) {
    return { ok: false, error: "premium_required" };
  }
  if (!conn.sync_enabled && !opts?.force) return { ok: false, error: "paused" };
  try {
    const accessToken = await validAccessToken(conn);
    const calendarId = await ensureEnergyOSCalendar(conn, accessToken);
    await pushReconcile(conn, accessToken, calendarId);
    const nextSyncToken = await pullEvents(conn, accessToken);
    await pool.query(
      `update calendar_connections
       set sync_token = coalesce($2, sync_token), sync_dirty = false,
           last_sync_at = now(), last_sync_error = null, updated_at = now()
       where profile_id = $1`,
      [profileId, nextSyncToken],
    );
    return { ok: true };
  } catch (error) {
    const msg = String(error instanceof Error ? error.message : error).slice(0, 300);
    await pool.query(
      `update calendar_connections set last_sync_error = $2, updated_at = now() where profile_id = $1`,
      [profileId, msg],
    ).catch(() => {});
    return { ok: false, error: msg };
  }
}

const SYNC_STALE_MS = 90_000;

/** Sync sob demanda com debounce: só roda se dirty ou última sync > 90s. */
export async function maybeSync(profileId: string): Promise<void> {
  const conn = await getConnection(profileId);
  if (!conn || !conn.sync_enabled) return;
  const ent = await getEntitlements(profileId);
  if (!ent.canSyncGoogleCalendar) return;
  const stale = !conn.last_sync_at || Date.now() - new Date(conn.last_sync_at).getTime() > SYNC_STALE_MS;
  if (!conn.sync_dirty && !stale) return;
  await runSync(profileId);
}
