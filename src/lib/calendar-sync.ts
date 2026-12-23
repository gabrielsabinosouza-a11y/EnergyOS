import pool from "./db";
import type { PoolClient } from "pg";
import { createHash } from "crypto";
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
export const CALENDAR_API = "https://www.googleapis.com/calendar/v3";
const USERINFO_API = "https://openidconnect.googleapis.com/v1/userinfo";

/** fetch com retry exponencial para 429 (rate limit) — honesto Retry-After. */
export async function calendarFetch(input: string, init?: RequestInit): Promise<Response> {
  let res = await fetch(input, init);
  for (let attempt = 0; attempt < 2 && res.status === 429; attempt++) {
    const retryAfter = Number(res.headers.get("retry-after"));
    const delayMs = Number.isFinite(retryAfter) && retryAfter > 0
      ? Math.min(retryAfter * 1000, 10_000)
      : 1000 * 2 ** attempt;
    await new Promise((r) => setTimeout(r, delayMs));
    res = await fetch(input, init);
  }
  return res;
}

/** Executa tasks com concorrência limitada (Google Calendar API v3 não tem batch). */
async function mapWithConcurrency<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const item = items[index++];
      await fn(item);
    }
  });
  await Promise.all(workers);
}

/** Full read/write access to events on the user's calendars (Phase 1 editing). */
export const GOOGLE_CALENDAR_WRITE_SCOPE = "https://www.googleapis.com/auth/calendar.events";
/** Broad calendar scope also accepted when a user granted it previously/elsewhere. */
const GOOGLE_CALENDAR_BROAD_SCOPE = "https://www.googleapis.com/auth/calendar";

/** Scopes requested on OAuth connect/reconnect (offline access with full event write). */
export const GOOGLE_CALENDAR_SCOPES = [
  "openid",
  "email",
  GOOGLE_CALENDAR_WRITE_SCOPE,
  "https://www.googleapis.com/auth/calendar.app.created",
].join(" ");

/** Splits a Google `scope` string into a de-duplicated list. */
export function parseGrantedScopes(scope: string | null | undefined): string[] {
  if (!scope) return [];
  return [...new Set(scope.split(/\s+/).map((item) => item.trim()).filter(Boolean))];
}

/** Canonical storage format for `calendar_connections.granted_scopes`. */
export function normalizeGrantedScopes(scope: string | null | undefined): string | null {
  const scopes = parseGrantedScopes(scope);
  return scopes.length ? scopes.join(" ") : null;
}

/**
 * Whether a grant allows creating/editing/deleting events.
 * Null/undefined (legacy rows created before `granted_scopes` existed) or an
 * old `calendar.events.owned.readonly` grant returns false and must reconnect.
 */
export function hasCalendarWriteScope(scope: string | null | undefined): boolean {
  const scopes = parseGrantedScopes(scope);
  return scopes.includes(GOOGLE_CALENDAR_WRITE_SCOPE) || scopes.includes(GOOGLE_CALENDAR_BROAD_SCOPE);
}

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
  granted_scopes?: string | null;
  updated_at?: string | null;
}

export function googleOAuthConfig() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI;
  return { clientId, clientSecret, redirectUri };
}

export function missingGoogleOAuthVariables(): string[] {
  const encryptionKey = process.env.GOOGLE_TOKEN_ENC_KEY ?? "";
  const decodedEncryptionKey = Buffer.from(encryptionKey, "base64");
  const validEncryptionKey = /^[0-9a-fA-F]{64}$/.test(encryptionKey)
    || (decodedEncryptionKey.length === 32 && decodedEncryptionKey.toString("base64") === encryptionKey);
  const validStateSecret = (process.env.GOOGLE_OAUTH_STATE_SECRET?.length ?? 0) >= 32;
  return [
    { name: "GOOGLE_CLIENT_ID", configured: !!process.env.GOOGLE_CLIENT_ID },
    { name: "GOOGLE_CLIENT_SECRET", configured: !!process.env.GOOGLE_CLIENT_SECRET },
    { name: "GOOGLE_REDIRECT_URI", configured: !!process.env.GOOGLE_REDIRECT_URI },
    { name: "GOOGLE_TOKEN_ENC_KEY", configured: validEncryptionKey },
    { name: "GOOGLE_OAUTH_STATE_SECRET", configured: validStateSecret },
  ].filter((item) => !item.configured).map((item) => item.name);
}

