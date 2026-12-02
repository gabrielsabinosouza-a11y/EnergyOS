import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute } from "@/lib/http";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { getUserTimeZone, todayInZone } from "@/lib/db/sono";
import { getDailyFocusLeaderboardRows } from "@/lib/db/daily-focus";
import { buildDailyFocusResponse, nextLocalMidnight } from "@/lib/daily-focus-leaderboard";

export async function GET(request: NextRequest) {
  return handleRoute(async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const requestedCount = Number(request.nextUrl.searchParams.get("limit") ?? 50);
    const limit = Number.isFinite(requestedCount)
      ? Math.max(1, Math.min(50, Math.floor(requestedCount)))
      : 50;
    const now = new Date();
    const timezone = await getUserTimeZone(profileId);
    const date = todayInZone(timezone, now);
    const rows = await getDailyFocusLeaderboardRows(profileId, date, limit);
    const payload = buildDailyFocusResponse(
      rows,
      profileId,
      date,
      timezone,
      nextLocalMidnight(now, timezone).toISOString(),
    );

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "private, max-age=15, stale-while-revalidate=15" },
    });
  });
}
