import pool from "../db";
import type { FocusSession } from "@/types";
import { ConflictError, NotFoundError } from "../errors";
import { ValidationError, parseProfileId } from "./validation";
import { todayIso, APP_TIMEZONE, dayInTz } from "./dates";
import { ENERGY_TYPES, PREMIUM_AURA_TYPES, type GardenStatus } from "@/lib/energy-assets";
import { assertPremiumAuraAccess } from "./store";
import {
  CANCEL_LATENCY_TOLERANCE_SECONDS,
  GRACE_PERIOD_SECONDS,
  AWAY_LIMIT_SECONDS,
  canCancelFocusSession,
  focusSessionEffects,
  focusedSecondsAt,
  focusPhaseAt,
  type FocusSessionEndReason,
} from "@/../apps/mobile/src/shared/focus-session-state";
import { recordMissionProgress } from "./daily-quests";
import { onFocusSessionCompleted } from "./tasks";
import { addCoins } from "./settings";
import { coinMultiplierFor } from "./coin-boost";
import { creditXP } from "./xp";
import { addLeagueXP } from "./league-new";
import { recordGroupContribution } from "./group-leaderboard";
import { checkAndUnlockMilestones, checkGroupWeeklyQuestProgress } from "./group-milestones";
import { checkGroupSynchrony } from "./group-synchrony";
import { checkGroupAchievements } from "./group-achievements";
import type { GroupAchievementUnlock } from "./group-achievement-config";
import { clearGroupRoomPresence } from "./group-room-presence";
import {
  FOCUS_XP_PER_MIN,
  FOCUS_COINS_MIN,
  FOCUS_COINS_CAP,
  FOCUS_COINS_PER_HOUR,
  focusCoinsForDuration,
  STREAK_COMPLETION_THRESHOLD,
} from "../daily-limits";
import {
  FOCUS_DURATION_MIN_MINUTES,
  FOCUS_DURATION_MAX_MINUTES,
} from "../focus-duration";
import { recordFocusCompanionProgress } from "./achievement-progress";
import { tryCreateNotification } from "./notifications";
import { countPlantedEnergies } from "@/lib/garden-period";
import type { IsoPeriod } from "@/lib/month-period";

/**
 * Post-commit side effects (missions, streak, garden, group checks, presence,
 * notifications) must never turn an already-paid session into a 500. They are
 * best-effort: failures are logged and the committed rewards stand.
 */
async function bestEffort(label: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (error) {
    console.error(`[focus] ${label} failed (session and rewards preserved):`, error);
  }
}

async function bestEffortValue<T>(label: string, fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (error) {
    console.error(`[focus] ${label} failed (session and rewards preserved):`, error);
    return null;
  }
}

export const GARDEN_ENERGY_TYPES = [
  "flame", "water", "earth", "wind", "thunder", "ice",
  "shadow", "light", "crystal", "cosmic",
  "metal", "poison",
] as const;
export type GardenEnergyType = (typeof GARDEN_ENERGY_TYPES)[number];

/** Recompensa (nº de plantas no jardim) por sessão, conforme o tier. */
export function getEnergyReward(durationMinutes: number): number {
  if (durationMinutes >= 90) return 4;
  if (durationMinutes >= 60) return 2;
  if (durationMinutes >= 10) return 1;
  return 0;
}

export type { GardenStatus } from "@/lib/energy-assets";

/** Calculate the garden-entry growth stage (sprout/young/mature) by session duration. */
export function getGardenGrowthStage(durationMinutes: number): GardenGrowthStage {
  if (durationMinutes >= 60) return "mature";
  if (durationMinutes >= 30) return "young";
  return "sprout";
}

/** Zero seconds is a give-up, not a completed one-minute focus session. */
export function finalizedFocusMinutes(focusedSeconds: number): number {
  if (focusedSeconds <= 0) return 0;
  return Math.max(1, Math.round(focusedSeconds / 60));
}

export type GardenGrowthStage = "sprout" | "young" | "mature";

function timestampMs(value: Date | string): number {
  return typeof value === "string" ? new Date(value).getTime() : value.getTime();
}

/**
 * 409 raised when the user still has an active focus session. Carries the
 * active session so the route responds with a structured body
 * (`{ error, code: "ACTIVE_SESSION", session }`) and the client can offer
 * Resume/Cancel instead of failing silently.
 */
export class FocusSessionConflictError extends ConflictError {
  readonly responseExtras: Record<string, unknown>;
  constructor(session: FocusSession) {
    super("Você já tem uma sessão de foco em andamento.");
    this.name = "FocusSessionConflictError";
    this.responseExtras = { code: "ACTIVE_SESSION", session };
    Object.setPrototypeOf(this, FocusSessionConflictError.prototype);
  }
}

/**
 * A solo start that lands within this window after the previous one is treated
 * as the same intent (double click, Strict Mode re-run, double device tap) and
 * returns the existing session instead of a 409.
 */
export const START_DEDUPE_WINDOW_SECONDS = 10;

export interface GardenEntry {
  id: number;
  /** Aura id planted for the session (any known aura, incl. seasonal). */
  energyType: string;
  /** Aura equipped when the session started (falls back to energyType for legacy rows). */
  auraId: string;
  durationMinutes: number;
  reward: number;
  plantedAt: string;
  growthStage: GardenGrowthStage;
  status: GardenStatus;
  startedAt?: string;
  endedAt?: string;
}

interface GardenRow {
  id: string | number;
  profile_id: string;
  session_id: string | number;
  energy_type: string;
  aura_id?: string | null;
  duration_minutes: string | number;
  reward: string | number;
  planted_at: Date | string;
  growth_stage: string;
  status: string;
  started_at?: Date | string;
  ended_at?: Date | string | null;
}

function mapGardenRow(row: GardenRow): GardenEntry {
  return {
    id: Number(row.id),
    energyType: row.energy_type,
    auraId: row.aura_id || row.energy_type,
    durationMinutes: Number(row.duration_minutes),
    reward: Number(row.reward),
    plantedAt: typeof row.planted_at === "string" ? row.planted_at : row.planted_at.toISOString(),
    growthStage: (row.growth_stage || "sprout") as GardenGrowthStage,
    status: (row.status || "growing") as GardenStatus,
    startedAt: row.started_at ? (typeof row.started_at === "string" ? row.started_at : row.started_at.toISOString()) : undefined,
    endedAt: row.ended_at ? (typeof row.ended_at === "string" ? row.ended_at : row.ended_at.toISOString()) : undefined,
  };
}

