import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { handleRoute, jsonOk } from "@/lib/http";
import { todayIso } from "@/lib/db/dates";
import { initializeUserDailyQuests, getUserQuestProgress } from "@/lib/db/daily-quests";

/**
 * Returns the caller's daily-quest progress for today.
 *
 * SECURITY: this endpoint is read-only. Mission progress is derived
 * exclusively from server-side events — focus sessions record
 * SESSIONS_COMPLETED / TOTAL_MINUTES / ROOM_SESSION_COMPLETED inside
 * endFocusSession (src/lib/db/focus.ts), and other metrics have their own
 * server hooks. The previous implementation trusted a client-supplied
 * `sessionData` payload and let any authenticated user inflate quest
 * progress (and therefore coin/XP claims) with replayed requests.
 */
export async function POST(request: NextRequest) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const today = todayIso();

    // Ensure today's quests are initialized, then return current progress.
    await initializeUserDailyQuests(profileId, today);
    const progress = await getUserQuestProgress(profileId, today);

    return jsonOk({
      progress,
      date: today,
    });
  });
}
