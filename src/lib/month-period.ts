import { APP_TIMEZONE } from "@/lib/db/dates";

/** Interval [start, end) expressed as UTC ISO instants. */
export interface IsoPeriod {
  start: string;
  end: string;
}

/** Offset of APP_TIMEZONE at an instant, in minutes (negative west of UTC). */
function timezoneOffsetMinutes(instant: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: APP_TIMEZONE,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  return (asUtc - instant.getTime()) / 60_000;
}

/** UTC instant of local midnight in APP_TIMEZONE for a YYYY-MM-DD date. */
export function zonedMidnightIso(isoDate: string): string {
  const [year, month, day] = isoDate.slice(0, 10).split("-").map(Number);
  const naive = new Date(Date.UTC(year, month - 1, day));
  const offset = timezoneOffsetMinutes(naive);
  return new Date(naive.getTime() - offset * 60_000).toISOString();
}

/**
 * Month window [first instant of the month, first instant of the next month)
 * in the product timezone. The single source of truth for "current month".
 */
export function getMonthPeriod(monthDate: string): IsoPeriod {
  const key = monthDate.slice(0, 7);
  const [year, month] = key.split("-").map(Number);
  const nextKey = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 7);
  return {
    start: zonedMidnightIso(`${key}-01`),
    end: zonedMidnightIso(`${nextKey}-01`),
  };
}

/** True when the instant belongs to [period.start, period.end). */
export function isWithinPeriod(value: string | Date, period: IsoPeriod): boolean {
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return (
    Number.isFinite(time) &&
    time >= Date.parse(period.start) &&
    time < Date.parse(period.end)
  );
}
