"use client";


import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useAuth } from "@/lib/auth-context";
import { api } from "@/lib/api-client";
import {
  getActiveSeason,
  getDevNow,
  getNextSeasonStart,
  getSeasonEndDate,
  getSeasonOverride,
  nextSeasonBoundaryMs,
  SEASONS,
  resolveTheme,
  type SeasonDef,
  type SeasonId,
  type SavedThemeId,
} from "@/config/seasons";
import { SeasonalDecorations } from "./seasonal-decorations";
import { ParallaxLayer } from "@/components/prime/primitives";

export interface SeasonContextValue {
  /** Season whose window is active right now (dev override applied). */
  season: SeasonDef | null;
  /** Season active by the calendar right now — ignores the user's theme
   *  choice (Prime/manual). Store purchasability must use this, never `season`. */
  calendarSeason: SeasonDef | null;
  /** Season that should drive the store "Edição Limitada" section. */
  storeSeason: SeasonDef | null;
  /** True while a season window is active. */
  isActive: boolean;
  /** Instant the active season ends (23:59:59.999 SP). */
  endsAt: Date | null;
  /** Next start instant of `season` (for "Volta em …"). */
  nextStart: Date | null;
  /** User setting: seasonal themes on/off (default true). */
  themesEnabled: boolean;
  /** True while the Premium-only Prime theme is selected. */
  primeActive: boolean;
}

const SeasonContext = createContext<SeasonContextValue>({
  season: null,
  calendarSeason: null,
  storeSeason: null,
  isActive: false,
  endsAt: null,
  nextStart: null,
  themesEnabled: true,
  primeActive: false,
});

const TICK_MS = 30_000;

