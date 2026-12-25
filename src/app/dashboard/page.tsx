"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { Check, Loader2, Sparkles } from "lucide-react";
import Image from "next/image";
import { AppShell } from "@/components/app-shell";
import { useAuthRedirect } from "@/lib/auth-context";
import type { Goal, KanbanTask, KanbanLabel, Category, WeeklyPlanItem, FocusSession, UserXP, KanbanStatus, StreakDayStatus } from "@/types";
import type { GoalLogAction } from "@/lib/db/goal-logs";
import type { DashboardSnapshotResponse } from "@/lib/db/dashboard";
import { api } from "@/lib/api-client";
import { todayIso, weekStartIso } from "@/lib/db/dates";
import { DailyQuestsProvider, useDailyQuests } from "@/lib/quest-store";
import { GoalsCard } from "@/components/dashboard/goals-card";
import type { GoalDraft } from "@/components/dashboard/goals-modals";
import { KanbanBoard } from "@/components/dashboard/kanban-board";
import { FocusTimer } from "@/components/dashboard/focus-timer";

import { XpBoostIndicator } from "@/components/xp-boost/xp-boost-indicator";
import { DailyQuestsWidget } from "@/components/dashboard/daily-quests";
import { RecurringDailyTasks } from "@/components/dashboard/recurring-daily-tasks";
import { RewardClaimModal } from "@/components/reward-claim-modal";
import { StreakCalendarModal } from "@/components/dashboard/streak-calendar-modal";
import { useSeason } from "@/components/seasonal/season-provider";
import { HeaderPills } from "@/components/header-pills";
import { useRewardNotifications } from "@/lib/reward-notification-context";
import { useLanguage } from "@/lib/language-context";

import type { Variants } from "framer-motion";

type GoalProgressJob = {
  action: GoalLogAction;
  amount?: number;
  sequence: number;
  previousGoal: Goal;
  resolve: () => void;
  reject: (error: unknown) => void;
};

type DashboardToast = {
  message: string;
  type: "error" | "success";
  action?: { label: string; onClick: () => void };
};

const fadeUp: Variants = { hidden: { opacity: 0, y: 12 }, visible: { opacity: 1, y: 0, transition: { duration: 0.35, ease: "easeOut" } } };

/** Forces a promise to settle so the check-in button can never hang forever
 *  on a stalled request (server timeout, dropped connection, lost auth token,
 *  etc.). Always resolves the outer promise once the timeout elapses. */
function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); },
    );
  });
}

function todayLabel() {
  return new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
}

function greeting(name: string, season?: { id: string } | null, t?: (key: string, fallback?: string) => string) {
  const translate = t ?? ((key: string, fallback?: string) => fallback ?? key);
  const first = name.split(" ")[0];
  const h = new Date().getHours();
  const part = h >= 5 && h < 12 ? translate("dashboard.greetingMorning", "Bom dia") : h >= 12 && h < 18 ? translate("dashboard.greetingAfternoon", "Boa tarde") : translate("dashboard.greetingEvening", "Boa noite");
  if (season) {
    const year = new Date().getFullYear();
    if (season.id === "halloween") return `Boo! ${part}, ${first}`;
    if (season.id === "christmas") return `${translate("dashboard.greetingChristmas", "Feliz Natal")}, ${first}!`;
    if (season.id === "newyear") return `${translate("dashboard.greetingNewYear", "Feliz Ano Novo")} ${year}, ${first}!`;
    if (season.id === "easter") return `${translate("dashboard.greetingEaster", "Feliz Páscoa")}, ${first}!`;
  }
  return `${part}, ${first}`;
}

function Toast({
  message,
  type,
  action,
  onDismiss,
}: {
  message: string;
  type: "error" | "success";
  action?: { label: string; onClick: () => void };
  onDismiss: () => void;
}) {
  useEffect(() => {
    const t = setTimeout(onDismiss, 5000);
    return () => clearTimeout(t);
  }, [onDismiss]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 20 }}
      className={`toast ${type}`}
    >
      <span>{message}</span>
      {type === "error" && (
        <button className="toast-action" onClick={onDismiss}>
          OK
        </button>
      )}
      {action && (
        <button
          className="toast-action"
          onClick={() => {
            action.onClick();
            onDismiss();
          }}
        >
          {action.label}
        </button>
      )}
    </motion.div>
  );
}

function SectionLoadError({ message, retryLabel, onRetry }: { message: string; retryLabel: string; onRetry: () => void }) {
  return (
    <div className="dashboard-load-error" role="alert">
      <p>{message}</p>
      <button type="button" onClick={onRetry}>{retryLabel}</button>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <DailyQuestsProvider>
      <DashboardContent />
    </DailyQuestsProvider>
  );
}

