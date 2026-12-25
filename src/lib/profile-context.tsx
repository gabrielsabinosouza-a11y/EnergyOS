"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { ProfileData, UserRole } from "@/types";
import { api } from "@/lib/api-client";
import { useAuth } from "@/lib/auth-context";
import { AVATAR_UPDATED_EVENT, XP_BALANCE_EVENT } from "@/lib/profile-events";
import { levelFromXP } from "@/lib/xp-levels";
import {
  clearProfileCache,
  profileDataToCache,
  readProfileCache,
  writeProfileCache,
  type CachedProfile,
} from "@/lib/profile-cache";

type DbStatus = "idle" | "loading" | "ready" | "error";

interface ProfileState {
  uid: string | null;
  profile: ProfileData | null;
  cache: CachedProfile | null;
  dbStatus: DbStatus;
}

const EMPTY_STATE: ProfileState = {
  uid: null,
  profile: null,
  cache: null,
  dbStatus: "idle",
};

export interface ProfileContextValue {
  /** Database profile for the signed-in user (null until the DB answers). */
  profile: ProfileData | null;
  /** Last known cached snapshot for instant initial render. */
  cachedProfile: CachedProfile | null;
  profileId: string | null;
  displayName: string | null;
  username: string | undefined;
  /** Resolved photo: DB photo first; Firebase only after the DB answered with none. */
  photoUrl: string | undefined;
  equippedDecorationId: string | undefined;
  isPremium: boolean;
  role: UserRole | undefined;
  totalXP: number | null;
  level: number | null;
  /** True while there is no cache/DB profile yet (render skeletons, never placeholders). */
  loading: boolean;
  /** True once a cache or DB answer is available (or the request failed). */
  ready: boolean;
  dbStatus: DbStatus;
  refresh: () => Promise<ProfileData | null>;
  updatePhotoUrl: (photoUrl: string) => void;
  updateDisplayName: (displayName: string) => void;
  updateEquippedDecorationId: (decorationId: string | null | undefined) => void;
  updateTotalXP: (totalXP: number) => void;
  updateProfileData: (updater: (current: ProfileData | null) => ProfileData | null) => void;
}

const ProfileContext = createContext<ProfileContextValue>({
  profile: null,
  cachedProfile: null,
  profileId: null,
  displayName: null,
  username: undefined,
  photoUrl: undefined,
  equippedDecorationId: undefined,
  isPremium: false,
  role: undefined,
  totalXP: null,
  level: null,
  loading: false,
  ready: false,
  dbStatus: "idle",
  refresh: async () => null,
  updatePhotoUrl: () => {},
  updateDisplayName: () => {},
  updateEquippedDecorationId: () => {},
  updateTotalXP: () => {},
  updateProfileData: () => {},
});

