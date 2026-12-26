import { APP_TIMEZONE, isoKey, parseIsoKey } from "./dates";

/**
 * Largest delay accepted by browsers for a single setTimeout without
 * overflowing into an immediate callback (~24.8 days).
 */
export const YEAR_ROLLOVER_MAX_TIMEOUT_MS = 2_147_483_647;

/** Calendar key (YYYY-MM-DD) of an instant in the given timezone. */
export function dateKeyAt(instant: Date, timeZone = APP_TIMEZONE): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(instant);
}

export function yearOfInstant(instant: Date, timeZone = APP_TIMEZONE): number {
  return parseIsoKey(dateKeyAt(instant, timeZone)).year;
}

/** Offset of a timezone at an instant, in minutes (negative west of UTC). */
function timezoneOffsetMinutes(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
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

/** UTC instant of local midnight on Jan 1 of `year` in the given timezone. */
export function yearStartInstant(year: number, timeZone = APP_TIMEZONE): Date {
  const naive = Date.UTC(year, 0, 1);
  const firstOffset = timezoneOffsetMinutes(new Date(naive), timeZone);
  let result = new Date(naive - firstOffset * 60_000);
  // Re-check around DST transitions: the offset at the target instant may differ.
  const offsetAtResult = timezoneOffsetMinutes(result, timeZone);
  if (offsetAtResult !== firstOffset) {
    result = new Date(naive - offsetAtResult * 60_000);
  }
  return result;
}

/** Milliseconds until the next local Jan 1 00:00:00. Never negative. */
export function msUntilNextYear(instant: Date, timeZone = APP_TIMEZONE): number {
  const year = yearOfInstant(instant, timeZone);
  return Math.max(0, yearStartInstant(year + 1, timeZone).getTime() - instant.getTime());
}

/** Timeout delay for the next check, chunked to stay within the timer limit. */
export function nextRolloverDelay(instant: Date, timeZone = APP_TIMEZONE): number {
  return Math.max(1, Math.min(msUntilNextYear(instant, timeZone), YEAR_ROLLOVER_MAX_TIMEOUT_MS));
}

export interface YearRolloverResult {
  /** Calendar year at the checked instant. */
  year: number;
  /** Jan 1 of the new year when the year changed; otherwise null. */
  resetTo: string | null;
  /** Value to persist as the last observed year. */
  nextObservedYear: number;
}

/**
 * Detects a calendar-year change in the product timezone.
 *
 * The first observation (observedYear === null) only records the current year,
 * so opening the page mid-year (or on Jan 1 after New Year) does not reset.
 * Every later observation resets exactly once — when the year differs from the
 * recorded one — to Jan 1 of the new year.
 */
export function checkYearRollover(params: {
  now: Date;
  observedYear: number | null;
  timeZone?: string;
}): YearRolloverResult {
  const year = yearOfInstant(params.now, params.timeZone);
  if (params.observedYear === null || params.observedYear === year) {
    return { year, resetTo: null, nextObservedYear: year };
  }
  return { year, resetTo: isoKey(year, 1, 1), nextObservedYear: year };
}
