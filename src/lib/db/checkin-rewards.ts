import type { PoolClient } from "pg";
import {
  CHECKIN_XP,
  CHECKIN_COINS,
  STREAK_BONUS_XP_PER_DAY,
  STREAK_BONUS_CAP,
} from "../daily-limits";
import { addCoins } from "./settings";
import { addLeagueXP } from "./league-new";
import { creditXP } from "./xp";

export interface CheckinRewardDependencies {
  creditXP: typeof creditXP;
  addCoins: typeof addCoins;
}

const checkinRewardDependencies: CheckinRewardDependencies = {
  creditXP,
  addCoins,
};

export interface CheckinRewardResult {
  xpAwarded: number;
  coinsAwarded: number;
  /** Boost-adjusted XP amounts that must be posted to the weekly league AFTER the caller's transaction commits. */
  leagueXp: number[];
}

/**
 * Grants the daily check-in reward inside the caller's transaction.
 *
 * The reward is FLAT — it never depends on which check-in field was filled
 * (sleepHours, studyMinutes, trainingMinutes, energyScore). Every first
 * check-in of the product day earns exactly CHECKIN_XP + CHECKIN_COINS,
 * plus the capped per-day streak bonus XP.
 *
 * Idempotency is layered:
 *  - the caller only invokes this when the daily_checkins INSERT actually
 *    created the row (unique (profile_id, checkin_date));
 *  - creditXP dedupes on the xp_ledger unique index, so a replayed grant
 *    returns 0 and coins are skipped with it.
 *
 * `checkinDate` is the server-resolved product day (YYYY-MM-DD); it is used
 * only as the streak-bonus ledger key, never trusted from the client.
 */
export async function grantCheckinRewards(
  profileId: string,
  checkinRowId: number | string,
  checkinDate: string,
  currentStreak: number,
  client: PoolClient,
  dependencies: CheckinRewardDependencies = checkinRewardDependencies,
): Promise<CheckinRewardResult> {
  const leagueXp: number[] = [];

  // Base check-in reward. coinsAmount mirrors the coin grant into xp_ledger
  // so every coin/XP award has an audit row (profile, source, amount, time).
  const xpBase = await dependencies.creditXP(profileId, "checkin", checkinRowId, CHECKIN_XP, {
    db: client,
    coinsAmount: CHECKIN_COINS,
  });

  let xpAwarded = 0;
  let coinsAwarded = 0;
  if (xpBase > 0) {
    xpAwarded += xpBase;
    leagueXp.push(xpBase);
    await dependencies.addCoins(profileId, CHECKIN_COINS, client);
    coinsAwarded = CHECKIN_COINS;
  }

  // Per-day streak bonus (capped). The ledger key is the numeric YYYYMMDD so
  // it can only be awarded once per product day even under retries.
  const streakBonus = currentStreak > 0
    ? Math.min(currentStreak * STREAK_BONUS_XP_PER_DAY, STREAK_BONUS_CAP)
    : 0;
  if (streakBonus > 0) {
    const xpStreak = await dependencies.creditXP(
      profileId,
      "checkin_streak",
      Number(checkinDate.replaceAll("-", "")),
      streakBonus,
      { db: client },
    );
    if (xpStreak > 0) {
      xpAwarded += xpStreak;
      leagueXp.push(xpStreak);
    }
  }

  return { xpAwarded, coinsAwarded, leagueXp };
}

/** Posts deferred league XP after the granting transaction commits. */
export async function updateCheckinLeagueXP(profileId: string, xpAmounts: number[]): Promise<void> {
  for (const xp of xpAmounts) {
    if (xp > 0) await addLeagueXP(profileId, xp);
  }
}
