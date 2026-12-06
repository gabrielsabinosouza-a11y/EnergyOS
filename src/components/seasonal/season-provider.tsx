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
  storeSeason: null,
  isActive: false,
  endsAt: null,
  nextStart: null,
  themesEnabled: true,
  primeActive: false,
});

const TICK_MS = 30_000;

export function SeasonProvider({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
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
    if (loading) return;
    let active = true;
    if (!user) {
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
  }, [user, loading]);

  useEffect(() => {
    if (loading) return;
    let active = true;
    if (!user) {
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
  }, [user, loading]);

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
    const calendarSeason = getActiveSeason(now);
    // For the store section: active season wins; otherwise fall back to the
    // next upcoming season so "Volta em …" can be shown for owned items.
    const storeSeason = season ?? calendarSeason ?? SEASONS.find((s) => getNextSeasonStart(s, now).getTime() > now.getTime()) ?? null;
    const primeActive = resolved === "prime";
    return {
      season,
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

  useEffect(() => {
    if (themeKey !== "prime" || !isPremium || !primeEffectsEnabled) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce), (pointer: coarse), (max-width: 768px)").matches) return;
    if ((navigator.hardwareConcurrency || 8) <= 4) return;
    if (CSS.supports("animation-timeline: scroll(root block)")) return;

    let frame = 0;
    const update = () => {
      frame = 0;
      const offset = window.scrollY;
      document.querySelectorAll<HTMLElement>(".prime-parallax-layer").forEach((layer) => {
        const speed = layer.dataset.parallaxSpeed === "slow" ? 0.018
          : layer.dataset.parallaxSpeed === "medium" ? -0.035
            : 0.01;
        layer.style.transform = `translate3d(0, ${offset * speed}px, 0)`;
      });
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [themeKey, isPremium, primeEffectsEnabled]);

  useEffect(() => {
    if (themeKey !== "prime" || !isPremium || !primeEffectsEnabled) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce), (pointer: coarse), (max-width: 768px)").matches) return;
    if ((navigator.hardwareConcurrency || 8) <= 4) return;

    const selector = ".panel, .question-panel, .metric-card, .insight-panel, .glass-card, .settings-card";
    let activeCard: HTMLElement | null = null;
    let frame = 0;
    let pointer: PointerEvent | null = null;
    const clear = () => {
      if (!activeCard) return;
      activeCard.style.removeProperty("transform");
      activeCard.style.removeProperty("transition");
      activeCard.style.removeProperty("--prime-specular-x");
      activeCard.style.removeProperty("--prime-specular-y");
      activeCard = null;
    };
    const update = () => {
      frame = 0;
      const target = pointer?.target;
      const nearestCard = target instanceof Element ? target.closest<HTMLElement>(selector) : null;
      const card = nearestCard?.closest(".prime-tilt-card") ? null : nearestCard;
      if (card !== activeCard) {
        clear();
        activeCard = card;
      }
      if (!activeCard || !pointer) return;
      const bounds = activeCard.getBoundingClientRect();
      const x = (pointer.clientX - bounds.left) / bounds.width;
      const y = (pointer.clientY - bounds.top) / bounds.height;
      const rotateY = (x - 0.5) * 12;
      const rotateX = (0.5 - y) * 12;
      activeCard.style.setProperty("--prime-specular-x", `${x * 100}%`);
      activeCard.style.setProperty("--prime-specular-y", `${y * 100}%`);
      activeCard.style.transition = "transform 90ms linear";
      activeCard.style.transform = `perspective(1000px) rotateX(${rotateX}deg) rotateY(${rotateY}deg)`;
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      pointer = event;
      if (!frame) frame = requestAnimationFrame(update);
    };
    const onLeave = (event: PointerEvent) => {
      if (event.relatedTarget === null) {
        pointer = null;
        clear();
      }
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerout", onLeave);
    return () => {
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerout", onLeave);
      if (frame) cancelAnimationFrame(frame);
      clear();
    };
  }, [themeKey, isPremium, primeEffectsEnabled]);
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
