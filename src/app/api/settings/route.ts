import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { getSettings, saveSettings, setDailyFocusRankingVisible, setLastSelectedAura, setStoreNotificationSeen, type SaveSettingsInput } from "@/lib/db/settings";
import { getUserTimeZone } from "@/lib/db/sono";
import { isPremiumUser } from "@/lib/db/subscriptions";

export async function GET(request: NextRequest) {
  return handleRoute(request, async (ctx) => {
    const { profileId } = await requireAuth(request);
    ctx.profileId = profileId;
    await ensureUserBootstrap(profileId);
    const settings = await getSettings(profileId);
    return jsonOk({ ...settings, timezone: await getUserTimeZone(profileId) });
  });
}

export async function PATCH(request: NextRequest) {
  return handleRoute(request, async (ctx) => {
    const { profileId } = await requireAuth(request);
    ctx.profileId = profileId;
    const body = await readJsonBody(request);
    if (body.storeNotificationSeen !== undefined) {
      return jsonOk(await setStoreNotificationSeen(profileId, body.storeNotificationSeen === true));
    }
    if (body.dailyFocusRankingVisible !== undefined) {
      if (typeof body.dailyFocusRankingVisible !== "boolean") {
        return jsonOk({ error: "Preferência de ranking inválida." }, 400);
      }
      return jsonOk(await setDailyFocusRankingVisible(profileId, body.dailyFocusRankingVisible));
    }
    const auraType = body.lastSelectedAura === undefined ? null : (body.lastSelectedAura as string | null);
    return jsonOk(await setLastSelectedAura(profileId, auraType));
  });
}

export async function PUT(request: NextRequest) {
  return handleRoute(request, async (ctx) => {
    const { profileId } = await requireAuth(request);
    ctx.profileId = profileId;
    await ensureUserBootstrap(profileId);
    const body = await readJsonBody(request);
    const wantsManualTheme =
      typeof body.seasonalTheme === "string" &&
      body.seasonalTheme !== "auto";
    if ((wantsManualTheme || body.primeEffectsEnabled !== undefined) && !(await isPremiumUser(profileId))) {
      return jsonOk({ ok: false, error: "Este recurso está disponível apenas no Premium." }, 403);
    }
    const input: SaveSettingsInput = {
      notificationsEnabled: body.notificationsEnabled as boolean | undefined,
      preferredTheme: body.preferredTheme as SaveSettingsInput["preferredTheme"],
      sleepTime: body.sleepTime === undefined ? undefined : (body.sleepTime as string | null),
      focusTime: body.focusTime === undefined ? undefined : (body.focusTime as string | null),
      soundNotificationsEnabled: body.soundNotificationsEnabled === undefined ? undefined : (body.soundNotificationsEnabled as boolean),
      onboardingCompleted: body.onboardingCompleted === undefined ? undefined : (body.onboardingCompleted as boolean),
      reminderCheckinEnabled: body.reminderCheckinEnabled === undefined ? undefined : (body.reminderCheckinEnabled as boolean),
      reminderFocusEnabled: body.reminderFocusEnabled === undefined ? undefined : (body.reminderFocusEnabled as boolean),
      reminderSleepEnabled: body.reminderSleepEnabled === undefined ? undefined : (body.reminderSleepEnabled as boolean),
      seasonalThemesEnabled: body.seasonalThemesEnabled === undefined ? undefined : (body.seasonalThemesEnabled as boolean),
      seasonalTheme: body.seasonalTheme === undefined ? undefined : (body.seasonalTheme as string | null),
      primeEffectsEnabled: body.primeEffectsEnabled === undefined ? undefined : (body.primeEffectsEnabled as boolean),
      showPremiumBadge: body.showPremiumBadge === undefined ? undefined : (body.showPremiumBadge as boolean),
      language: body.language === undefined ? undefined : (body.language as SaveSettingsInput["language"]),
    };
    return jsonOk(await saveSettings(profileId, input));
  });
}
