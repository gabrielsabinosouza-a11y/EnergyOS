import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import { recordEngagement, type EngagementEvent } from "@/lib/db/premium-reminders";

const EVENTS: EngagementEvent[] = ["opened", "clicked", "dismissed"];

/**
 * Engagement tracking for Premium Smart Reminders. The service worker (push
 * channel) and the local reminder scheduler (fallback channel) both report
 * opened / clicked / dismissed here.
 */
export async function POST(request: NextRequest) {
  return handleRoute(request, async (ctx) => {
    const { profileId } = await requireAuth(request);
    ctx.profileId = profileId;
    const body = await readJsonBody(request);
    const deliveryKey = typeof body.deliveryKey === "string" ? body.deliveryKey : null;
    const event = body.event as EngagementEvent | undefined;
    if (!deliveryKey || !event || !EVENTS.includes(event)) {
      return jsonOk({ error: "Evento inválido." }, 400);
    }
    const updated = await recordEngagement(profileId, deliveryKey, event);
    return jsonOk({ ok: updated });
  });
}