function DashboardContent() {
  const { t } = useLanguage();
  const { user, loading } = useAuthRedirect({ ifGuest: "/" });
  const reduced = useReducedMotion();
  const { season, isActive: seasonActive, themesEnabled } = useSeason();
  // Centralized, reactive quest state — shared with DailyQuestsWidget,
  // RecurringDailyTasks and the focus/kanban flows via DailyQuestsProvider.
  const { applyMetric, refresh: refreshQuests } = useDailyQuests();
  const { notifyReward } = useRewardNotifications();
  const [snapshot, setSnapshot] = useState<DashboardSnapshotResponse | null>(null);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [kanbanTasks, setKanbanTasks] = useState<KanbanTask[]>([]);
  const [kanbanLabels, setKanbanLabels] = useState<KanbanLabel[]>([]);
  const [weeklyPlans, setWeeklyPlans] = useState<WeeklyPlanItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [focusData, setFocusData] = useState<{ history: FocusSession[]; todayStats: { minutesFocused: number; coinsEarned: number }; xp: UserXP } | null>(null);
  const [coins, setCoins] = useState(0);
  const [xpBoostUntil, setXpBoostUntil] = useState<string | null>(null);
  const [loadingPage, setLoadingPage] = useState(true);
  const [toast, setToast] = useState<DashboardToast | null>(null);
  const [rewardModal, setRewardModal] = useState<{ coins: number; xp: number; balance?: number } | null>(null);
  const [sleepAnswer, setSleepAnswer] = useState(t("dashboard.sleep7to8h", "7 a 8 horas"));
  const [checkinSaving, setCheckinSaving] = useState(false);
  const [checkinSaved, setCheckinSaved] = useState(false);
  const [isStartingFocus, setIsStartingFocus] = useState(false);
  const [sectionErrors, setSectionErrors] = useState<Record<string, string>>({});
  const [streakPop, setStreakPop] = useState(false);
  const [streakCalendarOpen, setStreakCalendarOpen] = useState(false);
  const prevStreakRef = useRef(0);
  const goalsRef = useRef(goals);
  const goalServerRef = useRef<Map<number, Goal>>(new Map());
  useEffect(() => { goalsRef.current = goals; }, [goals]);
  // Fila serializada por meta: evita que respostas fora de ordem sobrescrevam
  // estado mais novo e serializa cliques rápidos (uma requisição por vez por
  // meta, na ordem em que foram iniciadas).
  const goalSeqRef = useRef<Map<number, number>>(new Map());
  const goalRunningRef = useRef<Map<number, boolean>>(new Map());
  const goalPendingRef = useRef<Map<number, GoalProgressJob[]>>(new Map());

  const SLEEP_OPTIONS = [
    { label: t("dashboard.sleepLessThan6h", "Menos de 6h"), sublabel: t("dashboard.sleepLessThan6hSub", "Descanso insuficiente"), hours: 5, image: "/sleep/bad_sleep.png", color: "#f87171", bgColor: "rgba(248,113,113,.08)" },
    { label: t("dashboard.sleep6to7h", "6 a 7 horas"), sublabel: t("dashboard.sleep6to7hSub", "Pode melhorar"), hours: 6.5, image: "/sleep/quite_sleep.png", color: "#fbbf24", bgColor: "rgba(251,191,36,.08)" },
    { label: t("dashboard.sleep7to8h", "7 a 8 horas"), sublabel: t("dashboard.sleep7to8hSub", "Ideal para foco"), hours: 7.5, image: "/sleep/good_sleep.png", color: "#71d4ff", bgColor: "rgba(113,212,255,.08)" },
    { label: t("dashboard.sleepMoreThan8h", "Mais de 8h"), sublabel: t("dashboard.sleepMoreThan8hSub", "Descanso completo"), hours: 8.5, image: "/sleep/very_good_sleep.png", color: "#b69cff", bgColor: "rgba(182,156,255,.08)" },
  ];

  const nextGoalSequence = (goalId: number) => {
    const sequence = (goalSeqRef.current.get(goalId) ?? 0) + 1;
    goalSeqRef.current.set(goalId, sequence);
    return sequence;
  };

  useEffect(() => {
    const currentStreak = snapshot?.streak.currentStreak ?? 0;
    if (currentStreak > prevStreakRef.current && currentStreak > 0) {
      setStreakPop(true);
      const t = setTimeout(() => setStreakPop(false), 500);
      return () => clearTimeout(t);
    }
    prevStreakRef.current = currentStreak;
  }, [snapshot?.streak.currentStreak]);

  const showError = useCallback((message: string) => {
    setToast({ message, type: "error" });
  }, []);

  const showSuccess = useCallback((message: string) => {
    setToast({ message, type: "success" });
  }, []);

  const showSuccessAction = useCallback((message: string, label: string, onClick: () => void) => {
    setToast({ message, type: "success", action: { label, onClick } });
  }, []);

  async function fetchDashboard() {
    try {
      const token = await user?.getIdToken();
      const res = await fetch("/api/dashboard", {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error();
      const data = (await res.json()) as DashboardSnapshotResponse;
      setSnapshot(data);
      setSectionErrors((prev) => { const next = { ...prev }; delete next.metrics; return next; });
    } catch {
      setSectionErrors((prev) => ({ ...prev, metrics: t("dashboard.errorLoadMetrics", "Nao foi possivel carregar as medias.") }));
    } finally {
      setLoadingPage(false);
    }
  }

  useEffect(() => {
    if (loading || !user) return;
    let cancelled = false;

    user.getIdToken().then((token) => {
      if (cancelled) return;
      Promise.allSettled([
        fetch("/api/dashboard", { headers: { Authorization: `Bearer ${token}` } })
          .then((r) => r.ok ? r.json() : Promise.reject())
          .then((data) => { if (!cancelled) { setSnapshot(data); setSectionErrors((p) => { const next = { ...p }; delete next.metrics; return next; }); } })
          .catch(() => { if (!cancelled) setSectionErrors((p) => ({ ...p, metrics: t("dashboard.errorLoadMetrics", "Nao foi possivel carregar as medias.") })); }),
        api.getGoals()
          .then((bundles) => {
            if (cancelled || !Array.isArray(bundles)) return;
            const loadedGoals = bundles.flatMap((bundle) => bundle?.goal ? [bundle.goal] : []);
            goalsRef.current = loadedGoals;
            goalServerRef.current = new Map(loadedGoals.map((goal) => [goal.id, goal]));
            setGoals(loadedGoals);
            setSectionErrors((p) => { const next = { ...p }; delete next.goals; return next; });
          })
          .catch(() => { if (!cancelled) setSectionErrors((p) => ({ ...p, goals: t("dashboard.errorLoadGoals", "Erro ao carregar metas.") })); }),
        api.getKanban()
          .then((data) => { if (!cancelled) { setKanbanTasks(data.tasks); setKanbanLabels(data.labels); setSectionErrors((p) => { const next = { ...p }; delete next.kanban; return next; }); } })
          .catch(() => { if (!cancelled) setSectionErrors((p) => ({ ...p, kanban: t("dashboard.errorLoadKanban", "Erro ao carregar kanban.") })); }),
        api.getCategories()
          .then((data) => { if (!cancelled) { setCategories(data.categories); setSectionErrors((p) => { const next = { ...p }; delete next.categories; return next; }); } })
          .catch(() => { if (!cancelled) setSectionErrors((p) => ({ ...p, categories: t("dashboard.errorLoadCategories", "Erro ao carregar categorias.") })); }),
        api.getWeeklyPlans(weekStartIso(todayIso()))
          .then((p) => { if (!cancelled) { setWeeklyPlans(p); setSectionErrors((prev) => { const next = { ...prev }; delete next.plans; return next; }); } })
          .catch(() => { if (!cancelled) setSectionErrors((p) => ({ ...p, plans: t("dashboard.errorLoadPlans", "Erro ao carregar planos.") })); }),
        api.getFocusData()
          .then((f) => { if (!cancelled) { setFocusData(f); setSectionErrors((p) => { const next = { ...p }; delete next.focus; return next; }); } })
          .catch(() => { if (!cancelled) setSectionErrors((p) => ({ ...p, focus: t("dashboard.errorLoadFocus", "Erro ao carregar dados de foco.") })); }),
        api.getSettings()
          .then((s) => { if (!cancelled) { 
            setCoins(s.coins ?? 0);
            setSectionErrors((p) => { const next = { ...p }; delete next.quests; return next; });
            // Remove redundant call - streak info comes from dashboard snapshot
          } })
          .catch(() => { if (!cancelled) setSectionErrors((p) => ({ ...p, quests: t("dashboard.errorLoadCoins", "Erro ao carregar moedas.") })); }),
        api.getXpBoost()
          .then((b) => { if (!cancelled) setXpBoostUntil(b.boost?.expiresAt ?? null); })
          .catch(() => { if (!cancelled) setXpBoostUntil(null); }),
      ]).finally(() => {
        if (!cancelled) setLoadingPage(false);
      });
    });

    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, user?.uid]);

  // The check-in state is authoritative on the server. Re-derive the button
  // ("Check-in salvo") and the selected sleep option from the snapshot so a
  // reload keeps showing today's saved check-in instead of resetting it.
  useEffect(() => {
    if (!snapshot) return;
    const todays = snapshot.checkins.find((c) => c.checkinDate === todayIso());
    if (todays) {
      setCheckinSaved(true);
      if (todays.sleepHours !== undefined) {
        const match = SLEEP_OPTIONS.find((o) => Math.abs(o.hours - todays.sleepHours!) < 0.75);
        if (match) setSleepAnswer(match.label);
      }
    } else {
      setCheckinSaved(false);
    }
  }, [snapshot]);

  async function saveCheckin() {
    if (checkinSaved) {
      showError(t("dashboard.checkinAlreadySaved", "Você já salvou seu check-in de sono hoje."));
      return;
    }
    const opt = SLEEP_OPTIONS.find((o) => o.label === sleepAnswer);
    const sleepHours = opt?.hours ?? 7.5;
    setCheckinSaving(true);
    setCheckinSaved(false);
    try {
      const result = await withTimeout(
        api.saveCheckin({ sleepHours }),
        15000,
        t("dashboard.checkinTimeout", "O check-in demorou demais. Tente novamente."),
      );
      setCheckinSaved(true);
      if (result.xpAwarded > 0 || result.coinsAwarded > 0) {
        showSuccess(t("dashboard.checkinSavedRewards", "Check-in salvo!") + ` +${result.xpAwarded} XP · +${result.coinsAwarded} ${t("dashboard.coinsWord", "moedas")} 🌟`);
        // Update balance inside the same state updater so the reward modal shows
        // the post-credit saldo (consistent with mission/task/kanban claims).
        setCoins((c) => {
          const newBalance = c + result.coinsAwarded;
          setRewardModal({ coins: result.coinsAwarded, xp: result.xpAwarded, balance: newBalance });
          return newBalance;
        });
        
        // Notify reward
        notifyReward({
          type: "coins",
          amount: result.coinsAwarded,
          title: t("dashboard.checkinSleepTitle", "Check-in de Sono"),
          subtitle: `+${result.xpAwarded} XP`,
        });
        
        api.getFocusData().then((f) => setFocusData(f));
      } else {
        showSuccess(t("dashboard.checkinSaved", "Check-in salvo!"));
      }
    } catch (error) {
      showError(error instanceof Error ? error.message : t("dashboard.errorSaveCheckin", "Não foi possível salvar o check-in."));
    } finally {
      setCheckinSaving(false);
    }
    // Refresh the dashboard in the background AFTER the button state is reset,
    // so a slow or failed dashboard call can never keep the button spinning.
    void fetchDashboard();
  }

  async function refreshXpForDailyTask() {
    try {
      const f = await api.getFocusData();
      if (f) setFocusData(f);
    } catch {
      // ignore
    }
  }

  async function moveKanbanTask(id: number, newStatus: KanbanStatus, newPosition: number) {
    const prev = kanbanTasks;
    setKanbanTasks((ks) => ks.map((k) => k.id === id ? { ...k, status: newStatus, position: newPosition } : k));
    const prevTask = prev.find((k) => k.id === id);
    const enteringDone = newStatus === "done" && prevTask?.status !== "done";
    if (enteringDone) applyMetric("TASKS_COMPLETED", { incrementBy: 1 });
    try {
      const result = await api.moveKanbanTask(id, newStatus, newPosition);
      const updatedTasks = await api.getKanban();
      setKanbanTasks(updatedTasks.tasks);
      if (enteringDone) {
        void refreshQuests();
        if (result.coinsAwarded > 0) {
          setCoins((c) => {
            const newBalance = c + result.coinsAwarded;
            setRewardModal({ coins: result.coinsAwarded, xp: result.xpAwarded, balance: newBalance });
            return newBalance;
          });
        }
        if (result.xpAwarded > 0 || result.coinsAwarded > 0) {
          showSuccess(`+${result.xpAwarded} XP · +${result.coinsAwarded} ${t("dashboard.coinsWord", "moedas")} 🎉`);
          
          // Notify reward
          notifyReward({
            type: "mission",
            amount: result.coinsAwarded,
            title: t("dashboard.taskCompletedTitle", "Tarefa Concluída"),
            subtitle: "Kanban",
          });
          
          api.getFocusData().then((f) => setFocusData(f));
        }
      }
    } catch {
      setKanbanTasks(prev);
      if (enteringDone) void refreshQuests();
    }
  }

  async function createKanbanTask(task: Omit<KanbanTask, "id" | "profileId" | "category" | "createdAt" | "updatedAt">) {
    try {
      const result = await api.createKanbanTask(task);
      setKanbanTasks((prev) => [...prev, result.task]);
    } catch (error) {
      showError(error instanceof Error ? error.message : t("dashboard.errorCreateCard", "Nao foi possivel criar o card."));
    }
  }

  async function updateKanbanTask(id: number, updates: Partial<Omit<KanbanTask, "id" | "profileId" | "category" | "createdAt" | "updatedAt">>) {
    const prev = kanbanTasks;
    setKanbanTasks((ks) => ks.map((k) => k.id === id ? { ...k, ...updates } : k));
    const prevTask = prev.find((k) => k.id === id);
    const enteringDone = updates.status === "done" && prevTask?.status !== "done";
    try {
      const result = await api.updateKanbanTask(id, updates);
      setKanbanTasks((ks) => ks.map((k) => k.id === id ? result.task : k));
      if (enteringDone) {
        void refreshQuests();
        if (result.coinsAwarded > 0) {
          setCoins((c) => {
            const newBalance = c + result.coinsAwarded;
            setRewardModal({ coins: result.coinsAwarded, xp: result.xpAwarded, balance: newBalance });
            return newBalance;
          });
        }
        if (result.xpAwarded > 0 || result.coinsAwarded > 0) {
          showSuccess(`+${result.xpAwarded} XP · +${result.coinsAwarded} ${t("dashboard.coinsWord", "moedas")} 🎉`);
          
          // Notify reward
          notifyReward({
            type: "mission",
            amount: result.coinsAwarded,
            title: t("dashboard.taskCompletedTitle", "Tarefa Concluída"),
            subtitle: "Kanban",
          });
          
          api.getFocusData().then((f) => setFocusData(f));
        }
      }
    } catch (error) {
      setKanbanTasks(prev);
      showError(error instanceof Error ? error.message : t("dashboard.errorUpdateCard", "Nao foi possivel atualizar o card."));
    }
  }

  async function deleteKanbanTask(id: number) {
    const prev = kanbanTasks;
    setKanbanTasks((ks) => ks.filter((k) => k.id !== id));
    try {
      await api.deleteKanbanTask(id);
    } catch {
      setKanbanTasks(prev);
    }
  }

  async function createKanbanLabel(name: string, color: string) {
    try {
      const result = await api.createKanbanLabel({ name, color });
      setKanbanLabels((prev) => [...prev, result.label]);
      return result.label;
    } catch (error) {
      showError(error instanceof Error ? error.message : t("dashboard.errorCreateLabel", "Nao foi possivel criar a etiqueta."));
      throw error;
    }
  }

  async function deleteKanbanLabel(id: number) {
    const prev = kanbanLabels;
    setKanbanLabels((ls) => ls.filter((l) => l.id !== id));
    try {
      await api.deleteKanbanLabel(id);
    } catch {
      setKanbanLabels(prev);
    }
  }

  async function togglePlanCompleted(id: number, completed: boolean) {
    const prev = weeklyPlans;
    // Optimistic UI update
    setWeeklyPlans((ps) =>
      ps.map((p) => (p.id === id ? { ...p, completedAt: completed ? new Date().toISOString() : null } : p))
    );
    if (completed) applyMetric("WEEKLY_PLAN_COMPLETED", { incrementBy: 1 });
    try {
      const result = await api.setWeeklyPlanCompleted(id, completed);
      // Convert legacy WeeklyPlan to WeeklyPlanItem
      const item: WeeklyPlanItem = {
        id: result.plan.id,
        seriesId: null,
        planDate: result.plan.planDate,
        title: result.plan.title,
        categoryId: result.plan.categoryId,
        category: result.plan.category,
        iconType: null,
        iconValue: null,
        color: null,
        note: null,
        completedAt: result.plan.completedAt ?? null,
        skipped: false,
        startTime: result.plan.startTime ?? null,
        durationMinutes: null,
        repeatType: null,
        repeatDays: null,
        isRecurring: false,
        reminderOffsetMin: result.plan.reminderOffsetMin ?? null,
      };
      setWeeklyPlans((ps) => ps.map((p) => (p.id === id ? item : p)));
      if (completed) {
        void refreshQuests();
        // Same reward feedback as the kanban "Feito" transition.
        if (result.coinsAwarded > 0) {
          setCoins((c) => {
            const newBalance = c + result.coinsAwarded;
            setRewardModal({ coins: result.coinsAwarded, xp: result.xpAwarded, balance: newBalance });
            return newBalance;
          });
        }
        if (result.xpAwarded > 0 || result.coinsAwarded > 0) {
          showSuccess(`+${result.xpAwarded} XP · +${result.coinsAwarded} ${t("dashboard.coinsWord", "moedas")} 🎉`);
          
          // Notify reward
          notifyReward({
            type: "mission",
            amount: result.coinsAwarded,
            title: t("dashboard.taskCompletedTitle", "Tarefa Concluída"),
            subtitle: "Kanban",
          });
          
          api.getFocusData().then((f) => setFocusData(f));
        }
      }
    } catch (error) {
      setWeeklyPlans(prev);
      if (completed) void refreshQuests();
      showError(error instanceof Error ? error.message : t("dashboard.errorUpdatePlanAccented", "Não foi possível atualizar o plano."));
      throw error;
    }
  }

  async function updatePlan(id: number, title: string, categoryId: number, planDate: string) {
    try {
      const result = await api.updateWeeklyPlan(id, { title, categoryId, planDate });
      const item: WeeklyPlanItem = {
        id: result.plan.id,
        seriesId: null,
        planDate: result.plan.planDate,
        title: result.plan.title,
        categoryId: result.plan.categoryId,
        category: result.plan.category,
        iconType: null,
        iconValue: null,
        color: null,
        note: null,
        completedAt: result.plan.completedAt ?? null,
        skipped: false,
        startTime: result.plan.startTime ?? null,
        durationMinutes: null,
        repeatType: null,
        repeatDays: null,
        isRecurring: false,
        reminderOffsetMin: result.plan.reminderOffsetMin ?? null,
      };
      setWeeklyPlans((ps) => ps.map((p) => p.id === id ? item : p));
    } catch (error) {
      showError(error instanceof Error ? error.message : t("dashboard.errorUpdatePlan", "Nao foi possivel atualizar o plano."));
    }
  }

  async function deletePlan(id: number) {
    const prev = weeklyPlans;
    setWeeklyPlans((ps) => ps.filter((p) => p.id !== id));
    try {
      await api.deleteWeeklyPlan(id);
    } catch (error) {
      setWeeklyPlans(prev);
      showError(error instanceof Error ? error.message : t("dashboard.errorDeletePlan", "Não foi possível excluir o plano."));
    }
  }

  async function createPlan(planDate: string, title: string, categoryId: number) {
    try {
      const result = await api.createWeeklyPlan({ planDate, title, categoryId });
      const item: WeeklyPlanItem = {
        id: result.plan.id,
        seriesId: null,
        planDate: result.plan.planDate,
        title: result.plan.title,
        categoryId: result.plan.categoryId,
        category: result.plan.category,
        iconType: null,
        iconValue: null,
        color: null,
        note: null,
        completedAt: result.plan.completedAt ?? null,
        skipped: false,
        startTime: result.plan.startTime ?? null,
        durationMinutes: null,
        repeatType: null,
        repeatDays: null,
        isRecurring: false,
        reminderOffsetMin: result.plan.reminderOffsetMin ?? null,
      };
      setWeeklyPlans((prev) => [...prev, item]);
    } catch (error) {
      showError(error instanceof Error ? error.message : t("dashboard.errorCreatePlan", "Nao foi possivel criar o plano."));
    }
  }

  async function createPlanSeries(payload: {
    title: string; categoryId: number;
    iconType: "asset" | "emoji" | "image" | null; iconValue: string | null; color: string | null; note: string | null;
    repeatType: "once" | "weekly" | "interval"; repeatDays: number[] | null; repeatInterval: number | null;
    startTime: string | null; durationMinutes: number | null; startDate: string;
    endType: "never" | "date" | "count"; endDate: string | null; endCount: number | null;
  }) {
    try {
      await api.createWeeklyPlanSeries(payload);
      // Refresh the week's plans to pick up the new series occurrences
      const ws = weekStartIso(todayIso());
      const updated = await api.getWeeklyPlans(ws);
      setWeeklyPlans(updated);
      showSuccess(t("dashboard.planCreated", "Plano criado com sucesso!"));
    } catch (error) {
      showError(error instanceof Error ? error.message : t("dashboard.errorCreatePlanAccented", "Não foi possível criar o plano."));
    }
  }

  async function updatePlanSeries(seriesId: number, payload: {
    title: string; categoryId: number; iconType: "asset" | "emoji" | "image" | null; iconValue: string | null;
    color: string | null; note: string | null; repeatType: "once" | "weekly" | "interval";
    repeatDays: number[] | null; repeatInterval: number | null; startTime: string | null;
    durationMinutes: number | null; startDate: string; endType: "never" | "date" | "count";
    endDate: string | null; endCount: number | null;
  }) {
    try {
      await api.updateWeeklyPlanSeries(seriesId, payload);
      const updated = await api.getWeeklyPlans(weekStartIso(todayIso()));
      setWeeklyPlans(updated);
      showSuccess(t("dashboard.planUpdated", "Plano atualizado com sucesso!"));
    } catch (error) {
      showError(error instanceof Error ? error.message : t("dashboard.errorUpdatePlanAccented", "Não foi possível atualizar o plano."));
      throw error;
    }
  }

  async function updatePlanOccurrence(seriesId: number, date: string, title: string, startTime: string | null) {
    try {
      await api.updatePlanOccurrenceOverride(seriesId, date, { title, startTime });
      const ws = weekStartIso(todayIso());
      const updated = await api.getWeeklyPlans(ws);
      setWeeklyPlans(updated);
      showSuccess(t("dashboard.planUpdatedShort", "Plano atualizado!"));
    } catch (error) {
      showError(error instanceof Error ? error.message : t("dashboard.errorUpdatePlanAccented", "Não foi possível atualizar o plano."));
      throw error;
    }
  }

  async function togglePlanOccurrence(seriesId: number, date: string, completed: boolean) {
    try {
      const reward = await api.setPlanOccurrenceCompleted(seriesId, date, completed);
      // Refresh the week's plans
      const ws = weekStartIso(todayIso());
      const updated = await api.getWeeklyPlans(ws);
      setWeeklyPlans(updated);
      if (completed && reward.coinsAwarded > 0) {
        setCoins((balance) => {
          const next = balance + reward.coinsAwarded;
          setRewardModal({ coins: reward.coinsAwarded, xp: reward.xpAwarded, balance: next });
          return next;
        });
        showSuccess(`+${reward.xpAwarded} XP · +${reward.coinsAwarded} ${t("dashboard.coinsWord", "moedas")}`);
        api.getFocusData().then((focus) => setFocusData(focus));
      }
    } catch (error) {
      showError(error instanceof Error ? error.message : t("dashboard.errorUpdatePlanAccented", "Não foi possível atualizar o plano."));
      throw error;
    }
  }

  async function skipPlanOccurrence(seriesId: number, date: string) {
    try {
      await api.skipPlanOccurrence(seriesId, date);
      const ws = weekStartIso(todayIso());
      const updated = await api.getWeeklyPlans(ws);
      setWeeklyPlans(updated);
      showSuccess(t("dashboard.occurrenceSkipped", "Ocorrência pulada!"));
    } catch (error) {
      showError(error instanceof Error ? error.message : t("dashboard.errorSkipPlan", "Não foi possível pular o plano."));
    }
  }

  async function deletePlanSeries(seriesId: number) {
    try {
      await api.deleteWeeklyPlanSeries(seriesId);
      const ws = weekStartIso(todayIso());
      const updated = await api.getWeeklyPlans(ws);
      setWeeklyPlans(updated);
      showSuccess(t("dashboard.planDeleted", "Plano excluído!"));
    } catch (error) {
      showError(error instanceof Error ? error.message : t("dashboard.errorDeletePlan", "Não foi possível excluir o plano."));
    }
  }

  async function startFocus(targetDurationMinutes: number, taskId?: number, energyType?: string) {
    // Disable the button during the request to prevent double-click / double-tap
    setIsStartingFocus(true);
    try {
      const result = await api.startFocus(targetDurationMinutes, taskId, energyType);
      return result;
    } catch (error: any) {
      // ACTIVE_SESSION conflicts are surfaced by the focus timer's own modal
      // (Resume / Cancel session). Don't stack a duplicate toast here.
      if (error?.status === 409 && error?.body?.code === "ACTIVE_SESSION") {
        throw error;
      }
      // Generic error - show generic message
      setToast({
        message: error.message || t("dashboard.errorStartFocus", "Não foi possível iniciar a sessão de foco."),
        type: "error",
      });
      throw error; // Re-throw so caller can handle UI state
    } finally {
      setIsStartingFocus(false);
    }
  }

  async function endFocus(
    sessionId: number,
    focusedSeconds: number,
    pausedCount = 0,
    endReason: "completed" | "gave_up" = "completed",
  ) {
    // Optimistic: advance the focus-related missions in the SAME interaction —
    // the missões diárias progress bars update instantly and the claim-ready
    // glow appears the moment a mission completes. The server records the same
    // metrics (and rolls the streak forward on full-duration sessions);
    // refreshQuests() reconciles with the authoritative response.
    const minutes = Math.max(1, Math.round(focusedSeconds / 60));
    if (endReason === "completed") {
      applyMetric("SESSIONS_COMPLETED", { incrementBy: 1 });
      applyMetric("TOTAL_MINUTES", { incrementBy: minutes });
      if (minutes >= 60) applyMetric("LONG_SESSION_60", { incrementBy: 1 });
    }
    try {
      const result = await api.endFocus(sessionId, focusedSeconds, false, pausedCount, undefined, endReason);
      if (endReason === "completed") void refreshQuests();
      api.getFocusData().then((f) => setFocusData(f));
      // Streak cresceu? Avisa na hora: t("dashboard.streakDayAdded", "+1 dia de sequência").
      if (endReason === "completed" && result.streak && result.streak.currentStreak > result.streak.previousStreak) {
        setToast({ message: t("dashboard.streakDayAdded", "+1 dia de sequência"), type: "success" });
      }
      // Re-pull the snapshot so the streak badge reflects the (possibly new)
      // streak right away — the server already ran the real-time evaluation.
      if (endReason === "completed") void fetchDashboard();
      // Surface any achievement tier-up (e.g. XP Olympian, Focus Companion)
      // immediately instead of waiting for the next tab switch.
      if (endReason === "completed" && typeof window !== "undefined") {
        window.dispatchEvent(new Event("energyos:achievements-changed"));
      }
      return result;
    } catch (error) {
      // Roll the optimistic mission bumps back to server truth.
      if (endReason === "completed") void refreshQuests();
      throw error;
    }
  }

  async function cancelFocus(sessionId: number) {
    await api.cancelFocus(sessionId);
  }

  async function pauseFocus(sessionId: number) {
    await api.pauseFocus(sessionId);
  }

  async function resumeFocus(sessionId: number) {
    await api.resumeFocus(sessionId);
  }

  /**
   * Otimista: aplica o check-in localmente e persiste no servidor. O servidor
   * soma os logs do período e devolve a meta real. Cada meta tem sua própria
   * fila serializada; o progresso local muda antes da requisição e respostas
   * antigas nunca substituem estado mais novo.
   */
  function updateGoalState(updater: (current: Goal[]) => Goal[]) {
    const next = updater(goalsRef.current);
    goalsRef.current = next;
    setGoals(next);
  }

  function goalProgressAction(goalId: number, action: GoalLogAction, amount?: number): Promise<void> {
    const currentGoal = goalsRef.current.find((goal) => goal.id === goalId);
    if (!currentGoal) return Promise.resolve();
    const sequence = nextGoalSequence(goalId);
    const clamp = (value: number, target: number) =>
      Math.max(0, Math.min(target, Number(value.toFixed(2))));
    const optimistic = (goal: Goal): Goal => {
      let currentValue = goal.currentValue;
      switch (action) {
        case "increment":
          currentValue = clamp(goal.currentValue + 1, goal.targetValue);
          break;
        case "decrement":
        case "uncheck":
          currentValue = clamp(goal.currentValue - 1, goal.targetValue);
          break;
        case "toggle":
          currentValue = goal.currentValue >= goal.targetValue ? 0 : Math.min(1, goal.targetValue);
          break;
        case "set":
          currentValue = clamp(amount ?? 1, goal.targetValue);
          break;
        case "reset":
          currentValue = 0;
          break;
      }
      return {
        ...goal,
        currentValue,
        completedAt: currentValue >= goal.targetValue
          ? goal.completedAt ?? new Date().toISOString()
          : null,
      };
    };
    const previousGoal = currentGoal;
    updateGoalState((current) =>
      current.map((goal) => goal.id === goalId ? optimistic(goal) : goal),
    );

    return new Promise<void>((resolve, reject) => {
      const job: GoalProgressJob = { action, amount, sequence, previousGoal, resolve, reject };

      const drain = () => {
        const pending = goalPendingRef.current.get(goalId);
        const next = pending?.shift();
        if (next) {
          send(next);
          return;
        }
        goalRunningRef.current.set(goalId, false);
        goalPendingRef.current.delete(goalId);
      };

      const send = (nextJob: GoalProgressJob) => {
        goalRunningRef.current.set(goalId, true);
        void api
          .postGoalLog({ goalId, action: nextJob.action, amount: nextJob.amount })
          .then(({ goal, xpAwarded, coinsAwarded, revertedXp, revertedCoins }) => {
            if (goal) goalServerRef.current.set(goalId, goal);
            if (goal && goalSeqRef.current.get(goalId) === nextJob.sequence) {
              updateGoalState((current) =>
                current.map((item) => item.id === goalId ? { ...item, ...goal } : item),
              );
            }
            if (xpAwarded > 0 || coinsAwarded > 0) {
              setCoins((balance) => {
                const nextBalance = balance + coinsAwarded;
                setRewardModal({ coins: coinsAwarded, xp: xpAwarded, balance: nextBalance });
                return nextBalance;
              });
              showSuccess(`+${coinsAwarded} ${t("dashboard.coinsWord", "moedas")}, +${xpAwarded} XP`);
              api.getFocusData().then((focus) => setFocusData(focus));
            } else if (revertedXp > 0 || revertedCoins > 0) {
              setCoins((balance) => Math.max(0, balance - revertedCoins));
              showSuccess(t("dashboard.progressReverted", "Progresso atualizado — recompensa do período revertida."));
              api.getFocusData().then((focus) => setFocusData(focus));
            }
            nextJob.resolve();
            drain();
          })
          .catch((error: unknown) => {
            if (goalSeqRef.current.get(goalId) === nextJob.sequence) {
              const rollbackGoal = goalServerRef.current.get(goalId) ?? nextJob.previousGoal;
              updateGoalState((current) =>
                current.map((item) => item.id === goalId ? rollbackGoal : item),
              );
              showError(error instanceof Error ? error.message : t("dashboard.errorUpdateGoal", "Não foi possível atualizar a meta."));
            }
            nextJob.reject(error);
            drain();
          });
      };

      if (goalRunningRef.current.get(goalId)) {
        const pending = goalPendingRef.current.get(goalId) ?? [];
        pending.push(job);
        goalPendingRef.current.set(goalId, pending);
      } else {
        send(job);
      }
    });
  }

  /** Criação de meta diretamente pelo modal do dashboard. */
  async function createGoal(goal: Goal) {
    if (!goal || !Number.isSafeInteger(goal.id)) return;
    goalServerRef.current.set(goal.id, goal);
    updateGoalState((current) => [...current.filter((item) => item.id !== goal.id), goal]);
    // The goal was already created server-side by CreateGoalModal; fetch fresh
    // reward info from the API response stored in the goal object isn't available
    // here, so we show a fixed creation toast.
    showSuccess(t("dashboard.goalCreated", "Meta criada! +5 XP ✨"));
    api.getFocusData().then((f) => setFocusData(f));
  }

  /** Exclusão otimista de meta diretamente pelo card do dashboard. */
  async function deleteGoal(goalId: number) {
    const previousGoal = goalsRef.current.find((goal) => goal.id === goalId);
    if (!previousGoal) return;
    const sequence = nextGoalSequence(goalId);
    updateGoalState((current) => current.filter((goal) => goal.id !== goalId));
    try {
      await api.deleteGoal(goalId);
      goalServerRef.current.delete(goalId);
      showSuccess(t("dashboard.goalDeleted", "Meta excluída com sucesso."));
    } catch (error) {
      if (goalSeqRef.current.get(goalId) === sequence) {
        goalServerRef.current.set(goalId, previousGoal);
        updateGoalState((current) =>
          current.some((goal) => goal.id === goalId) ? current : [...current, previousGoal],
        );
      }
      showError(error instanceof Error ? error.message : t("dashboard.errorDeleteGoal", "Não foi possível excluir a meta."));
    }
  }

  /** Edição otimista de meta a partir do card do dashboard. */
  function updateGoal(goalId: number, patch: GoalDraft, prev: Goal) {
    const previousGoal = goalsRef.current.find((goal) => goal.id === goalId) ?? prev;
    const sequence = nextGoalSequence(goalId);
    updateGoalState((current) =>
      current.map((g) =>
        g.id === goalId
          ? {
              ...g,
              title: patch.title,
              categoryId: patch.categoryId,
              targetValue: patch.targetValue,
              unit: patch.unit,
              deadline: patch.deadline || null,
              category: categories.find((c) => c.id === patch.categoryId) ?? g.category,
              completedAt: g.currentValue >= patch.targetValue
                ? g.completedAt ?? new Date().toISOString()
                : null,
            }
          : g,
      ),
    );
    api
      .updateGoal(goalId, {
        title: patch.title,
        categoryId: patch.categoryId,
        targetValue: patch.targetValue,
        unit: patch.unit || null,
        deadline: patch.deadline || null,
      })
      .then(({ goal, xpAwarded, coinsAwarded, revertedXp, revertedCoins }) => {
        if (goal) goalServerRef.current.set(goalId, goal);
        if (goal && goalSeqRef.current.get(goalId) === sequence) {
          updateGoalState((current) =>
            current.map((item) => item.id === goalId ? { ...item, ...goal } : item),
          );
        }
        // Editing a goal can complete it (lowering the target below the
        // current progress) or UN-complete it (raising the target above the
        // progress) — sync the reward in both directions.
        if (xpAwarded > 0 || coinsAwarded > 0) {
          setCoins((c) => {
            const newBalance = c + coinsAwarded;
            setRewardModal({ coins: coinsAwarded, xp: xpAwarded, balance: newBalance });
            return newBalance;
          });
          showSuccess(t("dashboard.goalCompletedRewards", "Meta concluída!") + ` +${xpAwarded} XP · +${coinsAwarded} ${t("dashboard.coinsWord", "moedas")} 🎉`);
          api.getFocusData().then((f) => setFocusData(f));
        } else if (revertedXp > 0 || revertedCoins > 0) {
          setCoins((c) => Math.max(0, c - revertedCoins));
          showSuccess(t("dashboard.goalUpdatedReverted", "Meta atualizada — recompensa do período revertida."));
          api.getFocusData().then((f) => setFocusData(f));
        } else {
          showSuccess(t("dashboard.goalUpdated", "Meta atualizada com sucesso."));
        }
      })
      .catch((error: unknown) => {
        if (goalSeqRef.current.get(goalId) === sequence) {
          updateGoalState((current) =>
            current.map((item) => item.id === goalId ? previousGoal : item),
          );
        }
        showError(error instanceof Error ? error.message : t("dashboard.errorUpdateGoal", "Não foi possível atualizar a meta."));
      });
  }

  async function uncompleteGoal(goalId: number, allowUndo: boolean) {
    const previousGoal = goalsRef.current.find((goal) => goal.id === goalId);
    if (!previousGoal) return;
    try {
      await goalProgressAction(goalId, "reset");
      if (!allowUndo) {
        showSuccess(t("dashboard.goalReopened", "Meta reaberta."));
        return;
      }
      showSuccessAction(t("dashboard.goalReopened", "Meta reaberta."), t("dashboard.undo", "Desfazer"), () => {
        void goalProgressAction(goalId, "set", previousGoal.currentValue)
          .then(() => showSuccess(t("dashboard.goalCompletedAgain", "Meta concluída novamente.")))
          .catch(() => {});
      });
    } catch {
      // goalProgressAction already displays the failure toast.
    }
  }

  async function retrySection(section: "metrics" | "goals" | "kanban" | "categories" | "plans" | "focus" | "quests") {
    try {
      if (section === "metrics") return await fetchDashboard();
      if (section === "goals") {
        const bundles = await api.getGoals();
        const loadedGoals = bundles.flatMap((bundle) => bundle?.goal ? [bundle.goal] : []);
        goalsRef.current = loadedGoals;
        goalServerRef.current = new Map(loadedGoals.map((goal) => [goal.id, goal]));
        setGoals(loadedGoals);
      } else if (section === "kanban") {
        const data = await api.getKanban();
        setKanbanTasks(data.tasks);
        setKanbanLabels(data.labels);
      } else if (section === "categories") {
        const data = await api.getCategories();
        setCategories(data.categories);
      } else if (section === "plans") {
        setWeeklyPlans(await api.getWeeklyPlans(weekStartIso(todayIso())));
      } else if (section === "focus") {
        setFocusData(await api.getFocusData());
      } else {
        const settings = await api.getSettings();
        setCoins(settings.coins ?? 0);
      }
      setSectionErrors((prev) => { const next = { ...prev }; delete next[section]; return next; });
    } catch {
      // Preserve the existing error text and data until a later retry succeeds.
    }
  }

  const displayName = user?.displayName ?? snapshot?.user.displayName ?? t("dashboard.you", "você");

  if (loading || !user) {
    return (
      <div className="min-h-screen theme-bg flex items-center justify-center">
        <Loader2 size={28} className="animate-spin text-[var(--accent)]" />
      </div>
    );
  }

  if (loadingPage) {
    return (
      <AppShell>
        <div className="flex min-h-screen items-center justify-center">
          <Loader2 size={28} className="animate-spin text-[var(--accent)]" />
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <main className="dashboard-main min-h-screen w-full max-w-none px-4 py-5 sm:px-6 sm:py-8 lg:px-8 lg:py-10 xl:px-12">
        {/* Header */}
        <header className="dashboard-header relative z-50 mb-6 flex flex-wrap items-start justify-between gap-3 sm:mb-8">
          <motion.div variants={fadeUp} initial="hidden" animate="visible" className="min-w-0">
            <p className="mb-2 text-[10px] uppercase tracking-[.2em] text-[var(--accent)]">{todayLabel()}</p>
            <h1 className="font-display text-2xl tracking-[-.04em] sm:text-3xl text-[var(--text)]">
              {greeting(displayName, seasonActive && themesEnabled ? season : null, t)}<span className="text-[var(--orange)]">.</span>
            </h1>
          </motion.div>
          <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-3">
            <HeaderPills
              xp={focusData?.xp?.totalXP ?? null}
              coins={coins}
              boostExpiresAt={xpBoostUntil}
              onCoinsChange={setCoins}
              onBoostChange={setXpBoostUntil}
            />
            {xpBoostUntil && <XpBoostIndicator expiresAt={xpBoostUntil} />}
          </div>
        </header>

        {sectionErrors.metrics && <SectionLoadError message={sectionErrors.metrics} retryLabel={t("common.tryAgain", "Tentar novamente")} onRetry={() => void retrySection("metrics")} />}

        {/* Check-in + Streak */}
        <motion.section
          variants={fadeUp} initial="hidden" animate="visible"
          className="question-panel relative mb-8 overflow-hidden p-6 sm:p-8"
        >
          {/* Ambient glow */}
          <span aria-hidden className="ambient-glow" style={{ width: 300, height: 300, top: -100, right: -60, background: "rgba(113,212,255,.12)" }} />
          <div className="relative z-10">
            <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
              <div className="min-w-0">
                <span className="eyebrow"><Sparkles size={13} /> {t("dashboard.checkinEyebrow", "CHECK-IN DIARIO")}</span>
                <p className="mt-2 text-xs text-[var(--text-muted)]">{t("dashboard.checkinSubtitle", "Isso nos ajuda a ajustar suas metas de foco hoje")}</p>
              </div>
              {snapshot?.streak && (
                <StreakBadge
                  streak={snapshot.streak.currentStreak}
                  todayQualified={snapshot.streak.todayQualified}
                  todayStatus={snapshot.streak.todayStatus ?? null}
                  yesterdayStatus={snapshot.streak.yesterdayStatus ?? null}
                  shieldCount={snapshot.streak.shieldCount}
                  shouldPop={streakPop}
                  onOpen={() => setStreakCalendarOpen(true)}
                />
              )}
            </div>

            <h2 className="font-display text-lg sm:text-xl text-[var(--text-secondary)] mb-4">{t("dashboard.sleepQuestion", "Como você dormiu na noite passada?")}</h2>

            {/* 2×2 on phones (4-across gets too cramped at 375px), 4-up from lg */}
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-4 mb-5">
              {SLEEP_OPTIONS.map((opt) => {
                const isSelected = sleepAnswer === opt.label;
                return (
                  <motion.button
                    key={opt.label}
                    onClick={() => setSleepAnswer(opt.label)}
                    disabled={checkinSaved}
                    aria-pressed={isSelected}
                    whileTap={reduced ? undefined : { scale: 0.97 }}
                    whileHover={reduced ? undefined : { y: -1 }}
                    transition={{ type: "spring", stiffness: 400, damping: 25 }}
                    className={`sleep-pill ${isSelected ? "selected" : ""}`}
                    style={isSelected ? { borderColor: opt.color, background: opt.bgColor, boxShadow: `0 0 24px ${opt.color}30` } : undefined}
                  >
                    <motion.div
                      className="pill-icon"
                      animate={isSelected ? { scale: 1.15 } : { scale: 1 }}
                      transition={{ type: "spring", stiffness: 400, damping: 25 }}
                    >
                      <Image src={opt.image} alt={opt.label} width={64} height={64} className="sleep-pill-icon" />
                    </motion.div>
                    <span className="pill-label font-medium">{opt.label}</span>
                    <span className="text-[9px] text-[var(--text-faint)]">{opt.sublabel}</span>
                  </motion.button>
                );
              })}
            </div>

            <motion.button
              onClick={saveCheckin}
              disabled={checkinSaving || checkinSaved}
              whileTap={reduced ? undefined : { scale: 0.97 }}
              whileHover={reduced ? undefined : { scale: 1.02 }}
              transition={{ type: "spring", stiffness: 400, damping: 20 }}
              className="primary-button"
            >
              {checkinSaving ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
              {checkinSaving ? t("dashboard.saving", "Salvando...") : checkinSaved ? t("dashboard.checkinSavedBadge", "Check-in salvo") : t("dashboard.saveCheckin", "Salvar check-in")}
            </motion.button>
          </div>
        </motion.section>

        {/* Daily Quests */}
        <section className="mb-8">
          {sectionErrors.quests && <SectionLoadError message={sectionErrors.quests} retryLabel={t("common.tryAgain", "Tentar novamente")} onRetry={() => void retrySection("quests")} />}
          <DailyQuestsWidget
            coins={coins}
            onCoinsChange={setCoins}
          />
        </section>

        {/* Recurring Daily Tasks */}
        <section className="mb-8">
          <RecurringDailyTasks
            coins={coins}
            onCoinsChange={setCoins}
            onXpGain={refreshXpForDailyTask}
          />
        </section>

        {/* Kanban */}
        <section className="mb-8">
          {sectionErrors.kanban && <SectionLoadError message={sectionErrors.kanban} retryLabel={t("common.tryAgain", "Tentar novamente")} onRetry={() => void retrySection("kanban")} />}
          {sectionErrors.categories && <SectionLoadError message={sectionErrors.categories} retryLabel={t("common.tryAgain", "Tentar novamente")} onRetry={() => void retrySection("categories")} />}
          {!sectionErrors.kanban && !sectionErrors.categories && <KanbanBoard
            tasks={kanbanTasks}
            labels={kanbanLabels}
            categories={categories}
            onMove={moveKanbanTask}
            onCreate={createKanbanTask}
            onUpdate={updateKanbanTask}
            onDelete={deleteKanbanTask}
            onCreateLabel={createKanbanLabel}
            onDeleteLabel={deleteKanbanLabel}
          />}
        </section>

        {/* Focus + Goals - stacked on mobile/tablet, side-by-side on xl+ */}
        <section className="mb-8 grid items-start gap-5 xl:grid-cols-2">
          {sectionErrors.focus ? <SectionLoadError message={sectionErrors.focus} retryLabel={t("common.tryAgain", "Tentar novamente")} onRetry={() => void retrySection("focus")} /> : <FocusTimer
            todayStats={focusData?.todayStats ?? { minutesFocused: 0, coinsEarned: 0 }}
            history={focusData?.history ?? []}
            boostActive={!!xpBoostUntil}
            onStart={startFocus}
            onEnd={endFocus}
            onCancel={cancelFocus}
            onPause={pauseFocus}
            onResume={resumeFocus}
          />}
          {sectionErrors.goals ? <SectionLoadError message={sectionErrors.goals} retryLabel={t("common.tryAgain", "Tentar novamente")} onRetry={() => void retrySection("goals")} /> : <GoalsCard goals={goals} categories={categories} onProgress={goalProgressAction} onDelete={deleteGoal} onUpdate={updateGoal} onUncomplete={uncompleteGoal} onCreate={createGoal} />}
        </section>
      </main>

      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <Toast
            message={toast.message}
            type={toast.type}
            action={toast.action}
            onDismiss={() => setToast(null)}
          />
        )}
      </AnimatePresence>

      <RewardClaimModal reward={rewardModal} onClose={() => setRewardModal(null)} />

      <StreakCalendarModal
        open={streakCalendarOpen}
        streak={snapshot?.streak?.currentStreak ?? 0}
        bestStreak={snapshot?.streak?.longestStreak ?? 0}
        shieldCount={snapshot?.streak?.shieldCount ?? 0}
        coinBalance={coins}
        onShieldPurchased={(balance, shieldCount) => {
          setCoins(balance);
          setSnapshot((s) =>
            s ? { ...s, streak: { ...s.streak, shieldCount } } : s,
          );
        }}
        onClose={() => setStreakCalendarOpen(false)}
      />
    </AppShell>
  );
}

type StreakBadgeState = "saved" | "protected" | "lost";

function StreakBadge({
  streak,
  todayQualified,
  todayStatus,
  yesterdayStatus,
  shieldCount,
  shouldPop,
  onOpen,
}: {
  streak: number;
  todayQualified: boolean;
  todayStatus: StreakDayStatus | null;
  yesterdayStatus: StreakDayStatus | null;
  shieldCount: number;
  shouldPop: boolean;
  onOpen?: () => void;
}) {
  const { t } = useLanguage();
  const progress = Math.min(streak / 30, 1);
  const circumference = 2 * Math.PI * 19;
  const offset = circumference - progress * circumference;

  const protectedNow = todayStatus === "protected" || yesterdayStatus === "protected";
  // 3 distinct streak states driven by real data:
  //  - "saved": today's qualifying action is done -> vivid flame.
  //  - "protected": streak is alive but today isn't secured yet (at risk), OR a
  //    shield was consumed to keep it alive -> shield-wrapped dim flame.
  //  - "lost": streak broken -> extinguished flame.
  const atRisk = streak > 0 && !todayQualified && !protectedNow;
  const state: StreakBadgeState = streak === 0 ? "lost" : todayQualified ? "saved" : "protected";

  const iconSrc = state === "lost"
    ? "/streak/streak_lost.png"
    : state === "protected"
      ? "/streak/streak_protected.png"
      : "/streak/streak_alive.png";

  const statusLabel = state === "lost"
    ? t("dashboard.streakLost", "Você perdeu sua sequência — não desista!")
    : state === "protected"
      ? protectedNow
        ? shieldCount > 0
          ? `Sua sequência foi protegida por um escudo — você ainda tem ${shieldCount} escudo${shieldCount > 1 ? "s" : ""}!`
          : t("dashboard.streakShieldProtected", "Sua sequência foi protegida por um escudo!")
        : t("dashboard.streakAtRisk", "Sua streak está em risco — complete uma sessão de foco hoje para mantê-la")
      : t("dashboard.streakActiveToday", "Sua sequência está ativa hoje — complete mais uma sessão amanhã para mantê-la!");

  const dayLabel = streak === 1 ? t("dashboard.streakOneDay", "1 dia") : `${streak} ${t("dashboard.streakDaysWord", "dias")}`;

  // Portal-based tooltip so it is never trapped inside the check-in card's
  // `overflow-hidden` / stacking context. Positioned from the badge's on-screen
  // bounds, flipping to the left when it would run off the right viewport edge.
  const badgeRef = useRef<HTMLDivElement>(null);
  const [tipPos, setTipPos] = useState<{ top: number; left: number; tail: number } | null>(null);

  const BALLOON_W = 240;
  const updateTip = useCallback(() => {
    const el = badgeRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const gap = 12;
    const anchorX = (rect.left + rect.right) / 2;
    const left = Math.min(Math.max(anchorX - BALLOON_W / 2, 8), window.innerWidth - BALLOON_W - 8);
    const tail = Math.min(Math.max(anchorX - left, 18), BALLOON_W - 18);
    setTipPos({
      top: Math.min(rect.bottom + gap, window.innerHeight - 48),
      left,
      tail,
    });
  }, []);

  const open = useCallback(() => {
    updateTip();
  }, [updateTip]);

  useEffect(() => {
    if (!tipPos) return;
    const reposition = () => updateTip();
    window.addEventListener("scroll", reposition, true);
    window.addEventListener("resize", reposition);
    return () => {
      window.removeEventListener("scroll", reposition, true);
      window.removeEventListener("resize", reposition);
    };
  }, [tipPos, updateTip]);

  return (
    <>
      <div
        ref={badgeRef}
        className={`streak-badge state-${state} ${atRisk ? "state-at-risk" : ""} ${shouldPop ? "pop" : ""}`}
        tabIndex={0}
        role="button"
        aria-label={onOpen ? t("dashboard.openStreakCalendar", "Abrir calendário da sequência") : undefined}
        onClick={onOpen ? () => onOpen() : undefined}
        onKeyDown={onOpen ? (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onOpen();
          }
        } : undefined}
        style={{ cursor: onOpen ? "pointer" : "default" }}
        onPointerEnter={open}
        onPointerLeave={() => setTipPos(null)}
        onFocus={open}
        onBlur={() => setTipPos(null)}
        aria-describedby="streak-tooltip"
      >
        <div className="flame-ring">
          <svg width="48" height="48" viewBox="0 0 48 48" aria-hidden="true">
            {/* Background ring */}
            <circle
              cx="24" cy="24" r="19"
              fill="none"
              stroke="rgba(255,184,107,.12)"
              strokeWidth="3"
            />
            {/* Progress ring */}
            <circle
              cx="24" cy="24" r="19"
              fill="none"
              stroke="var(--orange)"
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={offset}
              transform="rotate(-90 24 24)"
              style={{ transition: "stroke-dashoffset 0.5s ease" }}
            />
          </svg>
          <div className="flame-value">
            <Image src={iconSrc} alt={statusLabel} title={statusLabel} width={30} height={30} style={{ objectFit: "contain" }} unoptimized className="streak-flame" draggable={false} />
          </div>
          {shieldCount > 0 && (
            <span
              className="streak-shield-count"
              title={`${shieldCount} escudo${shieldCount === 1 ? "" : "s"} de streak`}
              aria-label={`${shieldCount} escudo${shieldCount === 1 ? "" : "s"} de streak`}
            >
              <span>{shieldCount}</span>
            </span>
          )}
        </div>
        <div className="flex flex-col">
          <span className="font-mono text-sm font-bold leading-tight text-[var(--orange)]">{dayLabel}</span>
          <span className="text-[10px] leading-tight text-[var(--text-faint)]">{t("dashboard.streakLabel", "sequência")}</span>
        </div>
      </div>

      {tipPos &&
        createPortal(
          <div
            id="streak-tooltip"
            role="status"
            className="streak-balloon"
            style={{ top: tipPos.top, left: tipPos.left }}
          >
            <span className="streak-balloon__tail" style={{ left: tipPos.tail }} />
            <span className="streak-balloon__label">{statusLabel}</span>
          </div>,
          document.body,
        )}
    </>
  );
}
