import assert from "node:assert/strict";
import test from "node:test";
import { PREMIUM_AURA_TYPES } from "./energy-assets";
import { resolveOwnedAuras } from "./premium-auras";

test("active Premium grants the complete aura pack without duplicates", () => {
  assert.deepEqual(
    resolveOwnedAuras(["flame", "coconut_tree"], true),
    ["flame", ...PREMIUM_AURA_TYPES],
  );
});

test("free users do not retain Premium-only aura access", () => {
  assert.deepEqual(
    resolveOwnedAuras(["flame", "hotel", "water"], false),
    ["flame", "water"],
  );
});
