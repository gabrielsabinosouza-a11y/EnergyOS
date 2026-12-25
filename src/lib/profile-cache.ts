import type { ProfileData, UserRole } from "@/types";

/**
 * Lightweight cache of the current user's database profile, keyed by uid.
 * It exists only so the UI can render the last known DB profile instantly on
 * reload while the authoritative profile request is in flight.
 */
export const PROFILE_CACHE_PREFIX = "energyos:profile-cache:v1:";

export interface CachedProfile {
  id: string;
  displayName: string;
  username: string | null;
  photoUrl: string | null;
  equippedDecorationId: string | null;
  isPremium: boolean;
  totalXP: number | null;
  role: UserRole | null;
  updatedAt: number;
}

function cacheKey(uid: string): string {
  return `${PROFILE_CACHE_PREFIX}${uid}`;
}

export function readProfileCache(uid: string): CachedProfile | null {
  if (typeof window === "undefined" || !uid) return null;
  try {
    const raw = window.localStorage.getItem(cacheKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedProfile> | null;
    if (!parsed || typeof parsed !== "object" || parsed.id !== uid) return null;
    if (typeof parsed.displayName !== "string") return null;
    return {
      id: uid,
      displayName: parsed.displayName,
      username: typeof parsed.username === "string" ? parsed.username : null,
      photoUrl: typeof parsed.photoUrl === "string" && parsed.photoUrl.length > 0 ? parsed.photoUrl : null,
      equippedDecorationId: typeof parsed.equippedDecorationId === "string" ? parsed.equippedDecorationId : null,
      isPremium: parsed.isPremium === true,
      totalXP: typeof parsed.totalXP === "number" && Number.isFinite(parsed.totalXP) ? parsed.totalXP : null,
      role: typeof parsed.role === "string" ? (parsed.role as UserRole) : null,
      updatedAt: typeof parsed.updatedAt === "number" && Number.isFinite(parsed.updatedAt) ? parsed.updatedAt : 0,
    };
  } catch {
    return null;
  }
}

export function profileDataToCache(profile: ProfileData): CachedProfile {
  return {
    id: profile.id,
    displayName: profile.displayName,
    username: profile.username ?? null,
    photoUrl: profile.photoUrl || null,
    equippedDecorationId: profile.equippedDecorationId ?? null,
    isPremium: profile.isPremium === true,
    totalXP: typeof profile.xp?.totalXP === "number" && Number.isFinite(profile.xp.totalXP)
      ? profile.xp.totalXP
      : null,
    role: profile.role ?? null,
    updatedAt: Date.now(),
  };
}

export function writeProfileCache(uid: string, snapshot: CachedProfile): void {
  if (typeof window === "undefined" || !uid) return;
  try {
    window.localStorage.setItem(
      cacheKey(uid),
      JSON.stringify({ ...snapshot, id: uid, updatedAt: Date.now() }),
    );
  } catch {
    // Storage may be unavailable (private mode) or full (large data URL).
  }
}

export function clearProfileCache(uid: string): void {
  if (typeof window === "undefined" || !uid) return;
  try {
    window.localStorage.removeItem(cacheKey(uid));
  } catch {
    // ignore
  }
}

export function clearAllProfileCaches(): void {
  if (typeof window === "undefined") return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key?.startsWith(PROFILE_CACHE_PREFIX)) keys.push(key);
    }
    for (const key of keys) window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
}
