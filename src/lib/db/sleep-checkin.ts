import pool from "../db";
import type { Pool, PoolClient } from "pg";
import { parseProfileId, ValidationError } from "./validation";
import { addCoins } from "./settings";
import { addLeagueXP } from "./league-new";
import { recordMissionProgress } from "./daily-quests";
import { dayInTz, addDaysIso } from "./dates";
import { ConflictError } from "../errors";
import { tryCreateNotification } from "./notifications";

/**
 * "Durma antes das {horário de sono}" — fixed daily mission (NOT part of the
 * random 3-mission pool). The window and the title are driven by the user's
 * `user_settings.sleep_time` (Configurações → Horários padrão): it opens
 * SLEEP_CHECKIN_OPEN_OFFSET_HOURS before the configured bedtime and closes at
 * the bedtime itself, on the product day in APP_TIMEZONE (America/Sao_Paulo —
 * the product's official timezone; there is no per-user timezone for rewards).
 * The server is the single source of truth: the client only renders what the
 * server returns, so changing the setting updates the mission immediately.
 */

export const SLEEP_CHECKIN_REWARD = { coins: 15, xp: 20 } as const;
/** How many hours before `sleep_time` the check-in window opens. */
export const SLEEP_CHECKIN_OPEN_OFFSET_HOURS = 4;
/** Bedtime used when the user never saved "Horário de sono" (matches the settings UI default). */
export const DEFAULT_SLEEP_TIME = "23:00";

const MINUTES_PER_DAY = 24 * 60;

export type SleepCheckinStatus = "claimed" | "open" | "early" | "closed";

export interface SleepCheckinState {
  status: SleepCheckinStatus;
  /** Product-day (YYYY-MM-DD, America/Sao_Paulo) this state refers to — the date the window opened. */
  checkinDate: string;
  /** ISO instant when the relevant window closes — drives the client countdown. */
  windowClosesAt: string;
  /** ISO instant when the relevant window opens. */
  windowOpensAt: string;
  /** e.g. "Durma antes das 23h". */
  title: string;
  /** e.g. "Check-in noturno · disponível das 19h às 23h". */
  description: string;
  /** e.g. "19h" — feeds the "Disponível a partir das …" badge. */
  opensLabel: string;
  /** e.g. "23h" — the configured bedtime. */
  sleepLabel: string;
}

const DEFAULT_SLEEP_MIN = 23 * 60; // matches DEFAULT_SLEEP_TIME

/** "HH:MM"/"HH:MM:SS" → minutes since midnight; falls back to DEFAULT_SLEEP_TIME. Exported for tests. */
export function parseSleepMinutes(raw: string | null | undefined): number {
  const match = raw ? /^(\d{1,2}):(\d{2})/.exec(raw.trim()) : null;
  if (!match) return DEFAULT_SLEEP_MIN;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours <= 23 && minutes <= 59 ? hours * 60 + minutes : DEFAULT_SLEEP_MIN;
}

/** 1380 → "23h", 1410 → "23h30". */
function formatHourLabel(minuteOfDay: number): string {
  const hours = Math.floor(minuteOfDay / 60) % 24;
  const minutes = minuteOfDay % 60;
  return minutes === 0 ? `${hours}h` : `${hours}h${String(minutes).padStart(2, "0")}`;
}

/** ISO instant of minute-of-day on `isoDate` in APP_TIMEZONE (fixed UTC-3, no DST). */
function zonedIso(isoDate: string, minuteOfDay: number): string {
  const hh = String(Math.floor(minuteOfDay / 60)).padStart(2, "0");
  const mm = String(minuteOfDay % 60).padStart(2, "0");
  return new Date(`${isoDate}T${hh}:${mm}:00-03:00`).toISOString();
}

export interface SleepWindow {
  /** Configured bedtime, minutes since midnight. */
  sleepMin: number;
  /** Window open = sleepMin - SLEEP_CHECKIN_OPEN_OFFSET_HOURS (mod 24h). */
  openMin: number;
  /** Window close = sleepMin. When openMin > closeMin the window wraps midnight. */
  wrap: boolean;
  opensLabel: string;
  sleepLabel: string;
}

