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