/** Busca apenas energias ligadas a sessões concluídas. Esta leitura não altera dados. */
export async function getGardenEntries(profileId: string): Promise<GardenEntry[]> {
  parseProfileId(profileId);
  const result = await pool.query<GardenRow>(
    `with ranked as (
       select ge.id, ge.profile_id, ge.session_id, ge.energy_type, ge.aura_id, ge.reward, ge.status, ge.growth_stage,
              fs.duration_minutes, fs.target_duration_minutes, fs.started_at, fs.ended_at,
              row_number() over (partition by ge.session_id order by ge.id) as energy_number
         from garden_entries ge
         join focus_sessions fs on fs.id = ge.session_id and fs.profile_id = ge.profile_id
        where ge.profile_id = $1
          and fs.ended_at is not null
          and (
            -- Abandoned sessions are dead garden entries.
            fs.end_reason = 'gave_up'
            or (
              fs.duration_minutes > 0
              and fs.duration_minutes <= $2
              and fs.duration_minutes >= fs.target_duration_minutes * $3
            )
          )
     )
     select id, profile_id, session_id, energy_type, aura_id,
            round(duration_minutes::numeric / case when duration_minutes >= 90 then 4 when duration_minutes >= 60 then 2 else 1 end, 2) as duration_minutes,
            reward, started_at as planted_at, started_at, ended_at,
            case when duration_minutes >= 60 then 'mature' when duration_minutes >= 30 then 'young' else 'sprout' end as growth_stage,
            coalesce(status, 'alive') as status
       from ranked
      where energy_number <= case when duration_minutes >= 90 then 4 when duration_minutes >= 60 then 2 else 1 end
      order by started_at desc, id desc`,
    [profileId, FOCUS_DURATION_MAX_MINUTES, STREAK_COMPLETION_THRESHOLD],
  );
  return result.rows.map(mapGardenRow);
}

/**
 * Number of energies planted inside [periodStart, periodEnd), using exactly
 * the same entries/filters/splitting as the garden page. No other count query
 * may be used for this metric.
 */
export async function getPlantedEnergiesCount(
  profileId: string,
  periodStart: string,
  periodEnd: string,
): Promise<number> {
  const period: IsoPeriod = { start: periodStart, end: periodEnd };
  const entries = await getGardenEntries(profileId);
  return countPlantedEnergies(entries, period);
}

export interface ImportGardenEntry {
  legacyKey: string;
  energyType: string;
  durationMinutes: number;
  reward: number;
  plantedAt: string;
}

interface ImportRow {
  id: string | number;
}

/**
 * Importa energias legadas (arquivo localStorage antigo) para o banco, de forma
 * idempotente via legacy_key. Retorna quantas foram inseridas (0 se já havia).
 */
export async function importGardenEntries(profileId: string, entries: ImportGardenEntry[]): Promise<number> {
  parseProfileId(profileId);
  if (!Array.isArray(entries) || entries.length === 0) return 0;
  let inserted = 0;
  for (const e of entries) {
    if (!e || typeof e.legacyKey !== "string") continue;
    const energy = e.energyType && (GARDEN_ENERGY_TYPES as readonly string[]).includes(e.energyType) ? e.energyType : "flame";
    const minutes = Number.isFinite(Number(e.durationMinutes)) ? Math.max(0, Number(e.durationMinutes)) : 0;
    const reward = Number.isFinite(Number(e.reward)) ? Math.max(1, Number(e.reward)) : 1;
    const planted = e.plantedAt ? new Date(e.plantedAt) : new Date();
    const stamped = isNaN(planted.getTime()) ? new Date() : planted;
    const growthStage = getGardenGrowthStage(minutes);
    const result = await pool.query<ImportRow>(
      `insert into garden_entries (profile_id, session_id, energy_type, aura_id, duration_minutes, reward, planted_at, legacy_key, growth_stage, status)
       values ($1, null, $2, $2, $3, $4, $5, $6, $7, 'completed')
       on conflict (profile_id, legacy_key) where legacy_key is not null do nothing
       returning id`,
      [profileId, energy, minutes, reward, stamped, e.legacyKey, growthStage],
    );
    if (result.rowCount && result.rowCount > 0) inserted += 1;
  }
  return inserted;
}

export async function plantGardenEntries(
  profileId: string,
  sessionId: number | null,
  energyType: string,
  durationMinutes: number,
  status: GardenStatus = "growing"
): Promise<void> {
  parseProfileId(profileId);
  if (sessionId === null) return; // Legacy imports handled separately
  const reward = getEnergyReward(durationMinutes);
  if (reward <= 0 || durationMinutes <= 0) return;
  const perEnergy = Math.round((durationMinutes / reward) * 100) / 100;
  const growthStage = getGardenGrowthStage(durationMinutes);

  // Idempotent: if garden entries already exist for this session (e.g. a
  // previous call to startFocusSession planted them), skip the insert.
  // This prevents duplicate rows from retries, React Strict Mode, or
  // focus-room + solo-session double-start.
  const existing = await pool.query<{ count: string }>(
    `select count(*)::int as count from garden_entries where profile_id = $1 and session_id = $2`,
    [profileId, sessionId],
  );
  if (Number(existing.rows[0]?.count ?? 0) > 0) return;

  const values: unknown[] = [];
  const placeholders: string[] = [];
  for (let i = 0; i < reward; i++) {
    placeholders.push(`($${values.length + 1}, $${values.length + 2}, $${values.length + 3}, $${values.length + 4}, $${values.length + 5}, $${values.length + 6}, $${values.length + 7}, $${values.length + 8})`);
    values.push(profileId, sessionId, energyType, energyType, perEnergy, reward, growthStage, status);
  }
  await pool.query(
    `insert into garden_entries (profile_id, session_id, energy_type, aura_id, duration_minutes, reward, growth_stage, status) values ${placeholders.join(", ")}`,
    values,
  );
}

