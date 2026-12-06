#!/usr/bin/env node
/**
 * Reconcile Top 1 Global counters and achievement progress with legitimate
 * weekly results. Defaults to a read-only preview; pass --apply to write.
 */
import { readFileSync } from "node:fs";
import { Pool } from "pg";

for (const envFile of [".env.local", ".env"]) {
  try {
    const content = readFileSync(envFile, "utf8");
    for (const line of content.split("\n")) {
      const index = line.indexOf("=");
      if (index <= 0) continue;
      const key = line.slice(0, index).trim();
      const value = line.slice(index + 1).trim();
      if (key && !process.env[key]) process.env[key] = value;
    }
  } catch {
    // Optional environment file.
  }
}

const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.log("Usage: node scripts/repair-top1-global.mjs [--apply]");
  console.log("Without --apply, only affected users are printed.");
  process.exit(0);
}
if (args.some((arg) => arg !== "--apply")) {
  console.error("Only --apply is supported.");
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL não definida.");
  process.exit(1);
}

const apply = args.includes("--apply");
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

const legitimateResults = `
  with group_sizes as (
    select league_group_id, count(*)::int as member_count
      from league_weekly_results
     group by league_group_id
  )
  select r.profile_id,
         count(distinct r.week_start_date)::int as legit_count,
         max(r.week_start_date) as last_legit_week
    from league_weekly_results r
    join group_sizes g on g.league_group_id = r.league_group_id
   where r.tier::text = 'LEGENDS'
     and r.rank = 1
     and r.weekly_xp > 0
     and g.member_count > 1
   group by r.profile_id
`;

async function main() {
  const client = await pool.connect();
  try {
    if (apply) await client.query("begin");

    const { rows } = await client.query(
      `with legitimate as (${legitimateResults})
       select p.id as profile_id,
              p.display_name,
              p.times_top_1_global as stored_count,
              coalesce(l.legit_count, 0) as legitimate_count,
              p.last_top_1_global_week as stored_last_week,
              l.last_legit_week,
              uap.current_value as achievement_value,
              uap.unlocked_tier as achievement_tier
         from profiles p
         left join legitimate l on l.profile_id = p.id
         left join user_achievement_progress uap
           on uap.profile_id = p.id and uap.achievement_id = 'top_1_global'
        where p.times_top_1_global <> coalesce(l.legit_count, 0)
           or p.last_top_1_global_week is distinct from l.last_legit_week
           or (coalesce(l.legit_count, 0) = 0 and uap.profile_id is not null)
           or (coalesce(l.legit_count, 0) > 0 and (
                uap.profile_id is null
                or uap.current_value is distinct from l.legit_count
                or uap.unlocked_tier is distinct from 1
              ))
        order by p.display_name nulls last, p.id`,
    );

    console.log(apply ? "Affected users (apply mode):" : "Affected users (dry run):");
    if (rows.length === 0) {
      console.log("None.");
      if (apply) await client.query("commit");
      return;
    }
    for (const row of rows) {
      console.log(JSON.stringify(row));
    }

    if (!apply) return;

    await client.query(
      `with legitimate as (${legitimateResults}),
            corrected as (
              select p.id,
                     coalesce(l.legit_count, 0) as legit_count,
                     l.last_legit_week
                from profiles p
                left join legitimate l on l.profile_id = p.id
            )
       update profiles p
          set times_top_1_global = c.legit_count,
              last_top_1_global_week = c.last_legit_week
         from corrected c
        where p.id = c.id
          and (p.times_top_1_global <> c.legit_count
               or p.last_top_1_global_week is distinct from c.last_legit_week)`,
    );
    await client.query(
      `with legitimate as (${legitimateResults})
       insert into user_achievement_progress
         (profile_id, achievement_id, current_value, unlocked_tier, unlocked_at, seen_at)
       select profile_id, 'top_1_global', legit_count, 1, now(), null
         from legitimate
       on conflict (profile_id, achievement_id) do update
         set current_value = excluded.current_value,
             unlocked_tier = 1,
             unlocked_at = coalesce(user_achievement_progress.unlocked_at, excluded.unlocked_at)`,
    );
    await client.query(
      `delete from user_achievement_progress uap
        where uap.achievement_id = 'top_1_global'
          and not exists (
            with legitimate as (${legitimateResults})
            select 1 from legitimate l where l.profile_id = uap.profile_id
          )`,
    );
    await client.query("commit");
    console.log("Reconciled Top 1 Global state.");
  } catch (error) {
    if (apply) await client.query("rollback");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error("Could not reconcile Top 1 Global:", error);
  process.exitCode = 1;
});
