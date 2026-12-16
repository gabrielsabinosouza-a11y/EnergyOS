export const VACATION_MAX_DAYS = 15;
export const VACATION_UNLOCK_MONTHS = 6;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface VacationBudgetPeriod {
  startAt: Date | string;
  endedAt?: Date | string | null;
  startDate: string;
  plannedEndDate: string;
  daysUsed: number;
  status: "active" | "ended" | "cancelled" | null;
  timezone: string | null;
}

export interface VacationBudget {
  remainingDays: number;
  nextUnlockAt: string | null;
}

export interface VacationStatus {
  premium: boolean;
  state: "active" | "off" | "unavailable";
  unavailableReason: "premium_required" | "budget_exhausted" | "cooldown" | "locked" | null;
  timezone: string;
  today: string;
  budget: VacationBudget;
  cooldownUntil: string | null;
  active: {
    id: string;
    startAt: string;
    plannedEndAt: string;
    plannedEndDate: string;
    daysLeft: number;
    streakAtFreeze: number;
  } | null;
  welcomeBack: {
    id: string;
    endedAt: string;
    streakAtFreeze: number;
  } | null;
}

export interface VacationStreakPeriod extends VacationBudgetPeriod {
  startAt: Date | string;
}

export function getDateKey(date: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  if (!year || !month || !day) throw new RangeError(`Unable to resolve date in timezone ${timezone}.`);
  return `${year}-${month}-${day}`;
}

export function addVacationDays(date: string, days: number): string {
  const ordinal = dateOrdinal(date) + days;
  return new Date(ordinal * DAY_MS).toISOString().slice(0, 10);
}

export function differenceInVacationDays(later: string, earlier: string): number {
  return dateOrdinal(later) - dateOrdinal(earlier);
}

export function localMidnightUtc(dateKey: string, timezone: string): Date {
  const targetOrdinal = dateOrdinal(dateKey);
  const approximate = targetOrdinal * DAY_MS;
  let low = approximate - 48 * 60 * 60 * 1000;
  let high = approximate + 48 * 60 * 60 * 1000;

  while (getDateKey(new Date(low), timezone) >= dateKey) low -= 24 * 60 * 60 * 1000;
  while (getDateKey(new Date(high), timezone) < dateKey) high += 24 * 60 * 60 * 1000;

  while (high - low > 1) {
    const midpoint = low + Math.floor((high - low) / 2);
    if (getDateKey(new Date(midpoint), timezone) >= dateKey) high = midpoint;
    else low = midpoint;
  }

  const boundary = new Date(high);
  if (getDateKey(boundary, timezone) !== dateKey) {
    throw new RangeError(`${dateKey} does not exist in timezone ${timezone}.`);
  }
  return boundary;
}

export function getVacationDaysUsedAt(
  startDate: string,
  plannedEndDate: string,
  now: Date,
  timezone: string,
): number {
  const today = getDateKey(now, timezone);
  const plannedDays = differenceInVacationDays(plannedEndDate, startDate) + 1;
  if (plannedDays < 1) return 0;
  if (today < startDate) return 0;
  return Math.min(plannedDays, Math.max(1, differenceInVacationDays(today, startDate) + 1));
}

export function getVacationDaysUsedAtEnd(
  startDate: string,
  plannedEndDate: string,
  endedAt: Date,
  timezone: string,
): number {
  return getVacationDaysUsedAt(startDate, plannedEndDate, endedAt, timezone);
}

export function calculateVacationBudget(
  periods: VacationBudgetPeriod[],
  _createdAt: Date,
  now: Date,
): VacationBudget {
  const latestVacation = periods.reduce(
    (latest: VacationBudgetPeriod | null, p) => (!latest || new Date(p.endedAt ?? p.startAt) > new Date(latest.endedAt ?? latest.startAt) ? p : latest),
    null,
  );

  const unlockDate = latestVacation
    ? addUtcMonthsClamped(new Date(latestVacation.endedAt ?? latestVacation.startAt), VACATION_UNLOCK_MONTHS)
    : null;
  const nextUnlockAt = unlockDate?.toISOString() ?? null;
  const remainingDays = !unlockDate || now >= unlockDate ? VACATION_MAX_DAYS : 0;

  return {
    remainingDays,
    nextUnlockAt,
  };
}

export function getVacationUnavailableReason(
  premium: boolean,
  active: boolean,
  budget: VacationBudget,
  now: Date,
): VacationStatus["unavailableReason"] {
  if (active) return null;
  if (!premium) return "premium_required";
  if (budget.remainingDays <= 0) return "budget_exhausted";
  if (isVacationCooldownActive(budget.nextUnlockAt, now)) return "locked";
  return null;
}

export function isVacationCooldownActive(
  endedAt: Date | string | null,
  now: Date,
): boolean {
  if (!endedAt) return false;
  const endedAtMs = typeof endedAt === "string" ? Date.parse(endedAt) : endedAt.getTime();
  return Number.isFinite(endedAtMs) && now.getTime() < endedAtMs;
}

export function getVacationStreakDays(
  periods: VacationStreakPeriod[],
  now: Date,
  productTimezone: string,
): string[] {
  const days = new Set<string>();

  for (const period of periods) {
    const timezone = period.timezone ?? "America/Sao_Paulo";
    const usedDays = period.status === "active"
      ? getVacationDaysUsedAt(period.startDate, period.plannedEndDate, now, timezone)
      : Math.max(0, Math.min(period.daysUsed, differenceInVacationDays(period.plannedEndDate, period.startDate) + 1));
    if (usedDays === 0) continue;

    const startAt = new Date(period.startAt);
    const endExclusive = localMidnightUtc(addVacationDays(period.startDate, usedDays), timezone);
    const firstProductDay = getDateKey(startAt, productTimezone);
    const lastProductDay = getDateKey(new Date(endExclusive.getTime() - 1), productTimezone);

    for (let day = firstProductDay; day <= lastProductDay; day = addVacationDays(day, 1)) {
      days.add(day);
    }
  }

  return [...days].sort();
}

function dateOrdinal(dateKey: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    throw new RangeError(`Invalid calendar date: ${dateKey}.`);
  }
  const timestamp = Date.parse(`${dateKey}T00:00:00.000Z`);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== dateKey) {
    throw new RangeError(`Invalid calendar date: ${dateKey}.`);
  }
  return timestamp / DAY_MS;
}

function addUtcMonthsClamped(date: Date, months: number): Date {
  const result = new Date(date);
  const dayOfMonth = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const finalDayOfMonth = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(dayOfMonth, finalDayOfMonth));
  return result;
}