/** Update garden entries status and growth stage when a session is completed or abandoned. */
export async function finalizeGardenEntries(
  profileId: string,
  sessionId: number,
  status: "completed" | "gave_up",
  actualDurationMinutes: number
): Promise<void> {
  parseProfileId(profileId);
  const newGrowthStage = getGardenGrowthStage(actualDurationMinutes);
  await pool.query(
    `update garden_entries
     set status = $1, growth_stage = $2,
         duration_minutes = $3 / greatest((select count(*) from garden_entries where profile_id = $4 and session_id = $5), 1)
     where profile_id = $4 and session_id = $5
       and status in ('growing', 'completed', 'alive', 'gave_up', 'withered')`,
    [status, newGrowthStage, actualDurationMinutes, profileId, sessionId],
  );
}

interface FocusRow {
  id: string | number;
  profile_id: string;
  room_id: string | number | null;
  duration_minutes: number;
  target_duration_minutes: number;
  started_at: Date | string;
  ended_at: Date | string | null;
  task_id: string | number | null;
  xp_earned: number;
  energy_type?: string | null;
  end_reason?: FocusSessionEndReason | null;
  focused_seconds?: number;
  paused_at?: Date | string | null;
  away_started_at?: Date | string | null;
  total_paused_seconds?: number;
  paused_count?: number | null;
  server_now?: Date | string;
}

function mapFocus(row: FocusRow): FocusSession {
  return {
    id: Number(row.id),
    profileId: row.profile_id,
    roomId: row.room_id == null ? undefined : Number(row.room_id),
    durationMinutes: row.duration_minutes,
    targetDurationMinutes: row.target_duration_minutes ?? 25,
    startedAt: typeof row.started_at === "string" ? row.started_at : row.started_at.toISOString(),
    endedAt: row.ended_at ? (typeof row.ended_at === "string" ? row.ended_at : row.ended_at.toISOString()) : undefined,
    taskId: row.task_id ? Number(row.task_id) : undefined,
    xpEarned: row.xp_earned,
    endReason: row.end_reason ?? undefined,
    focusedSeconds: row.focused_seconds,
    energyType: row.energy_type ?? undefined,
  };
}
export async function startFocusSession(
  profileId: string,
  targetDurationMinutes: number,
  taskId?: number,
  energyType?: string,
  roomId?: number,
): Promise<FocusSession> {
  parseProfileId(profileId);
  if (!Number.isInteger(targetDurationMinutes) || targetDurationMinutes < 1 || targetDurationMinutes > FOCUS_DURATION_MAX_MINUTES) {
    throw new ValidationError("Duração inválida.");
  }
  // The aura equipped when the session starts is the session's "tree": it is
  // stamped on the session (energy_type) and planted in the garden, so a later
  // aura change never rewrites an ongoing or past session. Any known aura —
  // including seasonal ones — is valid; unknown ids are ignored.
  if (energyType && (PREMIUM_AURA_TYPES as readonly string[]).includes(energyType)) {
    await assertPremiumAuraAccess(profileId, energyType);
  }
  const energy = energyType && (ENERGY_TYPES as readonly string[]).includes(energyType) ? energyType : null;
  if (roomId !== undefined) {
    const participant = await pool.query(
      `select 1 from room_participants where room_id = $1 and profile_id = $2`,
      [roomId, profileId],
    );
    if (!participant.rows[0]) throw new ValidationError("Você não participa desta sala.");
  }

  // Close abandoned sessions (far past their planned end plus a 15-minute
  // grace period, or paused for hours with nobody resuming) BEFORE checking
  // for an active session. Each stale session goes through endFocusSession so
  // the server clock decides completed-vs-gave_up and eligible sessions still
  // pay their rewards — a tab that died at 99% must not lose the session.
  // Real timestamps only (never date strings), so a UTC-3 user is not bitten
  // by UTC rollovers. Room sessions follow the same rule.
  const stale = await pool.query<{ id: string | number; room_id: string | number | null; paused_count: number | null }>(
    `select id, room_id, paused_count
       from focus_sessions
      where profile_id = $1 and ended_at is null
        and (
          (paused_at is null
            and started_at < now()
                - make_interval(mins => target_duration_minutes + 15)
                - make_interval(secs => coalesce(total_paused_seconds, 0)))
          or paused_at < now() - interval '3 hours'
        )`,
    [profileId],
  );
  for (const row of stale.rows) {
    const sid = Number(row.id);
    const isRoom = row.room_id != null;
    const pausedCount = Number(row.paused_count) || 0;
    try {
      await endFocusSession(profileId, sid, 0, isRoom, pausedCount, undefined, "completed");
    } catch (error) {
      if (error instanceof ConflictError) {
        try {
          await endFocusSession(profileId, sid, 0, isRoom, pausedCount, undefined, "gave_up");
        } catch (gaveUpError) {
          console.error("[focus] failed to close stale session as gave_up", sid, gaveUpError);
        }
      } else {
        console.error("[focus] failed to close stale session", sid, error);
      }
    }
  }

  const client = await pool.connect();
  let session: FocusSession;
  let created = false;
  try {
    await client.query("begin");
    await client.query(`select id from profiles where id = $1 for update`, [profileId]);
    if (roomId !== undefined) {
      const participant = await client.query(
        `select 1 from room_participants where room_id = $1 and profile_id = $2
          and session_status = 'focusing' for update`,
        [roomId, profileId],
      );
      if (!participant.rows[0]) throw new ValidationError("Você não participa desta sala.");
    }

    const active = await client.query<FocusRow>(
      `select id, profile_id, room_id, duration_minutes, target_duration_minutes, started_at, ended_at, task_id, xp_earned,
              end_reason, focused_seconds, energy_type
       from focus_sessions where profile_id = $1 and ended_at is null limit 1`,
      [profileId],
    );
    if (active.rows[0]) {
      const existing = active.rows[0];
      if (roomId !== undefined && Number(existing.room_id) === roomId) {
        await client.query("commit");
        session = mapFocus(existing);
      } else if (
        roomId === undefined &&
        existing.room_id == null &&
        timestampMs(existing.started_at) > Date.now() - START_DEDUPE_WINDOW_SECONDS * 1000
      ) {
        // Double click / double submit: the first request just created this
        // solo session. Return it instead of 409 so retries are idempotent.
        await client.query("commit");
        session = mapFocus(existing);
      } else {
        console.error("[focus] 409 blocking session:", {
          id: existing.id,
          roomId: existing.room_id,
          startedAt: existing.started_at,
          target: existing.target_duration_minutes,
        });
        throw new FocusSessionConflictError(mapFocus(existing));
      }
    } else {
      let wonRace = true;
      try {
        const result = await client.query<FocusRow>(
          `insert into focus_sessions (profile_id, room_id, task_id, duration_minutes, target_duration_minutes, energy_type)
           values ($1, $2, $3, 0, $4, $5)
           returning id, profile_id, room_id, duration_minutes, target_duration_minutes, started_at, ended_at, task_id, xp_earned, energy_type`,
          [profileId, roomId ?? null, taskId ?? null, targetDurationMinutes, energy],
        );
        session = mapFocus(result.rows[0]);
        created = true;
      } catch (error) {
        // Defense in depth for the unique partial index on active sessions:
        // a concurrent start won the race. Re-read the winner and treat this
        // request as its duplicate.
        const pgError = error as { code?: string };
        if (pgError.code !== "23505") throw error;
        await client.query("rollback");
        const winner = await client.query<FocusRow>(
          `select id, profile_id, room_id, duration_minutes, target_duration_minutes, started_at, ended_at, task_id, xp_earned, end_reason, focused_seconds, energy_type
           from focus_sessions where profile_id = $1 and ended_at is null limit 1`,
          [profileId],
        );
        if (!winner.rows[0]) throw error;
        session = mapFocus(winner.rows[0]);
        wonRace = false;
      }
      if (wonRace) await client.query("commit");
    }
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }

  // Plant a seed in the garden immediately when session starts (if >= 10 min session)
  if (created && energy && targetDurationMinutes >= 10) {
    try {
      await plantGardenEntries(profileId, session.id, energy, targetDurationMinutes, "growing");
    } catch (error) {
      console.error("[focus] failed to plant garden entries", error);
    }
  }

  return session;
}

