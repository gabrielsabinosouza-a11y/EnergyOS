import pool from "./db";
import { AppError } from "./errors";
import { ValidationError, isValidDateString } from "./db/validation";
import { getEntitlements } from "./db/subscriptions";
import { addDays, APP_TIMEZONE } from "./planning/dates";
import { isValidTime24 } from "./planning/time";
import {
  CALENDAR_API,
  calendarFetch,
  getConnection,
  getValidAccessToken,
  hasCalendarWriteScope,
  isReconnectRequiredError,
  type CalendarConnection,
} from "./calendar-sync";
import type {
  GoogleCalendarEvent,
  GoogleCalendarEventInput,
  GoogleCalendarEventScope,
} from "./google-calendar-types";

/**
 * Server-side Google Calendar event mutations (Phase 1).
 *
 * All calls run in the server process using the encrypted connection tokens;
 * tokens never reach the browser. Every mutation validates input, enforces
 * the Premium entitlement and the full `calendar.events` write scope, uses
 * `If-Match` with the cached etag when available, updates the local cache and
 * maps Google failures (401/403 scopes, 412 etag conflict, 404/410, 429/5xx)
 * into structured errors for the planner UI.
 */

export const GOOGLE_EVENT_TITLE_MAX = 200;
export const GOOGLE_EVENT_DESCRIPTION_MAX = 5000;

export type GoogleCalendarEventErrorCode =
  | "premium_required"
  | "not_connected"
  | "reconnect_required"
  | "scope_required"
  | "conflict"
  | "not_found"
  | "forbidden"
  | "google_rejected"
  | "google_unavailable"
  | "invalid_input";

export class GoogleCalendarEventError extends AppError {
  readonly code: GoogleCalendarEventErrorCode;
  readonly responseExtras: { code: GoogleCalendarEventErrorCode };

  constructor(message: string, status: number, code: GoogleCalendarEventErrorCode) {
    super(message, status);
    this.name = "GoogleCalendarEventError";
    this.code = code;
    this.responseExtras = { code };
    Object.setPrototypeOf(this, GoogleCalendarEventError.prototype);
  }
}

/* ------------------------------------------------------------------ */
/*  Input validation & time conversion                                 */
/* ------------------------------------------------------------------ */

function parseTimeField(value: unknown, field: string): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") {
    throw new ValidationError(`${field} deve estar no formato HH:MM.`);
  }
  const trimmed = value.trim();
  if (!isValidTime24(trimmed)) {
    throw new ValidationError(`${field} deve estar no formato HH:MM.`);
  }
  return trimmed;
}

/** Validates and normalizes the create/edit payload sent by the planner. */
export function parseGoogleEventInput(body: Record<string, unknown>): GoogleCalendarEventInput {
  if (typeof body.title !== "string") {
    throw new ValidationError("Informe o título do evento.");
  }
  const title = body.title.trim();
  if (!title) throw new ValidationError("Informe o título do evento.");
  if (title.length > GOOGLE_EVENT_TITLE_MAX) {
    throw new ValidationError(`O título pode ter no máximo ${GOOGLE_EVENT_TITLE_MAX} caracteres.`);
  }

  let description = "";
  if (body.description !== undefined && body.description !== null) {
    if (typeof body.description !== "string") {
      throw new ValidationError("Descrição inválida.");
    }
    description = body.description.trim();
    if (description.length > GOOGLE_EVENT_DESCRIPTION_MAX) {
      throw new ValidationError(`A descrição pode ter no máximo ${GOOGLE_EVENT_DESCRIPTION_MAX} caracteres.`);
    }
  }

  if (!isValidDateString(body.date)) {
    throw new ValidationError("Data do evento inválida.");
  }
  if (typeof body.allDay !== "boolean") {
    throw new ValidationError("Informe se o evento é de dia inteiro.");
  }

  if (body.allDay) {
    return {
      title,
      description,
      date: body.date,
      allDay: true,
      startTime: null,
      endTime: null,
    };
  }

  const startTime = parseTimeField(body.startTime, "Horário de início");
  const endTime = parseTimeField(body.endTime, "Horário de fim");
  if (!startTime || !endTime) {
    throw new ValidationError("Informe os horários de início e fim.");
  }
  if (endTime <= startTime) {
    throw new ValidationError("O horário de fim deve ser posterior ao início.");
  }
  return {
    title,
    description,
    date: body.date,
    allDay: false,
    startTime,
    endTime,
  };
}

