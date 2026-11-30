import pool from "../db";
import type { PoolClient } from "pg";
import { parseProfileId, ValidationError } from "./validation";
import { addCoins } from "./settings";
import { addLeagueXP } from "./league-new";
import { recordMissionProgress } from "./daily-quests";
import { APP_TIMEZONE, todayIso } from "./dates";
import { ConflictError } from "../errors";

/**
 * "Durma antes das 22h" — fixed daily mission (NOT part of the random
 * 3-mission pool). Claimable only inside the 18:00–21:59:59 window of the
 * product day in APP_TIMEZONE (America/Sao_Paulo — the product's official
 * timezone; there is no per-user timezone). The server is the single source
 * of truth for the window: the client only renders what the server returns.
 */

export const SLEEP_CHECKIN_REWARD = { coins: 15, xp: 20 } as const;
export const SLEEP_CHECKIN_OPEN_MIN = 18 * 60; // 18:00
export const SLEEP_CHECKIN_CLOSE_MIN = 22 * 60; // 22:00 (exclusive)

export type SleepCheckinStatus = "claimed" | "open" | "early" | "closed";

export interface SleepCheckinState {
  status: SleepCheckinStatus;
  /** Product-day (YYYY-MM-DD, America/Sao_Paulo) this state refers to. */
  checkinDate: string;
  /** ISO instant when today's window closes (22:00 SP) — drives the client countdown. */
  windowClosesAt: string;
  /** ISO instant when today's window opens (18:00 SP). */
  windowOpensAt: string;
}

/** Minutes since midnight in APP_TIMEZONE for an instant. */
function minutesInProductTz(date: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: APP_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const value = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  // Some ICU builds emit "24" for midnight — normalize.
  const hour = value("hour") % 24;
  return hour * 60 + value("minute");
}

/** ISO instant of HH:00 on `isoDate` in APP_TIMEZONE (fixed UTC-3, no DST). */
function windowBoundIso(isoDate: string, hour: number): string {
  return new Date(`${isoDate}T${String(hour).padStart(2, "0")}:00:00-03:00`).toISOString();
}

export async function getSleepCheckinStatus(profileId: string): Promise<SleepCheckinState> {
  parseProfileId(profileId);
  const checkinDate = todayIso();
  const now = new Date();
  const minutes = minutesInProductTz(now);

  const claimed = await pool.query<{ exists: boolean }>(
    `select exists(select 1 from daily_sleep_checkins where user_id = $1 and checkin_date = $2) as exists`,
    [profileId, checkinDate],
  );

  let status: SleepCheckinStatus;
  if (claimed.rows[0]?.exists) status = "claimed";
  else if (minutes >= SLEEP_CHECKIN_CLOSE_MIN) status = "closed";
  else if (minutes < SLEEP_CHECKIN_OPEN_MIN) status = "early";
  else status = "open";

  return {
    status,
    checkinDate,
    windowOpensAt: windowBoundIso(checkinDate, 18),
    windowClosesAt: windowBoundIso(checkinDate, 22),
  };
}

/**
 * Claims today's check-in. Re-validates the window server-side (client clock
 * is never trusted), then inserts the ledger row — the unique constraint makes
 * rapid/replayed clicks fail instead of double-paying. Coins + XP are granted
 * in the same transaction.
 */
export async function claimSleepCheckin(
  profileId: string,
): Promise<{ coinsAwarded: number; xpAwarded: number; checkinDate: string }> {
  parseProfileId(profileId);

  const client = await pool.connect();
  try {
    await client.query("begin");

    // Lock-free window check first (cheap reject before touching the ledger).
    const state = await getSleepCheckinStatusInTx(client, profileId);
    if (state.status === "claimed") {
      throw new ConflictError("Check-in já resgatado hoje.");
    }
    if (state.status !== "open") {
      throw new ValidationError(
        state.status === "early"
          ? "Disponível a partir das 18h."
          : "Janela encerrada — disponível novamente amanhã.",
      );
    }

    // Authoritative idempotency guard: unique (user_id, checkin_date).
    const insert = await client.query(
      `insert into daily_sleep_checkins (user_id, checkin_date)
       values ($1, $2)
       on conflict (user_id, checkin_date) do nothing
       returning id`,
      [profileId, state.checkinDate],
    );
    if (insert.rowCount !== 1) {
      throw new ConflictError("Check-in já resgatado hoje.");
    }

    await addCoins(profileId, SLEEP_CHECKIN_REWARD.coins, client);

    // Flat 20 XP (no boost) — mirrors the mission spec exactly.
    await client.query(
      `insert into xp_ledger (profile_id, source, source_id, xp_amount)
       values ($1, 'sleep_checkin', $2, $3)`,
      [profileId, `sleep:${state.checkinDate}`, SLEEP_CHECKIN_REWARD.xp],
    );
    await client.query(
      `insert into user_xp (profile_id, total_xp, level, updated_at)
       values ($1, $2, 1, now())
       on conflict (profile_id) do update set total_xp = user_xp.total_xp + $2, updated_at = now()`,
      [profileId, SLEEP_CHECKIN_REWARD.xp],
    );

    await client.query("commit");

    // Post-commit side effects (same pattern as quest claims): the XP feeds
    // the "Ganhe N XP hoje" mission and the weekly league board.
    await recordMissionProgress(profileId, "XP_EARNED", { incrementBy: SLEEP_CHECKIN_REWARD.xp });
    await addLeagueXP(profileId, SLEEP_CHECKIN_REWARD.xp);

    return {
      coinsAwarded: SLEEP_CHECKIN_REWARD.coins,
      xpAwarded: SLEEP_CHECKIN_REWARD.xp,
      checkinDate: state.checkinDate,
    };
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function getSleepCheckinStatusInTx(
  client: PoolClient,
  profileId: string,
): Promise<SleepCheckinState> {
  const checkinDate = todayIso();
  const minutes = minutesInProductTz(new Date());
  const claimed = await client.query<{ exists: boolean }>(
    `select exists(select 1 from daily_sleep_checkins where user_id = $1 and checkin_date = $2) as exists`,
    [profileId, checkinDate],
  );
  let status: SleepCheckinStatus;
  if (claimed.rows[0]?.exists) status = "claimed";
  else if (minutes >= SLEEP_CHECKIN_CLOSE_MIN) status = "closed";
  else if (minutes < SLEEP_CHECKIN_OPEN_MIN) status = "early";
  else status = "open";
  return {
    status,
    checkinDate,
    windowOpensAt: windowBoundIso(checkinDate, 18),
    windowClosesAt: windowBoundIso(checkinDate, 22),
  };
}
