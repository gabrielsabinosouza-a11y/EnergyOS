"use client";
import { MonthlyWeeksOverview } from "@/components/planning/MonthlyWeeksOverview";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { WeeklyPlan, WeeklyPlanItem, Category, Goal, PlanRepeatType } from "@/types";
import { api } from "@/lib/api-client";
import type { GoalLogAction } from "@/lib/db/goal-logs";
import {
  addDays,
  addMonths,
  addYears,
  formatLocalDate,
  monthRange,
  todayIso,
  viewLabel,
  weekRange,
  yearRange,
} from "@/lib/planning/dates";
import type { OrbitChip } from "@/lib/planning/year-orbit";
import { AppShell } from "@/components/app-shell";
import { useAuthRedirect } from "@/lib/auth-context";
import { useLanguage } from "@/lib/language-context";
import { PlanningToolbar } from "@/components/planning/PlanningToolbar";
import { MonthView } from "@/components/planning/MonthView";
import { WeekView } from "@/components/planning/WeekView";
import { DayView } from "@/components/planning/DayView";
import { PlanDialog } from "@/components/planning/PlanDialog";
import { PlanRow } from "@/components/planning/PlanRow";
import type { GoogleCalendarEvent, CalendarSyncState } from "@/components/planning/google-events";
import { Modal } from "@/components/modal";
import { Button } from "@/components/ui";
import { CalendarDays, CalendarSync, TriangleAlert } from "lucide-react";
import { RewardClaimModal } from "@/components/reward-claim-modal";
import { PLANNER_TASK_REWARD } from "@/lib/daily-limits";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { scheduleReminder, createPermissionPromptHandler } from "@/lib/notifications";

// Three.js is heavy — only downloaded when the user opens the "Ano" view.
function YearLoadingFallback() {
  const { t } = useLanguage();
  return (
    <div className="grid h-full min-h-[300px] place-items-center rounded-2xl border border-[var(--border-subtle)] bg-[#020306]">
      <p className="font-mono text-[11px] tracking-[0.18em] text-white/40">{t("planner.loadingYear", "CARREGANDO ANO…")}</p>
    </div>
  );
}

const YearOrbitView = dynamic(
  () => import("@/components/planning/YearOrbitView").then((m) => m.YearOrbitView),
  {
    ssr: false,
    loading: () => <YearLoadingFallback />,
  },
);

type View = "month" | "week" | "day" | "year";

// Quick-add chips (Ano view) → plan category name heuristics.
const CHIP_CATEGORY_PATTERNS: Record<OrbitChip, RegExp> = {
  marco: /marco|meta|goal|marco/i,
  evento: /evento|reuni|meeting|compromisso|encontro/i,
  tarefa: /tarefa|task|outros|geral|pessoal/i,
};
type PlanFormValues = {
  planDate?: string | null;
  title: string;
  categoryId?: number;
  startTime?: string | null;
  endTime?: string | null;
  repeatType: PlanRepeatType;
  repeatDays: number[];
  repeatEndType: "never" | "date" | "count";
  repeatEndCount: number | null;
  repeatUntil: string | null;
  reminderOffsetMin: number | null;
};

// Permission state
const PERMISSION_KEY = "energyos_notifications_prompted";
const DENIED_KEY = "energyos_notifications_denied";

declare global {
  interface Window {
    /** Timeouts de lembrete agendados pelo Planejamento (para cleanup). */
    __energyos_reminder_timeouts__?: Map<number, ReturnType<typeof setTimeout>>;
  }
}

function planKey(plan: WeeklyPlanItem): string {
  if (plan.seriesId !== null) {
    const dateStr = plan.planDate ?? "unscheduled";
    return `series:${plan.seriesId}:${dateStr}`;
  }
  return `plan:${plan.id}`;
}

function mergePlans(existing: WeeklyPlanItem[], incoming: WeeklyPlanItem[]): WeeklyPlanItem[] {
  const plans = new Map<string, WeeklyPlanItem>();
  for (const plan of incoming) plans.set(planKey(plan), plan);
  for (const plan of existing) {
    const key = planKey(plan);
    if (!plans.has(key)) plans.set(key, plan);
  }
  return [...plans.values()];
}

function fromWeeklyPlan(plan: WeeklyPlan): WeeklyPlanItem {
  return {
    id: plan.id,
    seriesId: null,
    planDate: plan.planDate,
    title: plan.title,
    categoryId: plan.categoryId,
    category: plan.category,
    iconType: null,
    iconValue: null,
    color: plan.category.color,
    note: null,
    completedAt: plan.completedAt ?? null,
    skipped: false,
    startTime: plan.startTime ?? null,
    endTime: plan.endTime ?? null,
    durationMinutes: null,
    repeatType: null,
    repeatDays: null,
    isRecurring: false,
    reminderOffsetMin: plan.reminderOffsetMin,
  };
}

function monthGridRange(month: { start: string; end: string }) {
  return { start: weekRange(month.start).start, end: weekRange(month.end).end };
}

/** Mesma regra do card "Metas Ativas": concluída quando o progresso alcança o alvo. */
function isGoalDone(goal: Goal): boolean {
  return goal.targetValue > 0 && goal.currentValue >= goal.targetValue;
}

