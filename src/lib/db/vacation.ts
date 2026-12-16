import type { Pool, PoolClient } from "pg";
import pool from "../db";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "../errors";
import {
  addVacationDays,
  calculateVacationBudget,
  differenceInVacationDays,
  getDateKey,
  getVacationDaysUsedAt,
  isVacationCooldownActive,
  localMidnightUtc,
  type VacationBudgetPeriod,
  type VacationStatus,
} from "@/lib/vacation";
import { isPremiumUser } from "./subscriptions";
import { parseProfileId } from "./validation";
import { tryCreateNotification } from "./notifications";

const DEFAULT_TIMEZONE = "America/Sao_Paulo";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface VacationRow {
  id: string | number;
  user_id: string;
  days_used: number;
  start_at: Date | string;
  planned_end_at: Date | string;
  ended_at: Date | string | null;
  streak_at_freeze: number;
  start_date: Date | string | null;
  planned_end_date: Date | string | null;
  activation_key: string;
  welcome_back_seen_at: Date | string | null;
  status: "active" | "ended" | "cancelled" | null;
  timezone: string | null;
}

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function dateKey(value: Date | string | null): string {
  if (!value) return "0000-00-00";
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
}

async function getTimezone(userId: string, db: typeof pool | PoolClient = pool): Promise<string> {
  const result = await db.query<{ timezone: string | null }>(
    `select timezone from user_settings where profile_id = $1`,
    [userId],
  );
  const timezone = result.rows[0]?.timezone ?? DEFAULT_TIMEZONE;
  try {
    getDateKey(new Date(), timezone);
    return timezone;
  } catch (e) {
    return DEFAULT_TIMEZONE;
  }
}

async function loadBudgetPeriods(userId: string, db: typeof pool | PoolClient = pool): Promise<VacationRow[]> {
  const result = await db.query<VacationRow>(
    `select id, user_id, start_at, planned_end_at, ended_at, days_used, streak_at_freeze,
            status, timezone, start_date, planned_end_date, activation_key, welcome_back_seen_at
       from vacation_periods
      where user_id = $1
        and (status = 'active' or start_at >= now() - interval '200 days')
      order by start_at`,
    [userId],
  );
  return result.rows;
}

async function sendWelcomeBack(
  client: PoolClient,
  userId: string,
  periodId: string | number,
  streakAtFreeze: number,
): Promise<void> {
  await client.query(
    `insert into notifications (user_id, type, title, body, data, idempotency_key)
     values ($1, 'premium', 'Welcome back!', $2, $3::jsonb, $4)
     on conflict (user_id, idempotency_key) do nothing`,
    [
      userId,
      `Your ${streakAtFreeze}-day streak is safe. Your next suggested action is your daily check-in.`,
      JSON.stringify({ url: "/dashboard", vacationPeriodId: String(periodId), streak: streakAtFreeze }),
      `vacation-welcome-back:${periodId}`,
    ],
  );
}

async function finishVacation(
  userId: string,
  periodId: string | number,
  now: Date,
  automatic: boolean,
): Promise<boolean> {
  const client = await pool.connect();
  let transactionStarted = false;
  let ended = false;
  try {
    await client.query("begin");
    transactionStarted = true;
    const profile = await client.query<{ current_streak: number }>(
      `select current_streak from profiles where id = $1 for update`,
      [userId],
    );

    const result = await client.query<VacationRow>(
      `select id, user_id, start_at, planned_end_at, ended_at, days_used, streak_at_freeze,
              status, timezone, start_date, planned_end_date, activation_key, welcome_back_seen_at
         from vacation_periods where id = $1 and user_id = $2 for update`,
      [periodId, userId],
    );
    const period = result.rows[0];
    if (!period) throw new NotFoundError("Vacation period not found.");
    if (period.status !== "active") {
      await client.query("commit");
      transactionStarted = false;
      return false;
    }

    const plannedEnd = new Date(period.planned_end_at);
    const automaticallyEnded = automatic;
    const endedAt = plannedEnd.getTime() <= now.getTime() ? plannedEnd : now;
    const daysUsed = getVacationDaysUsedAt(
      dateKey(period.start_date),
      dateKey(period.planned_end_date),
      endedAt,
      period.timezone ?? DEFAULT_TIMEZONE,
    );
    const status = automaticallyEnded ? "ended" : "cancelled";

    await client.query(
      `update vacation_periods
          set status = $2, ended_at = $3, days_used = $4, streak_at_freeze = $5
        where id = $1 and status = 'active'`,
      [period.id, status, endedAt, daysUsed, profile.rows[0]?.current_streak ?? period.streak_at_freeze],
    );
    await sendWelcomeBack(client, userId, period.id, profile.rows[0]?.current_streak ?? period.streak_at_freeze);
    await client.query("commit");
    transactionStarted = false;
    ended = true;
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("rollback");
      } catch (rollbackError) {
        console.error("[vacation] Failed to roll back end transaction:", rollbackError);
      }
    }
    throw error;
  } finally {
    client.release();
  }
  return ended;
}

