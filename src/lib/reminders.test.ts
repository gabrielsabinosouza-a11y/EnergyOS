import test from "node:test";
import assert from "node:assert/strict";
import { getReminderDelay } from "./reminders";

test("reminders are scheduled in the user's timezone", () => {
  const now = new Date("2026-03-15T12:00:00.000Z");
  assert.equal(getReminderDelay("10:00", "America/New_York", now), 2 * 60 * 60 * 1000);
  assert.equal(getReminderDelay("10:00", "America/Sao_Paulo", now), 1 * 60 * 60 * 1000);
});
