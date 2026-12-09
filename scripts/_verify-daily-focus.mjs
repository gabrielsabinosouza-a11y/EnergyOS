const stamp = Date.now();
const A = `df-test-a-${stamp}`, B = `df-test-b-${stamp}`, V = `df-test-v-${stamp}`;
const { ensureUserBootstrap } = await import("../src/lib/db/bootstrap.ts");
const { getDailyFocusLeaderboardRows } = await import("../src/lib/db/daily-focus.ts");
const { todayInZone } = await import("../src/lib/db/sono.ts");
const { default: pool } = await import("../src/lib/db.ts");

await ensureUserBootstrap(A); await ensureUserBootstrap(B); await ensureUserBootstrap(V);
await pool.query(`update profiles set display_name=$2 where id=$1`, [A,'AAA Foco']);
await pool.query(`update profiles set display_name=$2 where id=$1`, [B,'BBB Foco']);
await pool.query(`update profiles set display_name=$2 where id=$1`, [V,'Viewer']);

// "now" in SP: use a fixed afternoon today SP
const day = todayInZone("America/Sao_Paulo", new Date());
const at = (h,m) => `'${day} ${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:00-03'`;
// A: one 25-min session 14:00-14:25; B: 15min + 20min; V: 5min; plus in-progress (ended_at null) for A and an abandoned one
await pool.query(`insert into focus_sessions (profile_id,duration_minutes,started_at,ended_at,status,end_reason) values
 ($1,25,${at(14,0)}::timestamptz,${at(14,25)}::timestamptz,'completed','completed'),
 ($2,15,${at(9,0)}::timestamptz,${at(9,15)}::timestamptz,'completed','completed'),
 ($2,20,${at(18,0)}::timestamptz,${at(18,20)}::timestamptz,'completed','completed'),
 ($3,5,${at(10,0)}::timestamptz,${at(10,5)}::timestamptz,'completed','completed'),
 ($1,60,${at(20,0)}::timestamptz,null,'cancelled',null),
 ($1,30,${at(21,0)}::timestamptz,${at(21,30)}::timestamptz,'abandoned','gave_up')`,[A,B,V]);

const rows = await getDailyFocusLeaderboardRows(V, day, 10);
console.log(rows.map(r=>`${r.bucket} #${r.rank} ${r.displayName} ${r.totalMinutes}min`));
const top = rows.filter(r=>r.bucket==='top');
const viewer = rows.find(r=>r.bucket==='viewer');
const ok = top[0]?.userId===B && top[0].totalMinutes===35 && top[1]?.userId===A && top[1].totalMinutes===25 && viewer?.rank===3 && viewer.totalMinutes===5;
console.log(ok ? 'PASS ranking' : 'FAIL ranking');

// cleanup
for (const id of [A,B,V]) {
  await pool.query(`delete from focus_sessions where profile_id=$1`,[id]);
  await pool.query(`delete from user_settings where profile_id=$1`,[id]);
  await pool.query(`delete from user_xp where profile_id=$1`,[id]).catch(()=>{});
  await pool.query(`delete from profiles where id=$1`,[id]);
}
await pool.end();
process.exit(ok?0:1);
