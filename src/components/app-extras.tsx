"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { api } from "@/lib/api-client";
import type { AchievementProgress, UserSettings } from "@/types";
import { registerServiceWorker } from "@/lib/sw-register";
import { startReminders, stopReminders, type PremiumLocalSlot, type ReminderConfig } from "@/lib/reminders";
import { installReminderEngagementListener } from "@/lib/push-client";
import { OnboardingTour } from "./onboarding-tour";
import { EnvBadge } from "./env-badge";
import { AchievementUnlockModal } from "./achievement-unlock-modal";
import { RewardToast, type RewardToastData } from "./reward-toast";
import { NEW_TIER_META } from "@/lib/league-new-meta";

function toReminderConfig(s: UserSettings): ReminderConfig {
  return {
    notificationsEnabled: s.notificationsEnabled,
    soundNotificationsEnabled: s.soundNotificationsEnabled,
    checkinEnabled: s.reminderCheckinEnabled,
    focusEnabled: s.reminderFocusEnabled,
    sleepEnabled: s.reminderSleepEnabled,
    focusTime: s.focusTime,
    sleepTime: s.sleepTime,
    timezone: s.timezone ?? "America/Sao_Paulo",
  };
}

/**
 * Watches for achievements that were just unlocked on the server and surfaces
 * them one at a time in a celebratory modal, marking each as seen on close.
 */
function useAchievementUnlocks(active: boolean) {
  const [current, setCurrent] = useState<AchievementProgress | null>(null);
  const currentRef = useRef<AchievementProgress | null>(null);
  const queueRef = useRef<AchievementProgress[]>([]);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;

    const consume = (achievements: AchievementProgress[]) => {
      if (cancelled) return;
      const fresh = achievements.filter((a) => a.justUnlocked);
      const shownIds = new Set(queueRef.current.map((q) => q.id));
      if (currentRef.current) shownIds.add(currentRef.current.id);
      const additions = fresh.filter((a) => !shownIds.has(a.id));
      if (additions.length === 0) return;
      if (!currentRef.current) {
        currentRef.current = additions[0];
        queueRef.current = additions.slice(1);
        setCurrent(additions[0]);
      } else {
        queueRef.current = [...queueRef.current, ...additions];
      }
    };

    const refresh = () => {
      api
        .getAchievements()
        .then(({ achievements }) => consume(achievements))
        .catch(() => {});
    };

    refresh();

    const onVisible = () => {
      if (document.hidden) return;
      refresh();
    };
    // Re-pull right after any focus session / room completion lands so a freshly
    // earned achievement (or a level-up) pops immediately, without waiting for a
    // tab switch. Dispatched by the dashboard timer and the focus-room flow.
    const onAchievementsChanged = () => refresh();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    window.addEventListener("energyos:achievements-changed", onAchievementsChanged);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("energyos:achievements-changed", onAchievementsChanged);
    };
  }, [active]);

  const dismiss = useCallback(() => {
    const dismissed = currentRef.current;
    currentRef.current = queueRef.current[0] ?? null;
    queueRef.current = queueRef.current.slice(1);
    setCurrent(currentRef.current);
    if (dismissed) {
      void api.markAchievementSeen(dismissed.id).catch(() => {});
    }
  }, []);

  return { current, dismiss };
}

/**
 * True only while the actual reminders settings section (#reminders) is
 * mounted and visible in the viewport. The Store page (and every other page)
 * must not trigger Premium reminders requests in the background.
 */
function useRemindersUiVisible(): boolean {
  const pathname = usePathname();
  const [visiblePath, setVisiblePath] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;

    let intersection: IntersectionObserver | null = null;
    let mutation: MutationObserver | null = null;
    let fallbackTimer: number | null = null;
    let observed: Element | null = null;

    const markVisible = () => setVisiblePath(pathname);
    const stopObserving = () => {
      intersection?.disconnect();
      intersection = null;
      observed = null;
    };

    const attach = () => {
      const target = document.getElementById("reminders");
      if (!target || target === observed) return;
      stopObserving();
      observed = target;
      if (typeof IntersectionObserver === "undefined") {
        fallbackTimer = window.setTimeout(markVisible, 0);
        return;
      }
      intersection = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            markVisible();
            intersection?.disconnect();
            intersection = null;
          }
        },
        { threshold: 0.15 },
      );
      intersection.observe(target);
    };

    attach();
    mutation = new MutationObserver(attach);
    mutation.observe(document.body, { childList: true, subtree: true });

    return () => {
      mutation?.disconnect();
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
      stopObserving();
    };
  }, [pathname]);

  return visiblePath === pathname;
}

