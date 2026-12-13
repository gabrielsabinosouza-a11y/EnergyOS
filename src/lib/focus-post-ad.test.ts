import assert from "node:assert/strict";
import test from "node:test";
import { claimFocusAdSession } from "./focus-post-ad";

function createStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
}

test("claims an ad impression only once for a completed session", () => {
  const storage = createStorage();
  const sessionId = 8_100_000_001;

  assert.equal(claimFocusAdSession(sessionId, storage), true);
  assert.equal(storage.getItem(`energyos_focus_ad_seen_${sessionId}`), "1");
  assert.equal(claimFocusAdSession(sessionId, storage), false);
});

test("does not claim an impression already stored for the session", () => {
  const sessionId = 8_100_000_002;
  const storage = createStorage({ [`energyos_focus_ad_seen_${sessionId}`]: "1" });

  assert.equal(claimFocusAdSession(sessionId, storage), false);
});

test("rejects invalid session identifiers", () => {
  assert.equal(claimFocusAdSession(0, null), false);
  assert.equal(claimFocusAdSession(Number.NaN, null), false);
});
