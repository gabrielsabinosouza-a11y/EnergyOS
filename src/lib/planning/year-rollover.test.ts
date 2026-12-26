import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { todayIso, viewLabel, yearRange } from "./dates";
import { dayOfYear, daysInYear, isoWeekNumber } from "./year-orbit";
import {
  checkYearRollover,
  dateKeyAt,
  msUntilNextYear,
  nextRolloverDelay,
  yearOfInstant,
  yearStartInstant,
} from "./year-rollover";

/** Instant for a local wall-clock time in America/Sao_Paulo (UTC-3, no DST). */
function sp(local: string): Date {
  return new Date(`${local}-03:00`);
}

test("Dec 31 2026 23:59 -> Jan 1 2027 00:00 rolls over once to Jan 1 2027", () => {
  const before = sp("2026-12-31T23:59:00");
  const midnight = sp("2027-01-01T00:00:00");

  assert.equal(yearOfInstant(before), 2026);
  assert.equal(msUntilNextYear(before), 60_000);
  assert.equal(nextRolloverDelay(before), 60_000);

  // Still Dec 31: no reset, last observed year stays 2026.
  const at2319 = checkYearRollover({ now: before, observedYear: 2026 });
  assert.equal(at2319.year, 2026);
  assert.equal(at2319.resetTo, null);
  assert.equal(at2319.nextObservedYear, 2026);

  // At local midnight the year changes and the view resets to Jan 1.
  const atMidnight = checkYearRollover({ now: midnight, observedYear: 2026 });
  assert.equal(atMidnight.year, 2027);
  assert.equal(atMidnight.resetTo, "2027-01-01");
  assert.equal(atMidnight.nextObservedYear, 2027);

  // A later check in the same year must not reset again (not even after manual nav).
  const later = checkYearRollover({ now: sp("2027-01-01T00:00:01"), observedYear: 2027 });
  assert.equal(later.resetTo, null);
  assert.equal(later.nextObservedYear, 2027);

  // Next timer target is Jan 1 2028 00:00 local (2027 is not a leap year).
  assert.equal(yearStartInstant(2027).toISOString(), "2027-01-01T03:00:00.000Z");
  assert.equal(yearStartInstant(2028).toISOString(), "2028-01-01T03:00:00.000Z");
  assert.equal(msUntilNextYear(midnight), 365 * 86_400_000);
  // Timer waits are chunked below the browser maximum instead of overflowing.
  assert.equal(nextRolloverDelay(midnight), 2_147_483_647);
});

test("opening the page on Jan 1 2027 starts on today (Jan 1) with year 2027", () => {
  const now = sp("2027-01-01T00:05:00");
  assert.equal(dateKeyAt(now), "2027-01-01");
  // `todayIso` (used by the initial selectedDate effect) with a mocked clock.
  mock.timers.enable({ apis: ["Date"], now });
  try {
    assert.equal(todayIso(), "2027-01-01");
  } finally {
    mock.timers.reset();
  }

  // First observation does not reset — the initial date is already today.
  const opened = checkYearRollover({ now, observedYear: null });
  assert.equal(opened.year, 2027);
  assert.equal(opened.resetTo, null);
  assert.equal(opened.nextObservedYear, 2027);

  // Derived Year-view labels/ranges for the initial date.
  assert.equal(viewLabel("2027-01-01", "year"), "2027");
  assert.deepEqual(yearRange("2027-01-01"), { start: "2027-01-01", end: "2027-12-31" });
  assert.equal(dayOfYear("2027-01-01"), 1);
  assert.equal(isoWeekNumber(2027, 1, 1), 53);
  assert.equal(daysInYear(2027), 365);
});

test("opening mid-year keeps today and never resets during the year", () => {
  const now = sp("2027-06-15T12:00:00");
  assert.equal(dateKeyAt(now), "2027-06-15");
  const opened = checkYearRollover({ now, observedYear: null });
  assert.equal(opened.nextObservedYear, 2027);
  assert.equal(opened.resetTo, null);

  // Manual navigation to a previous year is not overridden by a same-year check.
  const manualNav = checkYearRollover({ now, observedYear: 2027 });
  assert.equal(manualNav.resetTo, null);
});

test("hidden tab resumed after midnight performs the missed reset once", () => {
  // Mounted Dec 31 2026 23:59; tab goes hidden before midnight, so no timer
  // callback runs. Visibility resumes at 00:10 on Jan 1 2027.
  const mounted = sp("2026-12-31T23:59:00");
  const initial = checkYearRollover({ now: mounted, observedYear: null });
  let observedYear = initial.nextObservedYear;
  assert.equal(observedYear, 2026);

  const resumed = checkYearRollover({
    now: sp("2027-01-01T00:10:00"),
    observedYear,
  });
  assert.equal(resumed.resetTo, "2027-01-01");
  observedYear = resumed.nextObservedYear;

  // Late timer firing after visibility already reset must not reset again.
  const lateTimer = checkYearRollover({
    now: sp("2027-01-01T00:10:01"),
    observedYear,
  });
  assert.equal(lateTimer.resetTo, null);
});

test("leap year 2028: 366 days and Jan 1 2028 reset", () => {
  const midnight = sp("2028-01-01T00:00:00");
  const rollover = checkYearRollover({ now: midnight, observedYear: 2027 });
  assert.equal(rollover.year, 2028);
  assert.equal(rollover.resetTo, "2028-01-01");
  assert.equal(rollover.nextObservedYear, 2028);

  assert.equal(daysInYear(2028), 366);
  assert.equal(dayOfYear("2028-02-29"), 60);
  assert.equal(dayOfYear("2028-12-31"), 366);
  assert.equal(msUntilNextYear(midnight), 366 * 86_400_000);

  // 2028-01-01 is a Saturday → ISO week 52 of 2027.
  assert.equal(isoWeekNumber(2028, 1, 1), 52);
});