export async function cancelFocusSession(profileId: string, sessionId: number): Promise<void> {
  parseProfileId(profileId);
  if (!Number.isInteger(sessionId) || sessionId <= 0) throw new ValidationError("Sessão inválida.");
  const windowSecs = GRACE_PERIOD_SECONDS + CANCEL_LATENCY_TOLERANCE_SECONDS;

  const client = await pool.connect();
  let cancelled = false;
  try {
    await client.query("begin");
    // Seeds/garden entries for a session cancelled in the grace period should
    // not remain as growing artifacts.
    await client.query(
      `delete from garden_entries
        where profile_id = $1 and session_id = $2
          and exists (
            select 1 from focus_sessions
             where id = $2 and profile_id = $1 and ended_at is null
               and started_at >= now() - make_interval(secs => $3)
          )`,
      [profileId, sessionId, windowSecs],
    );

    // Preferred (post-migration): persist the session as cancelled so it is
    // auditable and excluded from all focus statistics. Before the status
    // migration exists, fall back to deleting the row (legacy behavior).
    try {
      const result = await client.query<{ id: number }>(
        `update focus_sessions
            set status = 'cancelled'::focus_session_status,
                ended_at = now(), duration_minutes = 0, focused_seconds = 0,
                paused_at = null, away_started_at = null
          where profile_id = $1 and id = $2 and ended_at is null
            and started_at >= now() - make_interval(secs => $3)
          returning id`,
        [profileId, sessionId, windowSecs],
      );
      cancelled = Boolean(result.rows[0]);
    } catch (error) {
      const pgError = error as { code?: string };
      if (pgError.code !== "42703" && pgError.code !== "42704" && pgError.code !== "22P02") {
        throw error;
      }
      const deleted = await client.query<{ id: number }>(
        `delete from focus_sessions
          where profile_id = $1 and id = $2 and ended_at is null
            and started_at >= now() - make_interval(secs => $3)
          returning id`,
        [profileId, sessionId, windowSecs],
      );
      cancelled = Boolean(deleted.rows[0]);
    }

    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
  if (cancelled) return;

  // Not cancellable: explain why
  const active = await pool.query<{ started_at: Date | string; ended_at: Date | string | null; server_now: Date | string }>(
    `select started_at, ended_at, now() as server_now from focus_sessions where profile_id = $1 and id = $2`,
    [profileId, sessionId],
  );
  if (!active.rows[0] || active.rows[0].ended_at) return;
  if (!canCancelFocusSession(timestampMs(active.rows[0].started_at), timestampMs(active.rows[0].server_now))) {
    throw new ConflictError("O período de cancelamento terminou. Você pode desistir da sessão.");
  }
  throw new ConflictError("Não foi possível cancelar a sessão. Tente novamente.");
}

export async function updateFocusSessionPause(
  profileId: string,
  sessionId: number,
  action: "pause" | "resume",
): Promise<void> {
  parseProfileId(profileId);
  if (!Number.isInteger(sessionId) || sessionId <= 0) throw new ValidationError("Sessão inválida.");
  const result = await pool.query<FocusRow>(
    `select started_at, ended_at, paused_at, total_paused_seconds, now() as server_now
       from focus_sessions where profile_id = $1 and id = $2 for update`,
    [profileId, sessionId],
  );
  const row = result.rows[0];
  if (!row || row.ended_at) throw new ConflictError("Esta sessão não está mais em andamento.");
  const startedAtMs = timestampMs(row.started_at);
  const serverNowMs = timestampMs(row.server_now!);
  if (action === "pause") {
    if (focusPhaseAt(startedAtMs, serverNowMs) !== "focusing") {
      throw new ConflictError("A pausa estará disponível após o período de cancelamento.");
    }
    if (row.paused_at) return;
    const updated = await pool.query(
      `update focus_sessions set paused_at = now(), paused_count = coalesce(paused_count, 0) + 1, away_started_at = null
        where profile_id = $1 and id = $2 and ended_at is null and paused_at is null
        returning id`,
      [profileId, sessionId],
    );
    if (!updated.rows[0]) throw new ConflictError("Esta sessão não está mais em andamento.");
    return;
  }
  if (!row.paused_at) return;
  const updated = await pool.query(
    `update focus_sessions
        set total_paused_seconds = coalesce(total_paused_seconds, 0)
              + greatest(0, floor(extract(epoch from (now() - paused_at)))::int),
            paused_at = null
      where profile_id = $1 and id = $2 and ended_at is null and paused_at is not null
      returning id`,
    [profileId, sessionId],
  );
  if (!updated.rows[0]) throw new ConflictError("Esta sessão não está mais em andamento.");
}

export async function registerFocusAppState(
  profileId: string,
  sessionId: number,
  state: "away" | "return",
): Promise<boolean> {
  parseProfileId(profileId);
  if (!Number.isInteger(sessionId) || sessionId <= 0) throw new ValidationError("Sessão inválida.");
  const result = await pool.query<FocusRow>(
    `select id, started_at, ended_at, paused_at, paused_count, away_started_at, now() as server_now
       from focus_sessions where profile_id = $1 and id = $2`,
    [profileId, sessionId],
  );
  const row = result.rows[0];
  if (!row || row.ended_at) return false;
  if (state === "away") {
    if (row.paused_at || focusPhaseAt(timestampMs(row.started_at), timestampMs(row.server_now!)) !== "focusing") {
      return false;
    }
    await pool.query(
      `update focus_sessions set away_started_at = coalesce(away_started_at, now())
        where profile_id = $1 and id = $2 and ended_at is null and paused_at is null`,
      [profileId, sessionId],
    );
    return false;
  }
  if (!row.away_started_at) return false;
  const awaySeconds = Math.floor(
    (timestampMs(row.server_now!) - timestampMs(row.away_started_at)) / 1000,
  );
  if (awaySeconds >= AWAY_LIMIT_SECONDS) {
    await endFocusSession(profileId, sessionId, 0, Boolean(row.room_id), Number(row.paused_count) || 0, undefined, "gave_up");
    return true;
  }
  await pool.query(
    `update focus_sessions set away_started_at = null
      where profile_id = $1 and id = $2 and ended_at is null`,
    [profileId, sessionId],
  );
  return false;
}

export async function expireAwayFocusSessions(profileId: string): Promise<void> {
  parseProfileId(profileId);
  const result = await pool.query<{ id: number; room_id: number | null; paused_count: number | null }>(
    `select id, room_id, paused_count from focus_sessions
      where profile_id = $1 and ended_at is null
        and away_started_at <= now() - make_interval(secs => $2)`,
    [profileId, AWAY_LIMIT_SECONDS],
  );
  for (const session of result.rows) {
    await endFocusSession(profileId, Number(session.id), 0, Boolean(session.room_id), Number(session.paused_count) || 0, undefined, "gave_up");
  }
}

export async function endFocusSession(
  profileId: string,
  sessionId: number,
  focusedSeconds: number,
  isRoomSession: boolean = false,
  pausedCount: number = 0,
  endedAt?: string | Date,
  endReason: FocusSessionEndReason = "completed",
  options?: { allowEarlyCompletion?: boolean },
): Promise<{ session: FocusSession; xpAwarded: number; coinsAwarded: number; coinMultiplier: number; questsUpdated: number; streak: { previousStreak: number; currentStreak: number } | null; unlockedGroupAchievements: GroupAchievementUnlock[] }> {
  parseProfileId(profileId);
  if (!Number.isInteger(sessionId) || sessionId <= 0) throw new ValidationError("Sessão inválida.");
  if (!Number.isFinite(focusedSeconds) || focusedSeconds < 0) throw new ValidationError("Duração inválida.");
  if (!Number.isFinite(pausedCount) || pausedCount < 0) pausedCount = 0;

  let sessionRow!: FocusRow;
  let updatedRow!: FocusRow;
  let durationMinutes = 0;
  let coins = 0;
  let xpAwarded = 0;
  let coinMultiplier = 1;
  let coinsAwarded = 0;
  const client = await pool.connect();
  let transactionCommitted = false;
  try {
    await client.query("BEGIN");
    const session = await client.query<FocusRow>(
      `select id, profile_id, room_id, duration_minutes, target_duration_minutes, started_at, ended_at, task_id, xp_earned, energy_type,
              end_reason, focused_seconds, paused_at, total_paused_seconds, now() as server_now
         from focus_sessions where profile_id = $1 and id = $2
         for update`,
      [profileId, sessionId],
    );
    sessionRow = session.rows[0];
    if (!sessionRow) throw new NotFoundError("Sessão não encontrada.");

    // A repeated end returns the already-finalized values exactly once.
    if (sessionRow.ended_at) {
      await client.query("COMMIT");
      transactionCommitted = true;
      const storedDuration = Math.max(0, Number(sessionRow.duration_minutes) || 0);
      return {
        session: mapFocus(sessionRow),
        xpAwarded: Number(sessionRow.xp_earned) || 0,
        coinsAwarded: sessionRow.end_reason === "gave_up" ? 0 : focusCoinsForDuration(storedDuration),
        coinMultiplier: 1,
        questsUpdated: 0,
        streak: null,
        unlockedGroupAchievements: [],
      };
    }

    // SECURITY: the reported duration is clamped server-side. A client could
    // otherwise claim hours of focus for a 25-minute session and farm XP/coins,
    // quest progress, streak, garden and group contributions.
    const rawTarget = sessionRow.target_duration_minutes
      ? Math.round(sessionRow.target_duration_minutes)
      : FOCUS_DURATION_MAX_MINUTES;
    const targetCap = Math.max(1, Math.min(rawTarget, FOCUS_DURATION_MAX_MINUTES));
    const serverNow = sessionRow.server_now!;
    const startedAtMs = timestampMs(sessionRow.started_at);
    const endTimeMs = endedAt ? timestampMs(endedAt) : timestampMs(serverNow);
    if (endReason === "gave_up" && focusPhaseAt(startedAtMs, timestampMs(serverNow)) === "grace_period") {
      throw new ConflictError("O período de cancelamento ainda está ativo.");
    }
    const actualFocusedSeconds = focusedSecondsAt(
      startedAtMs,
      endTimeMs,
      Number(sessionRow.total_paused_seconds) || 0,
      sessionRow.paused_at ? timestampMs(sessionRow.paused_at) : null,
    );
    const targetSeconds = targetCap * 60;
    if (endReason === "completed" && !options?.allowEarlyCompletion && actualFocusedSeconds < targetSeconds - 3) {
      throw new ConflictError("A sessão ainda não atingiu a duração planejada.");
    }
    durationMinutes = Math.min(finalizedFocusMinutes(actualFocusedSeconds), targetCap);
    const baseXP = Math.round(durationMinutes * FOCUS_XP_PER_MIN);
    coins = focusCoinsForDuration(durationMinutes);

    // Locking the session serializes room finalization with the user's own
    // completion request; session state and core rewards commit together.
    // `endedAt` is the true end instant for delayed room finalization.
    const updated = await client.query<FocusRow>(
      `update focus_sessions
          set duration_minutes = $3, focused_seconds = $6,
              ended_at = coalesce($5::timestamptz, now()), xp_earned = 0,
              paused_count = coalesce(paused_count, $4),
              end_reason = $7, paused_at = null, away_started_at = null
        where profile_id = $1 and id = $2 and ended_at is null
        returning id, profile_id, room_id, duration_minutes, target_duration_minutes, started_at, ended_at, task_id, xp_earned,
                  end_reason, focused_seconds`,
      [profileId, sessionId, durationMinutes, pausedCount, endedAt ? new Date(endedAt).toISOString() : null, actualFocusedSeconds, endReason],
    );
    if (!updated.rows[0]) {
      const stored = await client.query<FocusRow>(
        `select id, profile_id, room_id, duration_minutes, target_duration_minutes, started_at, ended_at, task_id, xp_earned, end_reason
           from focus_sessions where profile_id = $1 and id = $2`,
        [profileId, sessionId],
      );
      const row = stored.rows[0];
      if (!row) throw new NotFoundError("Sessão não encontrada.");
      await client.query("COMMIT");
      transactionCommitted = true;
      return {
        session: mapFocus(row),
        xpAwarded: Number(row.xp_earned) || 0,
        coinsAwarded: row.end_reason === "gave_up" ? 0 : focusCoinsForDuration(Math.max(0, Number(row.duration_minutes) || 0)),
        coinMultiplier: 1,
        questsUpdated: 0,
        streak: null,
        unlockedGroupAchievements: [],
      };
    }
    updatedRow = updated.rows[0];

    // Record a zero-duration give-up idempotently without awarding rewards.
    if (!focusSessionEffects(endReason).awardRewards || durationMinutes === 0) {
      await client.query("COMMIT");
      transactionCommitted = true;
      try {
        const statusValue = endReason === "completed" ? "completed" : "gave_up";
        await pool.query(
          `update focus_sessions set status = $3::focus_session_status where profile_id = $1 and id = $2`,
          [profileId, sessionId, statusValue],
        );
      } catch (error) {
        const pgError = error as { code?: string };
        if (pgError.code !== "42703" && pgError.code !== "42704" && pgError.code !== "22P02") throw error;
      }
      await bestEffort("garden finalize (no-reward path)", () => finalizeGardenEntries(profileId, sessionId, "gave_up", durationMinutes));
      if (sessionRow.room_id) await bestEffort("room presence cleanup (no-reward path)", () => clearGroupRoomPresence(Number(sessionRow.room_id), profileId));
      return {
        session: mapFocus(updatedRow),
        xpAwarded: 0,
        coinsAwarded: 0,
        coinMultiplier: 1,
        questsUpdated: 0,
        streak: null,
        unlockedGroupAchievements: [],
      };
    }

    // Coins double while a 2x source is active (Premium permanent or coin
    // potion); XP may be doubled by an active 2x boost. Multipliers never stack.
    xpAwarded = baseXP > 0
      ? await creditXP(profileId, "focus", sessionId, baseXP, { db: client })
      : 0;

    await client.query(
      `update focus_sessions set xp_earned = $3 where profile_id = $1 and id = $2`,
      [profileId, sessionId, xpAwarded],
    );

    coinMultiplier = coins > 0 ? await coinMultiplierFor(profileId, client) : 1;
    coinsAwarded = coins * coinMultiplier;
    if (coinsAwarded > 0) await addCoins(profileId, coinsAwarded, client);

    await client.query("COMMIT");
    transactionCommitted = true;
  } catch (error) {
    if (!transactionCommitted) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("[focus] failed to roll back session completion transaction:", rollbackError);
      }
    }
    throw error;
  } finally {
    client.release();
  }

  if (xpAwarded > 0) {
    try {
      await addLeagueXP(profileId, xpAwarded);
    } catch (error) {
      console.error("[focus] session and core rewards saved; league XP update failed:", error);
    }
  }

  // Post-migration status is ancillary to the session and core rewards.
  try {
    await pool.query(
      `update focus_sessions set status = 'completed'::focus_session_status where profile_id = $1 and id = $2`,
      [profileId, sessionId],
    );
  } catch (error) {
    const pgError = error as { code?: string };
    if (pgError.code !== "42703" && pgError.code !== "42704" && pgError.code !== "22P02") throw error;
  }

  // Update daily missions via the shared metric hook. This replaces the old
  // hardcoded quest-id increments (1/2/3), which broke because mission row ids
  // are no longer fixed. Every completed session advances the SESSIONS_COMPLETED
  // and TOTAL_MINUTES metrics; room sessions additionally advance the
  // ROOM_SESSION_COMPLETED metric regardless of the assigned row ids.
  // All progress is booked against the day the session actually ENDED (which
  // can differ from today when a room session is finalized late), so a session
  // is never counted on the wrong date.
  const endDate = dayInTz(updatedRow.ended_at ?? new Date());
  await bestEffort("mission SESSIONS_COMPLETED", () => recordMissionProgress(profileId, "SESSIONS_COMPLETED", { incrementBy: 1, questDate: endDate }));
  await bestEffort("mission TOTAL_MINUTES", () => recordMissionProgress(profileId, "TOTAL_MINUTES", { incrementBy: durationMinutes, questDate: endDate }));

  if (isRoomSession) {
    await bestEffort("mission ROOM_SESSION_COMPLETED", () => recordMissionProgress(profileId, "ROOM_SESSION_COMPLETED", { incrementBy: 1, questDate: endDate }));
  }

  if (durationMinutes >= 60) {
    await bestEffort("mission LONG_SESSION_60", () => recordMissionProgress(profileId, "LONG_SESSION_60", { incrementBy: 1, questDate: endDate }));
  }

  // "Focus before 9am" is evaluated against the session start in the product TZ.
  const startedLocalHour = Number(
    new Intl.DateTimeFormat("en-US", { timeZone: APP_TIMEZONE, hour: "numeric", hour12: false }).format(
      new Date(sessionRow.started_at),
    ),
  );
  if (startedLocalHour < 9) {
    await bestEffort("mission EARLY_SESSION_9AM", () => recordMissionProgress(profileId, "EARLY_SESSION_9AM", { incrementBy: 1, questDate: endDate }));
  }

  // Real-time streak: a session that reached at least `STREAK_COMPLETION_THRESHOLD`
  // of its target duration counts as the day's "success" for streak purposes and
  // advances the streak immediately (first qualifying session of the day).
  // Given-up sessions (fewer focused minutes than the target) and abandoned ones
  // do not affect the streak. The day is passed explicitly so a session
  // finalized late extends the streak on the day the focus really happened.
  const targetMinutes = sessionRow.target_duration_minutes ?? 0;
  const completedThreshold = targetMinutes * STREAK_COMPLETION_THRESHOLD;
  // Streak: qualquer sessão completada (>= 1 min focado) avança a sequência;
  // o recálculo é idempotente e roda uma única transação.
  let streakDelta: { previousStreak: number; currentStreak: number } | null = null;
  if (durationMinutes >= 1) {
    streakDelta = await bestEffortValue("streak update", () => onFocusSessionCompleted(profileId, endDate));
  }

  // Garden: finalize the energy(ies) that were planted when the session started.
  // Sessions that reached their target duration become "alive"; abandoned sessions
  // become "withered" — mirroring the streak qualification rule.
  const completed = durationMinutes >= completedThreshold;
  await bestEffort("garden finalize", () => finalizeGardenEntries(profileId, sessionId, completed ? "completed" : "gave_up", durationMinutes));

  // Record an immutable event for this session. This table has no FK to
  // focus_rooms or focus_sessions, so rows survive any room/session deletion.
  // Achievements (deep_focus, flow_state, focus_companion) read from here.
  let participantCount = 1;
  if (sessionRow.room_id) {
    const pc = await pool.query<{ count: string | number }>(
      `select count(*)::int as count
       from room_participants
       where room_id = $1
         and joined_at <= $2
         and session_status in ('focusing', 'completed', 'left')
         and coalesce(completed_at, gave_up_at, now()) > $3`,
      [sessionRow.room_id, updatedRow.ended_at ?? new Date(), sessionRow.started_at],
    );
    participantCount = Number(pc.rows[0]?.count ?? 1);
  }
  // Best-effort observability/audit: missing auxiliary tables (schema drift in a
  // connected DB) must not 500 a session whose core completion/XP/coins were saved.
  try {
    await pool.query(
      `insert into focus_session_events
         (profile_id, session_id, room_id, participant_count, duration_minutes, paused_count, is_completed, completed_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8)
       on conflict (profile_id, session_id) do nothing`,
      [
        profileId,
        sessionId,
        sessionRow.room_id ?? null,
        participantCount,
        durationMinutes,
        pausedCount,
        completed,
        updatedRow.ended_at ?? new Date(),
      ],
    );
  } catch (error) {
    const pg = error as { code?: string; message?: string; table?: string };
    console.error("[focus] falha ao registrar focus_session_events (sessão concluída preservada):", {
      sessionId, profileId, code: pg.code, table: pg.table, message: pg.message,
    });
  }

  // Co-focus credit is append-only and independent of the room's later
  // deletion. Count participants while the room record is still available.
  if (completed && participantCount >= 2) {
    try {
      await recordFocusCompanionProgress(profileId, sessionId);
    } catch (error) {
      const pg = error as { code?: string; message?: string; table?: string };
      console.error("[focus] falha ao registrar progresso focus_companion (sessão preservada):", {
        sessionId, profileId, code: pg.code, table: pg.table, message: pg.message,
      });
    }
  }

  const unlockedGroupAchievements: GroupAchievementUnlock[] = [];
  if (durationMinutes >= completedThreshold) {
    const endedAt = updatedRow.ended_at;
    if (endedAt) {
      const completedAt = typeof endedAt === "string"
        ? endedAt
        : endedAt.toISOString();
      await bestEffort("group contribution", () => recordGroupContribution(profileId, sessionId, durationMinutes, completedAt));
    }
  }

  const groups = await pool.query<{ group_id: number }>(
    `select group_id from group_members where profile_id = $1`,
    [profileId],
  );
  for (const { group_id } of groups.rows) {
    const checks = await Promise.allSettled([
      checkAndUnlockMilestones(group_id),
      checkGroupWeeklyQuestProgress(group_id),
      checkGroupAchievements(group_id),
      sessionRow.room_id
        ? checkGroupSynchrony(group_id)
        : Promise.resolve(null),
    ]);
    for (const result of checks) {
      if (result.status === "rejected") {
        console.error(`[focus] group progression check failed for group ${group_id}`, result.reason);
      } else if (Array.isArray(result.value)) {
        unlockedGroupAchievements.push(...result.value);
      } else if (result.value && typeof result.value === "object" && "title" in result.value) {
        unlockedGroupAchievements.push(result.value);
      }
    }
  }
  if (sessionRow.room_id) {
    await bestEffort("room presence cleanup", () => clearGroupRoomPresence(Number(sessionRow.room_id), profileId));
  }

  const questsUpdated = 1;
  updatedRow.xp_earned = xpAwarded;

  await bestEffort("focus completion notification", () => tryCreateNotification({
    userId: profileId,
    type: "focus_session",
    title: "Sessão de foco concluída",
    body: `${durationMinutes} min de foco${xpAwarded > 0 ? ` · +${xpAwarded} XP` : ""}${coinsAwarded > 0 ? ` · +${coinsAwarded} moedas` : ""}.`,
    data: { url: "/dashboard", sessionId },
    idempotencyKey: `focus-done:${sessionId}`,
  }));

  return {
    session: mapFocus(updatedRow),
    xpAwarded,
    coinsAwarded,
    coinMultiplier,
    questsUpdated,
    streak: streakDelta,
    unlockedGroupAchievements,
  };
}

