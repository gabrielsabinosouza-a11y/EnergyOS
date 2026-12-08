import test from "node:test";
import assert from "node:assert/strict";
import {
  parseSleepMinutes,
  resolveWindow,
  SLEEP_CHECKIN_OPEN_OFFSET_HOURS,
  type SleepWindow,
} from "./sleep-checkin";
import { addDaysIso, todayIso } from "./dates";

function windowFor(sleepMin: number): SleepWindow {
  const openMin =
    (sleepMin - SLEEP_CHECKIN_OPEN_OFFSET_HOURS * 60 + 24 * 60) % (24 * 60);
  return {
    sleepMin,
    openMin,
    wrap: openMin > sleepMin,
    opensLabel: "",
    sleepLabel: "",
  };
}

/** Instant at HH:MM on `isoDate` in APP_TIMEZONE (fixed UTC-3). */
function at(isoDate: string, hh: number, mm = 0): Date {
  return new Date(
    `${isoDate}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00-03:00`,
  );
}

test("parseSleepMinutes: HH:MM, HH:MM:SS, invalid → default 23:00", () => {
  assert.equal(parseSleepMinutes("23:00"), 23 * 60);
  assert.equal(parseSleepMinutes("23:00:00"), 23 * 60);
  assert.equal(parseSleepMinutes("07:30"), 7 * 60 + 30);
  assert.equal(parseSleepMinutes(null), 23 * 60);
  assert.equal(parseSleepMinutes(undefined), 23 * 60);
  assert.equal(parseSleepMinutes(""), 23 * 60);
  assert.equal(parseSleepMinutes("99:99"), 23 * 60);
});

test("window opens 4h before sleep time and closes at sleep time (23:00 → 19:00–23:00)", () => {
  const win = windowFor(23 * 60);
  const today = todayIso();

  const inside = resolveWindow(win, at(today, 20, 0));
  assert.equal(inside.phase, "inside");
  assert.equal(inside.instance.checkinDate, today);
  assert.equal(inside.instance.opensAt, at(today, 19, 0).toISOString());
  assert.equal(inside.instance.closesAt, at(today, 23, 0).toISOString());

  const early = resolveWindow(win, at(today, 10, 0));
  assert.equal(early.phase, "early");
  assert.equal(early.instance.opensAt, at(today, 19, 0).toISOString());

  const closed = resolveWindow(win, at(today, 23, 30));
  assert.equal(closed.phase, "closed");
});

test("sleep 02:00 wraps midnight: 22:00 → 02:00(+1d), claim date = window open date", () => {
  const win = windowFor(2 * 60);
  assert.equal(win.wrap, true);
  const today = todayIso();
  const tomorrow = addDaysIso(today, 1);

  // 23:30 — inside tonight's window (opened today 22:00).
  const night = resolveWindow(win, at(today, 23, 30));
  assert.equal(night.phase, "inside");
  assert.equal(night.instance.checkinDate, today);
  assert.equal(night.instance.closesAt, at(tomorrow, 2, 0).toISOString());

  // 00:30 next day — still inside the SAME window (opened yesterday 22:00),
  // so the claim dedupes against yesterday's checkin_date.
  const afterMidnight = resolveWindow(win, at(tomorrow, 0, 30));
  assert.equal(afterMidnight.phase, "inside");
  assert.equal(afterMidnight.instance.checkinDate, today);

  // 03:00 — window closed; next opens tonight 22:00.
  const early = resolveWindow(win, at(tomorrow, 3, 0));
  assert.equal(early.phase, "early");
  assert.equal(early.instance.checkinDate, tomorrow);
  assert.equal(early.instance.opensAt, at(tomorrow, 22, 0).toISOString());
});

test("early morning sleep (04:30) does not wrap: window 00:30–04:30 same day", () => {
  const win = windowFor(4 * 60 + 30);
  assert.equal(win.wrap, false);
  const today = todayIso();

  const inside = resolveWindow(win, at(today, 2, 0));
  assert.equal(inside.phase, "inside");
  assert.equal(inside.instance.checkinDate, today);

  const closed = resolveWindow(win, at(today, 5, 0));
  assert.equal(closed.phase, "closed");
});
