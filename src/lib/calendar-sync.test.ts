import assert from "node:assert/strict";
import test from "node:test";
import { buildAuthUrl, googleAccountChanged, GOOGLE_CALENDAR_SCOPES, isGoogleOAuthConfigured, missingGoogleOAuthVariables, planOccurrenceKey, stableGoogleEventId } from "./calendar-sync";

test("OAuth configuration requires all secrets and validates the encryption key shape", () => {
  const names = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REDIRECT_URI", "GOOGLE_TOKEN_ENC_KEY", "GOOGLE_OAUTH_STATE_SECRET"] as const;
  const previous = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  try {
    process.env.GOOGLE_CLIENT_ID = "local-test.apps.googleusercontent.com";
    process.env.GOOGLE_CLIENT_SECRET = "local-test-secret";
    process.env.GOOGLE_REDIRECT_URI = "http://localhost:3000/api/calendar/google/callback";
    process.env.GOOGLE_TOKEN_ENC_KEY = "b".repeat(64);
    process.env.GOOGLE_OAUTH_STATE_SECRET = "local-test-state-secret-0123456789abcdef";
    assert.deepEqual(missingGoogleOAuthVariables(), []);
    assert.equal(isGoogleOAuthConfigured(), true);
    process.env.GOOGLE_TOKEN_ENC_KEY = Buffer.alloc(32, 3).toString("base64");
    assert.deepEqual(missingGoogleOAuthVariables(), []);
    process.env.GOOGLE_TOKEN_ENC_KEY = "invalid";
    assert.deepEqual(missingGoogleOAuthVariables(), ["GOOGLE_TOKEN_ENC_KEY"]);
  } finally {
    for (const name of names) {
      const value = previous[name];
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test("Google OAuth requests offline access with only owned read events and app-created calendar scopes", () => {
  const previous = {
    clientId: process.env.GOOGLE_CLIENT_ID,
    redirectUri: process.env.GOOGLE_REDIRECT_URI,
  };
  process.env.GOOGLE_CLIENT_ID = "local-test.apps.googleusercontent.com";
  process.env.GOOGLE_REDIRECT_URI = "http://localhost:3000/api/calendar/google/callback";
  try {
    const url = new URL(buildAuthUrl("opaque-local-state")!);
    assert.equal(url.searchParams.get("access_type"), "offline");
    assert.equal(url.searchParams.get("state"), "opaque-local-state");
    assert.equal(url.searchParams.get("scope"), GOOGLE_CALENDAR_SCOPES);
    assert.match(GOOGLE_CALENDAR_SCOPES, /calendar\.events\.owned\.readonly/);
    assert.match(GOOGLE_CALENDAR_SCOPES, /calendar\.app\.created/);
    assert.doesNotMatch(GOOGLE_CALENDAR_SCOPES, /auth\/calendar(?:\s|$)/);
  } finally {
    if (previous.clientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = previous.clientId;
    if (previous.redirectUri === undefined) delete process.env.GOOGLE_REDIRECT_URI;
    else process.env.GOOGLE_REDIRECT_URI = previous.redirectUri;
  }
});

test("push event IDs are stable and Google account switching requires disconnect first", () => {
  assert.equal(stableGoogleEventId("profile-a", "item-1"), stableGoogleEventId("profile-a", "item-1"));
  assert.match(stableGoogleEventId("profile-a", "item-1"), /^[a-f0-9]{40}$/);
  assert.notEqual(stableGoogleEventId("profile-a", "item-1"), stableGoogleEventId("profile-b", "item-1"));
  assert.equal(googleAccountChanged("User@Example.com", "user@example.com"), false);
  assert.equal(googleAccountChanged("old@example.com", "new@example.com"), true);
  assert.equal(googleAccountChanged("old@example.com", undefined), true);
  assert.equal(googleAccountChanged(null, "new@example.com"), false);
  assert.equal(googleAccountChanged(null, "new@example.com", true), true);
});

test("planOccurrenceKey is unique per series occurrence date and stable", () => {
  const base = { id: 7, seriesId: 3, planDate: "2026-12-25" } as Parameters<typeof planOccurrenceKey>[0];
  // Séries sem occurrence row compartilham seriesId — a data desempata.
  assert.equal(planOccurrenceKey(base), "3:2026-12-25");
  assert.notEqual(
    planOccurrenceKey({ ...base, planDate: "2026-12-26" }),
    planOccurrenceKey(base),
  );
  assert.notEqual(
    planOccurrenceKey({ ...base, seriesId: 4 }),
    planOccurrenceKey(base),
  );
  // Planos avulsos (seriesId null) caem no id legado.
  assert.equal(
    planOccurrenceKey({ ...base, seriesId: null, id: 42 }),
    "42",
  );
  // Sem planDate cai no id legado (esses itens são filtrados antes do push).
  assert.equal(planOccurrenceKey({ ...base, planDate: undefined }), "7");
});
