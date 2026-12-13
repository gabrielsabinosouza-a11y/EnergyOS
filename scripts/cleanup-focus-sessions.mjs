#!/usr/bin/env node
/**
 * One-time (idempotent) cleanup of focus-session junk on a live database:
 *   1. Closes stale ACTIVE sessions (past planned end + 15 min grace, or
 *      paused for 3h+ without resuming) as zero-minute give-ups — no rewards.
 *   2. Demotes 0-minute "completed"/legacy rows to gave_up so they leave the
 *      "Sessões recentes" list ("0min +0" junk).
 *   3. Keeps only the newest active session per profile, then creates the
 *      unique partial index that makes double starts race-safe.
 *
 * Usage: npm run db:cleanup-focus        (requires DATABASE_URL)
 */

import { Pool } from "pg";

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("ERROR: DATABASE_URL not set");
  process.exit(1);
}

const pool = new Pool({ connectionString: DATABASE_URL });

async function guarded(client, label, sql) {
  try {
    const result = await client.query(sql);
    console.log(`  ${label}: ${result.rowCount ?? 0} row(s)`);
    return result.rowCount ?? 0;
  } catch (error) {
    // Schema drift (missing status column etc.) must not abort the cleanup.
    console.warn(`  ${label}: skipped (${error.code ?? ""} ${error.message})`);
    return 0;
  }
}

async function main() {
  const client = await pool.connect();
  try {
    await client.query("begin");

    const stale = await guarded(
      client,
      "stale active sessions closed",
      `update focus_sessions
          set ended_at = now(), end_reason = 'gave_up',
              duration_minutes = 0, focused_seconds = 0,
              paused_at = null, away_started_at = null
        where ended_at is null
          and (
            (paused_at is null
              and started_at < now()
                  - make_interval(mins => target_duration_minutes + 15)
                  - make_interval(secs => coalesce(total_paused_seconds, 0)))
            or paused_at < now() - interval '3 hours'
          )`,
    );

    const statusStale = await guarded(
      client,
      "stale sessions marked gave_up in status",
      `update focus_sessions
          set status = 'gave_up'::focus_session_status
        where ended_at is not null and duration_minutes = 0
          and end_reason = 'gave_up'
          and (status is null or status = 'completed' or status = 'abandoned')`,
    );

    const junkReason = await guarded(
      client,
      "0-minute 'completed' rows demoted to gave_up",
      `update focus_sessions
          set end_reason = 'gave_up'
        where ended_at is not null and duration_minutes = 0
          and (end_reason is null or end_reason = 'completed')`,
    );

    const junkStatus = await guarded(
      client,
      "0-minute rows marked gave_up in status",
      `update focus_sessions
          set status = 'gave_up'::focus_session_status
        where ended_at is not null and duration_minutes = 0
          and end_reason = 'gave_up'
          and (status is null or status = 'completed')`,
    );

    const deduped = await guarded(
      client,
      "duplicate active sessions closed (kept newest per profile)",
      `update focus_sessions fs
          set ended_at = now(), end_reason = 'gave_up',
              duration_minutes = 0, focused_seconds = 0,
              paused_at = null, away_started_at = null
         from focus_sessions newer
        where fs.ended_at is null
          and newer.profile_id = fs.profile_id
          and newer.started_at > fs.started_at`,
    );

    await client.query(
      `create unique index if not exists focus_sessions_one_active_per_profile
         on focus_sessions (profile_id)
         where ended_at is null`,
    );
    console.log("  unique partial index focus_sessions_one_active_per_profile ensured");

    await client.query("commit");
    console.log(
      `Done. closed=${stale} demoted=${junkReason} deduped=${deduped} statusUpdates=${statusStale + junkStatus}`,
    );
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    console.error("Cleanup failed:", error);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

await main();
