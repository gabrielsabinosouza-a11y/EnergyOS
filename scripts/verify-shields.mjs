/**
 * Verifies streak-shield purchase limits server-side (free=3, premium=5).
 * Run: node --import tsx --env-file=.env scripts/verify-shields.mjs
 */

const stamp = Date.now();
const FREE = `shieldtest-free-${stamp}`;
const PREMIUM = `shieldtest-prem-${stamp}`;
const POOR = `shieldtest-poor-${stamp}`;
const IDS = [FREE, PREMIUM, POOR];

const { ensureUserBootstrap } = await import("../src/lib/db/bootstrap.ts");
const { purchaseShield, getShieldCount } = await import("../src/lib/db/store.ts");
const { getEntitlements } = await import("../src/lib/db/subscriptions.ts");
const { default: pool } = await import("../src/lib/db.ts");

async function buy(profileId, label, n) {
  try {
    const r = await purchaseShield(profileId);
    console.log(`${label} purchase ${n}: OK -> shields=${r.shieldCount} balance=${r.balance}`);
  } catch (e) {
    console.log(`${label} purchase ${n}: FAIL -> ${e.message}`);
  }
}

try {
  await ensureUserBootstrap(FREE, "Shield Test Free", `${FREE}@test.local`);
  await ensureUserBootstrap(PREMIUM, "Shield Test Premium", `${PREMIUM}@test.local`);
  await ensureUserBootstrap(POOR, "Shield Test Poor", `${POOR}@test.local`);
  await pool.query(`update user_settings set coins = 5000 where profile_id = any($1::text[])`, [[FREE, PREMIUM]]);
  await pool.query(`update user_settings set coins = 100 where profile_id = $1`, [POOR]);
  await pool.query(
    `insert into subscriptions
       (profile_id, provider, provider_subscription_id, provider_order_id, buyer_email,
        plan, status, access_until, payment_status, raw)
     values ($1, 'comp', $2, $3, $4, 'annual', 'active', '9999-12-31', 'comp', '{}')`,
    [PREMIUM, `shieldtest-${stamp}`, `shieldtest-order-${stamp}`, `${PREMIUM}@test.local`],
  );

  console.log("free maxSlots:", (await getEntitlements(FREE)).maxShieldSlots,
    "| premium maxSlots:", (await getEntitlements(PREMIUM)).maxShieldSlots);

  for (let i = 1; i <= 4; i++) await buy(FREE, "free", i);
  for (let i = 1; i <= 6; i++) await buy(PREMIUM, "premium", i);
  await buy(POOR, "poor", 1);
  console.log("poor shields:", await getShieldCount(POOR));

  // Premium lapses: shields kept, new purchases blocked (already at 5 anyway).
  await pool.query(
    `update subscriptions set access_until = '2020-01-01', status = 'canceled' where profile_id = $1`,
    [PREMIUM],
  );
  console.log("after lapse maxSlots:", (await getEntitlements(PREMIUM)).maxShieldSlots,
    "| shields kept:", await getShieldCount(PREMIUM));
} finally {
  await pool.query(`delete from streak_shield_usage where profile_id = any($1::text[])`, [IDS]);
  await pool.query(`delete from subscriptions where profile_id = any($1::text[])`, [IDS]);
  await pool.query(`delete from user_settings where profile_id = any($1::text[])`, [IDS]);
  await pool.query(`delete from profiles where id = any($1::text[])`, [IDS]);
  console.log("cleanup done");
  await pool.end();
}
