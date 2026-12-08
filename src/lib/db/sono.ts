/**
 * Sono page — data layer.
 *
 * One server round per user: assembles a contiguous list of `SonoDay`s for
 * the last N local days. Provider-agnostic SQL against the EXISTING tables
 * (no Neon/Supabase-specific code) through the shared `pool`:
 *
 *   daily_checkins (sleep_hours) · focus_sessions (duration_minutes, ended_at)
 *   profile_daily_tasks + daily_task_log (habits) · daily_sleep_checkins
 *
 * Timezone: `America/Sao_Paulo` by default; per-user `user_settings.timezone`
 * is honored when that column exists. Day attribution uses the user's local
 * calendar day. Focus minutes are attributed to the local day of `ended_at`
 * (falling back to `started_at`) — the same day the app books quest/streak
 * progress against (`dayInTz(ended_at)` in `endFocusSession`).
 */

import pool from "../db";
import { parseProfileId } from "./validation";
import { addDaysIso, APP_TIMEZONE } from "./dates";
import { ensureDailyTasksSchema } from "./daily-tasks";
import { isHabitScheduledOnDate } from "@/lib/habit-schedule";
import type { HabitFrequencyType } from "@/types";
import {
  sleepBucketForHours,
  sleepValueLabel,
  buildWindowDates,
  computeSleepFocus,
  computeInsights,
  type SonoDay,
  type SleepFocusResult,
  type SonoInsight,
} from "@/lib/sono";
import { getSleepTimeLabel } from "./sleep-checkin";

/* ─────────────────────────── timezone ─────────────────────────── */

function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Fuso do usuário: `user_settings.timezone` se existir; senão America/Sao_Paulo. */
export async function getUserTimeZone(profileId: string): Promise<string> {
  try {
    const result = await pool.query<{ timezone: string | null }>(
      `select timezone from user_settings where profile_id = $1`,
      [profileId],
    );
    const tz = result.rows[0]?.timezone;
    if (tz && isValidTimeZone(tz)) return tz;
  } catch {
    // coluna `timezone` pode não existir (migração não aplicada) — fallback.
  }
  return APP_TIMEZONE;
}

/** YYYY-MM-DD de um instante no fuso `tz`. */
export function dayInZone(date: Date | string, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(
    typeof date === "string" ? new Date(date) : date,
  );
}

/** Hoje (YYYY-MM-DD) no fuso `tz`. */
export function todayInZone(tz: string, now: Date = new Date()): string {
  return dayInZone(now, tz);
}

/* ─────────────────────────── raw row types ─────────────────────────── */

interface CheckinRow {
  checkin_date: Date | string;
  sleep_hours: string | number | null;
}

interface FocusRow {
  started_at: Date | string;
  ended_at: Date | string | null;
  duration_minutes: string | number | null;
}

interface HabitRow {
  id: string | number;
  frequency_type: HabitFrequencyType | null;
  frequency_days: number[] | null;
  frequency_target: string | number | null;
  daily_target: string | number | null;
  start_date: Date | string | null;
  created_at: Date | string | null;
}

interface HabitLogRow {
  task_id: string | number;
  log_date: Date | string;
  is_completed: boolean;
  completion_count: string | number | null;
}

interface SleepCheckinRow {
  checkin_date: Date | string;
}

