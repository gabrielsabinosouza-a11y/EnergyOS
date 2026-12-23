"use client";

import { useMemo, useState } from "react";
import { CalendarSync, Check, Loader2, X } from "lucide-react";
import type { Goal, WeeklyPlanItem } from "@/types";
import { googleEventPlanDate, googleEventPlanTime, type GoogleCalendarEvent } from "./google-events";
import { dayOfYear, isoWeekNumber } from "@/lib/planning/year-orbit";
import { parseIsoKey, todayIso } from "@/lib/planning/dates";
import type { OrbitChip } from "@/lib/planning/year-orbit";
import { useLanguage } from "@/lib/language-context";

export interface OrbitMilestone {
  date: string;
  title: string;
}

interface YearOrbitPanelProps {
  date: string;
  items: WeeklyPlanItem[];
  /** Same goals source as the Dashboard "Metas Ativas" card (/api/goals). */
  goals?: Goal[];
  goalsError?: string | null;
  /** Google Calendar events for the selected day — read-only, never editable. */
  googleItems?: GoogleCalendarEvent[];
  onSelectDate?: (date: string) => void;
  onToggleCompleted?: (plan: WeeklyPlanItem, completed: boolean) => Promise<void>;
  /** Persists the completion toggle through the same goal-log endpoint as the Dashboard. */
  onToggleGoal?: (goal: Goal) => Promise<void> | void;
  onEditPlan?: (plan: WeeklyPlanItem) => void;
  onDeletePlan?: (plan: WeeklyPlanItem) => void;
  onQuickAdd?: (input: { date: string; title: string; startTime?: string | null; chip: OrbitChip }) => Promise<void>;
}

const MONTHS_PT = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];
const WEEKDAYS_CAP = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

const CHIPS: { id: OrbitChip; label: string; color: string }[] = [
  { id: "marco", label: "Marco", color: "#fb7185" },
  { id: "evento", label: "Evento", color: "#fbbf24" },
  { id: "tarefa", label: "Tarefa", color: "#7dd3fc" },
];

const FILTERS = [
  { id: "all", label: "Todas" },
  { id: "goals", label: "Metas" },
  { id: "done", label: "Feitas" },
] as const;

type FilterId = (typeof FILTERS)[number]["id"];

function isDone(plan: WeeklyPlanItem): boolean {
  return Boolean(plan.completedAt) || plan.skipped;
}

/** Same completion rule used by the Dashboard "Metas Ativas" card. */
function isGoalComplete(goal: Goal): boolean {
  return goal.targetValue > 0 && goal.currentValue >= goal.targetValue;
}

function sortGoalsForPanel(goals: Goal[] | null | undefined): { active: Goal[]; completed: Goal[] } {
  const valid = Array.isArray(goals)
    ? goals.filter(
        (goal): goal is Goal =>
          !!goal &&
          Number.isSafeInteger(goal.id) &&
          typeof goal.title === "string" &&
          Number.isFinite(goal.targetValue) &&
          goal.targetValue > 0 &&
          Number.isFinite(goal.currentValue) &&
          !!goal.category,
      )
    : [];
  const active = valid.filter((goal) => !isGoalComplete(goal));
  const completed = valid.filter(isGoalComplete);
  const byDeadline = (a: Goal, b: Goal) => {
    if (!a.deadline && !b.deadline) return a.id - b.id;
    if (!a.deadline) return 1;
    if (!b.deadline) return -1;
    return a.deadline < b.deadline ? -1 : a.deadline > b.deadline ? 1 : a.id - b.id;
  };
  active.sort(byDeadline);
  completed.sort((a, b) => (b.deadline ?? "").localeCompare(a.deadline ?? "") || a.id - b.id);
  return { active, completed };
}

function formatDeadlineShort(deadline: string, selectedYear: number): string {
  const { year, month, day } = parseIsoKey(deadline);
  const label = `${String(day).padStart(2, "0")} ${MONTHS_PT[month - 1] ?? ""}`.trim();
  return year !== selectedYear ? `${label} ${year}` : label;
}

