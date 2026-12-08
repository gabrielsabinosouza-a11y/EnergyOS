export interface DailyFocusEntry {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  badge: "TOP 1" | "CREATOR" | null;
  rankTitle?: string | null;
  totalMinutes: number;
  reachedAt: string;
  visible: boolean;
}

export interface DailyFocusRankedEntry extends DailyFocusEntry {
  rank: number;
}

export interface DailyFocusResponseRow extends DailyFocusRankedEntry {
  bucket: "top" | "viewer";
}

export interface DailyFocusLeaderboardResponse {
  date: string;
  timezone: string;
  resetAt: string;
  top: Array<{
    userId: string;
    displayName: string;
    avatarUrl: string | null;
    badge: "TOP 1" | "CREATOR" | null;
    rankTitle?: string | null;
    totalMinutes: number;
    rank: number;
    isCurrentUser: boolean;
  }>;
  yourPosition: {
    userId: string;
    displayName: string;
    avatarUrl: string | null;
    badge: "TOP 1" | "CREATOR" | null;
    rankTitle?: string | null;
    rank: number;
    totalMinutes: number;
    visible: boolean;
  } | null;
}

export function orderDailyFocusEntries<T extends Pick<DailyFocusEntry, "totalMinutes" | "reachedAt" | "userId">>(
  entries: readonly T[],
): T[] {
  return [...entries].sort((a, b) =>
    b.totalMinutes - a.totalMinutes ||
    a.reachedAt.localeCompare(b.reachedAt) ||
    a.userId.localeCompare(b.userId),
  );
}

export function buildDailyFocusResponse(
  rows: readonly DailyFocusResponseRow[],
  viewerId: string,
  date: string,
  timezone: string,
  resetAt: string,
): DailyFocusLeaderboardResponse {
  const top = rows
    .filter((row) => row.bucket === "top")
    .map(({ userId, displayName, avatarUrl, badge, rankTitle, totalMinutes, rank }) => ({
      userId,
      displayName,
      avatarUrl,
      badge,
      rankTitle,
      totalMinutes,
      rank,
      isCurrentUser: userId === viewerId,
    }));
  const viewer = rows.find((row) => row.bucket === "viewer" && row.userId === viewerId);

  return {
    date,
    timezone,
    resetAt,
    top,
    yourPosition: viewer
      ? {
          userId: viewer.userId,
          displayName: viewer.displayName,
          avatarUrl: viewer.avatarUrl,
          badge: viewer.badge,
          rankTitle: viewer.rankTitle,
          rank: viewer.rank,
          totalMinutes: viewer.totalMinutes,
          visible: viewer.visible,
        }
      : null,
  };
}

export function nextLocalMidnight(now: Date, timezone: string): Date {
  const dateFormatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const today = dateFormatter.format(now);
  const [year, month, day] = today.split("-").map(Number);
  const nextDate = new Date(Date.UTC(year, month - 1, day + 1));
  const targetWallTime = Date.UTC(
    nextDate.getUTCFullYear(),
    nextDate.getUTCMonth(),
    nextDate.getUTCDate(),
  );
  let guess = targetWallTime;

  for (let attempt = 0; attempt < 4; attempt++) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(guess));
    const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    const representedWallTime = Date.UTC(
      Number(values.year),
      Number(values.month) - 1,
      Number(values.day),
      Number(values.hour),
      Number(values.minute),
      Number(values.second),
    );
    const adjustment = targetWallTime - representedWallTime;
    guess += adjustment;
    if (adjustment === 0) break;
  }

  return new Date(guess);
}