/**
 * App-wide PWA plumbing: registers the service worker, captures the browser's
 * install prompt, and runs the daily reminder scheduler off the user's saved
 * settings. Re-applies whenever the settings change (custom event fired by the
 * settings page) or when the tab regains visibility (catch scheduling that
 * slipped past while the device slept / tab was hidden).
 */
export function AppExtras() {
  const { user, loading } = useAuth();
  const remindersUiVisible = useRemindersUiVisible();
  const userId = user?.uid ?? null;
  const premiumSlotsPromiseRef = useRef<Promise<PremiumLocalSlot[] | undefined> | null>(null);
  const { current, dismiss } = useAchievementUnlocks(!!user && !loading);
  const [leagueToast, setLeagueToast] = useState<RewardToastData | null>(null);
  const [leagueResultsToAcknowledge, setLeagueResultsToAcknowledge] = useState<number[]>([]);

  useEffect(() => {
    if (loading || !user) return;
    let active = true;
    api.getLeagueWeeklyResults()
      .then(({ results }) => {
        if (!active || results.length === 0) return;
        const latest = [...results].sort((a, b) =>
          b.weekStart.localeCompare(a.weekStart) || a.rank - b.rank,
        )[0];
        const tierName = NEW_TIER_META[latest.resultingTier].label;
        const resultMessage = latest.result === "promoted"
          ? `Você subiu para ${tierName}.`
          : latest.result === "demoted"
            ? `Você voltou para ${tierName}.`
            : `Você permaneceu em ${tierName}.`;
        setLeagueToast({
          amount: results.reduce((sum, result) => sum + result.coinsAwarded, 0),
          message: results.length > 1
            ? `Resultado da Liga (${results.length} semanas): ${resultMessage}`
            : resultMessage,
        });
        setLeagueResultsToAcknowledge(results.map((result) => result.id));
        window.dispatchEvent(new Event("energyos:achievements-changed"));
      })
      .catch((error) => {
        console.error("[league] Falha ao carregar o resultado semanal:", error);
      });
    return () => { active = false; };
  }, [loading, user]);

  useEffect(() => {
    registerServiceWorker();
    installReminderEngagementListener();
  }, []);

  useEffect(() => {
    if (loading || !userId) return;
    let mounted = true;

    const loadPremiumSlotsOnce = (): Promise<PremiumLocalSlot[] | undefined> => {
      if (!premiumSlotsPromiseRef.current) {
        premiumSlotsPromiseRef.current = (async () => {
          try {
            const premium = await api.getPremiumReminders();
            if (!premium.enabled || !premium.isPremium || premium.pushActive || premium.vacationMode) {
              return undefined;
            }
            // Local fallback: no active push subscription, so the client fires
            // the premium slots itself with the server-generated copy.
            const schedule = await api.getPremiumReminderSchedule();
            return schedule.slots.map((slot) => ({
              reminderType: slot.reminderType,
              slotIndex: slot.slotIndex,
              time: slot.time,
              title: slot.title,
              body: slot.body,
              url: slot.url,
              deliveryKey: slot.deliveryKey,
            }));
          } catch {
            return undefined;
          }
        })();
      }
      return premiumSlotsPromiseRef.current;
    };

    async function apply() {
      try {
        const s = await api.getSettings();
        const vacation = await api.getVacationStatus();
        if (!mounted) return;
        let premiumSlots: PremiumLocalSlot[] | undefined;
        if (remindersUiVisible && !vacation.active) {
          premiumSlots = await loadPremiumSlotsOnce();
        }
        if (mounted) {
          startReminders({
            ...toReminderConfig(s),
            vacationMode: vacation.state === "active",
            premiumSlots,
          });
        }
      } catch (error) {
        stopReminders();
        console.error("[reminders] Could not verify vacation status; reminders remain paused.", error);
      }
    }

    void apply();
    const onVisible = () => { if (!document.hidden) void apply(); };
    const onChanged = () => {
      premiumSlotsPromiseRef.current = null;
      void apply();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("energyos:settings-changed", onChanged);
    return () => {
      mounted = false;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("energyos:settings-changed", onChanged);
      stopReminders();
    };
  }, [userId, loading, remindersUiVisible]);

  const dismissLeagueToast = useCallback(() => {
    setLeagueToast(null);
    if (leagueResultsToAcknowledge.length === 0) return;
    const ids = leagueResultsToAcknowledge;
    setLeagueResultsToAcknowledge([]);
    void api.acknowledgeLeagueWeeklyResults(ids).catch((error) => {
      console.error("[league] Falha ao confirmar a notificação semanal:", error);
    });
  }, [leagueResultsToAcknowledge]);

  return (
    <>
      <OnboardingTour />
      <EnvBadge />
      <AchievementUnlockModal achievement={current} onClose={dismiss} />
      <RewardToast toast={leagueToast} onDone={dismissLeagueToast} />
    </>
  );
}