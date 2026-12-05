import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSettingsTime, sleepDurationMinutes } from "./settings-time";
import { parseOptionalTime } from "./db/validation";

test("normalizes legacy AM/PM values and canonical 24-hour times", () => {
  assert.equal(normalizeSettingsTime("10:00 PM"), "22:00");
  assert.equal(normalizeSettingsTime("05:00 AM"), "05:00");
  assert.equal(normalizeSettingsTime("12:00 AM"), "00:00");
  assert.equal(normalizeSettingsTime("12:00 PM"), "12:00");
  assert.equal(normalizeSettingsTime("22:00:00"), "22:00");
});

test("calculates overnight sleep duration and recognizes equal times", () => {
  assert.equal(sleepDurationMinutes("22:00", "05:00"), 7 * 60);
  assert.equal(sleepDurationMinutes("23:30", "07:00"), 7 * 60 + 30);
  assert.equal(sleepDurationMinutes("05:00", "05:00"), 0);
});

test("API time validation stores legacy 12-hour inputs in canonical HH:mm", () => {
  assert.equal(parseOptionalTime("10:00 PM", "Horário de sono"), "22:00");
  assert.equal(parseOptionalTime("05:00 AM", "Horário de foco"), "05:00");
});
