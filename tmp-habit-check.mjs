// Check task 24 state + ledger, and revert any side effects from the repro run.
import fs from "node:fs";

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}
loadEnv(".env");
loadEnv(".env.local");

const { default: pool } = await import("./src/lib/db.ts");

const PROFILE = process.env.DEV_PROFILE_ID;
const today = new Date().toISOString().slice(0, 10);

const t24 = await pool.query(`select id, profile_id, title, is_active, archived, daily_target from profile_daily_tasks where id = 24`);
console.log("task24:", t24.rows);

const log = await pool.query(
  `select * from daily_task_log where log_date = $1 and task_id in (1, 24)`, [today]);
console.log("log today:", log.rows);

// Revert repro side effect on task 1 (if I completed it)
const reverted = await pool.query(
  `update daily_task_log set is_completed = false, completed_at = null, completion_count = 0
   where task_id = 1 and log_date = $1 and is_completed = true returning task_id`, [today]);
console.log("reverted task1:", reverted.rows);

const ledger = await pool.query(
  `select id, profile_id, source, source_id, xp_amount, coins_amount from xp_ledger
    where source = 'daily_task' and log_date_placeholder is null and source_id like '%:' || $1::text
      and (source_id like '1:%' or source_id like '24:%')`,
  [today]).catch(async (e) => {
  // fallback if the above column reference is bogus
  return pool.query(
    `select id, profile_id, source, source_id, xp_amount, coins_amount from xp_ledger
      where source = 'daily_task' and source_id like '1:' || $1::text or (source = 'daily_task' and source_id like '24:' || $1::text)`,
    [today]);
});
console.log("ledger:", ledger.rows);

await pool.end();
