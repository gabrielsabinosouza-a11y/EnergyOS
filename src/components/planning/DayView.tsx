"use client";

import { useEffect, useMemo, useState } from "react";
import { todayIso, formatLocalDate } from "@/lib/planning/dates";
import type { WeeklyPlanItem } from "@/types";
import { PlannerTimeGrid, type TimeGridDay } from "./PlannerTimeGrid";
import { PlanRow } from "./PlanRow";
import {
  GoogleChip,
  googleEventPlanDate,
  googleEventPlanTime,
  googleEventPlanEndTime,
  type GoogleCalendarEvent,
} from "./google-events";
import { toMinutes } from "@/lib/planning/time";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useLanguage } from "@/lib/language-context";

interface DayViewProps {
  date: string;
  plans: WeeklyPlanItem[];
  googleEvents?: GoogleCalendarEvent[];
  canEditGoogleEvents?: boolean;
  onToggleCompleted: (plan: WeeklyPlanItem, completed: boolean) => void;
  onEditPlan: (plan: WeeklyPlanItem) => void;
  onDeletePlan: (plan: WeeklyPlanItem) => void;
  onEditGoogleEvent?: (event: GoogleCalendarEvent) => void;
  onDeleteGoogleEvent?: (event: GoogleCalendarEvent) => void;
  onPlanCreate: (date: string, minutes?: number) => void;
}