function toDateOnly(value: Date | string): string {
  if (typeof value === "string") return value.slice(0, 10);
  // `date` do Postgres: usa os campos locais do Date (como `toIsoDate` em db.ts).
  const d = value;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/* ─────────────────────────── main query ─────────────────────────── */

export interface SonoData {
  timezone: string;
  today: string;
  /** Janela contígua de `windowDays` dias, ordenada, termina em `today`. */
  days: SonoDay[];
  windowDays: number;
  /** Card 2 — sempre últimos 30 dias. */
  sleepFocus: SleepFocusResult;
  /** Card 3 — últimos 30 dias. */
  insights: SonoInsight[];
  /** Total de check-ins de sono na janela de 30 dias. */
  totalCheckins30d: number;
  /** Total de check-ins de sono em toda a história (para o estado vazio). */
  totalCheckinsAllTime: number;
}

export const SONO_WINDOW_DAYS = 30;
export const SONO_CARD_WINDOW_DAYS = 30;

export async function getSonoData(profileId: string, windowDays = SONO_WINDOW_DAYS): Promise<SonoData> {
  parseProfileId(profileId);
  // tabelas de hábito podem ter sido criadas lazy; garante schema.
  try { await ensureDailyTasksSchema(); } catch { /* leitura segue; se faltar tabela, degrada */ }

  const timezone = await getUserTimeZone(profileId);
  const today = todayInZone(timezone);
  const days30 = Math.max(windowDays, SONO_CARD_WINDOW_DAYS);
  const start = addDaysIso(today, -(days30 - 1));

  // folga de 1 dia UTC nas pontas; o bucket por dia local é feito em JS.
  const utcFrom = `${addDaysIso(start, -1)}T00:00:00.000Z`;
  const utcTo = `${addDaysIso(today, 2)}T00:00:00.000Z`;

  const [checkinRes, focusRes, habitRes, habitLogRes, sleepClaimRes, allTimeRes] = await Promise.all([
    pool.query<CheckinRow>(
      `select checkin_date, sleep_hours
         from daily_checkins
        where profile_id = $1
          and checkin_date between $2::date and $3::date
          and sleep_hours is not null`,
      [profileId, start, today],
    ),
    pool.query<FocusRow>(
      `select started_at, ended_at, duration_minutes
         from focus_sessions
        where profile_id = $1
          and ended_at is not null
          and (end_reason is null or end_reason = 'completed')
          and duration_minutes > 0
          and ended_at >= $2::timestamptz
          and ended_at < $3::timestamptz`,
      [profileId, utcFrom, utcTo],
    ),
    pool.query<HabitRow>(
      `select id, frequency_type, frequency_days, frequency_target, daily_target, start_date, created_at
         from profile_daily_tasks
        where profile_id = $1
          and is_active = true
          and coalesce(archived, false) = false`,
      [profileId],
    ),
    pool.query<HabitLogRow>(
      `select l.task_id, l.log_date, l.is_completed, l.completion_count
         from daily_task_log l
         join profile_daily_tasks t on t.id = l.task_id
        where t.profile_id = $1
          and l.log_date between $2::date and $3::date`,
      [profileId, start, today],
    ),
    pool.query<SleepCheckinRow>(
      `select checkin_date
         from daily_sleep_checkins
        where user_id = $1
          and checkin_date between $2::date and $3::date`,
      [profileId, start, today],
    ).catch(() => ({ rows: [] as SleepCheckinRow[] })),
    pool.query<{ count: string | number }>(
      `select count(*)::int as count
         from daily_checkins
        where profile_id = $1 and sleep_hours is not null`,
      [profileId],
    ),
  ]);

  /* sleep per day */
  const sleepByDay = new Map<string, number>();
  for (const row of checkinRes.rows) {
    const date = toDateOnly(row.checkin_date);
    const hours = Number(row.sleep_hours);
    if (Number.isFinite(hours)) sleepByDay.set(date, hours);
  }

  /* focus per local day */
  const focusByDay = new Map<string, number>();
  for (const row of focusRes.rows) {
    const endTs = row.ended_at ?? row.started_at;
    if (!endTs) continue;
    const day = dayInZone(typeof endTs === "string" ? endTs : endTs.toISOString(), timezone);
    const minutes = Math.max(0, Math.round(Number(row.duration_minutes) || 0));
    focusByDay.set(day, (focusByDay.get(day) ?? 0) + minutes);
  }

  /* habits per day */
  const habits = habitRes.rows.map((h) => ({
    id: Number(h.id),
    frequencyType: (h.frequency_type ?? "daily") as HabitFrequencyType,
    frequencyDays: Array.isArray(h.frequency_days) ? h.frequency_days.map(Number) : null,
    frequencyTarget: h.frequency_target === null ? null : Number(h.frequency_target) || null,
    dailyTarget: Math.max(1, Number(h.daily_target) || 1),
    startDate: h.start_date ? toDateOnly(h.start_date) : null,
    createdDate: h.created_at ? dayInZone(typeof h.created_at === "string" ? h.created_at : h.created_at.toISOString(), timezone) : null,
  }));

  const logsByDay = new Map<string, Map<number, boolean>>();
  for (const log of habitLogRes.rows) {
    const date = toDateOnly(log.log_date);
    const habitId = Number(log.task_id);
    const completed =
      Boolean(log.is_completed) ||
      (Number(log.completion_count) || 0) >= (habits.find((h) => h.id === habitId)?.dailyTarget ?? 1);
    let byHabit = logsByDay.get(date);
    if (!byHabit) { byHabit = new Map(); logsByDay.set(date, byHabit); }
    byHabit.set(habitId, completed);
  }

  /* before-22h nights */
  const bedBefore22ByDay = new Set<string>();
  for (const row of sleepClaimRes.rows) bedBefore22ByDay.add(toDateOnly(row.checkin_date));

  /* assemble contiguous window */
  const dates = buildWindowDates(today, days30);
  const allDays: SonoDay[] = dates.map((date) => {
    const sleepHours = sleepByDay.has(date) ? sleepByDay.get(date)! : null;
    const sleepBucket = sleepBucketForHours(sleepHours);

    const scheduled = habits.filter((h) => {
      if (h.startDate && h.startDate > date) return false;
      if (h.createdDate && h.createdDate > date) return false;
      return isHabitScheduledOnDate(h.frequencyType, h.frequencyDays, h.frequencyTarget, date);
    });
    const byHabit = logsByDay.get(date);
    const habitsDone = scheduled.reduce(
      (n, h) => n + (byHabit?.get(h.id) ? 1 : 0),
      0,
    );

    return {
      date,
      sleepHours,
      sleepBucket,
      sleepLabel: sleepValueLabel(sleepHours),
      focusMinutes: focusByDay.get(date) ?? 0,
      habitsDone,
      habitsTotal: scheduled.length,
      bedBefore22: bedBefore22ByDay.has(date),
    };
  });

  // card-2 window = last 30 days; card-1 7/30 slice happens client-side.
  const days30Slice = allDays.slice(Math.max(0, allDays.length - SONO_CARD_WINDOW_DAYS));
  const sleepFocus = computeSleepFocus(days30Slice);
  const bedtimeLabel = await getSleepTimeLabel(profileId).catch(() => undefined);
  const insights = computeInsights(days30Slice, { bedtimeLabel });

  return {
    timezone,
    today,
    days: allDays,
    windowDays: days30,
    sleepFocus,
    insights,
    totalCheckins30d: sleepFocus.totalCheckins,
    totalCheckinsAllTime: Number(allTimeRes.rows[0]?.count ?? 0),
  };
}
