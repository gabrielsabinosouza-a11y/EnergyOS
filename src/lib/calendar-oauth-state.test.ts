import assert from "node:assert/strict";
import test from "node:test";
import { signOAuthState, verifyOAuthState } from "./calendar-oauth-state";

test("OAuth state is signed, expires, and is bound to the initiating browser cookie", () => {
  const previous = process.env.GOOGLE_OAUTH_STATE_SECRET;
  process.env.GOOGLE_OAUTH_STATE_SECRET = "local-test-state-secret-0123456789abcdef";
  try {
    const now = 1_800_000_000_000;
    const state = signOAuthState("profile-local-test", now);
    assert.equal(verifyOAuthState(state, state, now), "profile-local-test");
    assert.equal(verifyOAuthState(state, "different-browser", now), null);
    assert.equal(verifyOAuthState(state, state, now + 10 * 60_000), null);
    assert.equal(verifyOAuthState(`${state}x`, state, now), null);
  } finally {
    if (previous === undefined) delete process.env.GOOGLE_OAUTH_STATE_SECRET;
    else process.env.GOOGLE_OAUTH_STATE_SECRET = previous;
  }
});

test("OAuth state signing fails closed without a dedicated state secret", () => {
  const previous = process.env.GOOGLE_OAUTH_STATE_SECRET;
  delete process.env.GOOGLE_OAUTH_STATE_SECRET;
  try {
    assert.throws(() => signOAuthState("profile-local-test"), /state secret/);
    assert.equal(verifyOAuthState("bad", "bad"), null);
  } finally {
    if (previous !== undefined) process.env.GOOGLE_OAUTH_STATE_SECRET = previous;
  }
});