export function parseGoogleEventScope(value: unknown): GoogleCalendarEventScope | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (value === "this" || value === "all") return value;
  throw new ValidationError("Escopo de recorrência inválido.");
}

const zonedFormatters = new Map<string, Intl.DateTimeFormat>();

function zonedFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = zonedFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    zonedFormatters.set(timeZone, formatter);
  }
  return formatter;
}

function zonedParts(ms: number, timeZone: string) {
  const parts = zonedFormatter(timeZone).formatToParts(new Date(ms));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

/**
 * Converts a wall-clock date/time in `timeZone` (default America/Sao_Paulo)
 * into a UTC ISO instant. Uses two passes so DST transitions resolve right.
 */
export function zonedDateTimeToUtcIso(
  date: string,
  time: string,
  timeZone = APP_TIMEZONE,
): string {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const wallClockUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);

  const toObservedUtc = (instantMs: number) => {
    const p = zonedParts(instantMs, timeZone);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  };

  const firstOffset = toObservedUtc(wallClockUtc) - wallClockUtc;
  const firstResult = wallClockUtc - firstOffset;
  const secondOffset = toObservedUtc(firstResult) - firstResult;
  const finalResult = wallClockUtc - secondOffset;
  return new Date(finalResult).toISOString();
}

export type GoogleEventTime =
  | { date: string }
  | { dateTime: string; timeZone: string };

/**
 * All-day events use Google's exclusive `date` fields (YYYY-MM-DD in UTC, no
 * timezone conversion). Timed events convert local SP wall-clock to UTC.
 */
export function buildGoogleEventTimes(
  input: GoogleCalendarEventInput,
): { start: GoogleEventTime; end: GoogleEventTime } {
  if (input.allDay) {
    return {
      start: { date: input.date },
      end: { date: addDays(input.date, 1) },
    };
  }
  return {
    start: {
      dateTime: zonedDateTimeToUtcIso(input.date, input.startTime!),
      timeZone: APP_TIMEZONE,
    },
    end: {
      dateTime: zonedDateTimeToUtcIso(input.date, input.endTime!),
      timeZone: APP_TIMEZONE,
    },
  };
}

export function buildGoogleEventBody(input: GoogleCalendarEventInput): Record<string, unknown> {
  return {
    summary: input.title,
    description: input.description ?? "",
    ...buildGoogleEventTimes(input),
  };
}

/* ------------------------------------------------------------------ */
/*  Cached event metadata & DTOs                                       */
/* ------------------------------------------------------------------ */

type AnyRecord = Record<string, unknown>;

function asRecord(value: unknown): AnyRecord | null {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as AnyRecord;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as AnyRecord;
    } catch {
      return null;
    }
  }
  return null;
}

export interface GoogleEventRawMetadata {
  etag: string | null;
  recurringEventId: string | null;
  isRecurring: boolean;
}

/**
 * Extracts etag and recurrence identity from the raw Google event stored in
 * `external_calendar_events.raw` (no extra DB columns needed for these).
 */
export function rawEventMetadata(raw: unknown, eventId?: string): GoogleEventRawMetadata {
  const record = asRecord(raw) ?? {};
  const etag = typeof record.etag === "string" && record.etag ? record.etag : null;
  let recurringEventId =
    typeof record.recurringEventId === "string" && record.recurringEventId
      ? record.recurringEventId
      : null;
  if (!recurringEventId && eventId) {
    const recurrence = record.recurrence;
    if (Array.isArray(recurrence) && recurrence.length > 0) {
      // A recurring master event is identified by its own id.
      recurringEventId = eventId;
    }
  }
  return {
    etag,
    recurringEventId,
    isRecurring: recurringEventId !== null,
  };
}

