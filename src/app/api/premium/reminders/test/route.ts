import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { buildSlotMessage, localDateKey, type SlotType } from "@/lib/db/premium-reminders";
import { getUserTimeZone } from "@/lib/db/sono";
import { getSettings } from "@/lib/db/settings";

const SLOT_TYPES: SlotType[] = ["focus", "checkin", "sleep"];

/**
 * "Send test notification" for Premium Smart Reminders: generates a real
 * personalized message from the user's live data (streak, XP, league,
 * shields, focus minutes, last sleep) without delivering it.
 */
export async function POST(request: NextRequest) {
  return handleRoute(request, async (ctx) => {
    const { profileId } = await requireAuth(request);
    ctx.profileId = profileId;
    await ensureUserBootstrap(profileId);
    const body = await readJsonBody(request).catch(() => ({}) as Record<string, unknown>);
    const type: SlotType = SLOT_TYPES.includes(body.type as SlotType) ? (body.type as SlotType) : "focus";
    const slotIndex = body.slotIndex === 2 ? 2 : 1;
    const timezone = await getUserTimeZone(profileId);
    const dateKey = localDateKey(timezone) ?? new Date().toISOString().slice(0, 10);
    const settings = await getSettings(profileId);
    const message = await buildSlotMessage({
      profileId,
      timezone,
      language: settings.language ?? "pt-BR",
      type,
      slotIndex,
      dateKey,
    });
    return jsonOk({ title: message.title, body: message.body, url: message.url });
  });
}
