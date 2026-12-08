export interface FocusRoomTimerInput {
  status: string;
  durationMinutes: number;
  startedAt?: string;
  endsAt?: string;
  pausedAt?: string;
  remainingSeconds?: number;
  elapsedSeconds?: number;
  lastResumedAt?: string;
}

/**
 * Derive the shared remaining time for a focus room from the server-side
 * absolute deadline. This is the single source of truth and must never tick a
 * client counter down on its own.
 */
export function focusRoomRemainingMs(
  room: FocusRoomTimerInput | null | undefined,
  nowMs: number,
  serverOffsetMs: number = 0,
): number | null {
  if (!room) return null;
  const isRunning = room.status === "active" || room.status === "paused";
  if (!isRunning) return null;

  const serverNowMs = nowMs + serverOffsetMs;

  if (room.status === "active" && room.endsAt) {
    const endsAtMs = new Date(room.endsAt).getTime();
    if (Number.isFinite(endsAtMs)) {
      return Math.max(0, endsAtMs - serverNowMs);
    }
  }

  if (room.status === "paused" && typeof room.remainingSeconds === "number") {
    return Math.max(0, room.remainingSeconds * 1000);
  }

  // Legacy fallback for rooms created before endsAt/remainingSeconds existed.
  const totalSec = room.durationMinutes * 60;
  let elapsed = room.elapsedSeconds ?? 0;
  if (room.status === "active") {
    const resumeAt = room.lastResumedAt
      ? new Date(room.lastResumedAt).getTime()
      : (room.startedAt ? new Date(room.startedAt).getTime() : nowMs);
    if (Number.isFinite(resumeAt)) {
      elapsed += Math.floor((nowMs - resumeAt) / 1000);
    }
  }
  return Math.max(0, (totalSec - elapsed) * 1000);
}

// ─── Focus-room list grouping (filters, counts, ordering) ────────────────────
// Pure helpers for the rooms listing UI. They never mutate their input and
// keep the server-provided order within each bucket (stable sort), so
// filtering a list can never reorder, drop differently, or modify room data.

export type FocusRoomListFilter = "all" | "active" | "expired";

/** Terminal rooms shown under the "Expired" filter. Completed rooms are
 *  finished sessions, so they belong with expired ones rather than vanishing
 *  from both filter buckets. Every other status (waiting, active, paused,
 *  restarting, confirming) is still live and counts as active. */
export function isExpiredFocusRoom(room: { status: string }): boolean {
  return room.status === "expired" || room.status === "completed";
}

export function countFocusRoomsByFilter<T extends { status: string }>(
  rooms: readonly T[],
): { all: number; active: number; expired: number } {
  let expired = 0;
  for (const room of rooms) {
    if (isExpiredFocusRoom(room)) expired += 1;
  }
  return { all: rooms.length, active: rooms.length - expired, expired };
}

/** Rooms for the selected filter, active rooms first. Returns a new array;
 *  the input order is preserved within each bucket and never mutated. */
export function selectFocusRooms<T extends { status: string }>(
  rooms: readonly T[],
  filter: FocusRoomListFilter,
): T[] {
  const filtered =
    filter === "all"
      ? [...rooms]
      : rooms.filter((room) =>
          filter === "expired" ? isExpiredFocusRoom(room) : !isExpiredFocusRoom(room),
        );
  // Array.prototype.sort is stable, so server order survives inside buckets.
  return filtered.sort(
    (a, b) => Number(isExpiredFocusRoom(a)) - Number(isExpiredFocusRoom(b)),
  );
}

/** Compact planned-duration label: "30min", "1h", "1h 30min". */
export function formatFocusRoomDurationLabel(durationMinutes: number): string {
  const total = Math.max(0, Math.round(durationMinutes));
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (hours === 0) return `${minutes}min`;
  return minutes > 0 ? `${hours}h ${minutes}min` : `${hours}h`;
}