function rawEventTiming(record: AnyRecord): {
  startAt: string | null;
  endAt: string | null;
  isAllDay: boolean;
} {
  const start = asRecord(record.start);
  const end = asRecord(record.end);
  const startDate = typeof start?.date === "string" ? start.date : null;
  const endDate = typeof end?.date === "string" ? end.date : null;
  const startDateTime = typeof start?.dateTime === "string" ? start.dateTime : null;
  const endDateTime = typeof end?.dateTime === "string" ? end.dateTime : null;
  if (startDate && !startDateTime) {
    return {
      startAt: `${startDate}T00:00:00Z`,
      endAt: endDate ? `${endDate}T00:00:00Z` : null,
      isAllDay: true,
    };
  }
  return {
    startAt: startDateTime,
    endAt: endDateTime,
    isAllDay: false,
  };
}

/** Builds the API event DTO from a raw Google event resource. */
export function googleEventFromRaw(raw: unknown, fallbackId?: string): GoogleCalendarEvent {
  const record = asRecord(raw) ?? {};
  const id = typeof record.id === "string" && record.id ? record.id : fallbackId ?? "";
  const meta = rawEventMetadata(record, id);
  const timing = rawEventTiming(record);
  const summary = typeof record.summary === "string" && record.summary.trim()
    ? record.summary
    : "(sem título)";
  return {
    id,
    title: summary,
    description: typeof record.description === "string" ? record.description : null,
    startAt: timing.startAt,
    endAt: timing.endAt,
    isAllDay: timing.isAllDay,
    htmlLink: typeof record.htmlLink === "string" ? record.htmlLink : null,
    etag: meta.etag,
    recurringEventId: meta.recurringEventId,
    isRecurring: meta.isRecurring,
  };
}

export interface ExternalEventCacheRow {
  google_event_id: string;
  title: string;
  description: string | null;
  start_at: string | Date | null;
  end_at: string | Date | null;
  is_all_day: boolean;
  html_link: string | null;
  raw: unknown;
}

/** Builds the API event DTO from a cached `external_calendar_events` row. */
export function calendarEventFromCacheRow(row: ExternalEventCacheRow): GoogleCalendarEvent {
  const meta = rawEventMetadata(row.raw, row.google_event_id);
  const toIso = (value: string | Date | null) => {
    if (!value) return null;
    const parsed = value instanceof Date ? value : new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  };
  return {
    id: row.google_event_id,
    title: row.title,
    description: row.description,
    startAt: toIso(row.start_at),
    endAt: toIso(row.end_at),
    isAllDay: row.is_all_day,
    htmlLink: row.html_link,
    etag: meta.etag,
    recurringEventId: meta.recurringEventId,
    isRecurring: meta.isRecurring,
  };
}

/* ------------------------------------------------------------------ */
/*  Recurrence target & permission checks                              */
/* ------------------------------------------------------------------ */

export interface MutationTarget {
  targetEventId: string;
  scope: GoogleCalendarEventScope;
}

/**
 * Resolves which Google event id a mutation hits. Recurring events require
 * an explicit scope: "this" edits/deletes the occurrence, "all" targets the
 * series master (`recurringEventId`).
 */
export function resolveMutationTarget(
  event: Pick<GoogleCalendarEvent, "id" | "recurringEventId" | "isRecurring">,
  scope?: GoogleCalendarEventScope,
): MutationTarget {
  if (!event.isRecurring || !event.recurringEventId) {
    return { targetEventId: event.id, scope: "this" };
  }
  if (scope !== "this" && scope !== "all") {
    throw new GoogleCalendarEventError(
      "Escolha se a ação vale para este evento ou para todos os eventos da série.",
      400,
      "scope_required",
    );
  }
  return scope === "all"
    ? { targetEventId: event.recurringEventId, scope: "all" }
    : { targetEventId: event.id, scope: "this" };
}

export interface WriteAccessError {
  status: number;
  code: GoogleCalendarEventErrorCode;
  message: string;
}

/**
 * Pure permission/scope gate for event mutations:
 * - Premium entitlement (`canSyncGoogleCalendar`) is required.
 * - A connected Google Calendar row is required.
 * - The grant must include the full `calendar.events` scope; legacy rows
 *   with NULL `granted_scopes` or only `calendar.events.owned.readonly` must
 *   reconnect before writing.
 */