/**
 * TEST-ONLY: move a session's started_at into the past so E2E suites don't
 * wait real minutes. Hard-gated: no-op unless FOCUS_E2E=1 AND non-production.
 */
export async function backdateFocusSessionStart(profileId: string, sessionId: number, seconds: number): Promise<void> {
  if (process.env.FOCUS_E2E !== "1" || process.env.NODE_ENV === "production") return;
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 86_400) return;
  parseProfileId(profileId);
  await pool.query(
    `update focus_sessions
        set started_at = started_at - make_interval(secs => $3)
      where profile_id = $1 and id = $2 and ended_at is null`,
    [profileId, sessionId, Math.floor(seconds)],
  );
}

export interface ActiveFocusSession extends FocusSession {
  /** Server-computed seconds left, pauses excluded. 0 when overdue. */
  remainingSec: number;
  paused: boolean;
}

/**
 * The user's single active (un-ended) focus session, if any. The server is
 * the source of truth: remainingSec is computed from started_at/paused_at/
 * total_paused_seconds, never from a client clock.
 */
export async function getActiveFocusSession(profileId: string): Promise<ActiveFocusSession | null> {
  parseProfileId(profileId);
  const result = await pool.query<FocusRow>(
    `select id, profile_id, room_id, duration_minutes, target_duration_minutes, started_at, ended_at, task_id, xp_earned,
            end_reason, focused_seconds, energy_type, paused_at, total_paused_seconds, now() as server_now
       from focus_sessions
      where profile_id = $1 and ended_at is null
      order by started_at desc
      limit 1`,
    [profileId],
  );
  const row = result.rows[0];
  if (!row) return null;
  const nowMs = row.server_now ? timestampMs(row.server_now) : Date.now();
  const focused = focusedSecondsAt(
    timestampMs(row.started_at),
    nowMs,
    Number(row.total_paused_seconds) || 0,
    row.paused_at ? timestampMs(row.paused_at) : null,
  );
  const targetSec = Math.max(1, Number(row.target_duration_minutes) || 25) * 60;
  return {
    ...mapFocus(row),
    remainingSec: Math.max(0, targetSec - focused),
    paused: row.paused_at != null,
  };
}