export function isGoogleOAuthConfigured(): boolean {
  return missingGoogleOAuthVariables().length === 0;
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
    include_granted_scopes: "true",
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
  scope?: string;
}> {
  const { clientId, clientSecret, redirectUri } = googleOAuthConfig();
  if (!clientId || !clientSecret || !redirectUri) throw new Error("Google OAuth não configurado.");
  const res = await calendarFetch(GOOGLE_TOKEN, {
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
    access_token?: string; refresh_token?: string; expires_in?: number; scope?: string;
    error?: string; error_description?: string;
  };
  if (!res.ok || !data.access_token) {
    // error_description do Google não contém segredos — seguro para log.
    const detail = data.error_description ? ` (${data.error_description.slice(0, 120)})` : "";
    const err = new Error(
      `Falha na troca do código Google: ${data.error ?? res.status}${detail}`,
    ) as Error & { googleError?: string };
    // Código de erro seguro (snake_case) para a UI/log — nunca tokens.
    err.googleError =
      typeof data.error === "string" && /^[a-z0-9_]+$/i.test(data.error)
        ? data.error
        : `http_${res.status}`;
    throw err;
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
    scope: data.scope,
  };
}


export async function upsertConnection(
  profileId: string,
  tokens: { accessToken: string; refreshToken?: string; expiresIn: number; email?: string; scope?: string },
  existingRefreshEnc?: string | null,
): Promise<void> {
  parseProfileId(profileId);
  const refreshEnc = tokens.refreshToken
    ? encryptSecret(tokens.refreshToken)
    : existingRefreshEnc;
  if (!refreshEnc) throw new Error("Google não retornou refresh_token — revogue o acesso em myaccount.google.com e conecte novamente.");
  const accessExp = new Date(Date.now() + tokens.expiresIn * 1000);
  const grantedScopes = normalizeGrantedScopes(tokens.scope);
  await pool.query(
    `insert into calendar_connections
       (profile_id, google_email, refresh_token_enc, access_token_enc,
        access_token_expires_at, granted_scopes, sync_enabled, sync_dirty, updated_at)
     values ($1, $2, $3, $4, $5, $6, true, true, now())
     on conflict (profile_id) do update set
       google_email = coalesce(excluded.google_email, calendar_connections.google_email),
       refresh_token_enc = excluded.refresh_token_enc,
       access_token_enc = excluded.access_token_enc,
       access_token_expires_at = excluded.access_token_expires_at,
       granted_scopes = coalesce(excluded.granted_scopes, calendar_connections.granted_scopes),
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
      grantedScopes,
    ],
  );
}

export function googleAccountChanged(
  existingEmail: string | null | undefined,
  newEmail: string | null | undefined,
  hasExistingConnection = Boolean(existingEmail),
): boolean {
  return hasExistingConnection && (!existingEmail || !newEmail || existingEmail.toLowerCase() !== newEmail.toLowerCase());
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
  if (conn?.refresh_token_enc) {
    try {
      const token = decryptSecret(conn.refresh_token_enc);
      // Apaga o calendário "energyOS" criado pelo app ANTES do revoke —
      // depois de revogado o refresh token não serve mais para autenticar.
      if (conn.calendar_id) {
        const { clientId, clientSecret } = googleOAuthConfig();
        if (clientId && clientSecret) {
          const tr = await calendarFetch(GOOGLE_TOKEN, {
            method: "POST",
            headers: { "content-type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              client_id: clientId, client_secret: clientSecret,
              refresh_token: token, grant_type: "refresh_token",
            }),
          });
          const td = (await tr.json()) as { access_token?: string };
          if (td.access_token) {
            await calendarFetch(`${CALENDAR_API}/calendars/${encodeURIComponent(conn.calendar_id)}`, {
              method: "DELETE",
              headers: { authorization: `Bearer ${td.access_token}` },
            }).catch(() => {});
          }
        }
      }
      await fetch(GOOGLE_REVOKE, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token }),
      });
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

export async function getValidAccessToken(conn: CalendarConnection): Promise<string> {
  const { clientId, clientSecret } = googleOAuthConfig();
  const stillValid =
    conn.access_token_enc &&
    conn.access_token_expires_at &&
    new Date(conn.access_token_expires_at).getTime() > Date.now() + 60_000;
  if (stillValid) return decryptSecret(conn.access_token_enc!);
  if (!clientId || !clientSecret) throw new Error("Google OAuth não configurado.");
  const refreshToken = decryptSecret(conn.refresh_token_enc);
  const res = await calendarFetch(GOOGLE_TOKEN, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const data = (await res.json()) as { access_token?: string; expires_in?: number; error?: string; scope?: string };
  if (!res.ok || !data.access_token) {
    throw new Error(`Refresh token Google falhou: ${data.error ?? res.status}`);
  }
  const enc = encryptSecret(data.access_token);
  const exp = new Date(Date.now() + (data.expires_in ?? 3600) * 1000);
  const grantedScopes = data.scope ? normalizeGrantedScopes(data.scope) : undefined;
  if (grantedScopes !== undefined) {
    await pool.query(
      `update calendar_connections set access_token_enc = $2, access_token_expires_at = $3,
         granted_scopes = $4, updated_at = now()
       where profile_id = $1`,
      [conn.profile_id, enc, exp, grantedScopes],
    );
    conn.granted_scopes = grantedScopes;
  } else {
    await pool.query(
      `update calendar_connections set access_token_enc = $2, access_token_expires_at = $3, updated_at = now()
       where profile_id = $1`,
      [conn.profile_id, enc, exp],
    );
  }
  conn.access_token_enc = enc;
  conn.access_token_expires_at = exp.toISOString();
  return data.access_token;
}

async function ensureEnergyOSCalendar(conn: CalendarConnection, accessToken: string): Promise<string> {
  if (conn.calendar_id) {
    // Calendário pode ter sido apagado no Google — verifica antes de usar.
    const check = await calendarFetch(`${CALENDAR_API}/calendars/${encodeURIComponent(conn.calendar_id)}`, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    if (check.ok) return conn.calendar_id;
    if (check.status !== 404 && check.status !== 410) throw new Error(`calendars.get ${check.status}`);
    // Reset: mappings apontam para eventos do calendário morto.
    await pool.query(
      `update calendar_connections set calendar_id = null, updated_at = now() where profile_id = $1`,
      [conn.profile_id],
    );
    await pool.query(
      `update calendar_event_map set status = 'deleted', updated_at = now() where profile_id = $1`,
      [conn.profile_id],
    );
    conn.calendar_id = null;
  }
  const res = await calendarFetch(`${CALENDAR_API}/calendars`, {
    method: "POST",
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
    body: JSON.stringify({ summary: "energyOS", description: "Eventos criados pelo energyOS" }),
  });
  if (!res.ok) throw new Error(`calendars.insert ${res.status}`);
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
  const startUtcMs = Date.UTC(
    Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)),
    sh, sm,
  ) - spOffset;
  const endUtcMs = startUtcMs + duration * 60_000;
  const iso = (ms: number) => new Date(ms).toISOString();
  return {
    start: { dateTime: iso(startUtcMs), timeZone: tz },
    end: { dateTime: iso(endUtcMs), timeZone: tz },
  };
}

export function stableGoogleEventId(profileId: string, itemId: string | number): string {
  return createHash("sha256").update(`${profileId}:${itemId}`).digest("hex").slice(0, 40);
}

/**
 * Chave estável por ocorrência de plano. Itens de série sem linha em
 * weekly_plan_occurrences recebem id = seriesId (ver mapRangeOccurrenceItem),
 * então várias ocorrências futuras compartilhariam o mesmo id e colapsariam
 * em um único evento. seriesId:planDate é único por data e estável entre syncs.
 */
export function planOccurrenceKey(item: WeeklyPlanItem): string {
  return item.seriesId != null && item.planDate
    ? `${item.seriesId}:${item.planDate}`
    : String(item.id);
}

function desiredEventBody(item: WeeklyPlanItem, profileId: string) {
  const times = planToEventTime(item);
  const completed = !!item.completedAt;
  return {
    id: stableGoogleEventId(profileId, planOccurrenceKey(item)),
    summary: `${completed ? "✓ " : ""}${item.title}`,
    description: item.note ?? undefined,
    ...times,
    extendedProperties: { private: { energyos_item: planOccurrenceKey(item), energyos_completed: completed ? "1" : "0" } },
    reminders: { useDefault: false, overrides: [] },
  };
}

async function createGoogleEvent(
  accessToken: string,
  calendarId: string,
  body: Record<string, unknown>,
  eventId: string,
): Promise<GoogleEvent> {
  let res = await calendarFetch(`${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events`, {
    method: "POST",
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (res.status === 409) {
    res = await calendarFetch(`${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events/${eventId}`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  }
  if (!res.ok) throw new Error(`events.insert ${res.status}`);
  return (await res.json()) as GoogleEvent;
}

async function recordSyncedMapping(profileId: string, occurrenceKey: string, ev: GoogleEvent): Promise<void> {
  await pool.query(
    `insert into calendar_event_map (profile_id, energyos_kind, energyos_id, google_event_id, google_ical_uid, direction, status, updated_at)
     values ($1, 'weekly_plan', $2, $3, $4, 'push', 'synced', now())
     on conflict (profile_id, energyos_kind, energyos_id)
     do update set google_event_id = excluded.google_event_id, google_ical_uid = excluded.google_ical_uid,
                   status = 'synced', last_error = null, updated_at = now()`,
    [profileId, occurrenceKey, ev.id, ev.iCalUID ?? null],
  );
}

async function pushReconcile(conn: CalendarConnection, accessToken: string, calendarId: string): Promise<void> {
  await ensureWeeklyPlanSeriesSchema();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const from = new Date(Date.now() - 90 * 86400_000).toISOString().slice(0, 10);
  const [y, m, d] = today.split("-").map(Number);
  const toDate = new Date(Date.UTC(y, m - 1, d + 370));
  const to = toDate.toISOString().slice(0, 10);
  const items = await listWeeklyPlanOccurrencesRange(conn.profile_id, from, to);
  const desired = new Map<string, WeeklyPlanItem>();
  for (const item of items) {
    if (!item.planDate) continue; // sem data → não vira evento no Google
    desired.set(`weekly_plan:${planOccurrenceKey(item)}`, item);
  }

  const mapRes = await pool.query<{ energyos_id: string; google_event_id: string; status: string }>(
    `select energyos_id, google_event_id, status from calendar_event_map
     where profile_id = $1 and energyos_kind = 'weekly_plan'`,
    [conn.profile_id],
  );
  const mapped = new Map(mapRes.rows.map((r) => [`weekly_plan:${r.energyos_id}`, r]));

  // Criar/atualizar — concorrência limitada (API v3 não tem batch; sequencial
  // faria centenas de chamadas uma a uma em contas com muitos planos).
  await mapWithConcurrency([...desired.entries()], 6, async ([key, item]) => {
    const existing = mapped.get(key);
    const body = desiredEventBody(item, conn.profile_id);
    const occurrenceKey = planOccurrenceKey(item);
    try {
      if (!existing || existing.status === "deleted" || existing.google_event_id.startsWith("pending-")) {
        const ev = await createGoogleEvent(accessToken, calendarId, body, stableGoogleEventId(conn.profile_id, occurrenceKey));
        await recordSyncedMapping(conn.profile_id, occurrenceKey, ev);
      } else {
        const res = await calendarFetch(`${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(existing.google_event_id)}`, {
          method: "PATCH",
          headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        if (res.status === 404 || res.status === 410) {
          // Evento sumiu no Google → recria na hora (não espera o próximo sync).
          await pool.query(`update calendar_event_map set status = 'deleted', updated_at = now()
            where profile_id = $1 and energyos_kind = 'weekly_plan' and energyos_id = $2`,
            [conn.profile_id, occurrenceKey]);
          const ev = await createGoogleEvent(accessToken, calendarId, body, stableGoogleEventId(conn.profile_id, occurrenceKey));
          await recordSyncedMapping(conn.profile_id, occurrenceKey, ev);
        } else {
          if (!res.ok) throw new Error(`events.patch ${res.status}`);
          await pool.query(
            `update calendar_event_map set status = 'synced', last_error = null, updated_at = now()
             where profile_id = $1 and energyos_kind = 'weekly_plan' and energyos_id = $2`,
            [conn.profile_id, occurrenceKey],
          );
        }
      }
    } catch (error) {
      await pool.query(
        `insert into calendar_event_map (profile_id, energyos_kind, energyos_id, google_event_id, direction, status, last_error, updated_at)
         values ($1, 'weekly_plan', $2, $3, 'push', 'error', $4, now())
         on conflict (profile_id, energyos_kind, energyos_id)
         do update set status = 'error', last_error = excluded.last_error, updated_at = now()`,
        [conn.profile_id, occurrenceKey, existing?.google_event_id ?? `pending-${occurrenceKey}`, String(error).slice(0, 300)],
      ).catch(() => {});
    }
  });

  // Deletar o que não existe mais no energyOS.
  const toDelete = [...mapped.entries()].filter(([key, row]) => !desired.has(key) && row.status !== "deleted");
  await mapWithConcurrency(toDelete, 6, async ([key, row]) => {
    try {
      const res = await calendarFetch(`${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(row.google_event_id)}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok && res.status !== 404 && res.status !== 410) throw new Error(`events.delete ${res.status}`);
      await pool.query(
        `update calendar_event_map set status = 'deleted', last_error = null, updated_at = now()
         where profile_id = $1 and energyos_kind = 'weekly_plan' and energyos_id = $2`,
        [conn.profile_id, key.slice("weekly_plan:".length)],
      );
    } catch (error) {
      await pool.query(
        `update calendar_event_map set status = 'error', last_error = $3, updated_at = now()
         where profile_id = $1 and energyos_kind = 'weekly_plan' and energyos_id = $2`,
        [conn.profile_id, key.slice("weekly_plan:".length), String(error).slice(0, 200)],
      ).catch(() => {});
    }
  });
}

