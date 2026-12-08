import test from "node:test";
import assert from "node:assert/strict";
import { buildSettingsUpsert } from "./settings";

test("partial settings updates only write submitted keys and normalize legacy times", () => {
  const sleep = buildSettingsUpsert("profile-1", { sleepTime: "10:00 PM" });
  assert.ok(sleep);
  assert.match(sleep.query, /insert into user_settings \(profile_id, sleep_time\)/);
  assert.match(sleep.query, /sleep_time = excluded\.sleep_time/);
  assert.doesNotMatch(sleep.query, /focus_time =|preferred_theme =|notifications_enabled =/);
  assert.deepEqual(sleep.values, ["profile-1", "22:00"]);

  const focus = buildSettingsUpsert("profile-1", { focusTime: "05:00 AM" });
  assert.ok(focus);
  assert.match(focus.query, /profile_id, focus_time/);
  assert.deepEqual(focus.values, ["profile-1", "05:00"]);
});

test("an empty partial update does not produce an upsert", () => {
  assert.equal(buildSettingsUpsert("profile-1", {}), null);
});

test("Prime theme and effects are saved as user-scoped settings", () => {
  const prime = buildSettingsUpsert("profile-1", {
    seasonalTheme: "prime",
    primeEffectsEnabled: false,
  });
  assert.ok(prime);
  assert.match(prime.query, /prime_effects_enabled, seasonal_theme/);
  assert.match(prime.query, /prime_effects_enabled = excluded\.prime_effects_enabled/);
  assert.deepEqual(prime.values, ["profile-1", false, "prime"]);
});

test("seasonal theme 'auto' is stored as an explicit choice, null clears it", () => {
  // "auto" explícito = segue o calendário (diferente de null = nunca escolheu,
  // que usa o tema padrão Synthwave para Premium).
  const auto = buildSettingsUpsert("profile-1", { seasonalTheme: "auto" });
  assert.ok(auto);
  assert.deepEqual(auto.values, ["profile-1", "auto"]);

  const cleared = buildSettingsUpsert("profile-1", { seasonalTheme: null });
  assert.ok(cleared);
  assert.deepEqual(cleared.values, ["profile-1", null]);
});
