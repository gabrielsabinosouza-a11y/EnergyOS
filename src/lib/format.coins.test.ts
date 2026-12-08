import test from "node:test";
import assert from "node:assert/strict";
import { formatCoins } from "@/lib/format";

test("formatCoins groups thousands pt-BR", () => {
  assert.equal(formatCoins(3500), "3.500");
  assert.equal(formatCoins(350), "350");
  assert.equal(formatCoins(0), "0");
  assert.equal(formatCoins(200), "200");
  assert.equal(formatCoins(1000000), "1.000.000");
});
