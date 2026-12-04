// Read-only diagnostics: run the same DB reads the polling endpoints run,
// to find which query throws Postgres 42P18 in production.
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

async function attempt(label, fn) {
  try {
    const r = await fn();
    console.log(`${label}: OK`);
    return true;
  } catch (err) {
    console.error(`${label}: FAIL ${err.code ?? ""} ${err.message}`);
    return false;
  }
}

const dailyFocus = await import("./src/lib/db/daily-focus.ts");
const social = await import("./src/lib/db/social.ts");
const sono = await import("./src/lib/db/sono.ts");

const tz = await sono.getUserTimeZone(PROFILE);
const date = await sono.todayInZone(tz, new Date());
console.log("tz:", tz, "date:", date);

await attempt("getDailyFocusLeaderboardRows", () => dailyFocus.getDailyFocusLeaderboardRows(PROFILE, date, 50));
await attempt("getUnreadCounts", () => social.getUnreadCounts(PROFILE));
await attempt("searchUsers", () => social.searchUsers(PROFILE, "cafe"));

await pool.end();
process.exit(0);