async function pullEvents(
  conn: CalendarConnection,
  accessToken: string,
  pageToken?: string,
  seen = new Set<string>(),
  initialSyncToken = conn.sync_token,
): Promise<string | null> {
  const params = new URLSearchParams({ maxResults: "2500", showDeleted: "true", singleEvents: "true" });
  let windowStart: string | null = null;
  let windowEnd: string | null = null;
  if (initialSyncToken) {
    params.set("syncToken", initialSyncToken);
  } else {
    windowStart = new Date(Date.now() - 366 * 86400_000).toISOString();
    windowEnd = new Date(Date.now() + 366 * 86400_000).toISOString();
    params.set("timeMin", windowStart);
    params.set("timeMax", windowEnd);
  }
  if (pageToken) params.set("pageToken", pageToken);
  const res = await calendarFetch(`${CALENDAR_API}/calendars/primary/events?${params}`, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 410 && initialSyncToken) {
    // syncToken expirado → full resync.
    await pool.query(`update calendar_connections set sync_token = null where profile_id = $1`, [conn.profile_id]);
    conn.sync_token = null;
    return pullEvents(conn, accessToken);
  }
  if (!res.ok) throw new Error(`events.list ${res.status}`);
  const data = (await res.json()) as { items?: GoogleEvent[]; nextPageToken?: string; nextSyncToken?: string };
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
  // Full resync (sem syncToken): remove o que não veio mais — mas só dentro
  // da janela consultada, senão eventos antigos do cache sumiriam para sempre.
  if (data.nextPageToken) return pullEvents(conn, accessToken, data.nextPageToken, seen, initialSyncToken);
  if (!initialSyncToken) {
    await pool.query(
      `delete from external_calendar_events
       where profile_id = $1 and not (google_event_id = any($2::text[]))
         and (start_at is null or (start_at >= $3 and start_at <= $4))`,
      [conn.profile_id, [...seen], windowStart, windowEnd],
    );
  }
  return data.nextSyncToken ?? initialSyncToken;
}