/**
 * CodePen "todo-panel" clone for the Ano view: glass drawer with the day
 * kicker, prev/next day arrows, All/Goals/Done filter, task list, synced goal
 * rows and the quick-add form. All mutations go through the parent's planner
 * handlers — this component never talks to the API directly.
 */
export function YearOrbitPanel({
  date,
  items,
  goals = [],
  goalsError = null,
  googleItems = [],
  onSelectDate,
  onToggleCompleted,
  onToggleGoal,
  onEditPlan,
  onDeletePlan,
  onQuickAdd,
}: YearOrbitPanelProps) {
  const { t } = useLanguage();
  const [filter, setFilter] = useState<FilterId>("all");
  const [title, setTitle] = useState("");
  const [time, setTime] = useState("");
  const [chip, setChip] = useState<OrbitChip>("tarefa");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingGoals, setPendingGoals] = useState<Set<number>>(new Set());

  const { year, month, day } = parseIsoKey(date);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const monthShort = MONTHS_PT[month - 1];
  const isToday = date === todayIso();
  const doy = dayOfYear(date);
  const cw = isoWeekNumber(year, month, day);
  const today = todayIso();

  const sorted = useMemo(
    () => [...items].sort((a, b) => (a.startTime ?? "99:99").localeCompare(b.startTime ?? "99:99") || a.title.localeCompare(b.title)),
    [items],
  );
  const { active: activeGoals, completed: completedGoals } = useMemo(
    () => sortGoalsForPanel(goals),
    [goals],
  );

  // Day tasks/events are strictly scoped to the selected date. Goals come from
  // the Dashboard's "Metas Ativas" dataset: "Todas" shows the day's tasks plus
  // all active goals (with their deadline), "Metas" shows only active goals and
  // "Feitas" lists completed plans and completed goals.
  const visiblePlans = useMemo(
    () =>
      filter === "all"
        ? sorted
        : filter === "done"
          ? sorted.filter(isDone)
          : [],
    [filter, sorted],
  );
  const visibleGoogle = filter === "all" ? googleItems.filter((ev) => googleEventPlanDate(ev) === date) : [];
  const visibleGoals = filter === "done" ? completedGoals : activeGoals;
  const count = visiblePlans.length + visibleGoogle.length + visibleGoals.length;

  const emptyMessage =
    filter === "goals"
      ? t("planner.noActiveGoals", "Nenhuma meta ativa.")
      : filter === "done"
        ? t("planner.noDoneItems", "Nenhum item concluído ainda.")
        : `${t("planner.noEntriesPrefix", "Nenhuma entrada para")} ${monthShort} ${day}. ${t("planner.noEntriesSuffix", "Adicione um marco, evento ou tarefa abaixo.")}`;

  const stepDay = (delta: number) => {
    if (!onSelectDate) return;
    const d = new Date(Date.UTC(year, month - 1, day + delta));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
    onSelectDate(key);
  };

  const toggleGoal = (goal: Goal) => {
    if (!onToggleGoal || pendingGoals.has(goal.id)) return;
    setPendingGoals((prev) => {
      const next = new Set(prev);
      next.add(goal.id);
      return next;
    });
    void Promise.resolve(onToggleGoal(goal))
      .catch(() => {})
      .finally(() => {
        setPendingGoals((prev) => {
          if (!prev.has(goal.id)) return prev;
          const next = new Set(prev);
          next.delete(goal.id);
          return next;
        });
      });
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed || !onQuickAdd || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onQuickAdd({
        date,
        title: trimmed,
        startTime: time || null,
        chip,
      });
      setTitle("");
      setTime("");
    } catch {
      setError(t("planner.quickAddError", "Não foi possível adicionar. Tente novamente."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="orb-todo orb-hud" aria-label={`${t("planner.agendaOf", "Agenda de")} ${date}`}>
      <div className="orb-todo-head">
        <div>
          <div className="orb-kicker">
            SEM{String(cw).padStart(2, "0")} · DIA {doy}
            {isToday ? " · HOJE" : ""}
          </div>
          <div className="orb-date-heading">
            {WEEKDAYS_CAP[weekday]}, {monthShort} {day}
          </div>
        </div>
        <div className="orb-day-nav">
          <button type="button" className="orb-nav-arrow" onClick={() => stepDay(-1)} aria-label={t("planner.prevDay", "Dia anterior")} title={t("planner.prevDay", "Dia anterior")}>
            ↑
          </button>
          <button type="button" className="orb-nav-arrow" onClick={() => stepDay(1)} aria-label={t("planner.nextDay", "Próximo dia")} title={t("planner.nextDay", "Próximo dia")}>
            ↓
          </button>
        </div>
      </div>

      <div className="orb-filter-row">
        <div className="orb-filter-pills" role="group" aria-label={t("planner.filterItems", "Filtrar itens")}>
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`orb-pill${filter === f.id ? " active" : ""}`}
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
            >
              {t(`planner.filter.${f.id}`, f.label)}
            </button>
          ))}
        </div>
        <div className="orb-task-count">{count} {count === 1 ? t("planner.itemOne", "item") : t("planner.itemMany", "itens")}</div>
      </div>

      <div className="orb-task-list">
        {goalsError && filter !== "done" ? (
          <p className="orb-form-error" role="alert">{goalsError}</p>
        ) : null}
        {count === 0 ? <p className="orb-empty">{emptyMessage}</p> : null}
        {visiblePlans.map((plan) => {
          const done = isDone(plan);
          const color = plan.color || plan.category?.color || "#7dd3fc";
          return (
            <div key={`${plan.seriesId ?? "p"}${plan.id}-${plan.planDate ?? ""}`} className={`orb-task${done ? " done" : ""}`}>
              <button
                type="button"
                className="orb-check"
                style={{ borderColor: color, background: done ? color : "transparent", color: "#050608" }}
                aria-label={done ? `${t("planner.reopen", "Reabrir")} ${plan.title}` : `${t("planner.complete", "Concluir")} ${plan.title}`}
                aria-pressed={done}
                onClick={() => { if (onToggleCompleted) void onToggleCompleted(plan, !done).catch(() => {}); }}
              >
                {done ? <Check size={11} strokeWidth={3} /> : null}
              </button>
              <button type="button" className="orb-task-body" onClick={() => onEditPlan?.(plan)} title={t("planner.edit", "Editar")}>
                <span className="orb-task-title">{plan.title}</span>
                <span className="orb-task-meta">
                  <i style={{ background: color }} aria-hidden="true" />
                  {(plan.category?.name ?? "Plano").toUpperCase()}
                  {plan.startTime ? ` · ${plan.startTime}` : ""}
                </span>
              </button>
              {onDeletePlan ? (
                <button
                  type="button"
                  className="orb-task-del"
                  aria-label={`${t("planner.delete", "Excluir")} ${plan.title}`}
                  onClick={() => onDeletePlan(plan)}
                >
                  <X size={12} />
                </button>
              ) : null}
            </div>
          );
        })}
        {visibleGoogle.map((ev) => {
          const meta = [
            ev.isAllDay ? t("planner.allDay", "Dia inteiro") : googleEventPlanTime(ev),
          ].filter(Boolean).join(" · ");
          const body = (
            <>
              <span className="orb-check static" style={{ borderColor: "#22d3ee" }} aria-hidden="true">
                <i className="orb-milestone-dot" style={{ background: "#22d3ee" }} />
              </span>
              <div className="orb-task-body">
                <span className="orb-task-title">{ev.title}</span>
                <span className="orb-task-meta">
                  <i style={{ background: "#22d3ee" }} aria-hidden="true" />
                  GOOGLE CALENDAR{meta ? ` · ${meta}` : ""}
                </span>
              </div>
            </>
          );
          return ev.htmlLink ? (
            <a
              key={`google-${ev.id}`}
              className="orb-task milestone"
              href={ev.htmlLink}
              target="_blank"
              rel="noreferrer"
              title={t("planner.openInGoogleCalendar", "Abrir no Google Calendar")}
            >
              {body}
              <span className="orb-task-del" aria-hidden="true"><CalendarSync size={12} /></span>
            </a>
          ) : (
            <div key={`google-${ev.id}`} className="orb-task milestone">{body}</div>
          );
        })}
        {visibleGoals.map((goal) => {
          const done = isGoalComplete(goal);
          const color = goal.category?.color || "#7dd3fc";
          const pct = Math.min(100, Math.round((goal.currentValue / goal.targetValue) * 100));
          const current = Math.min(goal.currentValue, goal.targetValue);
          const pending = pendingGoals.has(goal.id);
          const overdue = Boolean(goal.deadline && !done && goal.deadline < today);
          const deadlineText = goal.deadline ? formatDeadlineShort(goal.deadline, year) : null;
          const toggleLabel = done
            ? `${t("planner.reopen", "Reabrir")} ${goal.title}`
            : `${t("planner.complete", "Concluir")} ${goal.title}`;
          return (
            <div key={`goal-${goal.id}`} className={`orb-task orb-goal${done ? " done" : ""}`}>
              <button
                type="button"
                className="orb-check"
                disabled={pending || !onToggleGoal}
                style={{ borderColor: color, background: done ? color : "transparent", color: "#050608" }}
                aria-label={toggleLabel}
                aria-pressed={done}
                onClick={() => toggleGoal(goal)}
              >
                {pending ? (
                  <Loader2 size={11} className="animate-spin" />
                ) : done ? (
                  <Check size={11} strokeWidth={3} />
                ) : null}
              </button>
              <div className="orb-task-body orb-goal-body">
                <span className="orb-task-title" title={goal.title}>{goal.title}</span>
                <span className="orb-task-meta">
                  <i style={{ background: color }} aria-hidden="true" />
                  {(goal.category?.name ?? "Meta").toUpperCase()} · {current}/{goal.targetValue}
                  {goal.unit ? ` ${goal.unit}` : ""} · {pct}%
                </span>
                {deadlineText ? (
                  <span className={`orb-task-meta orb-goal-deadline${overdue ? " overdue" : ""}`}>
                    {t("planner.goalDeadlineBadge", "PRAZO DA META")} · {deadlineText}
                  </span>
                ) : null}
                <span
                  className="orb-goal-bar"
                  role="progressbar"
                  aria-label={`${t("planner.goalProgress", "Progresso de")} ${goal.title}`}
                  aria-valuemin={0}
                  aria-valuemax={goal.targetValue}
                  aria-valuenow={current}
                >
                  <i style={{ width: `${pct}%`, background: color, boxShadow: `0 0 6px ${color}66` }} />
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {onQuickAdd ? (
        <form className="orb-add-form" onSubmit={(e) => void submit(e)}>
          <div className="orb-input-row">
            <input
              type="text"
              className="orb-text-input"
              placeholder={t("planner.quickAddPlaceholder", "Adicionar tarefa ou evento...")}
              maxLength={64}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
            <input
              type="time"
              className="orb-time-input"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              aria-label={t("planner.timeOptional", "Hora (opcional)")}
            />
          </div>
          <div className="orb-form-bottom">
            <div className="orb-cat-selector" role="group" aria-label={t("planner.itemType", "Tipo de item")}>
              {CHIPS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`orb-cat-chip${chip === c.id ? " selected" : ""}`}
                  aria-pressed={chip === c.id}
                  onClick={() => setChip(c.id)}
                >
                  <span className="orb-cat-dot" style={{ background: c.color }} aria-hidden="true" />
                  {t(`planner.chip.${c.id}`, c.label)}
                </button>
              ))}
            </div>
            <button type="submit" className="orb-add-btn" disabled={busy || !title.trim()}>
              {busy ? "…" : t("planner.addBtn", "+ ADICIONAR")}
            </button>
          </div>
          {error ? <p className="orb-form-error" role="alert">{error}</p> : null}
        </form>
      ) : null}
    </aside>
  );
}