async function endExpiredUserVacation(userId: string, now: Date): Promise<void> {
  const result = await pool.query<{ id: string | number; planned_end_at: Date | string }>(
    `select id, planned_end_at from vacation_periods
      where user_id = $1 and status = 'active'
      order by start_at desc limit 1`,
    [userId],
  );
  const active = result.rows[0];
  if (!active) return;

  if (new Date(active.planned_end_at).getTime() <= now.getTime()) {
    await finishVacation(userId, active.id, now, true);
  }
}

export async function getVacationStatus(userId: string, now = new Date()): Promise<VacationStatus> {
  parseProfileId(userId);
  await endExpiredUserVacation(userId, now);

  const [premium, timezone, periods, profile, welcomeResult] = await Promise.all([
    isPremiumUser(userId),
    getTimezone(userId),
    loadBudgetPeriods(userId),
    pool.query<{ created_at: Date }>(`select created_at from profiles where id = $1`, [userId]),
    pool.query<VacationRow>(
      `select id, user_id, start_at, planned_end_at, ended_at, days_used, streak_at_freeze,
              status, timezone, start_date, planned_end_date, activation_key, welcome_back_seen_at
         from vacation_periods
        where user_id = $1 and status in ('ended', 'cancelled')
          and ended_at is not null and welcome_back_seen_at is null
        order by ended_at desc limit 1`,
      [userId],
    ),
  ]);
  if (!profile.rows[0]) throw new NotFoundError("Profile not found.");

  const budget = calculateVacationBudget(
    periods.map((p) => ({
      startAt: p.start_at,
      endedAt: p.ended_at,
      startDate: dateKey(p.start_date),
      plannedEndDate: dateKey(p.planned_end_date),
      daysUsed: p.days_used,
      status: p.status,
      timezone: p.timezone,
    })),
    profile.rows[0].created_at,
    now,
  );
  const active = periods.find((period) => period.status === "active") ?? null;
  const cooldownActive = isVacationCooldownActive(budget.nextUnlockAt, now);
  const cooldownUntil = cooldownActive ? budget.nextUnlockAt : null;

  const unavailableReason = active
    ? null
    : !premium
    ? "premium_required"
    : budget.remainingDays <= 0
      ? "budget_exhausted"
      : cooldownActive
        ? "locked"
        : null;
  const welcome = welcomeResult.rows[0];

  return {
    premium,
    state: active ? "active" : unavailableReason ? "unavailable" : "off",
    unavailableReason,
    timezone,
    today: getDateKey(now, timezone),
    budget,
    cooldownUntil,
    active: active
      ? {
          id: String(active.id),
          startAt: iso(active.start_at),
          plannedEndAt: iso(active.planned_end_at),
          plannedEndDate: dateKey(active.planned_end_date),
          daysLeft: (() => {
            try {
              return Math.max(
                0,
                differenceInVacationDays(
                  dateKey(active.planned_end_date),
                  getDateKey(now, active.timezone ?? timezone),
                ) + 1,
              );
            } catch (e) {
              // Failsafe for invalid timezones
              return 0;
            }
          })(),
          streakAtFreeze: active.streak_at_freeze,
        }
      : null,
    welcomeBack: welcome?.ended_at
      ? {
          id: String(welcome.id),
          endedAt: iso(welcome.ended_at),
          streakAtFreeze: welcome.streak_at_freeze,
        }
      : null,
  };
}