export interface SyncResult {
  ok: boolean;
  error?: string;
  pushed?: number;
  pulled?: number;
}

export function isReconnectRequiredError(error: unknown): boolean {
  const message = String(error instanceof Error ? error.message : error);
  return /invalid_grant|invalid_token|unauthorized|(?:calendar|calendars)\.insert 401|(?:calendar|calendars)\.insert 403|events\.(?:insert|patch|delete|list) 401|events\.(?:insert|patch|delete|list) 403/i.test(message);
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

  // Mutex por perfil: syncs concorrentes (ex.: GET /api/calendar/events em
  // abas paralelas) não devem rodar push/pull ao mesmo tempo.
  let lockClient: PoolClient;
  try {
    lockClient = await pool.connect();
  } catch (error) {
    console.error(`[calendar-sync] profile=${profileId} sync_failed: ${String(error).slice(0, 200)}`);
    return { ok: false, error: "sync_failed" };
  }
  let locked = false;
  try {
    const lockRes = await lockClient.query<{ pg_try_advisory_lock: boolean }>(
      `select pg_try_advisory_lock(hashtext($1))`,
      [`calendar-sync:${profileId}`],
    );
    locked = lockRes.rows[0]?.pg_try_advisory_lock === true;
    if (!locked) return { ok: false, error: "sync_in_progress" };
  } catch {
    // Se o advisory lock falhar, seguimos sem ele — melhor que bloquear o sync.
  }

  try {
    const accessToken = await getValidAccessToken(conn);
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
    const code = isReconnectRequiredError(error) ? "reconnect_required" : "sync_failed";
    const message = String(error instanceof Error ? error.message : error).slice(0, 200);
    console.error(`[calendar-sync] profile=${profileId} ${code}: ${message}`);
    await pool.query(
      `update calendar_connections set last_sync_error = $2, updated_at = now() where profile_id = $1`,
      [profileId, code],
    ).catch(() => {});
    return { ok: false, error: code };
  } finally {
    if (locked) {
      await lockClient.query(`select pg_advisory_unlock(hashtext($1))`, [`calendar-sync:${profileId}`]).catch(() => {});
    }
    lockClient.release();
  }
}

const SYNC_STALE_MS = 90_000;

/** Sync sob demanda com debounce: só roda se dirty ou última sync > 90s. */
export async function maybeSync(profileId: string): Promise<SyncResult | null> {
  const conn = await getConnection(profileId);
  if (!conn || !conn.sync_enabled) return null;
  const ent = await getEntitlements(profileId);
  if (!ent.canSyncGoogleCalendar) return null;
  const stale = !conn.last_sync_at || Date.now() - new Date(conn.last_sync_at).getTime() > SYNC_STALE_MS;
  if (!conn.sync_dirty && !stale) return null;
  return runSync(profileId);
}