export function ProfileProvider({ children }: { children: ReactNode }) {
  const { user, status } = useAuth();
  const activeUid = status === "authenticated" && user ? user.uid : null;
  const activeUidRef = useRef<string | null>(activeUid);
  activeUidRef.current = activeUid;
  const firebasePhotoUrl = user?.photoURL ?? null;
  const firebaseDisplayName = user?.displayName ?? null;
  const previousUidRef = useRef<string | null>(null);
  const requestSeqRef = useRef(0);

  const [state, setState] = useState<ProfileState>(EMPTY_STATE);

  useEffect(() => {
    if (!activeUid) {
      const previousUid = previousUidRef.current;
      if (previousUid) clearProfileCache(previousUid);
      previousUidRef.current = null;
      requestSeqRef.current += 1;
      setState((prev) => (prev === EMPTY_STATE ? prev : EMPTY_STATE));
      return;
    }

    const previousUid = previousUidRef.current;
    if (previousUid && previousUid !== activeUid) clearProfileCache(previousUid);
    previousUidRef.current = activeUid;
    const seq = ++requestSeqRef.current;
    const cached = readProfileCache(activeUid);
    setState({ uid: activeUid, profile: null, cache: cached, dbStatus: "loading" });

    let cancelled = false;
    api.getProfileData()
      .then(({ profile }) => {
        if (cancelled || requestSeqRef.current !== seq) return;
        const nextCache = profileDataToCache(profile);
        writeProfileCache(activeUid, nextCache);
        setState({ uid: activeUid, profile, cache: nextCache, dbStatus: "ready" });
      })
      .catch((error) => {
        if (cancelled || requestSeqRef.current !== seq) return;
        console.error("[profile] falha ao carregar perfil:", error);
        setState((prev) => (prev.uid === activeUid ? { ...prev, dbStatus: "error" } : prev));
      });

    return () => {
      cancelled = true;
    };
  }, [activeUid]);

  const applyPhotoUrl = useCallback((photoUrl: string, dispatchEvent: boolean) => {
    const uid = activeUidRef.current;
    if (!uid) return;
    setState((prev) => {
      if (prev.uid !== uid) return prev;
      const profile = prev.profile ? { ...prev.profile, photoUrl } : prev.profile;
      const cache = prev.cache
        ? { ...prev.cache, photoUrl, updatedAt: Date.now() }
        : profile
          ? profileDataToCache(profile)
          : null;
      if (cache) writeProfileCache(uid, cache);
      return { ...prev, profile, cache };
    });
    if (dispatchEvent && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(AVATAR_UPDATED_EVENT, { detail: { photoUrl } }));
    }
  }, []);

  const updatePhotoUrl = useCallback((photoUrl: string) => {
    applyPhotoUrl(photoUrl, true);
  }, [applyPhotoUrl]);

  const updateDisplayName = useCallback((displayName: string) => {
    const uid = activeUidRef.current;
    if (!uid) return;
    setState((prev) => {
      if (prev.uid !== uid) return prev;
      const profile = prev.profile ? { ...prev.profile, displayName } : prev.profile;
      const cache = prev.cache
        ? { ...prev.cache, displayName, updatedAt: Date.now() }
        : profile
          ? profileDataToCache(profile)
          : null;
      if (cache) writeProfileCache(uid, cache);
      return { ...prev, profile, cache };
    });
  }, []);

  const updateEquippedDecorationId = useCallback((decorationId: string | null | undefined) => {
    const uid = activeUidRef.current;
    if (!uid) return;
    const nextId = decorationId ?? null;
    setState((prev) => {
      if (prev.uid !== uid) return prev;
      const profile = prev.profile
        ? { ...prev.profile, equippedDecorationId: nextId ?? undefined }
        : prev.profile;
      const cache = prev.cache
        ? { ...prev.cache, equippedDecorationId: nextId, updatedAt: Date.now() }
        : profile
          ? profileDataToCache(profile)
          : null;
      if (cache) writeProfileCache(uid, cache);
      return { ...prev, profile, cache };
    });
  }, []);

  const updateTotalXP = useCallback((totalXP: number) => {
    if (!Number.isFinite(totalXP)) return;
    const uid = activeUidRef.current;
    if (!uid) return;
    setState((prev) => {
      if (prev.uid !== uid) return prev;
      const profile = prev.profile
        ? {
            ...prev.profile,
            xp: prev.profile.xp
              ? { ...prev.profile.xp, totalXP }
              : { profileId: prev.profile.id, totalXP, level: levelFromXP(totalXP).level },
          }
        : prev.profile;
      const cache = prev.cache
        ? { ...prev.cache, totalXP, updatedAt: Date.now() }
        : profile
          ? profileDataToCache(profile)
          : null;
      if (cache) writeProfileCache(uid, cache);
      return { ...prev, profile, cache };
    });
  }, []);

  const updateProfileData = useCallback((updater: (current: ProfileData | null) => ProfileData | null) => {
    const uid = activeUidRef.current;
    if (!uid) return;
    setState((prev) => {
      if (prev.uid !== uid) return prev;
      const profile = updater(prev.profile);
      const cache = profile ? profileDataToCache(profile) : prev.cache;
      if (cache) writeProfileCache(uid, cache);
      return { ...prev, profile, cache };
    });
  }, []);

  const refresh = useCallback(async (): Promise<ProfileData | null> => {
    const uid = activeUidRef.current;
    if (!uid) return null;
    const seq = ++requestSeqRef.current;
    setState((prev) => (
      prev.uid === uid
        ? { ...prev, dbStatus: prev.profile ? prev.dbStatus : "loading" }
        : prev
    ));
    try {
      const { profile } = await api.getProfileData();
      if (activeUidRef.current !== uid || requestSeqRef.current !== seq) return null;
      const cache = profileDataToCache(profile);
      writeProfileCache(uid, cache);
      setState({ uid, profile, cache, dbStatus: "ready" });
      return profile;
    } catch (error) {
      if (activeUidRef.current === uid && requestSeqRef.current === seq) {
        console.error("[profile] falha ao atualizar perfil:", error);
        setState((prev) => (
          prev.uid === uid
            ? { ...prev, dbStatus: prev.profile ? "ready" : "error" }
            : prev
        ));
      }
      return null;
    }
  }, []);

  useEffect(() => {
    const onAvatarUpdated = (event: Event) => {
      const photoUrl = (event as CustomEvent<{ photoUrl?: string }>).detail?.photoUrl;
      if (typeof photoUrl === "string" && photoUrl.length > 0) applyPhotoUrl(photoUrl, false);
    };
    const onXpBalance = (event: Event) => {
      const xp = (event as CustomEvent<{ xp?: number }>).detail?.xp;
      if (typeof xp === "number") updateTotalXP(xp);
    };
    window.addEventListener(AVATAR_UPDATED_EVENT, onAvatarUpdated);
    window.addEventListener(XP_BALANCE_EVENT, onXpBalance);
    return () => {
      window.removeEventListener(AVATAR_UPDATED_EVENT, onAvatarUpdated);
      window.removeEventListener(XP_BALANCE_EVENT, onXpBalance);
    };
  }, [applyPhotoUrl, updateTotalXP]);

  const value = useMemo<ProfileContextValue>(() => {
    const matched = state.uid === activeUid;
    const profile = matched ? state.profile : null;
    const cached = matched ? state.cache : null;
    const dbStatus: DbStatus = activeUid ? (matched ? state.dbStatus : "loading") : "idle";
    const hasData = Boolean(profile || cached);
    const ready = Boolean(activeUid) && (hasData || dbStatus === "error");
    const loading = Boolean(activeUid) && !ready;

    const displayName =
      (profile?.displayName?.trim() || null) ??
      (cached?.displayName?.trim() || null) ??
      (ready ? firebaseDisplayName : null);

    let photoUrl: string | undefined;
    if (profile) {
      photoUrl = profile.photoUrl || firebasePhotoUrl || undefined;
    } else if (cached) {
      photoUrl = cached.photoUrl || undefined;
    }

    const equippedDecorationId = profile
      ? profile.equippedDecorationId
      : cached?.equippedDecorationId ?? undefined;
    const isPremium = profile ? profile.isPremium === true : cached?.isPremium === true;
    const role = profile?.role ?? cached?.role ?? undefined;
    const username = profile?.username ?? cached?.username ?? undefined;
    const totalXP = typeof profile?.xp?.totalXP === "number"
      ? profile.xp.totalXP
      : cached?.totalXP ?? null;
    const level = totalXP !== null ? levelFromXP(totalXP).level : null;

    return {
      profile,
      cachedProfile: cached,
      profileId: profile?.id ?? cached?.id ?? null,
      displayName,
      username,
      photoUrl,
      equippedDecorationId,
      isPremium,
      role,
      totalXP,
      level,
      loading,
      ready,
      dbStatus,
      refresh,
      updatePhotoUrl,
      updateDisplayName,
      updateEquippedDecorationId,
      updateTotalXP,
      updateProfileData,
    };
  }, [
    activeUid,
    state,
    firebasePhotoUrl,
    firebaseDisplayName,
    refresh,
    updatePhotoUrl,
    updateDisplayName,
    updateEquippedDecorationId,
    updateTotalXP,
    updateProfileData,
  ]);

  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

export function useProfile(): ProfileContextValue {
  return useContext(ProfileContext);
}