export async function activateVacation(
  userId: string,
  endDate: string,
  activationKey: string,
  now = new Date(),
): Promise<VacationStatus> {
  parseProfileId(userId);
  if (!UUID_PATTERN.test(activationKey)) throw new BadRequestError("Invalid activation key.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(endDate)) throw new BadRequestError("Invalid vacation end date.");

  await endExpiredUserVacation(userId, now);
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("begin");
    transactionStarted = true;
    const profile = await client.query<{ current_streak: number; created_at: Date }>(
      `select current_streak, created_at from profiles where id = $1 for update`,
      [userId],
    );
    if (!profile.rows[0]) throw new NotFoundError("Profile not found.");

    const replay = await client.query<{ id: string | number }>(
      `select id from vacation_periods where user_id = $1 and activation_key = $2`,
      [userId, activationKey],
    );
    if (replay.rows[0]) {
      await client.query("commit");
      transactionStarted = false;
    } else {
      if (!(await isPremiumUser(userId, client))) {
        throw new ForbiddenError("Premium is required for vacation mode.");
      }

      const current = await client.query<{ id: string | number }>(
        `select id from vacation_periods where user_id = $1 and status = 'active' for update`,
        [userId],
      );
      if (current.rows[0]) throw new ConflictError("A vacation is already active.");

      const timezone = await getTimezone(userId, client);
      const startDate = getDateKey(now, timezone);
      const todayDate = new Date(`${startDate}T00:00:00.000Z`);
      const validEndDate = new Date(`${endDate}T00:00:00.000Z`);
      if (!Number.isFinite(validEndDate.getTime()) || validEndDate.toISOString().slice(0, 10) !== endDate) {
        throw new BadRequestError("Invalid vacation end date.");
      }

      const budgetPeriods = await loadBudgetPeriods(userId, client);
      const budget = calculateVacationBudget(
        budgetPeriods.map((period) => ({
          startAt: period.start_at,
          endedAt: period.ended_at,
          startDate: dateKey(period.start_date),
          plannedEndDate: dateKey(period.planned_end_date),
          daysUsed: period.days_used,
          status: period.status,
          timezone: period.timezone,
        })),
        profile.rows[0].created_at,
        now,
      );
      if (budget.remainingDays <= 0) throw new ConflictError("No vacation days remain in the rolling budget.");

      if (isVacationCooldownActive(budget.nextUnlockAt, now)) {
        throw new ConflictError("Vacation mode is cooling down.");
      }

      const daysRequested = differenceInVacationDays(endDate, startDate) + 1;
      if (daysRequested < 1 || daysRequested > budget.remainingDays) {
        throw new BadRequestError("The selected end date exceeds the available vacation budget.");
      }
      const plannedEndDate = endDate;
      const plannedEndAt = localMidnightUtc(addVacationDays(plannedEndDate, 1), timezone);
      if (plannedEndAt.getTime() <= now.getTime()) {
        throw new BadRequestError("The selected end date must be today or later.");
      }
      if (todayDate.toISOString().slice(0, 10) !== startDate) {
        throw new BadRequestError("Unable to resolve the current local date.");
      }

      await client.query(
        `insert into vacation_periods
           (user_id, start_at, planned_end_at, days_used, streak_at_freeze, status,
            timezone, start_date, planned_end_date, activation_key)
         values ($1, $2, $3, 0, $4, 'active', $5, $6, $7, $8)`,
        [
          userId,
          now,
          plannedEndAt,
          profile.rows[0].current_streak,
          timezone,
          startDate,
          plannedEndDate,
          activationKey,
        ],
      );
      await client.query("commit");
      transactionStarted = false;
    }
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("rollback");
      } catch (rollbackError) {
        console.error("[vacation] Failed to roll back activation transaction:", rollbackError);
      }
    }
    throw error;
  } finally {
    client.release();
  }

  return getVacationStatus(userId, now);
}

