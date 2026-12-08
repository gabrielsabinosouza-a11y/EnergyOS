import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonOk } from "@/lib/http";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { getEntitlements } from "@/lib/db/subscriptions";
import { getConnection, maybeSync } from "@/lib/calendar-sync";
import pool from "@/lib/db";

export interface ExternalCalendarEvent {
  id: string;
  title: string;
  description: string | null;
  startAt: string | null;
  endAt: string | null;
  isAllDay: boolean;
  htmlLink: string | null;
}

/**
 * GET /api/calendar/events?from=YYYY-MM-DD&to=YYYY-MM-DD
 * Eventos Google (read-only) no período + estado do sync.
 * Dispara maybeSync (debounce 90s / dirty) antes de ler o cache.
 */
export async function GET(request: NextRequest) {
  return handleRoute(async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const url = new URL(request.url);
    const from = url.searchParams.get("from") ?? "";
    const to = url.searchParams.get("to") ?? "";

    const ent = await getEntitlements(profileId);
    const conn = await getConnection(profileId);
    const canSync = ent.canSyncGoogleCalendar;

    let syncError: string | null = null;
    if (conn && conn.sync_enabled && canSync && from && to) {
      try {
        await maybeSync(profileId);
      } catch (error) {
        syncError = String(error).slice(0, 200);
      }
    }

    let events: ExternalCalendarEvent[] = [];
    if (from && to) {
      const res = await pool.query<{
        google_event_id: string; title: string; description: string | null;
        start_at: string | null; end_at: string | null; is_all_day: boolean; html_link: string | null;
      }>(
        `select google_event_id, title, description, start_at, end_at, is_all_day, html_link
         from external_calendar_events
         where profile_id = $1
           and coalesce(start_at, end_at) is not null
           and (start_at at time zone 'UTC')::date <= $3::date
           and coalesce(end_at, start_at) >= $2::date
         order by start_at asc nulls last`,
        [profileId, from, to],
      );
      events = res.rows.map((r) => ({
        id: r.google_event_id,
        title: r.title,
        description: r.description,
        startAt: r.start_at ? new Date(r.start_at).toISOString() : null,
        endAt: r.end_at ? new Date(r.end_at).toISOString() : null,
        isAllDay: r.is_all_day,
        htmlLink: r.html_link,
      }));
    }

    return jsonOk({
      events,
      sync: {
        configured: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_REDIRECT_URI),
        connected: conn !== null,
        email: conn?.google_email ?? null,
        enabled: conn?.sync_enabled ?? false,
        premium: canSync,
        lastSyncAt: conn?.last_sync_at ?? null,
        lastSyncError: syncError ?? conn?.last_sync_error ?? null,
      },
    });
  });
}
