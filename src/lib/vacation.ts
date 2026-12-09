export const VACATION_BUDGET_DAYS = 15;
export const VACATION_WINDOW_DAYS = 180;
export const VACATION_COOLDOWN_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface VacationBudgetPeriod {
  startDate: string;
  plannedEndDate: string;
  daysUsed: number;
  status: "active" | "ended" | "cancelled";
  timezone: string;
}

export interface VacationBudget {
  usedDays: number;
  remainingDays: number;
  oldestReleaseDate: string | null;
}

export interface VacationStatus {
  premium: boolean;
  state: "active" | "off" | "unavailable";
  unavailableReason: "premium_required" | "budget_exhausted" | "cooldown" | null;
  timezone: string;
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
  now: Date,
): VacationBudget {
  let usedDays = 0;
  let oldestUsedDate: string | null = null;

  for (const period of periods) {
    const daysUsed = period.status === "active"
      ? getVacationDaysUsedAt(period.startDate, period.plannedEndDate, now, period.timezone)
      : Math.max(0, Math.min(period.daysUsed, differenceInVacationDays(period.plannedEndDate, period.startDate) + 1));
    if (daysUsed === 0) continue;

    const today = getDateKey(now, period.timezone);
    const windowStart = addVacationDays(today, -(VACATION_WINDOW_DAYS - 1));
    const windowEnd = addVacationDays(today, 1);
    const usedEnd = addVacationDays(period.startDate, daysUsed);
    const overlapStart = period.startDate > windowStart ? period.startDate : windowStart;
    const overlapEnd = usedEnd < windowEnd ? usedEnd : windowEnd;
    const overlap = Math.max(0, differenceInVacationDays(overlapEnd, overlapStart));

    usedDays += overlap;
    if (overlap > 0 && (oldestUsedDate === null || overlapStart < oldestUsedDate)) {
      oldestUsedDate = overlapStart;
    }
  }

  return {
    usedDays,
    remainingDays: Math.max(0, VACATION_BUDGET_DAYS - usedDays),
    oldestReleaseDate: oldestUsedDate
      ? addVacationDays(oldestUsedDate, VACATION_WINDOW_DAYS)
      : null,
  };
}

export function isVacationCooldownActive(
  endedAt: Date | string | null,
  now: Date,
): boolean {
  if (!endedAt) return false;
  const endedAtMs = typeof endedAt === "string" ? Date.parse(endedAt) : endedAt.getTime();
  return Number.isFinite(endedAtMs) && now.getTime() < endedAtMs + VACATION_COOLDOWN_DAYS * DAY_MS;
}

export function getVacationStreakDays(
  periods: VacationStreakPeriod[],
  now: Date,
  productTimezone: string,
): string[] {
  const days = new Set<string>();

  for (const period of periods) {
    const usedDays = period.status === "active"
      ? getVacationDaysUsedAt(period.startDate, period.plannedEndDate, now, period.timezone)
      : Math.max(0, Math.min(period.daysUsed, differenceInVacationDays(period.plannedEndDate, period.startDate) + 1));
    if (usedDays === 0) continue;

    const startAt = new Date(period.startAt);
    const endExclusive = localMidnightUtc(addVacationDays(period.startDate, usedDays), period.timezone);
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