export function googleWriteAccessError(
  conn: Pick<CalendarConnection, "granted_scopes" | "last_sync_error"> | null,
  canSync: boolean,
): WriteAccessError | null {
  if (!canSync) {
    return {
      status: 403,
      code: "premium_required",
      message: "A integração com o Google Calendar requer Premium.",
    };
  }
  if (!conn) {
    return {
      status: 400,
      code: "not_connected",
      message: "Conecte o Google Calendar primeiro.",
    };
  }
  if (conn.last_sync_error === "reconnect_required") {
    return {
      status: 403,
      code: "reconnect_required",
      message: "Sua conexão com o Google Calendar expirou ou foi revogada. Reconecte o Google Calendar para continuar.",
    };
  }
  if (!hasCalendarWriteScope(conn.granted_scopes ?? null)) {
    return {
      status: 403,
      code: "reconnect_required",
      message: "Reconecte o Google Calendar para criar e editar eventos. O acesso atual permite apenas leitura.",
    };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/*  Google API error mapping                                           */
/* ------------------------------------------------------------------ */

interface GoogleErrorDetails {
  statusText: string;
  reasons: string[];
  message: string;
}

function extractGoogleError(payload: unknown): GoogleErrorDetails {
  const root = asRecord(payload);
  const error = root?.error;
  if (typeof error === "string") {
    return { statusText: error, reasons: [], message: "" };
  }
  const errorRecord = asRecord(error);
  const reasons: string[] = [];
  const errors = errorRecord?.errors;
  if (Array.isArray(errors)) {
    for (const item of errors) {
      const record = asRecord(item);
      if (typeof record?.reason === "string") reasons.push(record.reason);
      if (typeof record?.message === "string") reasons.push(record.message);
    }
  }
  const details = errorRecord?.details;
  if (Array.isArray(details)) {
    for (const item of details) {
      const record = asRecord(item);
      if (typeof record?.reason === "string") reasons.push(record.reason);
    }
  }
  return {
    statusText: typeof errorRecord?.status === "string" ? errorRecord.status : "",
    reasons,
    message: typeof errorRecord?.message === "string" ? errorRecord.message : "",
  };
}

/**
 * Maps a non-OK Google Calendar API response to a structured error.
 * 412 (etag mismatch) becomes a 409 conflict; scope/token failures become
 * `reconnect_required`; 404/410 become `not_found`; 429/5xx become temporary
 * `google_unavailable`.
 */
export function mapGoogleHttpError(status: number, payload: unknown): GoogleCalendarEventError {
  const details = extractGoogleError(payload);
  const text = [details.statusText, details.message, ...details.reasons].join(" ").toLowerCase();

  if (status === 412) {
    return new GoogleCalendarEventError(
      "O evento foi alterado no Google Calendar depois da última sincronização. Sincronize novamente e tente de novo.",
      409,
      "conflict",
    );
  }
  if (status === 401) {
    return new GoogleCalendarEventError(
      "Sua conexão com o Google Calendar expirou ou foi revogada. Reconecte o Google Calendar para continuar.",
      403,
      "reconnect_required",
    );
  }
  if (status === 404 || status === 410) {
    return new GoogleCalendarEventError(
      "O evento não existe mais no Google Calendar.",
      404,
      "not_found",
    );
  }
  if (status === 403) {
    const quota = /ratelimitexceeded|quotaexceeded|userratelimitexceeded|dailylimitexceeded/.test(text);
    if (quota) {
      return new GoogleCalendarEventError(
        "O Google Calendar está temporariamente indisponível. Tente novamente em instantes.",
        503,
        "google_unavailable",
      );
    }
    const scopeIssue = /insufficient|scope|autherror|invalid_token|invalid_grant|unauthorized/.test(text);
    if (scopeIssue) {
      return new GoogleCalendarEventError(
        "Reconecte o Google Calendar para criar e editar eventos. O acesso atual não permite esta alteração.",
        403,
        "reconnect_required",
      );
    }
    return new GoogleCalendarEventError(
      "O Google Calendar não permitiu alterar este evento.",
      403,
      "forbidden",
    );
  }
  if (status === 429 || status >= 500) {
    return new GoogleCalendarEventError(
      "O Google Calendar está temporariamente indisponível. Tente novamente em instantes.",
      503,
      "google_unavailable",
    );
  }
  if (status === 400) {
    return new GoogleCalendarEventError(
      "O Google Calendar rejeitou os dados do evento. Revise os campos e tente novamente.",
      400,
      "google_rejected",
    );
  }
  return new GoogleCalendarEventError(
    "Não foi possível concluir a ação no Google Calendar.",
    502,
    "google_unavailable",
  );
}

/* ------------------------------------------------------------------ */
/*  Persistence helpers                                                */
/* ------------------------------------------------------------------ */

async function markReconnectRequired(profileId: string): Promise<void> {
  await pool.query(
    `update calendar_connections set last_sync_error = 'reconnect_required', updated_at = now()
     where profile_id = $1`,
    [profileId],
  ).catch(() => {});
}

async function markCacheDirty(profileId: string): Promise<void> {
  await pool.query(
    `update calendar_connections set sync_dirty = true, updated_at = now() where profile_id = $1`,
    [profileId],
  ).catch(() => {});
}

async function getWriteContext(profileId: string): Promise<{
  conn: CalendarConnection;
  accessToken: string;
}> {
  const ent = await getEntitlements(profileId);
  const conn = await getConnection(profileId);
  const denied = googleWriteAccessError(conn, ent.canSyncGoogleCalendar);
  if (denied) {
    throw new GoogleCalendarEventError(denied.message, denied.status, denied.code);
  }
  const connection = conn!;
  let accessToken: string;
  try {
    accessToken = await getValidAccessToken(connection);
  } catch (error) {
    if (isReconnectRequiredError(error)) {
      await markReconnectRequired(profileId);
      throw new GoogleCalendarEventError(
        "Sua conexão com o Google Calendar expirou ou foi revogada. Reconecte o Google Calendar para continuar.",
        403,
        "reconnect_required",
      );
    }
    console.error(`[google-calendar-events] token refresh failed profile=${profileId.slice(0, 8)}…`);
    throw new GoogleCalendarEventError(
      "O Google Calendar está temporariamente indisponível. Tente novamente em instantes.",
      503,
      "google_unavailable",
    );
  }
  return { conn: connection, accessToken };
}

async function googleRequest(
  profileId: string,
  url: string,
  init: RequestInit,
): Promise<Response> {
  try {
    return await calendarFetch(url, init);
  } catch {
    throw new GoogleCalendarEventError(
      "O Google Calendar está temporariamente indisponível. Tente novamente em instantes.",
      503,
      "google_unavailable",
    );
  }
}

async function throwGoogleFailure(
  profileId: string,
  response: Response,
  cacheCleanup?: () => Promise<void>,
): Promise<never> {
  const payload = await response.json().catch(() => null);
  const mapped = mapGoogleHttpError(response.status, payload);
  if (mapped.code === "reconnect_required") {
    await markReconnectRequired(profileId);
  }
  if ((mapped.code === "not_found") && cacheCleanup) {
    await cacheCleanup().catch(() => {});
  }
  throw mapped;
}

async function getCachedEvent(profileId: string, eventId: string): Promise<ExternalEventCacheRow | null> {
  const res = await pool.query<ExternalEventCacheRow>(
    `select google_event_id, title, description, start_at, end_at, is_all_day, html_link, raw
     from external_calendar_events where profile_id = $1 and google_event_id = $2`,
    [profileId, eventId],
  );
  return res.rows[0] ?? null;
}

async function cacheGoogleEvent(profileId: string, raw: unknown): Promise<void> {
  const record = asRecord(raw) ?? {};
  const id = typeof record.id === "string" ? record.id : "";
  if (!id) throw new GoogleCalendarEventError(
    "Não foi possível concluir a ação no Google Calendar.",
    502,
    "google_unavailable",
  );
  const timing = rawEventTiming(record);
  const summary = typeof record.summary === "string" && record.summary.trim()
    ? record.summary
    : "(sem título)";
  await pool.query(
    `insert into external_calendar_events
       (profile_id, google_event_id, calendar_id, title, description, start_at, end_at,
        is_all_day, recurrence, html_link, status, raw, updated_at)
     values ($1,$2,'primary',$3,$4,$5,$6,$7,$8,$9,$10,$11,now())
     on conflict (profile_id, google_event_id) do update set
       title = excluded.title, description = excluded.description,
       start_at = excluded.start_at, end_at = excluded.end_at,
       is_all_day = excluded.is_all_day, recurrence = excluded.recurrence,
       html_link = excluded.html_link, status = excluded.status,
       raw = excluded.raw, updated_at = now()`,
    [
      profileId,
      id,
      summary,
      typeof record.description === "string" ? record.description : null,
      timing.startAt,
      timing.endAt,
      timing.isAllDay,
      Array.isArray(record.recurrence)
        ? record.recurrence.filter((item): item is string => typeof item === "string")
        : null,
      typeof record.htmlLink === "string" ? record.htmlLink : null,
      typeof record.status === "string" ? record.status : "confirmed",
      JSON.stringify(record),
    ],
  );
}

async function deleteCachedRows(
  profileId: string,
  targetEventId: string,
  scope: GoogleCalendarEventScope,
): Promise<void> {
  if (scope === "all") {
    await pool.query(
      `delete from external_calendar_events
       where profile_id = $1
         and (google_event_id = $2 or raw->>'recurringEventId' = $2)`,
      [profileId, targetEventId],
    );
  } else {
    await pool.query(
      `delete from external_calendar_events where profile_id = $1 and google_event_id = $2`,
      [profileId, targetEventId],
    );
  }
}

function cachedRowPlanDate(row: Pick<ExternalEventCacheRow, "start_at" | "is_all_day">): string | null {
  if (!row.start_at) return null;
  const parsed = row.start_at instanceof Date ? row.start_at : new Date(row.start_at);
  if (Number.isNaN(parsed.getTime())) return null;
  if (row.is_all_day) return parsed.toISOString().slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIMEZONE }).format(parsed);
}

