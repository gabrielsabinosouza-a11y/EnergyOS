/**
 * Verification for the recap data-source bug.
 *
 * Usage:
 *   npx tsx --env-file=.env --env-file=.env.local scripts/verify-recap-sources.ts [profileId]
 *
 * Prints the league tier and planted-energy count from the source pages and
 * from the recap, checks month boundaries, empty data, and regeneration.
 */
import pool from "../src/lib/db";
import { todayIso } from "../src/lib/db/dates";
import {
  generateRecap,
  getRecaps,
  spMonthEndIso,
  spMonthStartIso,
} from "../src/lib/db/recap";
import {
  getGardenEntries,
  getPlantedEnergiesCount,
} from "../src/lib/db/focus";
import {
  getCurrentLeagueTier,
  getUserLeagueSnapshot,
} from "../src/lib/db/league-new";
import { selectPlantedEnergies } from "../src/lib/garden-period";
import { getMonthPeriod } from "../src/lib/month-period";

const PROFILE = process.argv[2] ?? process.env.DEV_PROFILE_ID;

if (!PROFILE) {
  console.error("Pass a profile id or set DEV_PROFILE_ID.");
  process.exit(1);
}

let failures = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}: ${String(actual)} (expected ${String(expected)})`);
}

async function gardenSourceCount(profileId: string, monthStart: string): Promise<number> {
  const entries = await getGardenEntries(profileId);
  return selectPlantedEnergies(entries, getMonthPeriod(monthStart)).length;
}

async function cleanupRows(sessionIds: number[]) {
  if (sessionIds.length === 0) return;
  await pool.query("DELETE FROM garden_entries WHERE session_id = ANY($1::bigint[])", [sessionIds]);
  await pool.query("DELETE FROM focus_sessions WHERE id = ANY($1::bigint[])", [sessionIds]);
}

async function insertSessionWithEnergy(
  profileId: string,
  startedAt: string,
  minutes = 25,
): Promise<number> {
  const endedAt = new Date(new Date(startedAt).getTime() + minutes * 60_000).toISOString();
  const session = await pool.query<{ id: string | number }>(
    `INSERT INTO focus_sessions
       (profile_id, started_at, ended_at, duration_minutes, target_duration_minutes, end_reason)
     VALUES ($1, $2, $3, $4, $4, 'completed')
     RETURNING id`,
    [profileId, startedAt, endedAt, minutes],
  );
  const sessionId = Number(session.rows[0].id);
  await pool.query(
    `INSERT INTO garden_entries
       (profile_id, session_id, energy_type, aura_id, duration_minutes, reward, planted_at, growth_stage, status)
     VALUES ($1, $2, 'flame', 'flame', $3, 1, $4, 'sprout', 'completed')`,
    [profileId, sessionId, minutes, startedAt],
  );
  return sessionId;
}

async function main() {
  const monthStart = `${todayIso().slice(0, 7)}-01`;

  // ── 1. Source comparison ─────────────────────────────────────────────────
  console.log("\n=== Source comparison (current month) ===");
  const liga = await getUserLeagueSnapshot(PROFILE);
  const recap = await generateRecap(PROFILE, monthStart);
  const garden = await gardenSourceCount(PROFILE, monthStart);

  console.log(`Liga page tier      : ${liga.currentTier}`);
  console.log(`Recap tier          : ${recap.leagueTier ?? "(empty)"}`);
  console.log(`Garden page energies: ${garden}`);
  console.log(`Recap energies      : ${recap.gardenCount ?? "(empty)"}`);
  check("Liga page == recap tier", recap.leagueTier, liga.currentTier);
  check("Garden page == recap energies", recap.gardenCount, garden);

  // ── 2. Month boundary (America/Sao_Paulo) ────────────────────────────────
  console.log("\n=== Month boundary: 30/09 23:30 SP counts in September, 01/10 00:30 SP does not ===");
  const septStart = spMonthStartIso("2026-09-01");
  const septEnd = spMonthEndIso("2026-09-01");
  const octStart = spMonthStartIso("2026-10-01");
  const octEnd = spMonthEndIso("2026-10-01");
  const septBefore = await getPlantedEnergiesCount(PROFILE, septStart, septEnd);
  const octBefore = await getPlantedEnergiesCount(PROFILE, octStart, octEnd);
  const boundarySessions: number[] = [];
  try {
    boundarySessions.push(await insertSessionWithEnergy(PROFILE, "2026-10-01T02:30:00.000Z")); // 30/09 23:30 SP
    boundarySessions.push(await insertSessionWithEnergy(PROFILE, "2026-10-01T03:30:00.000Z")); // 01/10 00:30 SP
    const septAfter = await getPlantedEnergiesCount(PROFILE, septStart, septEnd);
    const octAfter = await getPlantedEnergiesCount(PROFILE, octStart, octEnd);
    check("September gains the 23:30 SP energy", septAfter, septBefore + 1);
    check("October gains the 00:30 SP energy", octAfter, octBefore + 1);
  } finally {
    await cleanupRows(boundarySessions);
  }

  // ── 3. Empty data ────────────────────────────────────────────────────────
  console.log("\n=== Empty data (no league entry / no energies) ===");
  const tempProfile = `verify-recap-${Date.now()}`;
  await pool.query(
    `INSERT INTO profiles (id, display_name, created_at) VALUES ($1, $2, $3)`,
    [tempProfile, "Recap verification", "2026-01-01T00:00:00.000Z"],
  );
  try {
    const tier = await getCurrentLeagueTier(tempProfile);
    const count = await getPlantedEnergiesCount(
      tempProfile,
      spMonthStartIso(monthStart),
      spMonthEndIso(monthStart),
    );
    console.log(`Temporary profile ${tempProfile}`);
    console.log(`League tier : ${tier ?? "(empty)"}`);
    console.log(`Energies    : ${count}`);
    check("missing league stays empty (not Bronze)", tier, null);
    check("zero energies stays zero", count, 0);

    // ── 4. Regeneration after a data change ──────────────────────────────
    console.log("\n=== Regeneration after planting one energy ===");
    const before = (await generateRecap(tempProfile, monthStart)).gardenCount;
    const changedSessions: number[] = [];
    try {
      changedSessions.push(await insertSessionWithEnergy(tempProfile, new Date().toISOString()));
      const after = (await generateRecap(tempProfile, monthStart)).gardenCount;
      check("recap increases after planting", after, (before ?? 0) + 1);
    } finally {
      await cleanupRows(changedSessions);
      const restored = (await generateRecap(tempProfile, monthStart)).gardenCount;
      check("recap returns after cleanup", restored, before);
    }
  } finally {
    await pool.query("DELETE FROM monthly_recap_history WHERE profile_id = $1", [tempProfile]);
    await pool.query("DELETE FROM monthly_recaps WHERE profile_id = $1", [tempProfile]);
    await pool.query("DELETE FROM profiles WHERE id = $1", [tempProfile]);
  }

  // ── 5. Read-back through getRecaps ───────────────────────────────────────
  console.log("\n=== getRecaps read-back ===");
  const list = await getRecaps(PROFILE);
  const current = list.find((item) => item.recapMonth === monthStart);
  console.log(`getRecaps tier     : ${current?.leagueTier ?? "(empty)"}`);
  console.log(`getRecaps energies : ${current?.gardenCount ?? "(empty)"}`);
  check("getRecaps tier == Liga page", current?.leagueTier, liga.currentTier);
  check("getRecaps energies == Garden page", current?.gardenCount, garden);

  console.log(`\n${failures === 0 ? "ALL CHECKS PASSED" : `${failures} CHECK(S) FAILED`}`);
  if (failures > 0) process.exitCode = 1;
}

void main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
