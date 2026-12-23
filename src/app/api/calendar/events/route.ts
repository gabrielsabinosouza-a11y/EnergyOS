import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { getEntitlements } from "@/lib/db/subscriptions";
import {
  getConnection,
  hasCalendarWriteScope,
  isGoogleOAuthConfigured,
  maybeSync,
} from "@/lib/calendar-sync";
import { calendarEventFromCacheRow, createGoogleCalendarEvent, type ExternalEventCacheRow } from "@/lib/google-calendar-events";
import pool from "@/lib/db";

export type { GoogleCalendarEvent } from "@/lib/google-calendar-types";

/**
 * GET /api/calendar/events?from=YYYY-MM-DD&to=YYYY-MM-DD
 * Eventos Google (cache sincronizada) no período + estado do sync.
 * Dispara maybeSync (debounce 90s / dirty) antes de ler o cache.
 */
export async function GET(request: NextRequest) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const url = new URL(request.url);
    const from = url.searchParams.get("from") ?? "";
    const to = url.searchParams.get("to") ?? "";

    const ent = await getEntitlements(profileId);
    let conn = await getConnection(profileId);
    const canSync = ent.canSyncGoogleCalendar;

    let syncError: string | null = null;
    if (conn && conn.sync_enabled && canSync && from && to) {
      try {
        const result = await maybeSync(profileId);
        if (result && !result.ok) syncError = result.error ?? "sync_failed";
      } catch {
        syncError = "sync_failed";
      }
      conn = await getConnection(profileId);
    }

    let events: ReturnType<typeof calendarEventFromCacheRow>[] = [];
    if (canSync && from && to) {
      const res = await pool.query<ExternalEventCacheRow>(
        `select google_event_id, title, description, start_at, end_at, is_all_day, html_link, raw
         from external_calendar_events
         where profile_id = $1
           and coalesce(start_at, end_at) is not null
           and (start_at at time zone 'UTC')::date <= $3::date
           and coalesce(end_at, start_at) >= $2::date
         order by start_at asc nulls last`,
        [profileId, from, to],
      );
      events = res.rows.map(calendarEventFromCacheRow);
    }

    const lastSyncError = syncError ?? conn?.last_sync_error ?? null;
    const needsReconnect = conn?.last_sync_error === "reconnect_required" || lastSyncError === "reconnect_required";
    const connected = conn !== null;
    const needsWriteScope = connected && !hasCalendarWriteScope(conn?.granted_scopes ?? null);
    const canWrite = canSync && connected && !needsReconnect && !needsWriteScope;

    return jsonOk({
      events,
      sync: {
        configured: isGoogleOAuthConfigured(),
        connected,
        email: conn?.google_email ?? null,
        needsReconnect,
        needsWriteScope,
        canWrite,
        enabled: conn?.sync_enabled ?? false,
        premium: canSync,
        lastSyncAt: conn?.last_sync_at ?? null,
        lastSyncError,
      },
    });
  });
}

/**
 * POST /api/calendar/events
 * Creates an event in the user's primary Google Calendar. Runs server-side
 * with the stored encrypted tokens; tokens never reach the browser.
 */
export async function POST(request: NextRequest) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const body = await readJsonBody(request);
    const event = await createGoogleCalendarEvent(profileId, body);
    return jsonOk({ event }, 201);
  });
}
