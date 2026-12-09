import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import {
  acceptSuggestedTime,
  getPremiumReminderSettings,
  reduceNotifications,
  savePremiumReminderSettings,
  type SavePremiumRemindersInput,
  type SlotType,
} from "@/lib/db/premium-reminders";

const SLOT_TYPES: SlotType[] = ["focus", "checkin", "sleep"];

export async function GET(request: NextRequest) {
  return handleRoute(async (ctx) => {
    const { profileId } = await requireAuth(request);
    ctx.profileId = profileId;
    await ensureUserBootstrap(profileId);
    return jsonOk(await getPremiumReminderSettings(profileId));
  });
}

export async function PUT(request: NextRequest) {
  return handleRoute(async (ctx) => {
    const { profileId } = await requireAuth(request);
    ctx.profileId = profileId;
    await ensureUserBootstrap(profileId);
    const body = await readJsonBody(request);
    const input: SavePremiumRemindersInput = {
      enabled: body.enabled === undefined ? undefined : body.enabled === true,
      quietStart: body.quietStart as string | undefined,
      quietEnd: body.quietEnd as string | undefined,
      dailyCap: body.dailyCap as number | undefined,
      vacationMode: body.vacationMode === undefined ? undefined : body.vacationMode === true,
      slots: Array.isArray(body.slots)
        ? (body.slots as Array<{ reminderType: SlotType; slotIndex: 1 | 2; enabled?: boolean; time?: string }>).filter(
            (slot) => SLOT_TYPES.includes(slot.reminderType) && (slot.slotIndex === 1 || slot.slotIndex === 2),
          )
        : undefined,
    };
    return jsonOk(await savePremiumReminderSettings(profileId, input));
  });
}

/** One-tap actions: "reduce notifications" and "accept suggested time". */
export async function PATCH(request: NextRequest) {
  return handleRoute(async (ctx) => {
    const { profileId } = await requireAuth(request);
    ctx.profileId = profileId;
    const body = await readJsonBody(request);
    if (body.reduce === true) {
      return jsonOk(await reduceNotifications(profileId));
    }
    const suggestion = body.acceptSuggestion as { reminderType?: SlotType; slotIndex?: number; time?: string } | undefined;
    if (suggestion && SLOT_TYPES.includes(suggestion.reminderType as SlotType)) {
      const slot = suggestion as { reminderType: SlotType; slotIndex: 1 | 2; time?: string };
      const updated = await acceptSuggestedTime(profileId, slot.reminderType, slot.slotIndex === 2 ? 2 : 1, slot.time);
      if (!updated) return jsonOk({ error: "Sugestão não encontrada." }, 404);
      return jsonOk(await getPremiumReminderSettings(profileId));
    }
    return jsonOk({ error: "Ação inválida." }, 400);
  });
}
