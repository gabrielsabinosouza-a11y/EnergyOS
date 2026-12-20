import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonOk } from "@/lib/http";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import {
  buildSlotMessage,
  getPremiumReminderSettings,
  localDateKey,
  type SlotType,
} from "@/lib/db/premium-reminders";
import { getUserTimeZone } from "@/lib/db/sono";
import { getSettings } from "@/lib/db/settings";

/**
 * Today's premium reminder schedule with the exact copy the scheduler would
 * deliver. Used by the settings preview and by the local-reminder fallback
 * (push permission denied): the client fires OS notifications at the slot
 * times with this copy and reports engagement against the same delivery keys.
 */
export async function GET(request: NextRequest) {
  return handleRoute(request, async (ctx) => {
    const { profileId } = await requireAuth(request);
    ctx.profileId = profileId;
    await ensureUserBootstrap(profileId);
    const timezone = await getUserTimeZone(profileId);
    const dateKey = localDateKey(timezone) ?? new Date().toISOString().slice(0, 10);
    const settings = await getPremiumReminderSettings(profileId);
    const userSettings = await getSettings(profileId);
    if (!settings.enabled || settings.vacationMode) {
      return jsonOk({ enabled: false, slots: [] });
    }
    const slots = [];
    for (const slot of settings.slots) {
      if (!slot.enabled) continue;
      const message = await buildSlotMessage({
        profileId,
        timezone,
        language: userSettings.language ?? "pt-BR",
        type: slot.reminderType,
        slotIndex: slot.slotIndex,
        dateKey,
      });
      slots.push({
        reminderType: slot.reminderType as SlotType,
        slotIndex: slot.slotIndex,
        time: slot.time,
        title: message.title,
        body: message.body,
        url: message.url,
        deliveryKey: `${profileId}:${slot.reminderType}:${slot.slotIndex}:${dateKey}`,
      });
    }
    return jsonOk({ enabled: true, slots });
  });
}