export function SeasonProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const [now, setNow] = useState(() => new Date());
  const [themesEnabled, setThemesEnabled] = useState(true);
  const [seasonPref, setSeasonPref] = useState<SavedThemeId | null>(null);
  const [isPremium, setIsPremium] = useState(false);
  const [primeEffectsEnabled, setPrimeEffectsEnabled] = useState(true);

  // Re-resolve the season so the theme/items flip exactly at a season
  // boundary (no reload), on tab focus, and periodically as a safety net.
  // `?now=ISO` (dev only) simulates a different "now" for QA.
  useEffect(() => {
    const refresh = () => setNow(getDevNow() ?? new Date());
    let boundaryTimer = 0;
    const alignToBoundary = () => {
      window.clearTimeout(boundaryTimer);
      const wait = Math.max(1_000, Math.min(nextSeasonBoundaryMs(new Date()), TICK_MS));
      boundaryTimer = window.setTimeout(() => {
        refresh();
        alignToBoundary();
      }, wait);
    };
    alignToBoundary();
    const interval = window.setInterval(refresh, TICK_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(boundaryTimer);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // User preference: "Temas sazonais" (default ON). Fetched once per user and
  // re-fetched when the settings page saves.
  useEffect(() => {
    if (status === "loading") return;
    let active = true;
    if (status !== "authenticated") {
      // Logged-out visitors get the default (themes on). Async setState keeps
      // the effect free of synchronous cascading renders.
      void Promise.resolve().then(() => {
        if (active) {
          setThemesEnabled(true);
          setSeasonPref(null);
          setIsPremium(false);
          setPrimeEffectsEnabled(true);
        }
      });
      return () => { active = false; };
    }
    const load = () => {
      api
        .getSettings()
        .then((s) => {
          if (!active) return;
          setThemesEnabled(s.seasonalThemesEnabled !== false);
          const pref = s.seasonalTheme;
          setSeasonPref(pref === "auto" || pref === "prime" || SEASONS.some((x) => x.id === pref) ? pref as SavedThemeId : null);
          setPrimeEffectsEnabled(s.primeEffectsEnabled !== false);
        })
        .catch(() => {
          if (active) {
            setSeasonPref(null);
            setPrimeEffectsEnabled(true);
          }
        });
    };
    load();
    window.addEventListener("energyos:settings-changed", load);
    return () => {
      active = false;
      window.removeEventListener("energyos:settings-changed", load);
    };
  }, [status]);

  useEffect(() => {
    if (status === "loading") return;
    let active = true;
    if (status !== "authenticated") {
      void Promise.resolve().then(() => active && setIsPremium(false));
      return () => { active = false; };
    }
    const loadPremium = () => {
      api.getPremiumStatus()
        .then((status) => active && setIsPremium(status.entitlements.isPremium))
        .catch(() => active && setIsPremium(false));
    };
    loadPremium();
    window.addEventListener("energyos:premium-changed", loadPremium);
    return () => {
      active = false;
      window.removeEventListener("energyos:premium-changed", loadPremium);
    };
  }, [status]);

  const value = useMemo<SeasonContextValue>(() => {
    const devOverride = getSeasonOverride({
      NODE_ENV: process.env.NODE_ENV,
      SEASON_OVERRIDE: process.env.SEASON_OVERRIDE,
      NEXT_PUBLIC_FORCE_SEASON: process.env.NEXT_PUBLIC_FORCE_SEASON,
    });
    const resolved = devOverride ?? resolveTheme({ isPremium, savedTheme: seasonPref, date: now });
    const season = resolved && resolved !== "prime"
      ? SEASONS.find((item) => item.id === resolved) ?? null
      : null;
    const calendarSeason = getActiveSeason(now, devOverride);
    // For the store section: active season wins; otherwise fall back to the
    // next upcoming season so "Volta em …" can be shown for owned items.
    const storeSeason = season ?? calendarSeason ?? SEASONS.find((s) => getNextSeasonStart(s, now).getTime() > now.getTime()) ?? null;
    const primeActive = resolved === "prime";
    return {
      season,
      calendarSeason,
      storeSeason,
      isActive: !!season,
      endsAt: season ? getSeasonEndDate(season, now) : null,
      nextStart: storeSeason ? getNextSeasonStart(storeSeason, now) : null,
      themesEnabled,
      primeActive,
    };
  }, [now, themesEnabled, seasonPref, isPremium]);

  const themeKey = value.primeActive
    ? "prime"
    : value.isActive && value.themesEnabled
      ? value.season!.theme
      : null;

  const hasAppliedRef = useRef(false);

  // Drive the global data-season attribute for CSS theming.
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute(
      "data-prime-effects",
      themeKey === "prime" && isPremium && primeEffectsEnabled ? "on" : "off",
    );

    // Nothing to change: don't start a transition at all.
    if (root.getAttribute("data-season") === (themeKey ?? null)) {
      hasAppliedRef.current = true;
      return;
    }

    const apply = () => {
      if (themeKey) {
        root.setAttribute("data-season", themeKey);
      } else {
        root.removeAttribute("data-season");
      }
    };

    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    // First application (page load) or no support: apply instantly, no animation.
    if (
      !hasAppliedRef.current ||
      reduceMotion ||
      typeof document.startViewTransition !== "function"
    ) {
      apply();
      hasAppliedRef.current = true;
      return;
    }

    const transition = document.startViewTransition(apply);

    // A newer transition may skip this one; that's expected, so swallow it.
    transition.ready.catch(() => {});
    transition.updateCallbackDone.catch(() => {});
    transition.finished.catch(() => {});
  }, [themeKey, isPremium, primeEffectsEnabled]);

  useEffect(() => {
    const root = document.documentElement;
    const updateDeviceMode = () => {
      const light = window.matchMedia("(max-width: 768px), (pointer: coarse)").matches ||
        (navigator.hardwareConcurrency || 8) <= 4;
      root.toggleAttribute("data-prime-lite", light);
    };
    const onVisibility = () => root.toggleAttribute("data-prime-paused", document.hidden);
    updateDeviceMode();
    onVisibility();
    window.addEventListener("resize", updateDeviceMode, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("resize", updateDeviceMode);
      document.removeEventListener("visibilitychange", onVisibility);
      root.removeAttribute("data-prime-lite");
      root.removeAttribute("data-prime-paused");
    };
  }, []);

  // Prime cards are intentionally flat: no pointer-follow tilt or scroll
  // parallax is applied to them (or to the scene behind them).
  // The LED border/glow is pure CSS in globals.css (`[data-season="prime"]`
  // card rules), so it never intercepts pointer events or shifts layout.
  return (
    <SeasonContext.Provider value={value}>
      {/* Content sits above the particle layer so snow/confetti never render
          on top of text or cards. The layer itself is pointer-events:none. */}
      <div className="relative z-[2]">{children}</div>
      <SeasonalDecorations />
      {themeKey === "prime" && (
        <div className="prime-scene" aria-hidden="true">
          <ParallaxLayer speed="slow" className="prime-scene-orb prime-scene-orb-blue" />
          <ParallaxLayer speed="medium" className="prime-scene-orb prime-scene-orb-purple" />
          <ParallaxLayer speed="fast" className="prime-scene-grid" />
        </div>
      )}
    </SeasonContext.Provider>
  );
}

export function useSeason(): SeasonContextValue {
  return useContext(SeasonContext);
}

/** True when `seasonId` matches the season currently driving the UI. */
export function useIsSeasonActive(seasonId: SeasonId): boolean {
  const { season, isActive } = useSeason();
  return isActive && season?.id === seasonId;
}
