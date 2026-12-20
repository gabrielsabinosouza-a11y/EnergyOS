import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { handleRoute, jsonOk } from "@/lib/http";
import { claimSleepCheckin, getSleepCheckinStatus } from "@/lib/db/sleep-checkin";

export async function GET(request: NextRequest) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const state = await getSleepCheckinStatus(profileId);
    return jsonOk(state);
  });
}

export async function POST(request: NextRequest) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const result = await claimSleepCheckin(profileId);
    return jsonOk({
      coinsAwarded: result.coinsAwarded,
      xpAwarded: result.xpAwarded,
      checkinDate: result.checkinDate,
      message: `+${result.coinsAwarded} moedas e +${result.xpAwarded} XP!`,
    });
  });
}