/**
 * Updates every cached instance of a recurring series after editing “all
 * events”: applies title/description and recomputes each occurrence's local
 * date with the new all-day/timed shape. Marks sync dirty so the next sync
 * refreshes etags and exact instance data from Google.
 */
async function updateSeriesCache(
  profileId: string,
  masterId: string,
  input: GoogleCalendarEventInput,
): Promise<void> {
  const res = await pool.query<ExternalEventCacheRow>(
    `select google_event_id, title, description, start_at, end_at, is_all_day, html_link, raw
     from external_calendar_events
     where profile_id = $1
       and (google_event_id = $2 or raw->>'recurringEventId' = $2)`,
    [profileId, masterId],
  );
  for (const row of res.rows) {
    const occurrenceDate = cachedRowPlanDate(row) ?? input.date;
    const times = buildGoogleEventTimes({ ...input, date: occurrenceDate });
    const startAt = "date" in times.start ? `${times.start.date}T00:00:00Z` : times.start.dateTime;
    const endAt = "date" in times.end ? `${times.end.date}T00:00:00Z` : times.end.dateTime;
    const rawRecord = asRecord(row.raw) ?? {};
    const nextRaw = {
      ...rawRecord,
      summary: input.title,
      description: input.description ?? "",
      start: times.start,
      end: times.end,
    };
    await pool.query(
      `update external_calendar_events
       set title = $3, description = $4, start_at = $5, end_at = $6,
           is_all_day = $7, raw = $8, updated_at = now()
       where profile_id = $1 and google_event_id = $2`,
      [
        profileId,
        row.google_event_id,
        input.title,
        input.description ?? null,
        startAt,
        endAt,
        input.allDay,
        JSON.stringify(nextRaw),
      ],
    );
  }
  await markCacheDirty(profileId);
}

