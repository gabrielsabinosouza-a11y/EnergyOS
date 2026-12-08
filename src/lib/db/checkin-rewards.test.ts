import test from "node:test";
import assert from "node:assert/strict";
import type { PoolClient } from "pg";
import {
  CHECKIN_XP,
  CHECKIN_COINS,
  STREAK_BONUS_XP_PER_DAY,
  STREAK_BONUS_CAP,
} from "../daily-limits";
import {
  grantCheckinRewards,
  type CheckinRewardDependencies,
} from "./checkin-rewards";

/**
 * In-memory stand-in for the xp_ledger unique index + user_settings balance.
 * Mirrors the real creditXP/addCoins contract: a duplicate (source,
 * source_id) insert returns 0 and credits nothing.
 */
function createRewardDependencies() {
  const claimed = new Set<string>();
  let balance = 0;
  const dependencies: CheckinRewardDependencies = {
    creditXP: async (profileId, source, sourceId, xp, options) => {
      const key = `${profileId}:${source}:${sourceId}`;
      if (claimed.has(key)) return 0;
      claimed.add(key);
      if (options?.coinsAmount) {
        // The real ledger stores the audit amount; coins themselves are
        // granted by addCoins — tracked separately via `balance`.
      }
      return xp;
    },
    addCoins: async (_profileId, amount) => {
      balance += amount;
      return {
        profileId: _profileId,
        notificationsEnabled: true,
        preferredTheme: "dark",
        coins: balance,
        soundNotificationsEnabled: true,
        onboardingCompleted: true,
        reminderCheckinEnabled: false,
        reminderFocusEnabled: false,
        reminderSleepEnabled: false,
      };
    },
  };

  return {
    dependencies,
    balance: () => balance,
    claimedCount: () => claimed.size,
  };
}

const client = {} as PoolClient;

test("first check-in of the day grants the flat reward (no streak)", async () => {
  const { dependencies, balance, claimedCount } = createRewardDependencies();
  const reward = await grantCheckinRewards("p1", 42, "2026-12-02", 0, client, dependencies);

  assert.equal(reward.xpAwarded, CHECKIN_XP);
  assert.equal(reward.coinsAwarded, CHECKIN_COINS);
  assert.equal(reward.leagueXp.length, 1);
  assert.equal(balance(), CHECKIN_COINS);
  assert.equal(claimedCount(), 1); // only the base "checkin" ledger row
});

test("the reward is identical no matter which check-in field was filled", async () => {
  // grantCheckinRewards receives only (profileId, rowId, date, streak) — the
  // sleep/study/training/energy values never reach it, so every option pays
  // exactly the same. This test pins the contract: two first-check-ins on
  // consecutive days with different hypothetical payloads pay identically.
  const { dependencies } = createRewardDependencies();
  const day1 = await grantCheckinRewards("p1", 1, "2026-12-01", 0, client, dependencies);
  const day2 = await grantCheckinRewards("p1", 2, "2026-12-02", 0, client, dependencies);

  assert.deepEqual(
    { xp: day1.xpAwarded, coins: day1.coinsAwarded },
    { xp: day2.xpAwarded, coins: day2.coinsAwarded },
  );
  assert.equal(day1.coinsAwarded, CHECKIN_COINS);
  assert.equal(day2.coinsAwarded, CHECKIN_COINS);
});

test("streak bonus XP scales with streak and respects the cap", async () => {
  const { dependencies } = createRewardDependencies();
  const noStreak = await grantCheckinRewards("p1", 1, "2026-12-01", 0, client, dependencies);
  const mid = await grantCheckinRewards("p2", 2, "2026-12-01", 10, client, dependencies);
  const capped = await grantCheckinRewards("p3", 3, "2026-12-01", 30, client, dependencies);

  assert.equal(noStreak.xpAwarded, CHECKIN_XP);
  assert.equal(mid.xpAwarded, CHECKIN_XP + 10 * STREAK_BONUS_XP_PER_DAY);
  assert.equal(capped.xpAwarded, CHECKIN_XP + STREAK_BONUS_CAP);
});

test("a replayed grant pays nothing (ledger dedupe)", async () => {
  const { dependencies, balance } = createRewardDependencies();
  await grantCheckinRewards("p1", 42, "2026-12-02", 3, client, dependencies);
  const replay = await grantCheckinRewards("p1", 42, "2026-12-02", 3, client, dependencies);

  assert.equal(replay.xpAwarded, 0);
  assert.equal(replay.coinsAwarded, 0);
  assert.equal(replay.leagueXp.length, 0);
  assert.equal(balance(), CHECKIN_COINS); // paid exactly once
});

test("concurrent grant requests pay only once", async () => {
  const { dependencies, balance } = createRewardDependencies();
  const rewards = await Promise.all(
    Array.from({ length: 8 }, () =>
      grantCheckinRewards("p1", 42, "2026-12-02", 0, client, dependencies),
    ),
  );

  assert.equal(rewards.filter((r) => r.coinsAwarded > 0).length, 1);
  assert.equal(rewards.filter((r) => r.xpAwarded > 0).length, 1);
  assert.equal(balance(), CHECKIN_COINS);
});

test("the next product day is a fresh claim", async () => {
  const { dependencies, balance } = createRewardDependencies();
  const today = await grantCheckinRewards("p1", 42, "2026-12-02", 0, client, dependencies);
  const tomorrow = await grantCheckinRewards("p1", 43, "2026-12-03", 0, client, dependencies);

  assert.equal(today.coinsAwarded, CHECKIN_COINS);
  assert.equal(tomorrow.coinsAwarded, CHECKIN_COINS);
  assert.equal(balance(), CHECKIN_COINS * 2);
});
