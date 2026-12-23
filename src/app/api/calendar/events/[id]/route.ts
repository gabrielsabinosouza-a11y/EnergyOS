import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import {
  deleteGoogleCalendarEvent,
  updateGoogleCalendarEvent,
} from "@/lib/google-calendar-events";

function parseOptionalJsonObject(body: unknown): Record<string, unknown> {
  if (body === undefined || body === null) return {};
  if (typeof body === "object" && !Array.isArray(body)) return body as Record<string, unknown>;
  return {};
}

/**
 * PATCH /api/calendar/events/[id]
 * Updates a cached Google Calendar event (or a whole recurring series when
 * `scope: "all"`) from the server using the stored encrypted tokens.
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const { id } = await context.params;
    const body = await readJsonBody(request);
    const event = await updateGoogleCalendarEvent(profileId, id, body);
    return jsonOk({ event });
  });
}

/**
 * DELETE /api/calendar/events/[id]
 * Deletes a cached Google Calendar event. Body may contain `scope: "this"|"all"`
 * for recurring events; an empty body is allowed for non-recurring events.
 */
export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const { id } = await context.params;
    const rawBody = await request.json().catch(() => undefined);
    const body = parseOptionalJsonObject(rawBody);
    await deleteGoogleCalendarEvent(profileId, id, body);
    return jsonOk({ ok: true });
  });
}
