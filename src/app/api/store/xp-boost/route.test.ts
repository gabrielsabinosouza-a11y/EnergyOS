import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";

// requireAuth validates env presence before checking the token; dummy
// values are enough because these tests never reach token verification.
process.env.NEXT_PUBLIC_FIREBASE_API_KEY ??= "test-api-key";
process.env.DATABASE_URL ??= "postgres://localhost:5432/test";

import { POST } from "./route";
import { XP_BOOST_SLOTS_PREMIUM } from "@/config/premium";

// These requests carry no Firebase token: requireAuth must reject them
// BEFORE the body is parsed, so malformed or oversized payloads get a 401,
// never a 400/413 — proving authentication happens first.
test("POST /api/store/xp-boost rejects unauthenticated requests before parsing the body", async () => {
  const request = new NextRequest("http://localhost/api/store/xp-boost", {
    method: "POST",
    body: "{not valid json",
    headers: { "content-type": "application/json" },
  });

  const response = await POST(request);
  assert.equal(response.status, 401);
});

test("POST /api/store/xp-boost rejects unauthenticated requests regardless of payload size", async () => {
  const oversized = "x".repeat(128 * 1024);
  const request = new NextRequest("http://localhost/api/store/xp-boost", {
    method: "POST",
    body: JSON.stringify({
      quantity: XP_BOOST_SLOTS_PREMIUM + 1,
      idempotencyKey: "12c0c318-66e7-4f70-9364-756d0c461713",
      padding: oversized,
    }),
    headers: { "content-type": "application/json" },
  });

  const response = await POST(request);
  assert.equal(response.status, 401);
});