export function DayView({
  date,
  plans,
  googleEvents,
  canEditGoogleEvents = false,
  onToggleCompleted,
  onEditPlan,
  onDeletePlan,
  onEditGoogleEvent,
  onDeleteGoogleEvent,
  onPlanCreate,
}: DayViewProps) {
  const { t } = useLanguage();
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => {
    const timeout = window.setTimeout(() => setToday(todayIso()), 0);
    return () => window.clearTimeout(timeout);
  }, []);
  const isToday = date === today;
  const weekday = formatLocalDate(date, { weekday: "long" });
  const dateLabel = formatLocalDate(date, { day: "numeric", month: "long", year: "numeric" });
  const sorted = useMemo(
    () => [...plans].sort((a, b) => (a.startTime ?? "99:99").localeCompare(b.startTime ?? "99:99")),
    [plans],
  );
  const dayGoogle = useMemo(
    () => (googleEvents ?? []).filter((ev) => googleEventPlanDate(ev) === date),
    [googleEvents, date],
  );
  const timedGoogle = useMemo(
    () => dayGoogle
      .filter((ev) => !ev.isAllDay)
      .map((ev) => {
        const start = toMinutes(googleEventPlanTime(ev));
        const rawEnd = toMinutes(googleEventPlanEndTime(ev));
        if (start == null) return null;
        const end = rawEnd != null && rawEnd > start ? rawEnd : Math.min(start + 60, 24 * 60);
        if (end <= start) return null;
        return { id: ev.id, title: ev.title, start, end };
      })
      .filter((x): x is { id: string; title: string; start: number; end: number } => x !== null),
    [dayGoogle],
  );
  const gridDays: TimeGridDay[] = useMemo(
    () => [{
      date,
      today: isToday,
      selected: true,
      events: sorted.filter((plan) => Boolean(plan.startTime)),
      googleEvents: timedGoogle,
    }],
    [date, isToday, sorted, timedGoogle],
  );
  // "Próximo evento" considera planos E google (ordenado por horário).
  const nextCandidates = useMemo(() => {
    const planNext = sorted.find((plan) => !plan.completedAt && plan.startTime);
    const gMin = timedGoogle.reduce((min, ev) => Math.min(min, ev.start), Infinity);
    const gNext = Number.isFinite(gMin) ? timedGoogle.find((ev) => ev.start === gMin) : null;
    if (!planNext) return gNext ? { kind: "google" as const, plan: null, google: gNext } : null;
    if (!gNext) return { kind: "plan" as const, plan: planNext, google: null };
    const planStart = toMinutes(planNext.startTime) ?? Infinity;
    return planStart <= gNext.start
      ? { kind: "plan" as const, plan: planNext, google: null }
      : { kind: "google" as const, plan: null, google: gNext };
  }, [sorted, timedGoogle]);
  const nextEvent = nextCandidates?.kind === "plan" ? nextCandidates.plan : null;
  const nextGoogle = nextCandidates?.kind === "google" ? nextCandidates.google : null;
  const completedCount = sorted.filter((plan) => Boolean(plan.completedAt)).length;
  const hasItems = sorted.length > 0 || dayGoogle.length > 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pb-4 lg:flex-row">
      <section className="flex h-[42dvh] min-h-[280px] shrink-0 flex-col lg:h-auto lg:min-h-0 lg:flex-1" aria-label={`${t("planner.agendaOf", "Agenda de")} ${weekday}, ${dateLabel}`}>
        {!hasItems ? (
          <button
            type="button"
            onClick={() => onPlanCreate(date)}
            aria-label={`${t("planner.addPlanOn", "Adicionar plano em")} ${dateLabel}`}
            className="group flex h-full min-h-[260px] w-full cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)] text-center transition-colors hover:border-[var(--accent)] hover:bg-[var(--bg-surface-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          >
            <span className="grid h-14 w-14 place-items-center rounded-full border border-[var(--border-subtle)] text-[var(--accent)] transition-colors group-hover:border-[var(--accent)] group-hover:bg-[var(--accent-bg)]">
              <Plus size={24} aria-hidden="true" />
            </span>
            <span className="mt-4 text-base font-semibold text-[var(--text)]">{t("planner.noPlansDay", "Nenhum plano para este dia")}</span>
            <span className="mt-1 text-sm text-[var(--text-secondary)]">{t("planner.createPlanFor", "Criar um plano para")} {weekday}</span>
          </button>
        ) : (
          <PlannerTimeGrid
            days={gridDays}
            onSlotClick={(selectedDay, minutes) => onPlanCreate(selectedDay, minutes)}
            onEventClick={onEditPlan}
          />
        )}
      </section>

      <aside className="flex min-h-[260px] min-w-0 flex-1 flex-col gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 lg:min-h-0 lg:w-[340px] lg:flex-none lg:overflow-y-auto">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--text-faint)]">{weekday}</p>
            <h2 className={`mt-1 truncate text-lg font-bold capitalize ${isToday ? "text-[var(--accent)]" : "text-[var(--text)]"}`}>
              {dateLabel}
            </h2>
          </div>
          {hasItems ? (
            <button
              type="button"
              onClick={() => onPlanCreate(date)}
              aria-label={`${t("planner.addPlanOn", "Adicionar plano em")} ${dateLabel}`}
              title={t("planner.addPlan", "Adicionar plano")}
              className="grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] text-[var(--accent)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent-bg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              <Plus size={16} aria-hidden="true" />
            </button>
          ) : null}
        </header>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">{t("planner.plans", "Planos")}</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-[var(--text)]">{sorted.length}</p>
          </div>
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">{t("planner.completed", "Concluídos")}</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-[var(--green)]">{completedCount}</p>
          </div>
        </div>

        {nextEvent || nextGoogle ? (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">{t("planner.nextEvent", "Próximo evento")}</p>
            {nextEvent ? (
              <button type="button" onClick={() => onEditPlan(nextEvent)} className="mt-2 min-w-0 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]">
                <span className="block truncate text-[13px] font-semibold text-[var(--text)]">{nextEvent.title || t("planner.untitled", "(sem título)")}</span>
                <span className="text-[11px] tabular-nums text-[var(--text-faint)]">
                  {nextEvent.startTime}{nextEvent.durationMinutes ? ` · ${nextEvent.durationMinutes} min` : ""}
                </span>
              </button>
            ) : nextGoogle ? (
              <div className="mt-2 min-w-0">
                <span className="flex items-center gap-1.5 text-[13px] font-semibold text-cyan-100">
                  <GoogleChip /> <span className="truncate">{nextGoogle.title}</span>
                </span>
                <span className="text-[11px] tabular-nums text-[var(--text-faint)]">
                  {String(Math.floor(nextGoogle.start / 60)).padStart(2, "0")}:{String(nextGoogle.start % 60).padStart(2, "0")}
                </span>
              </div>
            ) : null}
          </div>
        ) : null}

        <section className="flex min-w-0 flex-col gap-2" aria-labelledby="day-plan-list-title">
          <h3 id="day-plan-list-title" className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">
            {t("planner.allPlans", "Todos os planos")}
          </h3>
          {hasItems ? (
            <div className="flex min-w-0 flex-col gap-1.5">
              {sorted.map((plan) => (
                <PlanRow
                  key={plan.seriesId !== null ? `series:${plan.seriesId}:${plan.planDate}` : `plan:${plan.id}`}
                  plan={plan}
                  onToggleCompleted={onToggleCompleted}
                  onEdit={onEditPlan}
                  onDelete={onDeletePlan}
                />
              ))}
              {dayGoogle.map((ev) => {
                const time = ev.isAllDay ? t("planner.allDay", "Dia inteiro") : googleEventPlanTime(ev);
                return (
                  <div key={ev.id} className="flex min-w-0 items-center gap-2 rounded-lg border border-cyan-300/20 bg-cyan-400/[.05] px-2.5 py-2">
                    <GoogleChip />
                    <span className="min-w-0 flex-1 truncate text-xs text-cyan-100">{ev.title}</span>
                    <span className="shrink-0 font-mono text-[10px] text-cyan-300/70">{time ?? ""}</span>
                    {canEditGoogleEvents && (onEditGoogleEvent || onDeleteGoogleEvent) ? (
                      <span className="flex shrink-0 items-center gap-0.5">
                        {onEditGoogleEvent ? (
                          <button
                            type="button"
                            onClick={() => onEditGoogleEvent(ev)}
                            aria-label={`${t("planner.edit", "Editar")} ${ev.title}`}
                            title={t("planner.edit", "Editar")}
                            className="grid h-7 w-7 place-items-center rounded-md text-cyan-200/80 transition hover:bg-cyan-300/15 hover:text-cyan-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                          >
                            <Pencil size={12} aria-hidden />
                          </button>
                        ) : null}
                        {onDeleteGoogleEvent ? (
                          <button
                            type="button"
                            onClick={() => onDeleteGoogleEvent(ev)}
                            aria-label={`${t("planner.delete", "Excluir")} ${ev.title}`}
                            title={t("planner.delete", "Excluir")}
                            className="grid h-7 w-7 place-items-center rounded-md text-red-300/70 transition hover:bg-red-400/15 hover:text-red-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                          >
                            <Trash2 size={12} aria-hidden />
                          </button>
                        ) : null}
                      </span>
                    ) : (
                      <span className="shrink-0 text-[9px] uppercase tracking-wide text-cyan-300/70">
                        {t("planner.readOnly", "somente leitura")}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-[var(--border-subtle)] px-3 py-4 text-center text-xs text-[var(--text-faint)]">
              {t("planner.noPlansDayPeriod", "Nenhum plano para este dia.")}
            </p>
          )}
        </section>
      </aside>
    </div>
  );
}
