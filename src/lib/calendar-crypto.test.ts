import assert from "node:assert/strict";
import test from "node:test";
import { decryptSecret, encryptSecret } from "./calendar-crypto";

test("calendar token encryption round-trips with a 256-bit hex key", () => {
  const previous = process.env.GOOGLE_TOKEN_ENC_KEY;
  process.env.GOOGLE_TOKEN_ENC_KEY = "a".repeat(64);
  try {
    const encrypted = encryptSecret("local-test-refresh-token");
    assert.notEqual(encrypted, "local-test-refresh-token");
    assert.equal(decryptSecret(encrypted), "local-test-refresh-token");
  } finally {
    if (previous === undefined) delete process.env.GOOGLE_TOKEN_ENC_KEY;
    else process.env.GOOGLE_TOKEN_ENC_KEY = previous;
  }
});

test("calendar token encryption rejects malformed keys", () => {
  const previous = process.env.GOOGLE_TOKEN_ENC_KEY;
  process.env.GOOGLE_TOKEN_ENC_KEY = "not-a-key";
  try {
    assert.throws(() => encryptSecret("token"), /64 hexadecimal/);
  } finally {
    if (previous === undefined) delete process.env.GOOGLE_TOKEN_ENC_KEY;
    else process.env.GOOGLE_TOKEN_ENC_KEY = previous;
  }
});

test("calendar token encryption remains compatible with valid base64 32-byte keys", () => {
  const previous = process.env.GOOGLE_TOKEN_ENC_KEY;
  process.env.GOOGLE_TOKEN_ENC_KEY = Buffer.alloc(32, 7).toString("base64");
  try {
    assert.equal(decryptSecret(encryptSecret("legacy-format-test")), "legacy-format-test");
  } finally {
    if (previous === undefined) delete process.env.GOOGLE_TOKEN_ENC_KEY;
    else process.env.GOOGLE_TOKEN_ENC_KEY = previous;
  }
});