export default function PlanningPage() {
  const { user } = useAuthRedirect({ ifGuest: "/" });
  const { t } = useLanguage();
  const [view, setView] = useState<View>("week");
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const planningDate = selectedDate ?? "2026-01-05";
  const dateReady = selectedDate !== null;
  const [tasks, setTasks] = useState<WeeklyPlanItem[]>([]);
  const tasksRef = useRef(tasks);
  const mutationVersion = useRef(0);
  const [categories, setCategories] = useState<Category[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const goalsRef = useRef(goals);
  const [goalDeadlinesError, setGoalDeadlinesError] = useState<string | null>(null);
  const [plansError, setPlansError] = useState<string | null>(null);
  const [googleEvents, setGoogleEvents] = useState<GoogleCalendarEvent[]>([]);
  const [calendarSync, setCalendarSync] = useState<CalendarSyncState | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; error: boolean } | null>(null);
  const [rewardModal, setRewardModal] = useState<{ coins: number; xp: number; baseXp: number; balance?: number } | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorSession, setEditorSession] = useState(0);
  const [editingPlan, setEditingPlan] = useState<WeeklyPlanItem | null>(null);
  const [editorDate, setEditorDate] = useState<string | null>(null);
  const [editorStartTime, setEditorStartTime] = useState<string | undefined>();
  const [editorEndTime, setEditorEndTime] = useState<string | undefined>();
  const [deleteTarget, setDeleteTarget] = useState<WeeklyPlanItem | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const deleteLoadingRef = useRef(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [navDirection, setNavDirection] = useState<"next" | "prev" | "zoom" | null>(null);
  const reduced = useReducedMotion();

  // Permission prompt for notifications
  const [showPermissionPrompt] = useState<((onApprove: () => void) => void) | null>(
    () => createPermissionPromptHandler(),
  );

  const updateTasks = useCallback((updater: (current: WeeklyPlanItem[]) => WeeklyPlanItem[]) => {
    const next = updater(tasksRef.current);
    tasksRef.current = next;
    setTasks(next);
  }, []);
  const updateGoalState = useCallback((updater: (current: Goal[]) => Goal[]) => {
    const next = updater(goalsRef.current);
    goalsRef.current = next;
    setGoals(next);
  }, []);
  const announce = useCallback((message: string, error = false) => setFeedback({ message, error }), []);
  const month = useMemo(() => monthRange(planningDate), [planningDate]);
  const week = useMemo(() => weekRange(planningDate), [planningDate]);
  const monthRangeVisible = useMemo(() => monthGridRange(month), [month]);
  const year = useMemo(() => yearRange(planningDate), [planningDate]);
  const dataRange = view === "day" ? week : view === "year" ? year : monthRangeVisible;
  // Cache of already-fetched ranges → mutationVersion at fetch time. Switching
  // Ano → Mês → Ano reuses the merged `tasks` state instead of refetching.
  const plansCache = useRef(new Map<string, number>());

  useEffect(() => {
    if (!feedback) return;
    const timeout = window.setTimeout(() => setFeedback(null), 4000);
    return () => window.clearTimeout(timeout);
  }, [feedback]);

  useEffect(() => {
    if (!user || !dateReady) return;
    const cacheKey = `${user.uid}|${dataRange.start}|${dataRange.end}`;
    if (plansCache.current.get(cacheKey) === mutationVersion.current) return;
    let current = true;
    const requestVersion = mutationVersion.current;
    Promise.all([
      // Uma única chamada por período — a visão "Ano" cobre ~53 semanas.
      api.getWeeklyPlansRange(dataRange.start, dataRange.end),
      // Tarefas sem data não pertencem a nenhuma semana: vêm em uma lista própria.
      api.getUnscheduledWeeklyPlans(),
    ])
      .then(([scheduled, unscheduled]) => {
        if (!current) return;
        if (requestVersion !== mutationVersion.current) return;
        setPlansError(null);
        plansCache.current.set(cacheKey, mutationVersion.current);
        // Planos agendados do período + tarefas sem data (que não têm semana).
        const incoming = [
          ...scheduled.filter((plan) =>
            !plan.planDate || (plan.planDate >= dataRange.start && plan.planDate <= dataRange.end)
          ),
          ...unscheduled,
        ];
        updateTasks((existing) => mergePlans(
          // Mantém as tarefas sem data (não têm semana) e o que está fora do período.
          existing.filter((plan) => !plan.planDate || plan.planDate < dataRange.start || plan.planDate > dataRange.end),
          incoming,
        ));
      })
      .catch(() => {
        if (current) {
          setPlansError(t("planner.loadPlansError", "Não foi possível carregar os planos deste período."));
        }
      });
    return () => { current = false; };
  }, [dataRange.end, dataRange.start, dateReady, updateTasks, user]);

  useEffect(() => {
    if (selectedDate !== null) return;
    const timer = window.setTimeout(() => setSelectedDate(todayIso()), 0);
    return () => window.clearTimeout(timer);
  }, [selectedDate]);

  useEffect(() => {
    if (!user) return;
    let current = true;
    api.getCategories()
      .then((res) => {
        if (current) setCategories(res.categories || []);
      })
      .catch(() => {
        if (current) announce(t("planner.loadCategoriesError", "Não foi possível carregar as categorias dos planos."), true);
      });
    return () => { current = false; };
  }, [announce, user]);

  useEffect(() => {
    if (!user || (view !== "month" && view !== "year")) return;
    let current = true;
    api.getGoals()
      .then((bundles) => {
        if (!current) return;
        // Mesma fonte do card "Metas Ativas" do Dashboard (/api/goals): guarda
        // as metas completas para o painel do dia e para os marcadores do ano.
        const loadedGoals = Array.isArray(bundles)
          ? bundles.flatMap((bundle) => (bundle?.goal ? [bundle.goal] : []))
          : [];
        goalsRef.current = loadedGoals;
        setGoals(loadedGoals);
        setGoalDeadlinesError(null);
      })
      .catch(() => {
        if (current) setGoalDeadlinesError(t("planner.loadDeadlinesError", "Não foi possível carregar os prazos das metas."));
      });
    return () => { current = false; };
  }, [user, view]);

  // Prazos ativos derivados da mesma lista de metas (atualiza ao concluir/reabrir).
  const goalDeadlines = useMemo(
    () =>
      goals.flatMap((goal) =>
        goal.deadline && !isGoalDone(goal) ? [{ date: goal.deadline, title: goal.title }] : [],
      ),
    [goals],
  );

  // Auto-schedule reminders for all plans
  useEffect(() => {
    if (!user) return;
    const now = new Date();

    tasks.forEach((plan) => {
      // Skip if already completed, has no reminder, no start time, or no date
      if (plan.completedAt || plan.skipped || !plan.reminderOffsetMin || plan.reminderOffsetMin <= 0) return;
      if (!plan.startTime || !plan.planDate) return;

      // Calculate plan start time in America/Sao_Paulo timezone
      const [hours, minutes] = plan.startTime.split(":").map(Number);
      const [year, monthNumber, day] = plan.planDate.split("-").map(Number);
      const planTimeSP = new Date(year, monthNumber - 1, day, hours, minutes, 0, 0);

      // Calculate reminder time
      const reminderTime = new Date(planTimeSP.getTime() - plan.reminderOffsetMin * 60000);

      // Calculate delay
      const delayMs = reminderTime.getTime() - now.getTime();
      if (delayMs > 0 && delayMs < 24 * 60 * 60 * 1000) { // Max 24 hours
        const timeoutId = setTimeout(() => {
          if (typeof window === "undefined") return;

          // Create notification
          const notificationId = `reminder-${plan.id}-${plan.planDate}-${plan.reminderOffsetMin}`;

          // Dispatch custom event for toast
          const event = new CustomEvent("energyosReminder", {
            detail: { plan, type: "reminder", action: "planStart", id: notificationId },
          });
          window.dispatchEvent(event);

          // Send to service worker
          if ("serviceWorker" in navigator) {
            navigator.serviceWorker.ready.then((registration) => {
              registration.active?.postMessage({
                type: "REMINDER",
                title: t("planner.reminderTitle", "Próxima etapa: ") + plan.title,
                body: plan.startTime ? t("planner.reminderBody", "Começa agora em ") + plan.startTime : plan.planDate,
                tag: notificationId,
                url: "/planner",
              });
            }).catch(() => {});
          }
        }, delayMs);

        // Store timeout for cleanup
        if (!window.__energyos_reminder_timeouts__) {
          window.__energyos_reminder_timeouts__ = new Map();
        }
        window.__energyos_reminder_timeouts__.set(plan.id, timeoutId);
      }
    });

    // Cleanup
    return () => {
      if (window.__energyos_reminder_timeouts__) {
        window.__energyos_reminder_timeouts__.forEach((timeoutId) => clearTimeout(timeoutId));
        window.__energyos_reminder_timeouts__.clear();
      }
    };
  }, [tasks, user]);

  const openCreate = useCallback((date?: string | null, minutes?: number) => {
    setEditorSession((session) => session + 1);
    setEditingPlan(null);
    setEditorDate(date ?? selectedDate ?? todayIso());
    if (minutes !== undefined) {
      setEditorStartTime(`${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`);
      const end = Math.min(minutes + 60, 23 * 60 + 59);
      setEditorEndTime(`${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`);
    } else {
      setEditorStartTime(undefined);
      setEditorEndTime(undefined);
    }
    setEditorOpen(true);
  }, [selectedDate]);

  const openEdit = useCallback((plan: WeeklyPlanItem) => {
    setEditorSession((session) => session + 1);
    setEditingPlan(plan);
    setSelectedDate(plan.planDate ?? todayIso());
    setEditorDate(plan.planDate ?? null);
    setEditorStartTime(undefined);
    setEditorEndTime(undefined);
    setEditorOpen(true);
  }, []);

  const closeEditor = useCallback(() => {
    setEditorOpen(false);
    setEditingPlan(null);
  }, []);

  useEffect(() => {
    if (view !== "day") return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const active = document.activeElement;
      if (!active) return;
      const tagName = active.tagName.toLowerCase();
      if (tagName === "input" || tagName === "textarea" || active.getAttribute("role") === "dialog") return;
      if (event.key === "n" || event.key === "N") {
        event.preventDefault();
        openCreate(planningDate);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [openCreate, planningDate, view]);

  // Google Calendar (read-only): eventos externos do período visível.
  useEffect(() => {
    if (!user || !dateReady) return;
    let current = true;
    api.getCalendarEvents(dataRange.start, dataRange.end)
      .then((res) => {
        if (!current) return;
        setGoogleEvents(res.events);
        setCalendarSync(res.sync);
      })
      .catch(() => {
        if (!current) return;
      });
    return () => { current = false; };
  }, [dataRange.end, dataRange.start, dateReady, user]);

  const inRange = (start: string, end: string) => (plan: WeeklyPlanItem) =>
    plan.planDate && plan.planDate >= start && plan.planDate <= end;
  const weekTasks = useMemo(() => tasks.filter(inRange(week.start, week.end)), [tasks, week.end, week.start]);
  const monthGridTasks = useMemo(
    () => tasks.filter(inRange(monthRangeVisible.start, monthRangeVisible.end)),
    [monthRangeVisible.end, monthRangeVisible.start, tasks],
  );
  const yearTasks = useMemo(
    () => tasks.filter(inRange(year.start, year.end)),
    [tasks, year.end, year.start],
  );
  const dayTasks = useMemo(() => tasks.filter((plan) => plan.planDate === planningDate), [planningDate, tasks]);

  // Unscheduled tasks (tasks without a date)
  const unscheduledTasks = useMemo(() => tasks.filter((plan) => !plan.planDate), [tasks]);
  const importantDays = useMemo(() => {
    const result = new Map<string, string[]>();
    for (const goal of goalDeadlines) {
      const reasons = result.get(goal.date) ?? [];
      reasons.push(t("planner.goalDeadline", "Prazo da meta: ") + goal.title);
      result.set(goal.date, reasons);
    }
    return result;
  }, [goalDeadlines]);

  const handlePrev = useCallback(() => {
    setNavDirection("prev");
    if (view === "month") setSelectedDate(addMonths(month.start, -1));
    else if (view === "year") setSelectedDate(addYears(planningDate, -1));
    else if (view === "week") setSelectedDate(addDays(planningDate, -7));
    else setSelectedDate(addDays(planningDate, -1));
  }, [month.start, planningDate, view]);
  const handleNext = useCallback(() => {
    setNavDirection("next");
    if (view === "month") setSelectedDate(addMonths(month.start, 1));
    else if (view === "year") setSelectedDate(addYears(planningDate, 1));
    else if (view === "week") setSelectedDate(addDays(planningDate, 7));
    else setSelectedDate(addDays(planningDate, 1));
  }, [month.start, planningDate, view]);
  const handleToday = useCallback(() => {
    setNavDirection("zoom");
    setSelectedDate(todayIso());
  }, []);

  const savePlan = useCallback(async (
    plan: WeeklyPlanItem | null,
    values: PlanFormValues,
    scope?: "occurrence" | "series",
  ) => {
    if (plan?.seriesId !== null && plan?.seriesId !== undefined) {
      if (scope === "series") {
        await api.updateWeeklyPlanSeries(plan.seriesId, {
          title: values.title,
          categoryId: values.categoryId ?? plan.categoryId,
          startTime: values.startTime,
          reminderOffsetMin: values.reminderOffsetMin,
          repeatType: values.repeatType,
          repeatDays: values.repeatType === "weekly" ? values.repeatDays : values.repeatType === "interval" ? plan.repeatDays ?? [] : [],
          repeatInterval: values.repeatType === "interval" ? plan.repeatInterval : 1,
          startDate: values.repeatType !== "once"
            ? plan.seriesStartDate ?? plan.planDate ?? values.planDate ?? todayIso()
            : plan.planDate ?? plan.seriesStartDate ?? values.planDate ?? todayIso(),
          endType: values.repeatType !== "once" ? values.repeatEndType : "never",
          endDate: values.repeatType !== "once" ? values.repeatUntil : null,
          endCount: values.repeatType !== "once" ? values.repeatEndCount : null,
          durationMinutes: plan.durationMinutes,
        });
      } else {
        if (!plan.planDate) {
          announce(t("planner.occurrenceNoDate", "Esta ocorrência recorrente não tem data definida."), true);
          return;
        }
        await api.updatePlanOccurrenceOverride(plan.seriesId, plan.planDate, {
          title: values.title,
          ...(values.categoryId !== undefined && values.categoryId !== plan.categoryId
            ? { categoryId: values.categoryId }
            : {}),
          startTime: values.startTime,
          reminderOffsetMin: values.reminderOffsetMin,
        });
      }
      mutationVersion.current += 1;
      if (scope === "series") {
        const scheduled = await api.getWeeklyPlansRange(dataRange.start, dataRange.end);
        const incoming = scheduled.filter((item) =>
          !item.planDate || (item.planDate >= dataRange.start && item.planDate <= dataRange.end)
        );
        updateTasks((current) => mergePlans(
          current.filter((item) => !item.planDate || item.planDate < dataRange.start || item.planDate > dataRange.end),
          incoming,
        ));
      } else {
        const category = categories.find((item) => item.id === values.categoryId) ?? plan.category;
        updateTasks((current) => current.map((item) =>
          item.seriesId === plan.seriesId && item.planDate === plan.planDate
            ? {
                ...item,
                title: values.title,
                categoryId: values.categoryId ?? item.categoryId,
                category,
                startTime: values.startTime ?? null,
                reminderOffsetMin: values.reminderOffsetMin,
              }
            : item
        ));
      }
      announce(scope === "series" ? t("planner.seriesUpdated", "Série atualizada.") : t("planner.occurrenceUpdated", "Ocorrência atualizada."));
      return;
    }

    if (plan) {
      if (values.repeatType === "weekly") {
        if (!values.planDate) {
          announce(t("planner.chooseWeeklyDate", "Escolha uma data para a repetição semanal."), true);
          return;
        }
        await api.convertWeeklyPlanToSeries(plan.id, {
          title: values.title,
          categoryId: values.categoryId ?? plan.categoryId,
          repeatDays: values.repeatDays,
          startTime: values.startTime,
          durationMinutes: values.startTime && values.endTime
            ? Math.round((Date.parse(`1970-01-01T${values.endTime}:00Z`) - Date.parse(`1970-01-01T${values.startTime}:00Z`)) / 60_000)
            : null,
          startDate: values.planDate,
          endType: values.repeatEndType,
          endDate: values.repeatUntil,
          endCount: values.repeatEndCount,
          reminderOffsetMin: values.reminderOffsetMin,
        });
        mutationVersion.current += 1;
        const scheduled = await api.getWeeklyPlansRange(dataRange.start, dataRange.end);
        const incoming = scheduled.filter((item) =>
          !item.planDate || (item.planDate >= dataRange.start && item.planDate <= dataRange.end)
        );
        updateTasks((current) => mergePlans(
          current.filter((item) => !item.planDate || item.planDate < dataRange.start || item.planDate > dataRange.end),
          incoming,
        ));
        announce(t("planner.convertedToWeeklySeries", "Plano convertido em série semanal."));
        return;
      }
      const { plan: updated } = await api.updateWeeklyPlan(plan.id, {
        title: values.title,
        categoryId: values.categoryId ?? plan.categoryId,
        planDate: values.planDate as string | null | undefined,
        startTime: values.startTime,
        endTime: values.endTime,
        reminderOffsetMin: values.reminderOffsetMin,
      });
      mutationVersion.current += 1;
      updateTasks((current) => current.map((item) => item.seriesId === null && item.id === plan.id
        ? fromWeeklyPlan(updated)
        : item));
      announce(t("planner.planUpdated", "Plano atualizado."));
      return;
    }

    // Weekly recurrence requires an anchor date (the rule generates occurrences from it)
    if (values.repeatType === "weekly") {
      if (!values.planDate) {
        announce("Escolha uma data para a repetição semanal.", true);
        return;
      }
      await api.createWeeklyPlanSeries({
        title: values.title,
        categoryId: values.categoryId,
        repeatType: "weekly",
        repeatDays: values.repeatDays,
        startTime: values.startTime,
        durationMinutes: values.startTime && values.endTime
          ? Math.round((Date.parse(`1970-01-01T${values.endTime}:00Z`) - Date.parse(`1970-01-01T${values.startTime}:00Z`)) / 60_000)
          : null,
        startDate: values.planDate,
        endType: values.repeatEndType,
        endDate: values.repeatUntil,
        endCount: values.repeatEndCount,
        timezone: "America/Sao_Paulo",
        reminderOffsetMin: values.reminderOffsetMin,
      });
      mutationVersion.current += 1;
      const scheduled = await api.getWeeklyPlansRange(dataRange.start, dataRange.end);
      const incoming = scheduled.filter((item) =>
        !item.planDate || (item.planDate >= dataRange.start && item.planDate <= dataRange.end)
      );
      updateTasks((current) => mergePlans(
        // Mantém as tarefas sem data (não têm semana) e o que está fora do período.
        current.filter((item) => !item.planDate || item.planDate < dataRange.start || item.planDate > dataRange.end),
        incoming,
      ));
      announce(t("planner.recurringPlanCreated", "Plano recorrente criado."));
      return;
    }

    const { plan: created } = await api.createWeeklyPlan({
      planDate: values.planDate,
      title: values.title,
      categoryId: values.categoryId,
      startTime: values.startTime,
      endTime: values.endTime,
      reminderOffsetMin: values.reminderOffsetMin,
    });
    mutationVersion.current += 1;
    updateTasks((current) => mergePlans(current, [fromWeeklyPlan(created)]));
    announce(t("planner.planCreated", "Plano criado."));
  }, [announce, categories, dataRange.end, dataRange.start, updateTasks]);

  // Quick-add from the "Ano" orbit panel: same savePlan/createWeeklyPlan path
  // as the PlanDialog — one-time plan on the selected date, optional time.
  const quickAddPlan = useCallback(async (input: {
    date: string;
    title: string;
    startTime?: string | null;
    chip: OrbitChip;
  }) => {
    const match = categories.find((c) => CHIP_CATEGORY_PATTERNS[input.chip].test(c.name));
    const fallback = categories.find((c) => c.name.toLowerCase() === "outros") ?? categories[0];
    const categoryId = (match ?? fallback)?.id;
    await savePlan(null, {
      planDate: input.date,
      title: input.title,
      categoryId,
      startTime: input.startTime ?? null,
      endTime: null,
      repeatType: "once",
      repeatDays: [],
      repeatEndType: "never",
      repeatEndCount: null,
      repeatUntil: null,
      reminderOffsetMin: null,
    });
  }, [categories, savePlan]);

  const completionRequests = useRef(new Map<string, Promise<{ xpAwarded: number; coinsAwarded: number; balance?: number }>>());
  const completionSequence = useRef(new Map<string, number>());
  const confirmedCompletion = useRef(new Map<string, string | null>());

  const togglePlan = useCallback((plan: WeeklyPlanItem, completed: boolean): Promise<{ xpAwarded: number; coinsAwarded: number; balance?: number }> => {
    const key = planKey(plan);
    const matches = (item: WeeklyPlanItem) => planKey(item) === key;
    if (!confirmedCompletion.current.has(key)) {
      confirmedCompletion.current.set(key, tasksRef.current.find(matches)?.completedAt ?? null);
    }
    const sequence = (completionSequence.current.get(key) ?? 0) + 1;
    completionSequence.current.set(key, sequence);
    // Invalida leituras em voo: uma resposta antiga (sem a conclusão) não pode
    // sobrescrever a atualização otimista da ocorrência.
    mutationVersion.current += 1;
    updateTasks((current) => current.map((item) => matches(item)
      ? { ...item, completedAt: completed ? new Date().toISOString() : null, skipped: false }
      : item));

    const previous = completionRequests.current.get(key) ?? Promise.resolve();
    const request = previous.catch(() => ({ xpAwarded: 0, coinsAwarded: 0 })).then(async () => {
      try {
        let result: { xpAwarded: number; coinsAwarded: number; balance?: number };
        if (plan.seriesId !== null && plan.planDate) {
          result = await api.setPlanOccurrenceCompleted(plan.seriesId, plan.planDate, completed);
        } else {
          result = await api.setWeeklyPlanCompleted(plan.id, completed);
        }
        mutationVersion.current += 1;
        confirmedCompletion.current.set(key, completed ? new Date().toISOString() : null);
        return result;
      } catch (error) {
        if (completionSequence.current.get(key) === sequence) {
          const confirmed = confirmedCompletion.current.get(key) ?? null;
          updateTasks((current) => current.map((item) => matches(item)
            ? { ...item, completedAt: confirmed, skipped: false }
            : item));
        }
        throw error;
      }
    });
    completionRequests.current.set(key, request);
    const cleanup = () => {
      if (completionRequests.current.get(key) === request) completionRequests.current.delete(key);
    };
    void request.then(cleanup, cleanup);
    return request;
  }, [updateTasks]);

  const handleToggleCompleted = useCallback(async (plan: WeeklyPlanItem, completed: boolean) => {
    try {
      const reward = await togglePlan(plan, completed);
      if (reward.xpAwarded > 0 || reward.coinsAwarded > 0) {
        setRewardModal({
          xp: reward.xpAwarded,
          baseXp: PLANNER_TASK_REWARD.xp,
          coins: reward.coinsAwarded,
          balance: reward.balance,
        });
        announce(`+${reward.xpAwarded} XP ${t("planner.rewardAnd", "e")} +${reward.coinsAwarded} ${t("planner.coins", "moedas")}!`);
        window.dispatchEvent(new Event("energyos:achievements-changed"));
      } else if (!completed) {
        announce(t("planner.planReopened", "Plano reaberto."));
      }
    } catch {
      announce(t("planner.toggleError", "Não foi possível atualizar o plano. Tente novamente."), true);
    }
  }, [announce, togglePlan]);

  /**
   * Check-off direto de meta no painel do planejador. Persiste pelo mesmo
   * endpoint dos cards "Metas Ativas" (POST /api/goal-logs) e mantém o estado
   * otimista local — o servidor devolve o progresso real derivado dos logs.
   */
  const toggleGoalCompleted = useCallback(async (goal: Goal) => {
    const goalId = goal.id;
    const previous = goalsRef.current.find((item) => item.id === goalId) ?? goal;
    const done = isGoalDone(previous);
    const action: GoalLogAction = done ? "reset" : "set";
    const optimisticValue = done ? 0 : previous.targetValue;

    updateGoalState((current) =>
      current.map((item) =>
        item.id === goalId
          ? {
              ...item,
              currentValue: optimisticValue,
              completedAt: optimisticValue >= item.targetValue
                ? item.completedAt ?? new Date().toISOString()
                : null,
            }
          : item,
      ),
    );

    try {
      const result = await api.postGoalLog({
        goalId,
        action,
        ...(done ? {} : { amount: previous.targetValue }),
      });
      if (result.goal) {
        updateGoalState((current) =>
          current.map((item) => (item.id === goalId ? { ...item, ...result.goal } : item)),
        );
      }
      if (result.xpAwarded > 0 || result.coinsAwarded > 0) {
        setRewardModal({
          xp: result.xpAwarded,
          baseXp: result.xpAwarded,
          coins: result.coinsAwarded,
        });
        announce(`+${result.xpAwarded} XP ${t("planner.rewardAnd", "e")} +${result.coinsAwarded} ${t("planner.coins", "moedas")}!`);
        window.dispatchEvent(new Event("energyos:achievements-changed"));
      } else if (done) {
        announce(t("planner.goalReopened", "Meta reaberta."));
      } else {
        announce(t("planner.goalCompleted", "Meta concluída!"));
      }
    } catch (error) {
      updateGoalState((current) =>
        current.map((item) => (item.id === goalId ? previous : item)),
      );
      announce(
        error instanceof Error ? error.message : t("planner.goalToggleError", "Não foi possível atualizar a meta."),
        true,
      );
    }
  }, [announce, t, updateGoalState]);

  const requestDelete = useCallback((plan: WeeklyPlanItem) => {
    setDeleteTarget(plan);
    setDeleteError(null);
  }, []);

  const closeDelete = useCallback(() => {
    if (deleteLoadingRef.current) return;
    setDeleteTarget(null);
    setDeleteError(null);
  }, []);

  const confirmDelete = useCallback(async (scope?: "occurrence" | "series") => {
    if (!deleteTarget || deleteLoading) return;
    deleteLoadingRef.current = true;
    setDeleteLoading(true);
    setDeleteError(null);
    try {
      if (deleteTarget.seriesId !== null) {
        if (scope === "series") await api.deleteWeeklyPlanSeries(deleteTarget.seriesId);
        else if (deleteTarget.planDate) {
          await api.skipPlanOccurrence(deleteTarget.seriesId, deleteTarget.planDate);
        }
      } else {
        await api.deleteWeeklyPlan(deleteTarget.id);
      }
      mutationVersion.current += 1;
      updateTasks((current) => current.filter((plan) => (
        deleteTarget.seriesId !== null && scope === "series"
          ? plan.seriesId !== deleteTarget.seriesId
          : planKey(plan) !== planKey(deleteTarget)
      )));
      setDeleteTarget(null);
      announce(scope === "series" ? t("planner.seriesDeleted", "Série excluída.") : t("planner.planDeleted", "Plano excluído."));
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : t("planner.deleteError", "Não foi possível excluir o plano."));
    } finally {
      deleteLoadingRef.current = false;
      setDeleteLoading(false);
    }
  }, [announce, deleteLoading, deleteTarget, updateTasks]);

  const headerLabel = viewLabel(planningDate, view);
  const monthTitle = formatLocalDate(month.start, { month: "long", year: "numeric" });
  const selectMonthDate = useCallback((date: string) => setSelectedDate(date), []);
  const navigateMonthDate = useCallback((date: string, direction: "prev" | "next") => {
    setNavDirection(direction);
    setSelectedDate(date);
  }, []);

  if (!selectedDate) {
    return <AppShell><div className="planner-root px-4 pt-4 sm:px-6 sm:pt-6" aria-label={t("planner.loading", "Carregando planejamento")} aria-busy="true"><div className="h-11 animate-pulse rounded-xl bg-[var(--bg-surface)]" /><div className="mt-4 h-64 animate-pulse rounded-2xl bg-[var(--bg-surface)]" /></div></AppShell>;
  }

  return (
    <AppShell>
      <div className={`planner-root flex h-full min-h-0 flex-col ${view === "week" ? "planner-week-root" : ""}`}>
        <div className="shrink-0 px-4 pt-4 sm:px-6 sm:pt-6">
          <PlanningToolbar
            view={view}
            label={headerLabel}
            title={view === "month" ? monthTitle : undefined}
            onPrev={handlePrev}
            onNext={handleNext}
            onToday={handleToday}
            onViewChange={setView}
          />
        </div>

        <div className={`flex flex-col px-4 pt-3 sm:px-6 ${view === "week" ? "flex-none gap-4" : "min-h-0 flex-1 gap-3"}`}>
          {calendarSync?.connected && !calendarSync.enabled ? (
            <p className="flex items-center gap-1.5 rounded-lg border border-amber-400/25 bg-amber-400/[.07] px-3 py-1.5 text-[11px] text-amber-200" role="status">
              <TriangleAlert size={12} aria-hidden />
              {t("planner.googleSyncPaused", "Sincronização com Google Calendar pausada — ative em Configurações.")}
            </p>
          ) : null}
          {calendarSync?.connected && calendarSync.enabled && calendarSync.lastSyncError ? (
            <p className="flex items-center gap-1.5 rounded-lg border border-red-400/25 bg-red-400/[.07] px-3 py-1.5 text-[11px] text-red-200" role="alert">
              <TriangleAlert size={12} aria-hidden />
              {t("planner.googleSyncError", "Falha na sincronização com o Google Calendar — nova tentativa no próximo ciclo.")}
            </p>
          ) : null}
          {calendarSync?.connected && calendarSync.enabled && !calendarSync.lastSyncError ? (
            <p className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wide text-[var(--text-faint)]" role="status">
              <CalendarSync size={11} className="text-cyan-300" aria-hidden />
              {t("planner.googleSynced", "Google Calendar sincronizado")}
            </p>
          ) : null}
          {plansError && view !== "week" ? (
            <p className="rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs text-red-400" role="alert">
              {plansError}
            </p>
          ) : null}
          <AnimatePresence mode="wait">
            {view === "month" && (
              <motion.div
                key="month"
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
                animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
                transition={{ duration: reduced ? 0 : 0.18, ease: "easeOut" }}
                className="flex min-h-0 flex-1 flex-col"
              >
                <MonthView
                  monthRange={month}
                  plans={monthGridTasks}
                  selectedDate={selectedDate}
                  navigationDirection={navDirection}
                  importantDays={importantDays}
                  importantDaysError={goalDeadlinesError}
                  plansError={plansError}
                  onDateSelect={selectMonthDate}
                  onMonthNavigate={navigateMonthDate}
                  onPrevMonth={handlePrev}
                  onNextMonth={handleNext}
                  onPlanCreate={openCreate}
                  onToggleCompleted={handleToggleCompleted}
                  onEditPlan={openEdit}
                  onDeletePlan={requestDelete}
                  googleEvents={googleEvents}
                />
              </motion.div>
            )}
            {view === "week" && (
              <motion.div
                key="week"
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
                animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
                transition={{ duration: reduced ? 0 : 0.18, ease: "easeOut" }}
                className="flex flex-none flex-col gap-4 pb-4"
              >
                <WeekView
                  weekRange={week}
                  plans={weekTasks}
                  googleEvents={googleEvents}
                  selectedDate={planningDate}
                  onDateSelect={(date) => {
                    setSelectedDate(date);
                  }}
                  onPlanCreate={openCreate}
                  onToggleCompleted={handleToggleCompleted}
                  onEditPlan={openEdit}
                  onDeletePlan={requestDelete}
                />
                <MonthlyWeeksOverview
                  monthStart={month.start}
                  monthEnd={month.end}
                  plans={monthGridTasks}
                  googleEvents={googleEvents}
                  selectedDate={planningDate}
                  onDateSelect={(date) => {
                    setSelectedDate(date);
                  }}
                  onPlanCreate={openCreate}
                />
              </motion.div>
            )}
            {view === "day" && (
              <motion.div
                key="day"
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: 6 }}
                animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
                transition={{ duration: reduced ? 0 : 0.18, ease: "easeOut" }}
                className="flex min-h-0 flex-1 flex-col"
              >
                <DayView
                  date={selectedDate}
                  plans={dayTasks}
                  googleEvents={googleEvents}
                  onToggleCompleted={handleToggleCompleted}
                  onEditPlan={openEdit}
                  onDeletePlan={requestDelete}
                  onPlanCreate={openCreate}
                />
              </motion.div>
            )}
            {view === "year" && (
              <motion.div
                key="year"
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
                animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
                transition={{ duration: reduced ? 0 : 0.18, ease: "easeOut" }}
                className="-mx-4 -mt-3 flex min-h-0 flex-1 flex-col sm:-mx-6"
              >
                <YearOrbitView
                  year={Number(year.start.slice(0, 4))}
                  plans={yearTasks}
                  googleEvents={googleEvents}
                  milestones={goalDeadlines}
                  goals={goals}
                  goalDeadlinesError={goalDeadlinesError}
                  selectedDate={selectedDate}
                  onSelectDate={setSelectedDate}
                  onToggleCompleted={handleToggleCompleted}
                  onToggleGoal={toggleGoalCompleted}
                  onEditPlan={openEdit}
                  onDeletePlan={requestDelete}
                  onQuickAdd={quickAddPlan}
                  onFallback={() => setView("month")}
                />
              </motion.div>
            )}
          </AnimatePresence>

          {/* Tarefas sem data — ficam fora do calendário, mas continuam acessíveis.
              Na visão "Ano" o canvas é full-bleed, então a seção fica oculta. */}
          {view !== "year" && unscheduledTasks.length > 0 ? (
            <section
              aria-label={t("planner.unscheduledAria", "Tarefas sem data")}
              className="shrink-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/60 px-3 py-2.5"
            >
              <div className="mb-1.5 flex items-center gap-2">
                <CalendarDays size={13} className="shrink-0 text-[var(--text-faint)]" aria-hidden="true" />
                <h2 className="text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--text-faint)]">
                  {t("planner.noDate", "Sem data")}
                </h2>
                <span className="rounded-full bg-[var(--bg-tertiary)] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[var(--text-muted)]">
                  {unscheduledTasks.length}
                </span>
                <span className="ml-auto hidden text-[10px] text-[var(--text-faint)] sm:inline">
                  {t("planner.unscheduledNote", "Tarefas sem data não aparecem no calendário.")}
                </span>
              </div>
              <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">
                {unscheduledTasks.map((plan) => (
                  <div key={planKey(plan)} className="w-60 shrink-0">
                    <PlanRow
                      plan={plan}
                      compact
                      onToggleCompleted={handleToggleCompleted}
                      onEdit={openEdit}
                      onDelete={requestDelete}
                    />
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </div>

        <AnimatePresence>
          {feedback ? (
            <motion.p
              key={feedback.message}
              initial={reduced ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reduced ? 0 : 0.16 }}
              className={`fixed bottom-5 right-5 z-[80] max-w-[calc(100vw-2.5rem)] rounded-xl border px-4 py-3 text-sm shadow-xl ${
                feedback.error
                  ? "border-red-500/30 bg-[var(--bg-primary)] text-red-400"
                  : "border-[var(--border-subtle)] bg-[var(--bg-primary)] text-[var(--text)]"
              }`}
              role={feedback.error ? "alert" : "status"}
            >
              {feedback.message}
            </motion.p>
          ) : null}
        </AnimatePresence>

        <RewardClaimModal reward={rewardModal} onClose={() => setRewardModal(null)} />

        <PlanDialog
          key={editorSession}
          open={editorOpen}
          plan={editingPlan}
          initialDate={editorDate}
          selectedDate={selectedDate}
          initialStartTime={editorStartTime}
          initialEndTime={editorEndTime}
          categories={categories}
          onClose={closeEditor}
          onSave={savePlan}
          showNotificationPermissionPrompt={showPermissionPrompt ?? undefined}
        />

        <Modal
          open={Boolean(deleteTarget)}
          onClose={closeDelete}
          title={deleteTarget?.seriesId !== null && deleteTarget?.seriesId !== undefined ? t("planner.deleteSeriesTitle", "Excluir plano recorrente?") : t("planner.deletePlanTitle", "Excluir plano?")}
          description={deleteTarget?.seriesId !== null && deleteTarget?.seriesId !== undefined
            ? t("planner.deleteSeriesDescription", "Escolha quais ocorrências deseja remover.")
            : t("planner.deletePlanDescription", "Esta ação remove o plano do calendário.")}
          panelClassName="max-w-[420px]"
          footer={
            <>
              <Button
                type="button"
                variant="ghost"
                disabled={deleteLoading}
                onClick={() => setDeleteTarget(null)}
                className="ml-auto"
              >
                {t("planner.cancel", "Cancelar")}
              </Button>
              {deleteTarget?.seriesId === null || deleteTarget?.seriesId === undefined ? (
                <Button type="button" variant="danger" loading={deleteLoading} disabled={deleteLoading} onClick={() => void confirmDelete()}>
                  {t("planner.deletePlan", "Excluir plano")}
                </Button>
              ) : null}
            </>
          }
        >
          {deleteTarget?.seriesId !== null && deleteTarget?.seriesId !== undefined ? (
            <div className="space-y-3">
              <p className="text-sm text-[var(--text-secondary)]">
                {t("planner.deleteSeriesBody", "Você pode remover somente a ocorrência deste dia ou arquivar a série inteira.")}
              </p>
              <div className="flex flex-col gap-2">
                <Button type="button" variant="danger" loading={deleteLoading} disabled={deleteLoading} onClick={() => void confirmDelete("occurrence")}>
                  {t("planner.deleteOnlyThisDay", "Apenas este dia")}
                </Button>
                <Button type="button" variant="danger" loading={deleteLoading} disabled={deleteLoading} onClick={() => void confirmDelete("series")}>
                  {t("planner.deleteWholeSeries", "Todos os dias da série")}
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-[var(--text-secondary)]">
              {t("planner.deleteConfirmPrefix", "Tem certeza de que deseja excluir")} <strong className="text-[var(--text)]">{deleteTarget?.title || t("planner.thisPlan", "este plano")}</strong>?
            </p>
          )}
          {deleteError ? <p className="mt-3 text-sm text-red-400" role="alert">{deleteError}</p> : null}
        </Modal>
      </div>
    </AppShell>
  );
}
