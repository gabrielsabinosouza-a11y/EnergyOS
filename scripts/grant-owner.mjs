#!/usr/bin/env node
/**
 * Grant (or revoke) the OWNER role to an account — one-time admin script.
 *
 * The owner is the single account that can manage admins, approve user
 * deletions and read the audit log. Resolved by e-mail at runtime — nothing
 * is hardcoded. A DB trigger (migrations/2026-12-11-admin-owner.sql) prevents
 * the owner role from being changed, and the account from being banned or
 * deleted, even if a route or script tries.
 *
 *   node --env-file=.env scripts/grant-owner.mjs <email> [--revoke]
 *
 * Example:
 *   node --env-file=.env scripts/grant-owner.mjs eu@exemplo.com
 *   node --env-file=.env scripts/grant-owner.mjs eu@exemplo.com --revoke
 */

import pg from "pg";

const email = process.argv[2]?.trim().toLowerCase();
const revoke = process.argv.includes("--revoke");

if (!email || !email.includes("@")) {
  console.error("Usage: node scripts/grant-owner.mjs <email> [--revoke]");
  process.exit(1);
}

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("ERROR: DATABASE_URL not set");
  process.exit(1);
}

const client = new pg.Client({
  connectionString: DATABASE_URL,
  ssl: process.env.DATABASE_SSL_STRICT === "true" ? { rejectUnauthorized: false } : undefined,
});

await client.connect();
try {
  const profile = await client.query(
    `select id, email, display_name, role from profiles where lower(email) = $1 limit 1`,
    [email],
  );
  if (profile.rows.length === 0) {
    console.error(`No profile found for ${email}`);
    process.exit(1);
  }
  const { id: profileId, display_name: name, role } = profile.rows[0];

  if (revoke) {
    // Rebaixamento para admin (não para user): o owner é o topo da hierarquia.
    const r = await client.query(
      `update profiles set role = 'admin' where id = $1 and role = 'owner'`,
      [profileId],
    );
    console.log(`Revoked owner for ${name} <${email}> (${r.rowCount} row(s); role now admin)`);
  } else {
    // Garante que só existe UM owner: rebaixa qualquer owner anterior.
    await client.query(
      `update profiles set role = 'admin' where role = 'owner' and id <> $1`,
      [profileId],
    );
    const r = await client.query(
      `update profiles set role = 'owner' where id = $1`,
      [profileId],
    );
    console.log(`Granted owner to ${name} <${email}> (was ${role}; ${r.rowCount} row(s) updated)`);
  }
} finally {
  await client.end();
}
