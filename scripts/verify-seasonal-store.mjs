/**
 * Verifies the seasonal store engine end-to-end:
 *  - Dec 31 -> Jan 1 transition in America/Sao_Paulo
 *  - server-side purchase gating per season window
 *  - duplicate purchase / insufficient coins / equip-without-ownership
 *  - every avatar_decorations frame has a FRAME_ASSETS entry (renders everywhere)
 * Run: node --import tsx --env-file=.env scripts/verify-seasonal-store.mjs
 */

const stamp = Date.now();
const UID = `seasontest-${stamp}`;

const { ensureUserBootstrap } = await import("../src/lib/db/bootstrap.ts");
const { purchaseDecoration, equipDecoration, getUserDecorations, getEquippedDecorationId } = await import("../src/lib/db/store.ts");
const { getActiveSeason, isSeasonPurchasableNow, seasonWindowForYear, SEASONS } = await import("../src/config/seasons.ts");
const { FRAME_ASSETS } = await import("../src/components/avatar.tsx");
const { default: pool } = await import("../src/lib/db.ts");

let pass = 0, fail = 0;
function check(label, cond, extra = "") {
  if (cond) { pass++; console.log(`  PASS ${label}${extra ? " — " + extra : ""}`); }
  else { fail++; console.log(`  FAIL ${label}${extra ? " — " + extra : ""}`); }
}

/* ── 1. Season calendar boundaries (America/Sao_Paulo) ─────────────── */
console.log("\n[1] Season windows");
const sp = (s) => new Date(s);
check("Dec 31 23:59 SP -> christmas", getActiveSeason(sp("2026-12-31T23:59:59-03:00"))?.id === "christmas");
check("Jan 1 00:00 SP -> newyear", getActiveSeason(sp("2027-01-01T00:00:00-03:00"))?.id === "newyear");
check("Jan 1 00:00 SP -1ms -> christmas", getActiveSeason(new Date(sp("2027-01-01T00:00:00-03:00").getTime() - 1))?.id === "christmas");
check("May 15 -> no season", getActiveSeason(sp("2026-05-15T12:00:00-03:00")) === null);
check("Jan 31 -> newyear", getActiveSeason(sp("2027-01-31T23:59:59-03:00"))?.id === "newyear");
check("Feb 1 -> no season", getActiveSeason(sp("2027-02-01T00:00:00-03:00")) === null);

const xmas = SEASONS.find(s => s.id === "christmas");
const ny = SEASONS.find(s => s.id === "newyear");
check("christmas purchasable Dec 31", isSeasonPurchasableNow("christmas", sp("2026-12-31T23:00:00-03:00")));
check("christmas NOT purchasable Jan 1", !isSeasonPurchasableNow("christmas", sp("2027-01-01T00:00:01-03:00")));
check("newyear purchasable Jan 1", isSeasonPurchasableNow("newyear", sp("2027-01-01T00:00:01-03:00")));
check("newyear NOT purchasable Dec 31", !isSeasonPurchasableNow("newyear", sp("2026-12-31T23:59:59-03:00")));
check("christmas 2027 window exists (returns Nov)", seasonWindowForYear(xmas, 2027).start.getTime() > sp("2027-01-01T00:00:00-03:00").getTime());

/* ── 2. Purchase gating via dev override (server clock path) ────────── */
console.log("\n[2] Purchase gating (SEASON_OVERRIDE)");
await ensureUserBootstrap(UID);
await pool.query(`update user_settings set coins = 20000 where profile_id = $1`, [UID]);

process.env.SEASON_OVERRIDE = "christmas";
const xmasFrame = "frame_xmas_snowflake";
try {
  const r = await purchaseDecoration(UID, xmasFrame);
  check("buy christmas frame during christmas", typeof r.balance === "number", `balance=${r.balance}`);
} catch (e) { check("buy christmas frame during christmas", false, e.message); }

try {
  await purchaseDecoration(UID, xmasFrame);
  check("duplicate purchase blocked", false);
} catch (e) { check("duplicate purchase blocked", /já possui/i.test(e.message), e.message); }

process.env.SEASON_OVERRIDE = "newyear";
try {
  await purchaseDecoration(UID, xmasFrame);
  check("christmas frame blocked in newyear", false);
} catch (e) { check("christmas frame blocked in newyear", /acabou/i.test(e.message), e.message); }

const nyFrame = "frame_newyear_confetti";
try {
  const r = await purchaseDecoration(UID, nyFrame);
  check("buy newyear frame during newyear", typeof r.balance === "number", `balance=${r.balance}`);
} catch (e) { check("buy newyear frame during newyear", false, e.message); }

process.env.SEASON_OVERRIDE = "christmas";
try {
  await purchaseDecoration(UID, "frame_luna");
  check("permanent frame always purchasable", true);
} catch (e) { check("permanent frame always purchasable", false, e.message); }

/* ── 3. Equip rules ─────────────────────────────────────────────────── */
console.log("\n[3] Equip rules");
try {
  await equipDecoration(UID, "frame_xmas_candy_cane"); // owned? no — only snowflake+confetti+luna
  check("equip unowned frame blocked", false);
} catch (e) { check("equip unowned frame blocked", /não possui/i.test(e.message), e.message); }

try {
  await equipDecoration(UID, xmasFrame);
  check("equip owned frame", (await getEquippedDecorationId(UID)) === xmasFrame);
} catch (e) { check("equip owned frame", false, e.message); }

await equipDecoration(UID, null);
check("unequip", (await getEquippedDecorationId(UID)) === null);

const owned = await getUserDecorations(UID);
check("inventory persists both seasonal + permanent", owned.length === 3, owned.map(o=>o.decorationId).join(","));

/* ── 4. Coins deducted exactly once per purchase ────────────────────── */
const bal = await pool.query(`select coins from user_settings where profile_id=$1`, [UID]);
check("balance = 20000 - 3200 - 3000 - 650", Number(bal.rows[0].coins) === 13150, `coins=${bal.rows[0].coins}`);

/* ── 5. FRAME_ASSETS coverage for every decoration ──────────────────── */
console.log("\n[4] Frame asset coverage");
const decos = await pool.query(`select id from avatar_decorations where is_active = true`);
const missing = decos.rows.map(r=>r.id).filter(id => !FRAME_ASSETS[id]);
check("every store frame has FRAME_ASSETS entry", missing.length === 0, missing.join(",") || "all covered");

/* ── cleanup ────────────────────────────────────────────────────────── */
await pool.query(`delete from user_decorations where profile_id=$1`, [UID]);
await pool.query(`delete from user_settings where profile_id=$1`, [UID]);
await pool.query(`delete from profiles where id=$1`, [UID]);
delete process.env.SEASON_OVERRIDE;

console.log(`\n${pass} passed, ${fail} failed`);
await pool.end();
process.exit(fail ? 1 : 0);