export async function getFocusHistory(profileId: string): Promise<FocusSession[]> {
  parseProfileId(profileId);
  const result = await pool.query<FocusRow>(
    `select id, profile_id, room_id, duration_minutes, target_duration_minutes, started_at, ended_at, task_id, xp_earned, end_reason, focused_seconds
       from focus_sessions
      where profile_id = $1
        and ended_at is not null
        and (end_reason is null or end_reason = 'completed')
        and duration_minutes > 0
      order by started_at desc limit 30`,
    [profileId],
  );
  return result.rows.map(mapFocus);
}

export async function getWeeklyFocusMinutesForProfiles(
  profileIds: string[],
  weekStart: string,
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (profileIds.length === 0) return map;
  const result = await pool.query<{ profile_id: string; minutes: string | number }>(
    `select profile_id, coalesce(sum(duration_minutes), 0) as minutes
     from focus_sessions
     where profile_id = any($1::text[])
       and ended_at is not null
       and (end_reason is null or end_reason = 'completed')
       and duration_minutes > 0
       and started_at >= ($2::date)::timestamp at time zone 'America/Sao_Paulo'
       and started_at < (($2::date + 7))::timestamp at time zone 'America/Sao_Paulo'
     group by profile_id`,
    [profileIds, weekStart],
  );
  for (const row of result.rows) map.set(row.profile_id, Number(row.minutes));
  for (const id of profileIds) if (!map.has(id)) map.set(id, 0);
  return map;
}