export async function endVacation(
  userId: string,
  periodId: string,
  now = new Date(),
): Promise<VacationStatus> {
  parseProfileId(userId);
  if (!/^\d+$/.test(periodId)) throw new BadRequestError("Invalid vacation period.");
  await finishVacation(userId, periodId, now, false);
  return getVacationStatus(userId, now);
}

export async function acknowledgeVacationWelcomeBack(
  userId: string,
  periodId: string,
): Promise<void> {
  parseProfileId(userId);
  if (!/^\d+$/.test(periodId)) throw new BadRequestError("Invalid vacation period.");
  const result = await pool.query(
    `update vacation_periods set welcome_back_seen_at = now()
      where id = $1 and user_id = $2 and status in ('ended', 'cancelled')
        and welcome_back_seen_at is null
      returning id`,
    [periodId, userId],
  );
  if ((result.rowCount ?? 0) === 0) {
    const exists = await pool.query(
      `select id from vacation_periods
        where id = $1 and user_id = $2 and status in ('ended', 'cancelled')`,
      [periodId, userId],
    );
    if ((exists.rowCount ?? 0) === 0) throw new NotFoundError("Vacation period not found.");
  }
}

export async function endExpiredVacations(now = new Date()): Promise<number> {
  const candidates = await pool.query<{ id: string | number; user_id: string }>(
    `select id, user_id from vacation_periods
      where status = 'active'
        and planned_end_at <= $1
      order by planned_end_at`,
    [now],
  );
  let endedCount = 0;
  for (const candidate of candidates.rows) {
    if (await finishVacation(candidate.user_id, candidate.id, now, true)) endedCount += 1;
  }
  return endedCount;
}

/** Sends at most one reminder per user-local calendar day; the notification
 * idempotency key makes scheduler retries safe. */
export async function runVacationReminderSweep(now = new Date()): Promise<number> {
  const result = await pool.query<{
    id: string | number;
    user_id: string;
    timezone: string;
    local_day: string;
    kind: "active" | "return";
  }>(
    `select v.id, v.user_id, coalesce(nullif(v.timezone, ''), $1) as timezone,
            to_char($2::timestamptz at time zone coalesce(nullif(v.timezone, ''), $1), 'YYYY-MM-DD') as local_day,
            case when v.status = 'active' then 'active' else 'return' end as kind
       from vacation_periods v
       join user_settings s on s.profile_id = v.user_id and s.notifications_enabled = true
      where (v.status = 'active' and v.start_at <= $2 and v.planned_end_at > $2)
         or (v.status in ('ended', 'cancelled') and v.ended_at is not null
             and ($2::timestamptz at time zone coalesce(nullif(v.timezone, ''), $1))::date
                 - (v.ended_at at time zone coalesce(nullif(v.timezone, ''), $1))::date between 1 and 7
             and not exists (
               select 1 from focus_sessions f
                where f.profile_id = v.user_id and f.ended_at > v.ended_at
                  and f.ended_at is not null and f.duration_minutes >= 1
             ))`,
    [DEFAULT_TIMEZONE, now],
  );
  let sent = 0;
  for (const row of result.rows) {
    const isActive = row.kind === "active";
    await tryCreateNotification({
      userId: row.user_id,
      type: "premium",
      title: isActive ? "Vacation mode" : "Ready to focus again?",
      body: isActive
        ? "Your streak is protected. A focus session today can grow it."
        : "Your streak is protected. Complete a focus session to continue your routine.",
      data: { url: "/dashboard", vacationPeriodId: String(row.id), date: row.local_day },
      idempotencyKey: `vacation-${row.kind}:${row.id}:${row.local_day}`,
    });
    sent += 1;
  }
  return sent;
}

export async function getVacationPeriodsForStreak(
  userId: string,
  db: Pool | PoolClient = pool,
): Promise<VacationRow[]> {
  parseProfileId(userId);
  const result = await db.query<VacationRow>(
    `select id, user_id, start_at, planned_end_at, ended_at, days_used, streak_at_freeze,
            status, timezone, start_date, planned_end_date, activation_key, welcome_back_seen_at
       from vacation_periods
      where user_id = $1
      order by start_at`,
    [userId],
  );
  return result.rows;
}
