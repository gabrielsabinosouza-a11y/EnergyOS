interface FocusAdStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const claimedInMemory = new Set<number>();
const storageKey = (sessionId: number) => `energyos_focus_ad_seen_${sessionId}`;

function browserStorage(): FocusAdStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Claim a completed session's ad impression once across renders and reloads. */
export function claimFocusAdSession(
  sessionId: number,
  storage: FocusAdStorage | null = browserStorage(),
): boolean {
  if (!Number.isSafeInteger(sessionId) || sessionId <= 0 || claimedInMemory.has(sessionId)) {
    return false;
  }

  if (storage) {
    try {
      if (storage.getItem(storageKey(sessionId))) {
        claimedInMemory.add(sessionId);
        return false;
      }
      storage.setItem(storageKey(sessionId), "1");
    } catch {
      // In-memory claiming still prevents duplicate ads when storage is blocked.
    }
  }

  claimedInMemory.add(sessionId);
  return true;
}