export async function getLifetimeFocusMinutes(profileId: string): Promise<number> {
  parseProfileId(profileId);
  const result = await pool.query<{ minutes: string | number }>(
    `select coalesce(sum(duration_minutes), 0) as minutes
       from focus_sessions
      where profile_id = $1
        and ended_at is not null
        and (end_reason is null or end_reason = 'completed')
        and duration_minutes > 0`,
    [profileId],
  );
  return Number(result.rows[0]?.minutes ?? 0);
}

export async function getLongestFocusSession(profileId: string): Promise<number> {
  parseProfileId(profileId);
  const result = await pool.query<{ minutes: string | number | null }>(
    `select max(duration_minutes) as minutes
       from focus_sessions
      where profile_id = $1
        and ended_at is not null
        and (end_reason is null or end_reason = 'completed')
        and duration_minutes > 0`,
    [profileId],
  );
  return Number(result.rows[0]?.minutes ?? 0);
}

export async function getTodayFocusStats(profileId: string): Promise<{ minutesFocused: number; coinsEarned: number }> {
  parseProfileId(profileId);
  const today = todayIso();
  const result = await pool.query<{ minutes: string | number; coins: string | number }>(
    `select coalesce(sum(case when (end_reason is null or end_reason = 'completed') and duration_minutes > 0
                            then duration_minutes else 0 end), 0) as minutes,
            coalesce(sum(case when coalesce(end_reason, 'completed') = 'completed' and duration_minutes > 0
              then least($4, greatest(round(duration_minutes * $5 / 60),
                            case when duration_minutes >= $6 then $3 else 0 end))
              else 0 end), 0) as coins
     from focus_sessions
     where profile_id = $1 and ended_at is not null and started_at::date = $2::date`,
    [profileId, today, FOCUS_COINS_MIN, FOCUS_COINS_CAP, FOCUS_COINS_PER_HOUR, FOCUS_DURATION_MIN_MINUTES],
  );
  return { minutesFocused: Number(result.rows[0]?.minutes ?? 0), coinsEarned: Number(result.rows[0]?.coins ?? 0) };
}
