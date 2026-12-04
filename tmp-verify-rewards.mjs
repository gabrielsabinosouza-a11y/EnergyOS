// End-to-end verification of the habit reward chain on a disposable profile.
// Creates profile aaaaaaa0-0000-4000-8000-000000000001, exercises toggle /
// counter / bonus / idempotency / league, prints results, then deletes it.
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
const { toggleDailyTask, setDailyTaskProgress, createDailyTask, listDailyTasks } = await import("./src/lib/db/daily-tasks.ts");
const { ensureUserBootstrap } = await import("./src/lib/db/bootstrap.ts");
const { getUserXP } = await import("./src/lib/db/xp.ts");
const { getSettings } = await import("./src/lib/db/settings.ts");
const { todayIso } = await import("./src/lib/db/dates.ts");

const P = "aaaaaaa0-0000-4000-8000-000000000001";
const today = todayIso();
const results = [];
function check(name, cond, extra = "") {
  results.push(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? "  (" + extra + ")" : ""}`);
}

async function snapshot() {
  const [xp, settings] = await Promise.all([getUserXP(P), getSettings(P)]);
  return { xp: xp.totalXP, coins: settings.coins ?? 0 };
}

try {
  await ensureUserBootstrap(P);

  const a = await createDailyTask(P, today, { title: "verify-check-habit" });
  const b = await createDailyTask(P, today, { title: "verify-counter-habit", dailyTarget: 2 });

  let s = await snapshot();

  // 1. Toggle A on: +10 XP +10 coins
  let r = await toggleDailyTask(P, a.id, true, today);
  let s2 = await snapshot();
  check("check habit -> +10 XP +10 coins", s2.xp - s.xp === 10 && s2.coins - s.coins === 10, `dxp=${s2.xp - s.xp} dcoins=${s2.coins - s.coins}`);
  check("persisted after 'reload'", r.task.isCompleted === true);

  // 2. Toggle spam: re-check -> no double reward
  s = s2;
  await toggleDailyTask(P, a.id, true, today);
  await toggleDailyTask(P, a.id, true, today);
  s2 = await snapshot();
  check("toggle spam -> no double reward", s2.xp - s.xp === 0 && s2.coins - s.coins === 0, `dxp=${s2.xp - s.xp} dcoins=${s2.coins - s.coins}`);

  // 3. Uncheck -> count 0, no reverse-credit (reward stays claimed for today)
  await toggleDailyTask(P, a.id, false, today);
  const after = await listDailyTasks(P, today);
  const aRow = after.find((t) => t.id === a.id);
  check("uncheck -> isCompleted=false", aRow && aRow.isCompleted === false && aRow.completedCount === 0);
  s = await snapshot();
  await toggleDailyTask(P, a.id, true, today);
  s2 = await snapshot();
  check("re-check same day -> no second reward", s2.xp - s.xp === 0 && s2.coins - s.coins === 0, `dxp=${s2.xp - s.xp} dcoins=${s2.coins - s.coins}`);

  // 4. Counter habit 0/2: +1 -> no reward; +2 -> reward
  s = s2;
  r = await setDailyTaskProgress(P, b.id, 1, today);
  s2 = await snapshot();
  check("counter 1/2 -> no reward", s2.xp - s.xp === 0 && s2.coins - s.coins === 0 && r.task.isCompleted === false);
  s = s2;
  r = await setDailyTaskProgress(P, b.id, 2, today);
  s2 = await snapshot();
  check("counter 2/2 -> +10 XP +10 coins", s2.xp - s.xp === 10 && s2.coins - s.coins === 10 && r.task.isCompleted === true, `dxp=${s2.xp - s.xp} dcoins=${s2.coins - s.coins}`);

  // 5. All-complete bonus: both habits done now -> +10 coins exactly once
  check("all-complete bonus +10 coins", s2.coins - s.coins === 20, `dcoins=${s2.coins - s.coins}`);
  const bonus = await pool.query(`select coins_awarded from daily_habit_bonus_log where profile_id = $1 and bonus_date = $2`, [P, today]);
  check("bonus logged once", bonus.rows.length === 1 && bonus.rows[0].coins_awarded === 10, `rows=${bonus.rows.length}`);

  // 6. Counter re-set 2/2 again -> nothing
  s = s2;
  await setDailyTaskProgress(P, b.id, 2, today);
  s2 = await snapshot();
  check("counter spam 2/2 -> no double reward", s2.xp - s.xp === 0 && s2.coins - s.coins === 0);

  // 7. League board updated
  const league = await pool.query(
    `select weekly_xp from league_group_members where profile_id = $1`, [P]);
  check("league weekly_xp updated", league.rows.length > 0 && Number(league.rows[0].weekly_xp) > 0, `weekly_xp=${league.rows[0]?.weekly_xp}`);

  // 8. XP ledger consistency: sum(xp_ledger) === user_xp.total_xp
  const ledgerSum = await pool.query(`select coalesce(sum(xp_amount),0)::int as s from xp_ledger where profile_id = $1`, [P]);
  check("ledger sum == user_xp", Number(ledgerSum.rows[0].s) === s2.xp, `ledger=${ledgerSum.rows[0].s} user_xp=${s2.xp}`);

  console.log(results.join("\n"));
  console.log(`\n${results.filter((r) => r.startsWith("PASS")).length}/${results.length} checks passed`);
} finally {
  // Cleanup disposable profile (cascades to habits, logs, settings, xp)
  await pool.query(`delete from xp_ledger where profile_id = $1`, [P]).catch(() => {});
  await pool.query(`delete from league_group_members where profile_id = $1`, [P]).catch(() => {});
  await pool.query(`delete from daily_habit_bonus_log where profile_id = $1`, [P]).catch(() => {});
  await pool.query(`delete from user_quest_progress where profile_id = $1`, [P]).catch(() => {});
  await pool.query(`delete from profiles where id = $1`, [P]).catch(() => {});
  await pool.end();
}
