"use client";

import { useCallback, useEffect, useState } from "react";
import type { StreakDayStatus } from "@/types";
import type { StreakCalendarDayState } from "@/lib/streak-day-states";
import { api } from "./api-client";
import {
  activityStats,
  buildActivityYear,
  type ActivityDay,
  type ActivityStats,
} from "./activity";
import { getYearRange, todayIso } from "./db/dates";

export interface ActivityHistoryState {
  days: ActivityDay[];
  stats: ActivityStats;
  /** Endpoint usado nas sequências: hoje (ano atual) ou 31/12 do ano. */
  endpoint: string;
  loading: boolean;
  error: string;
  reload: () => void;
}

const MONTHS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;

/**
 * Histórico de atividade de um ano: check-ins (12 requisições ao
 * streak-calendar) + check-ins de tarefas diárias (1 intervalo). Falha parcial degrada para a
 * fonte ausente; erro global só quando as duas fontes falham.
 */
export function useActivityHistory(year: number, enabled = true): ActivityHistoryState {
  const [days, setDays] = useState<ActivityDay[]>([]);
  const [stats, setStats] = useState<ActivityStats>({
    current: 0,
    best: 0,
    activeDays: 0,
    dailyTaskEntries: 0,
    goalLogEntries: 0,
    elapsedDays: 0,
    rate: 0,
  });
  const [endpoint, setEndpoint] = useState(() => todayIso());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const reload = useCallback(() => setReloadKey((key) => key + 1), []);

  useEffect(() => {
    if (!enabled) {
      setLoading(true);
      return;
    }

    let cancelled = false;

    async function fetchHistory() {
      setLoading(true);
      setError("");
      try {
        const { start, end } = getYearRange(year);
        const today = todayIso();
        const [checkinResults, dailyTasksResult] = await Promise.all([
          Promise.allSettled(MONTHS.map((month) => api.getStreakCalendar(year, month))),
          Promise.allSettled([api.getDailyTaskHistory(start, end)]),
        ]);

        if (cancelled) return;

        const checkins: Record<string, StreakDayStatus> = {};
        let checkinsOk = 0;
        for (const result of checkinResults) {
          if (result.status !== "fulfilled") continue;
          checkinsOk += 1;
          for (const [date, status] of Object.entries(result.value.days)) {
            // O calendário retorna estados mais ricos (alive/pending/future/none);
            // o histórico de atividade só precisa saber se a sequência sobreviveu.
            const mapped: Record<StreakCalendarDayState, StreakDayStatus | null> = {
              alive: "success",
              protected: "protected",
              lost: "lost",
              pending: null,
              future: null,
              none: null,
            };
            const streakStatus = mapped[status];
            if (streakStatus) checkins[date] = streakStatus;
          }
        }

        const dailyTaskCounts: Record<string, number> = {};
        const tasksOutcome = dailyTasksResult[0];
        if (tasksOutcome?.status === "fulfilled") {
          for (const log of tasksOutcome.value.logs) {
            dailyTaskCounts[log.date] = (dailyTaskCounts[log.date] ?? 0) + 1;
          }
        }

        const tasksOk = tasksOutcome?.status === "fulfilled";
        if (checkinsOk === 0 && !tasksOk) {
          throw new Error("Não foi possível carregar o histórico de atividade.");
        }

        const yearDays = buildActivityYear(year, { checkins, dailyTaskCounts, today });
        const yearEnd = `${year}-12-31`;
        const effectiveEndpoint = today > yearEnd ? yearEnd : today < start ? start : today;

        setDays(yearDays);
        setStats(activityStats(yearDays, effectiveEndpoint));
        setEndpoint(effectiveEndpoint);
      } catch (err) {
        if (cancelled) return;
        setDays([]);
        setError(err instanceof Error ? err.message : "Não foi possível carregar o histórico.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    fetchHistory();
    return () => {
      cancelled = true;
    };
  }, [enabled, year, reloadKey]);

  return { days, stats, endpoint, loading, error, reload };
}
