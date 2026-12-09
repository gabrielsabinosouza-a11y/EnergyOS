"use client";

import { useMemo, useState } from "react";
import { Check, X } from "lucide-react";
import type { WeeklyPlanItem } from "@/types";
import { CalendarSync } from "lucide-react";
import { isoToPlanDate, isoToPlanTime, type GoogleCalendarEvent } from "./google-events";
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
  milestones: OrbitMilestone[];
  /** Google Calendar events for the selected day — read-only, never editable. */
  googleItems?: GoogleCalendarEvent[];
  onSelectDate?: (date: string) => void;
  onToggleCompleted?: (plan: WeeklyPlanItem, completed: boolean) => Promise<void>;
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
  { id: "pending", label: "Ativas" },
  { id: "done", label: "Feitas" },
] as const;

type FilterId = (typeof FILTERS)[number]["id"];

function isDone(plan: WeeklyPlanItem): boolean {
  return Boolean(plan.completedAt) || plan.skipped;
}

/**
 * CodePen "todo-panel" clone for the Ano view: glass drawer with the day
 * kicker, prev/next day arrows, All/Active/Done filter, task list and the
 * quick-add form. All mutations go through the parent's planner handlers —
 * this component never talks to the API directly.
 */
export function YearOrbitPanel({
  date,
  items,
  milestones,
  googleItems = [],
  onSelectDate,
  onToggleCompleted,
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

  const { year, month, day } = parseIsoKey(date);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const monthShort = MONTHS_PT[month - 1];
  const isToday = date === todayIso();
  const doy = dayOfYear(date);
  const cw = isoWeekNumber(year, month, day);

  const sorted = useMemo(
    () => [...items].sort((a, b) => (a.startTime ?? "99:99").localeCompare(b.startTime ?? "99:99") || a.title.localeCompare(b.title)),
    [items],
  );
  const visible = useMemo(
    () => sorted.filter((plan) =>
      filter === "all" ? true : filter === "done" ? isDone(plan) : !isDone(plan)),
    [filter, sorted],
  );
  const showMilestones = filter === "all";
  const dayMilestones = useMemo(() => milestones.filter((m) => m.date === date), [milestones, date]);
  const dayGoogle = useMemo(
    () => googleItems.filter((ev) => isoToPlanDate(ev.startAt) === date),
    [googleItems, date],
  );
  const showGoogle = filter === "all";
  const count = visible.length + (showMilestones ? dayMilestones.length : 0) + (showGoogle ? dayGoogle.length : 0);

  const stepDay = (delta: number) => {
    if (!onSelectDate) return;
    const d = new Date(Date.UTC(year, month - 1, day + delta));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
    onSelectDate(key);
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
        {visible.length === 0 && !(showMilestones && dayMilestones.length > 0) ? (
          <p className="orb-empty">
            {t("planner.noEntriesPrefix", "Nenhuma entrada para")} {monthShort} {day}. {t("planner.noEntriesSuffix", "Adicione um marco, evento ou tarefa abaixo.")}
          </p>
        ) : null}
        {visible.map((plan) => {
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
        {showGoogle
          ? dayGoogle.map((ev) => {
              const meta = [
                ev.isAllDay ? t("planner.allDay", "Dia inteiro") : isoToPlanTime(ev.startAt),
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
            })
          : null}
        {showMilestones
          ? dayMilestones.map((m, i) => (
              <div key={`milestone-${m.title}-${i}`} className="orb-task milestone">
                <span className="orb-check static" style={{ borderColor: "#fbbf24" }} aria-hidden="true">
                  <i className="orb-milestone-dot" />
                </span>
                <div className="orb-task-body">
                  <span className="orb-task-title">{m.title}</span>
                  <span className="orb-task-meta">
                    <i style={{ background: "#fbbf24" }} aria-hidden="true" />
                    {t("planner.goalDeadlineBadge", "PRAZO DA META")}
                  </span>
                </div>
              </div>
            ))
          : null}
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
