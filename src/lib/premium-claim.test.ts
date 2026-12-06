import test from "node:test";
import assert from "node:assert/strict";
import {
  CLAIM_CODE_LENGTH,
  CLAIM_MAX_ATTEMPTS,
  CLAIM_RATE_LIMIT,
  claimCodeEmail,
  claimCodeMatches,
  evaluateClaimRateLimits,
  generateClaimCode,
  hashClaimCode,
  isValidClaimCodeFormat,
  normalizeBuyerEmail,
} from "./premium-claim";

/* ------------------------------------------------------------------ */
/*  normalizeBuyerEmail                                                */
/* ------------------------------------------------------------------ */

test("email: normaliza trim + lowercase", () => {
  assert.equal(normalizeBuyerEmail("  Foo@Bar.COM "), "foo@bar.com");
});

test("email: rejeita formatos inválidos", () => {
  assert.equal(normalizeBuyerEmail(""), null);
  assert.equal(normalizeBuyerEmail("   "), null);
  assert.equal(normalizeBuyerEmail("sem-arroba"), null);
  assert.equal(normalizeBuyerEmail("a@b"), null);
  assert.equal(normalizeBuyerEmail("a b@c.com"), null);
  assert.equal(normalizeBuyerEmail(null), null);
  assert.equal(normalizeBuyerEmail(42), null);
  assert.equal(normalizeBuyerEmail(`${"a".repeat(250)}@b.co`), null);
});

/* ------------------------------------------------------------------ */
/*  generateClaimCode / formato                                        */
/* ------------------------------------------------------------------ */

test("código: gera 6 dígitos numéricos", () => {
  for (let i = 0; i < 50; i++) {
    const code = generateClaimCode();
    assert.match(code, new RegExp(`^\\d{${CLAIM_CODE_LENGTH}}$`));
  }
});

test("código: formato válido apenas com 6 dígitos", () => {
  assert.equal(isValidClaimCodeFormat("123456"), true);
  assert.equal(isValidClaimCodeFormat(" 123456 "), true);
  assert.equal(isValidClaimCodeFormat("12345"), false);
  assert.equal(isValidClaimCodeFormat("1234567"), false);
  assert.equal(isValidClaimCodeFormat("12345a"), false);
  assert.equal(isValidClaimCodeFormat(""), false);
});

/* ------------------------------------------------------------------ */
/*  hashClaimCode / claimCodeMatches                                   */
/* ------------------------------------------------------------------ */

test("hash: determinístico e sensível a profile/email/code", () => {
  const base = hashClaimCode("user1", "a@b.com", "123456");
  assert.match(base, /^[a-f0-9]{64}$/);
  assert.equal(hashClaimCode("user1", "a@b.com", "123456"), base);
  assert.notEqual(hashClaimCode("user2", "a@b.com", "123456"), base);
  assert.notEqual(hashClaimCode("user1", "c@d.com", "123456"), base);
  assert.notEqual(hashClaimCode("user1", "a@b.com", "654321"), base);
});

test("hash: email no hash é normalizado", () => {
  assert.equal(
    hashClaimCode("u", "  A@B.COM ", "111111"),
    hashClaimCode("u", "a@b.com", "111111"),
  );
});

test("match: aceita código correto, rejeita errado", () => {
  const stored = hashClaimCode("u", "a@b.com", "123456");
  assert.equal(claimCodeMatches(stored, "u", "a@b.com", "123456"), true);
  assert.equal(claimCodeMatches(stored, "u", "a@b.com", "000000"), false);
  assert.equal(claimCodeMatches(stored, "u2", "a@b.com", "123456"), false);
  // Hash malformado não deve lançar — apenas false.
  assert.equal(claimCodeMatches("zz", "u", "a@b.com", "123456"), false);
  assert.equal(claimCodeMatches("", "u", "a@b.com", "123456"), false);
});

/* ------------------------------------------------------------------ */
/*  Rate limits                                                        */
/* ------------------------------------------------------------------ */

test("rate limit: dentro dos limites passa", () => {
  assert.deepEqual(
    evaluateClaimRateLimits({
      userLastHour: CLAIM_RATE_LIMIT.perUserPerHour - 1,
      emailLastHour: CLAIM_RATE_LIMIT.perEmailPerHour - 1,
    }),
    { ok: true },
  );
});

test("rate limit: estoura por usuário e por e-mail", () => {
  assert.deepEqual(
    evaluateClaimRateLimits({ userLastHour: CLAIM_RATE_LIMIT.perUserPerHour, emailLastHour: 0 }),
    { ok: false, scope: "user" },
  );
  assert.deepEqual(
    evaluateClaimRateLimits({ userLastHour: 0, emailLastHour: CLAIM_RATE_LIMIT.perEmailPerHour }),
    { ok: false, scope: "email" },
  );
});

/* ------------------------------------------------------------------ */
/*  Template do e-mail                                                 */
/* ------------------------------------------------------------------ */

test("e-mail: contém código, expiração e aviso; sem links", () => {
  const msg = claimCodeEmail("482913");
  assert.match(msg.subject, /EnergyOS/);
  assert.match(msg.text, /482913/);
  assert.match(msg.text, /10 minutos/);
  assert.match(msg.text, /Se não foi você, ignore/);
  assert.match(msg.html, /482913/);
  assert.doesNotMatch(msg.html, /href=|https?:\/\//);
});

test("constantes: TTL 10min e máx 5 tentativas", () => {
  assert.equal(CLAIM_MAX_ATTEMPTS, 5);
  assert.match(claimCodeEmail("000000").text, /10 minutos/);
});
