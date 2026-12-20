import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute } from "@/lib/http";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { APP_TIMEZONE } from "@/lib/db/dates";
import { todayInZone } from "@/lib/db/sono";
import { getDailyFocusLeaderboardRows } from "@/lib/db/daily-focus";
import { buildDailyFocusResponse, nextLocalMidnight } from "@/lib/daily-focus-leaderboard";

const LEADERBOARD_LIMIT = 10;

export async function GET(request: NextRequest) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const requestedCount = Number(request.nextUrl.searchParams.get("limit") ?? LEADERBOARD_LIMIT);
    const limit = Number.isFinite(requestedCount)
      ? Math.max(1, Math.min(LEADERBOARD_LIMIT, Math.floor(requestedCount)))
      : LEADERBOARD_LIMIT;
    const now = new Date();
    // Shared product day (America/Sao_Paulo), same boundary as daily missions.
    const timezone = APP_TIMEZONE;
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