async function loadSleepWindow(
  profileId: string,
  db: Pool | PoolClient,
): Promise<SleepWindow> {
  const result = await db.query<{ sleep_time: string | null }>(
    `select sleep_time from user_settings where profile_id = $1`,
    [profileId],
  );
  const sleepMin = parseSleepMinutes(result.rows[0]?.sleep_time);
  const openMin =
    (sleepMin - SLEEP_CHECKIN_OPEN_OFFSET_HOURS * 60 + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const sleepLabel = formatHourLabel(sleepMin);
  return {
    sleepMin,
    openMin,
    wrap: openMin > sleepMin,
    opensLabel: formatHourLabel(openMin),
    sleepLabel,
  };
}

export interface WindowInstance {
  /** Product date the window "belongs" to (the date it opened). */
  checkinDate: string;
  opensAt: string;
  closesAt: string;
}

/**
 * Resolves which window instance is relevant right now:
 *  - inside the previous window (only possible when the window wraps midnight)
 *  - inside today's window
 *  - before today's window opens ("early")
 *  - after today's window closed ("closed"; next window is tomorrow's)
 */
export function resolveWindow(win: SleepWindow, now: Date): { phase: "inside" | "early" | "closed"; instance: WindowInstance } {
  const today = dayInTz(now);
  const yesterday = addDaysIso(today, -1);
  const tomorrow = addDaysIso(today, 1);

  const prev: WindowInstance = {
    checkinDate: yesterday,
    opensAt: zonedIso(yesterday, win.openMin),
    // Non-wrap windows close the same day they open; wrap windows close next day.
    closesAt: win.wrap ? zonedIso(today, win.sleepMin) : zonedIso(yesterday, win.sleepMin),
  };
  const curr: WindowInstance = {
    checkinDate: today,
    opensAt: zonedIso(today, win.openMin),
    closesAt: win.wrap ? zonedIso(tomorrow, win.sleepMin) : zonedIso(today, win.sleepMin),
  };

  const nowMs = now.getTime();
  const inWindow = (w: WindowInstance) =>
    nowMs >= Date.parse(w.opensAt) && nowMs < Date.parse(w.closesAt);

  if (inWindow(prev)) return { phase: "inside", instance: prev };
  if (inWindow(curr)) return { phase: "inside", instance: curr };
  if (nowMs < Date.parse(curr.opensAt)) return { phase: "early", instance: curr };
  // Past today's window — it already closed (or, for wrap windows, closes tomorrow).
  return { phase: "closed", instance: curr };
}

function toState(
  win: SleepWindow,
  resolved: { phase: "inside" | "early" | "closed"; instance: WindowInstance },
  claimed: boolean,
): SleepCheckinState {
  const status: SleepCheckinStatus = claimed
    ? "claimed"
    : resolved.phase === "inside"
      ? "open"
      : resolved.phase;
  return {
    status,
    checkinDate: resolved.instance.checkinDate,
    windowOpensAt: resolved.instance.opensAt,
    windowClosesAt: resolved.instance.closesAt,
    title: `Durma antes das ${win.sleepLabel}`,
    description: `Check-in noturno · disponível das ${win.opensLabel} às ${win.sleepLabel}`,
    opensLabel: win.opensLabel,
    sleepLabel: win.sleepLabel,
  };
}

async function claimedOn(db: Pool | PoolClient, profileId: string, checkinDate: string): Promise<boolean> {
  const result = await db.query<{ exists: boolean }>(
    `select exists(select 1 from daily_sleep_checkins where user_id = $1 and checkin_date = $2) as exists`,
    [profileId, checkinDate],
  );
  return result.rows[0]?.exists === true;
}

/** "23h"-style label for the user's configured bedtime (settings default when unset). */
export async function getSleepTimeLabel(
  profileId: string,
  db: Pool | PoolClient = pool,
): Promise<string> {
  return (await loadSleepWindow(profileId, db)).sleepLabel;
}

export async function getSleepCheckinStatus(profileId: string): Promise<SleepCheckinState> {
  parseProfileId(profileId);
  const now = new Date();
  const win = await loadSleepWindow(profileId, pool);
  const resolved = resolveWindow(win, now);
  const claimed = await claimedOn(pool, profileId, resolved.instance.checkinDate);
  return toState(win, resolved, claimed);
}

/**
 * Claims today's check-in. Re-validates the window server-side against the
 * user's saved sleep_time (client clock is never trusted), then inserts the
 * ledger row — the unique constraint makes rapid/replayed clicks fail instead
 * of double-paying. Coins + XP are granted in the same transaction.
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
          ? `Disponível a partir das ${state.opensLabel}.`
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

    await tryCreateNotification({
      userId: profileId,
      type: "sleep_checkin",
      title: "Check-in de sono feito",
      body: `Boa noite! +${SLEEP_CHECKIN_REWARD.coins} moedas e +${SLEEP_CHECKIN_REWARD.xp} XP por registrar seu descanso.`,
      data: { url: "/sono", date: state.checkinDate },
      idempotencyKey: `sleep-checkin:${state.checkinDate}`,
    });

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
  const win = await loadSleepWindow(profileId, client);
  const resolved = resolveWindow(win, new Date());
  const claimed = await claimedOn(client, profileId, resolved.instance.checkinDate);
  return toState(win, resolved, claimed);
}