/* ------------------------------------------------------------------ */
/*  Public mutations                                                   */
/* ------------------------------------------------------------------ */

export async function createGoogleCalendarEvent(
  profileId: string,
  body: Record<string, unknown>,
): Promise<GoogleCalendarEvent> {
  const { accessToken } = await getWriteContext(profileId);
  const input = parseGoogleEventInput(body);
  const response = await googleRequest(
    profileId,
    `${CALENDAR_API}/calendars/primary/events`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(buildGoogleEventBody(input)),
    },
  );
  if (!response.ok) await throwGoogleFailure(profileId, response);
  const created = await response.json().catch(() => null) as AnyRecord | null;
  if (!created || typeof created.id !== "string") {
    throw new GoogleCalendarEventError(
      "Não foi possível concluir a ação no Google Calendar.",
      502,
      "google_unavailable",
    );
  }
  await cacheGoogleEvent(profileId, created);
  return googleEventFromRaw(created);
}

export async function updateGoogleCalendarEvent(
  profileId: string,
  eventId: string,
  body: Record<string, unknown>,
): Promise<GoogleCalendarEvent> {
  const { accessToken } = await getWriteContext(profileId);
  const row = await getCachedEvent(profileId, eventId);
  if (!row) {
    throw new GoogleCalendarEventError(
      "O evento não existe mais no Google Calendar.",
      404,
      "not_found",
    );
  }
  const cached = calendarEventFromCacheRow(row);
  const input = parseGoogleEventInput(body);
  const scope = parseGoogleEventScope(body.scope);
  const target = resolveMutationTarget(cached, scope);

  const headers: Record<string, string> = {
    authorization: `Bearer ${accessToken}`,
    "content-type": "application/json",
  };
  // The cached row carries the etag of the instance we clicked. Only use it
  // when the PATCH targets that same event id; for “all events” the target is
  // the series master whose etag is not in this row.
  if (target.targetEventId === cached.id && cached.etag) {
    headers["if-match"] = cached.etag;
  }

  const response = await googleRequest(
    profileId,
    `${CALENDAR_API}/calendars/primary/events/${encodeURIComponent(target.targetEventId)}`,
    {
      method: "PATCH",
      headers,
      body: JSON.stringify(buildGoogleEventBody(input)),
    },
  );
  if (!response.ok) {
    await throwGoogleFailure(profileId, response, () =>
      deleteCachedRows(profileId, target.targetEventId, target.scope),
    );
  }
  const updated = await response.json().catch(() => null) as AnyRecord | null;

  if (target.scope === "all") {
    await updateSeriesCache(profileId, target.targetEventId, input);
    const refreshed = await getCachedEvent(profileId, eventId);
    if (refreshed) return calendarEventFromCacheRow(refreshed);
    if (updated && typeof updated.id === "string") return googleEventFromRaw(updated);
    return {
      ...cached,
      title: input.title,
      description: input.description ?? null,
      isAllDay: input.allDay,
    };
  }

  if (!updated || typeof updated.id !== "string") {
    throw new GoogleCalendarEventError(
      "Não foi possível concluir a ação no Google Calendar.",
      502,
      "google_unavailable",
    );
  }
  const normalized = updated.id === target.targetEventId
    ? updated
    : { ...updated, id: target.targetEventId };
  await cacheGoogleEvent(profileId, normalized);
  return googleEventFromRaw(normalized);
}

export async function deleteGoogleCalendarEvent(
  profileId: string,
  eventId: string,
  body: Record<string, unknown>,
): Promise<void> {
  const { accessToken } = await getWriteContext(profileId);
  const row = await getCachedEvent(profileId, eventId);
  if (!row) {
    throw new GoogleCalendarEventError(
      "O evento não existe mais no Google Calendar.",
      404,
      "not_found",
    );
  }
  const cached = calendarEventFromCacheRow(row);
  const scope = parseGoogleEventScope(body.scope);
  const target = resolveMutationTarget(cached, scope);

  const headers: Record<string, string> = {
    authorization: `Bearer ${accessToken}`,
  };
  if (target.targetEventId === cached.id && cached.etag) {
    headers["if-match"] = cached.etag;
  }

  const response = await googleRequest(
    profileId,
    `${CALENDAR_API}/calendars/primary/events/${encodeURIComponent(target.targetEventId)}`,
    { method: "DELETE", headers },
  );
  if (!response.ok) {
    await throwGoogleFailure(profileId, response, () =>
      deleteCachedRows(profileId, target.targetEventId, target.scope),
    );
  }
  await deleteCachedRows(profileId, target.targetEventId, target.scope);
}
