#!/usr/bin/env node
/**
 * Grant (or revoke) PERMANENT Premium to an account — one-time admin script.
 *
 * Inserts a subscriptions row with provider='comp' and access_until far in the
 * future. Kiwify webhook events only ever upsert provider='kiwify' rows, so they
 * can never remove this grant. No route exposes this; run manually:
 *
 *   node --env-file=.env scripts/grant-permanent-premium.mjs <email> [--revoke]
 *
 * Example:
 *   node --env-file=.env scripts/grant-permanent-premium.mjs eu@exemplo.com
 *   node --env-file=.env scripts/grant-permanent-premium.mjs eu@exemplo.com --revoke
 */

import pg from "pg";

const email = process.argv[2]?.trim().toLowerCase();
const revoke = process.argv.includes("--revoke");

if (!email || !email.includes("@")) {
  console.error("Usage: node scripts/grant-permanent-premium.mjs <email> [--revoke]");
  process.exit(1);
}

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("ERROR: DATABASE_URL not set");
  process.exit(1);
}

const PERMANENT_ACCESS_UNTIL = "9999-12-31T00:00:00Z";

const client = new pg.Client({
  connectionString: DATABASE_URL,
  ssl: process.env.DATABASE_SSL_STRICT === "true" ? { rejectUnauthorized: false } : undefined,
});

await client.connect();
try {
  const profile = await client.query(
    `select id, email, display_name from profiles where lower(email) = $1 limit 1`,
    [email],
  );
  if (profile.rows.length === 0) {
    console.error(`No profile found for ${email}`);
    process.exit(1);
  }
  const { id: profileId, display_name: name } = profile.rows[0];
  const subId = `comp-permanent-${profileId}`;

  if (revoke) {
    const r = await client.query(
      `update subscriptions set status = 'ended', access_until = now(), updated_at = now()
       where profile_id = $1 and provider = 'comp' and provider_subscription_id = $2`,
      [profileId, subId],
    );
    console.log(`Revoked permanent premium for ${name} <${email}> (${r.rowCount} row(s) updated)`);
  } else {
    await client.query(
      `insert into subscriptions
         (profile_id, provider, provider_subscription_id, provider_order_id, buyer_email,
          plan, status, access_until, payment_status, raw)
       values ($1, 'comp', $2, $3, $4, 'annual', 'active', $5, 'comp', $6)
       on conflict (provider, provider_subscription_id) where provider_subscription_id is not null
       do update set status = 'active', access_until = excluded.access_until, updated_at = now()`,
      [
        profileId,
        subId,
        `comp-${profileId}`,
        email,
        PERMANENT_ACCESS_UNTIL,
        JSON.stringify({ reason: "permanent grant", grantedBy: "grant-permanent-premium.mjs" }),
      ],
    );
    const check = await client.query(
      `select status, access_until from subscriptions
       where profile_id = $1 and provider = 'comp' and provider_subscription_id = $2`,
      [profileId, subId],
    );
    console.log(`Permanent premium granted to ${name} <${email}> (${profileId})`);
    console.log(`  status=${check.rows[0]?.status} access_until=${check.rows[0]?.access_until?.toISOString?.() ?? PERMANENT_ACCESS_UNTIL}`);
  }
} finally {
  await client.end();
}
