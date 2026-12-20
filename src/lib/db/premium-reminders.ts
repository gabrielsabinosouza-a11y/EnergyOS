import pool from "../db";
import type { PoolClient } from "pg";
import { ValidationError, parseProfileId } from "./validation";
import { isPremiumUser } from "./subscriptions";
import { tryCreateNotification } from "./notifications";
import {
  DEFAULT_DAILY_CAP,
  DEFAULT_QUIET_END,
  DEFAULT_QUIET_START,
  IGNORE_SUGGESTION_THRESHOLD,
  clampDailyCap,
  isFastActor,
  suggestNewTime,
  minutesOfDay,
  hhmm,
} from "../premium-reminder-schedule";
import { generatePremiumReminder, slotKindFor, rotationSeed, type ReminderUserContext } from "../premium-reminder-messages";
import { levelFromXP } from "../xp-levels";
import { getVacationStatus } from "./vacation";

export type SlotType = "focus" | "checkin" | "sleep";
const SLOT_TYPES: SlotType[] = ["focus", "checkin", "sleep"];

export interface PremiumReminderSlot {
  reminderType: SlotType;
  slotIndex: 1 | 2;
  enabled: boolean;
  /** "HH:MM" */
  time: string;
  suggestedTime: string | null;
}

export interface PremiumReminderSettings {
  enabled: boolean;
  quietStart: string;
  quietEnd: string;
  dailyCap: number;
  vacationMode: boolean;
  slots: PremiumReminderSlot[];
  /** True when at least one active web-push subscription exists. */
  pushActive: boolean;
  isPremium: boolean;
}

interface SlotRow {
  reminder_type: SlotType;
  slot_index: number;
  enabled: boolean;
  slot_time: string | null;
  suggested_time: string | null;
}

interface PremiumReminderSettingsRow {
  premium_reminders_enabled: boolean | null;
  reminder_quiet_start: string | null;
  reminder_quiet_end: string | null;
  reminder_daily_cap: number | null;
}

function safeHHMM(value: string | null | undefined, fallback: string): string {
  if (!value) return fallback;
  const trimmed = value.trim().slice(0, 5);
  return minutesOfDay(trimmed) === null ? fallback : trimmed;
}

function safeDailyCap(value: unknown): number {
  if (value === null || value === undefined || value === "") return DEFAULT_DAILY_CAP;
  return clampDailyCap(value);
}

function mapSlot(row: SlotRow): PremiumReminderSlot {
  const slotTime = safeHHMM(row.slot_time, "08:00");
  return {
    reminderType: SLOT_TYPES.includes(row.reminder_type) ? row.reminder_type : "focus",
    slotIndex: row.slot_index === 2 ? 2 : 1,
    enabled: row.enabled !== false,
    time: slotTime,
    suggestedTime: row.suggested_time ? safeHHMM(row.suggested_time, slotTime) : null,
  };
}

function validateTime(value: string, label: string): string {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    throw new ValidationError(`${label} inválido (use HH:MM).`);
  }
  return value;
}

/** Seeds the six default slots from the user's base times. Idempotent. */
export async function ensureDefaultSlots(
  profileId: string,
  base: { focusTime?: string | null; sleepTime?: string | null },
  client: typeof pool | PoolClient = pool,
): Promise<void> {
  const focus = base.focusTime ?? "08:00";
  const sleep = base.sleepTime ?? "23:00";
  const focusPlus6 = hhmm((minutesOfDay(focus) ?? 480) + 6 * 60);
  const windDown = hhmm((minutesOfDay(sleep) ?? 1380) - 60);
  const defaults: Array<[SlotType, 1 | 2, string]> = [
    ["focus", 1, focus.slice(0, 5)],
    ["focus", 2, focusPlus6],
    ["checkin", 1, focus.slice(0, 5)],
    ["checkin", 2, "20:00"],
    ["sleep", 1, windDown],
    ["sleep", 2, sleep.slice(0, 5)],
  ];
  for (const [type, index, time] of defaults) {
    await client.query(
      `insert into premium_reminder_slots (profile_id, reminder_type, slot_index, enabled, slot_time)
       values ($1, $2, $3, true, $4)
       on conflict (profile_id, reminder_type, slot_index) do nothing`,
      [profileId, type, index, time],
    );
  }
}

export async function getPremiumReminderSettings(profileId: string): Promise<PremiumReminderSettings> {
  parseProfileId(profileId);
  const settings = await pool.query<PremiumReminderSettingsRow>(
    `select coalesce(premium_reminders_enabled, false) as premium_reminders_enabled,
            coalesce(to_char(reminder_quiet_start, 'HH24:MI'), '22:30') as reminder_quiet_start,
            coalesce(to_char(reminder_quiet_end, 'HH24:MI'), '05:00') as reminder_quiet_end,
            coalesce(reminder_daily_cap, 8) as reminder_daily_cap
     from user_settings where profile_id = $1`,
    [profileId],
  );
  // Missing settings rows (or rows with NULL values from older migrations)
  // must never break the reminders API: degrade to safe defaults instead.
  const row = settings.rows[0] ?? null;

  const [slotRows, pushRows, vacationMode, isPremium] = await Promise.all([
    pool
      .query<SlotRow>(
        `select reminder_type, slot_index, enabled, to_char(slot_time, 'HH24:MI') as slot_time,
                to_char(suggested_time, 'HH24:MI') as suggested_time
         from premium_reminder_slots
         where profile_id = $1
         order by reminder_type, slot_index`,
        [profileId],
      )
      .then((result) => result.rows)
      .catch(() => [] as SlotRow[]),
    pool
      .query<{ count: string }>(
        `select count(*)::text as count from push_subscriptions where profile_id = $1 and disabled_at is null`,
        [profileId],
      )
      .then((result) => result.rows)
      .catch(() => [] as Array<{ count: string }>),
    row
      ? getVacationStatus(profileId)
          .then((vacation) => vacation.state === "active")
          .catch(() => false)
      : Promise.resolve(false),
    isPremiumUser(profileId).catch(() => false),
  ]);

  return {
    enabled: row?.premium_reminders_enabled === true,
    quietStart: safeHHMM(row?.reminder_quiet_start, DEFAULT_QUIET_START),
    quietEnd: safeHHMM(row?.reminder_quiet_end, DEFAULT_QUIET_END),
    dailyCap: safeDailyCap(row?.reminder_daily_cap),
    vacationMode,
    slots: slotRows.map(mapSlot),
    pushActive: Number(pushRows[0]?.count ?? 0) > 0,
    isPremium,
  };
}

export interface SavePremiumRemindersInput {
  enabled?: boolean;
  quietStart?: string;
  quietEnd?: string;
  dailyCap?: number;
  /** Slot upserts keyed as `${type}:${slotIndex}`. */
  slots?: Array<{ reminderType: SlotType; slotIndex: 1 | 2; enabled?: boolean; time?: string }>;
}

export async function savePremiumReminderSettings(profileId: string, input: SavePremiumRemindersInput): Promise<PremiumReminderSettings> {
  parseProfileId(profileId);
  if (input.enabled === true) {
    const premium = await isPremiumUser(profileId);
    if (!premium) throw new ValidationError("Premium Smart Reminders é exclusivo para assinantes Premium.");
  }
  if (input.quietStart !== undefined) validateTime(input.quietStart, "Início do silêncio");
  if (input.quietEnd !== undefined) validateTime(input.quietEnd, "Fim do silêncio");
  if (input.dailyCap !== undefined && (typeof input.dailyCap !== "number" || input.dailyCap < 4 || input.dailyCap > 12)) {
    throw new ValidationError("Limite diário deve estar entre 4 e 12.");
  }
  for (const slot of input.slots ?? []) {
    if (!SLOT_TYPES.includes(slot.reminderType)) throw new ValidationError("Tipo de lembrete inválido.");
    if (slot.time !== undefined) validateTime(slot.time, "Horário do lembrete");
  }

  const client = await pool.connect();
  try {
    await client.query("begin");
    if (input.enabled === true) {
      // Seeding runs before the master toggle flips so the first day already
      // has all six slots configured from the user's base times.
      const base = await client.query<{ focus_time: string | null; sleep_time: string | null }>(
        `select focus_time, sleep_time from user_settings where profile_id = $1`,
        [profileId],
      );
      await ensureDefaultSlots(
        profileId,
        { focusTime: base.rows[0]?.focus_time?.slice(0, 5), sleepTime: base.rows[0]?.sleep_time?.slice(0, 5) },
        client,
      );
    }

    await client.query(
      `insert into user_settings (profile_id, premium_reminders_enabled)
       values ($1, false)
       on conflict (profile_id) do nothing`,
      [profileId],
    );
    const updates: string[] = [];
    const values: unknown[] = [profileId];
    const add = (column: string, value: unknown) => {
      values.push(value);
      updates.push(`${column} = $${values.length}`);
    };
    if (input.enabled !== undefined) add("premium_reminders_enabled", input.enabled);
    if (input.quietStart !== undefined) add("reminder_quiet_start", input.quietStart);
    if (input.quietEnd !== undefined) add("reminder_quiet_end", input.quietEnd);
    if (input.dailyCap !== undefined) add("reminder_daily_cap", clampDailyCap(input.dailyCap));
    if (updates.length > 0) {
      await client.query(`update user_settings set ${updates.join(", ")} where profile_id = $1`, values);
    }

    for (const slot of input.slots ?? []) {
      await client.query(
        `insert into premium_reminder_slots (profile_id, reminder_type, slot_index, enabled, slot_time)
         values ($1, $2, $3, $4, $5)
         on conflict (profile_id, reminder_type, slot_index) do update
           set enabled = coalesce($4, premium_reminder_slots.enabled),
               slot_time = coalesce($5::time, premium_reminder_slots.slot_time),
               updated_at = now()`,
        [profileId, slot.reminderType, slot.slotIndex, slot.enabled ?? true, slot.time ?? null],
      );
    }
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
  return getPremiumReminderSettings(profileId);
}

/** One-tap "Reduce notifications": disable slot 2 everywhere and drop the cap. */
export async function reduceNotifications(profileId: string): Promise<PremiumReminderSettings> {
  parseProfileId(profileId);
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(
      `update premium_reminder_slots set enabled = false, updated_at = now()
       where profile_id = $1 and slot_index = 2`,
      [profileId],
    );
    await client.query(
      `update user_settings set reminder_daily_cap = 4 where profile_id = $1`,
      [profileId],
    );
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
  return getPremiumReminderSettings(profileId);
}

// ── Scheduler-side queries ──────────────────────────────────────────────────

export interface DueCandidate {
  profileId: string;
  timezone: string;
  language: string;
  quietStart: string;
  quietEnd: string;
  dailyCap: number;
  reminderType: SlotType;
  slotIndex: 1 | 2;
  /** "HH:MM" */
  slotTime: string;
  suggestedTime: string | null;
}

/**
 * All active premium slots with their settings. The cron runs every minute;
 * local wall-clock filtering happens in JS so an invalid stored timezone can
 * never crash the whole query.
 */
export async function listActivePremiumSlots(): Promise<DueCandidate[]> {
  const result = await pool.query<{
    profile_id: string;
    timezone: string;
    language: string | null;
    reminder_quiet_start: string;
    reminder_quiet_end: string;
    reminder_daily_cap: number;
    reminder_type: SlotType;
    slot_index: number;
    slot_time: string;
    suggested_time: string | null;
  }>(
    `select s.profile_id,
            coalesce(s.timezone, 'America/Sao_Paulo') as timezone,
            s.language,
            to_char(s.reminder_quiet_start, 'HH24:MI') as reminder_quiet_start,
            to_char(s.reminder_quiet_end, 'HH24:MI') as reminder_quiet_end,
            s.reminder_daily_cap,
            sl.reminder_type,
            sl.slot_index,
            to_char(sl.slot_time, 'HH24:MI') as slot_time,
            to_char(sl.suggested_time, 'HH24:MI') as suggested_time
     from user_settings s
     join premium_reminder_slots sl on sl.profile_id = s.profile_id and sl.enabled
     where s.notifications_enabled = true
       and s.premium_reminders_enabled = true
       and not exists (
         select 1 from vacation_periods vacation
          where vacation.user_id = s.profile_id
            and vacation.status = 'active'
            and vacation.planned_end_at > now()
       )
       and exists (
         select 1 from subscriptions sub
         where sub.profile_id = s.profile_id
           and sub.status in ('active', 'late')
           and sub.access_until > now()
       )`,
  );
  return result.rows.map((row) => ({
    profileId: row.profile_id,
    timezone: row.timezone,
    language: row.language ?? "pt-BR",
    quietStart: row.reminder_quiet_start,
    quietEnd: row.reminder_quiet_end,
    dailyCap: clampDailyCap(row.reminder_daily_cap),
    reminderType: row.reminder_type,
    slotIndex: row.slot_index === 2 ? 2 : 1,
    slotTime: row.slot_time.slice(0, 5),
    suggestedTime: row.suggested_time ? row.suggested_time.slice(0, 5) : null,
  }));
}

/** Local wall-clock "HH:MM" for an IANA timezone. Returns null if invalid. */
export function localHHMM(timezone: string, now = new Date()): string | null {
  try {
    const formatted = new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(now);
    const match = /^(\d{2}):(\d{2})$/.exec(formatted);
    return match ? `${match[1]}:${match[2]}` : null;
  } catch {
    return null;
  }
}

/** Local YYYY-MM-DD for an IANA timezone. Returns null if invalid. */
export function localDateKey(timezone: string, now = new Date()): string | null {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return null;
  }
}

export interface SentToday {
  minutes: number[];
}

export async function sentTodayMinutes(profileId: string, dateKey: string): Promise<number[]> {
  const result = await pool.query<{ slot_time: string }>(
    `select to_char(slot_time, 'HH24:MI') as slot_time
     from premium_reminder_events
     where profile_id = $1 and event_date = $2`,
    [profileId, dateKey],
  );
  return result.rows.map((row) => minutesOfDay(row.slot_time) ?? 0);
}

/** Skip-if-done rules: check-in logged or a focus session already ran today. */
export async function isActionDone(profileId: string, type: SlotType, timezone: string, dateKey: string): Promise<boolean> {
  if (type === "sleep") return false;
  if (type === "checkin") {
    const done = await pool.query(`select 1 from daily_checkins where profile_id = $1 and checkin_date = $2`, [profileId, dateKey]);
    return done.rowCount !== null && done.rowCount > 0;
  }
  const focused = await pool.query(
    `select 1 from focus_sessions
     where profile_id = $1
       and ended_at is not null
       and duration_minutes >= 1
       and (ended_at at time zone $2)::date = $3::date
     limit 1`,
    [profileId, timezone, dateKey],
  );
  return focused.rowCount !== null && focused.rowCount > 0;
}

/** Assembles the personalization context for the message generator. */
export async function buildReminderContext(profileId: string, timezone: string, language: string, dateKey: string): Promise<ReminderUserContext> {
  const result = await pool.query<{
    current_streak: number | null;
    streak_shield_count: number | null;
    total_xp: string | number | null;
    league_rank: number | null;
    focus_minutes: string | number | null;
    last_sleep_hours: string | number | null;
    checkin_done: boolean;
  }>(
    `select p.current_streak,
            p.streak_shield_count,
            xu.total_xp,
            (select rank from league_group_members m
              where m.profile_id = p.id order by m.week_start_date desc limit 1) as league_rank,
            (select coalesce(sum(f.duration_minutes), 0) from focus_sessions f
              where f.profile_id = p.id and f.ended_at is not null
                and (f.ended_at at time zone $2)::date = $3::date) as focus_minutes,
            (select d.sleep_hours from daily_checkins d
              where d.profile_id = p.id and d.sleep_hours is not null
              order by d.checkin_date desc limit 1) as last_sleep_hours,
            exists (select 1 from daily_checkins d
              where d.profile_id = p.id and d.checkin_date = $3::date) as checkin_done
     from profiles p
     left join user_xp xu on xu.profile_id = p.id
     where p.id = $1`,
    [profileId, timezone, dateKey],
  );
  const row = result.rows[0];
  const totalXP = Number(row?.total_xp ?? 0);
  const level = levelFromXP(totalXP);
  const focusMinutes = Number(row?.focus_minutes ?? 0);
  const lastSleep = row?.last_sleep_hours === null || row?.last_sleep_hours === undefined ? null : Number(row.last_sleep_hours);
  return {
    language: language === "en" ? "en" : "pt-BR",
    streak: row?.current_streak ?? 0,
    level: level.level,
    xpToNextLevel: level.nextThreshold === null ? null : Math.max(0, level.nextThreshold - totalXP),
    leaguePosition: row?.league_rank ?? null,
    shieldsLeft: row?.streak_shield_count ?? 0,
    focusMinutesToday: Number.isFinite(focusMinutes) ? focusMinutes : 0,
    lastSleepHours: lastSleep,
    checkinDoneToday: row?.checkin_done ?? false,
  };
}

export interface DeliveryRecord {
  deliveryKey: string;
  title: string;
  body: string;
  url: string;
  type: SlotType;
  slotIndex: 1 | 2;
}

/**
 * Idempotently records a delivery. Returns null when this exact slot was
 * already delivered (cron replay) — callers must not send again.
 */
export async function recordDelivery(input: {
  profileId: string;
  dateKey: string;
  type: SlotType;
  slotIndex: 1 | 2;
  slotTime: string;
  channel: "push" | "local" | "in_app";
  title: string;
  body: string;
  url: string;
  now: Date;
}): Promise<DeliveryRecord | null> {
  const deliveryKey = `${input.profileId}:${input.type}:${input.slotIndex}:${input.dateKey}`;
  const result = await pool.query<{ id: number }>(
    `insert into premium_reminder_events
       (profile_id, reminder_type, slot_index, event_date, slot_time, delivery_key, channel, title, body, url, scheduled_for, sent_at)
     values ($1, $2, $3, $4::date, $5::time, $6, $7, $8, $9, $10, $11, $11)
     on conflict (delivery_key) do nothing
     returning id`,
    [
      input.profileId,
      input.type,
      input.slotIndex,
      input.dateKey,
      input.slotTime,
      deliveryKey,
      input.channel,
      input.title,
      input.body,
      input.url,
      input.now,
    ],
  );
  if (result.rowCount === null || result.rowCount === 0) return null;
  return { deliveryKey, title: input.title, body: input.body, url: input.url, type: input.type, slotIndex: input.slotIndex };
}

/**
 * Adaptation pass before a delivery: if the previous delivery of this slot was
 * never clicked, bump its ignore streak and (at the threshold) suggest a new
 * time shifted out of quiet hours. Fast actors keep their slot untouched.
 */
export async function updateIgnoredStreak(profileId: string, type: SlotType, slotIndex: 1 | 2): Promise<void> {
  const result = await pool.query<{ ignored_streak: number; acted_count: number; slot_time: string; suggested_time: string | null }>(
    `update premium_reminder_slots sl
     set ignored_streak = case when prev.clicked_at is null then sl.ignored_streak + 1 else 0 end,
         updated_at = now()
     from lateral (
       select e.clicked_at
       from premium_reminder_events e
       where e.profile_id = $1 and e.reminder_type = $2 and e.slot_index = $3
       order by e.sent_at desc
       limit 1
     ) prev
     where sl.profile_id = $1 and sl.reminder_type = $2 and sl.slot_index = $3
     returning sl.ignored_streak, sl.acted_within_10m_count as acted_count,
               to_char(sl.slot_time, 'HH24:MI') as slot_time,
               to_char(sl.suggested_time, 'HH24:MI') as suggested_time`,
    [profileId, type, slotIndex],
  );
  const row = result.rows[0];
  if (!row) return;
  if (row.ignored_streak < IGNORE_SUGGESTION_THRESHOLD) return;
  if (isFastActor(row.acted_count)) return;
  const slotTime = row.slot_time.slice(0, 5);
  // Quiet-hours bounds are needed for the clamped suggestion; read them here.
  const settings = await pool.query<{ quiet_start: string; quiet_end: string }>(
    `select to_char(reminder_quiet_start, 'HH24:MI') as quiet_start,
            to_char(reminder_quiet_end, 'HH24:MI') as quiet_end
     from user_settings where profile_id = $1`,
    [profileId],
  );
  const candidate = suggestNewTime(
    { reminderType: type, slotIndex, time: slotTime },
    row.suggested_time,
    settings.rows[0]?.quiet_start ?? DEFAULT_QUIET_START,
    settings.rows[0]?.quiet_end ?? DEFAULT_QUIET_END,
  );
  if (!candidate) return;
  await pool.query(
    `update premium_reminder_slots
     set suggested_time = $4::time, suggested_at = now(), updated_at = now()
     where profile_id = $1 and reminder_type = $2 and slot_index = $3`,
    [profileId, type, slotIndex, candidate],
  );
}

export type EngagementEvent = "opened" | "clicked" | "dismissed";

/** Stamps the engagement event and feeds the fast-actor adaptation counter. */
export async function recordEngagement(profileId: string, deliveryKey: string, event: EngagementEvent, now = new Date()): Promise<boolean> {
  const column = event === "opened" ? "opened_at" : event === "clicked" ? "clicked_at" : "dismissed_at";
  const result = await pool.query(
    `update premium_reminder_events set ${column} = coalesce(${column}, $3)
     where profile_id = $1 and delivery_key = $2
     returning reminder_type, slot_index, sent_at`,
    [profileId, deliveryKey, now],
  );
  const row = result.rows[0] as { reminder_type: SlotType; slot_index: number; sent_at: Date } | undefined;
  if (!row || event !== "clicked") return row !== undefined;

  // Any click clears the ignore streak; a click within the fast window also
  // counts toward "acts fast often" — those slots are worth keeping.
  const fast = now.getTime() - new Date(row.sent_at).getTime() <= 10 * 60 * 1000;
  await pool.query(
    `update premium_reminder_slots
     set ignored_streak = 0,
         acted_within_10m_count = acted_within_10m_count + $4,
         updated_at = now()
     where profile_id = $1 and reminder_type = $2 and slot_index = $3`,
    [profileId, row.reminder_type, row.slot_index === 2 ? 2 : 1, fast ? 1 : 0],
  );
  return true;
}

/** Accepts a suggested slot time from the UI. */
export async function acceptSuggestedTime(profileId: string, type: SlotType, slotIndex: 1 | 2, time?: string): Promise<PremiumReminderSlot | null> {
  parseProfileId(profileId);
  const current = await pool.query<{ slot_time: string; suggested_time: string | null }>(
    `select to_char(slot_time, 'HH24:MI') as slot_time, to_char(suggested_time, 'HH24:MI') as suggested_time
     from premium_reminder_slots
     where profile_id = $1 and reminder_type = $2 and slot_index = $3`,
    [profileId, type, slotIndex],
  );
  const row = current.rows[0];
  if (!row) return null;
  const target = time ?? row.suggested_time;
  if (!target) return null;
  validateTime(target, "Horário do lembrete");
  await pool.query(
    `update premium_reminder_slots
     set slot_time = $4::time, suggested_time = null, suggested_at = null,
         ignored_streak = 0, updated_at = now()
     where profile_id = $1 and reminder_type = $2 and slot_index = $3`,
    [profileId, type, slotIndex, target],
  );
  return { reminderType: type, slotIndex, enabled: true, time: target, suggestedTime: null };
}

/** Full premium message for a due slot (used by the scheduler and the test button). */
export async function buildSlotMessage(input: {
  profileId: string;
  timezone: string;
  language: string;
  type: SlotType;
  slotIndex: 1 | 2;
  dateKey: string;
}): Promise<DeliveryRecord> {
  const ctx = await buildReminderContext(input.profileId, input.timezone, input.language, input.dateKey);
  const kind = slotKindFor(input.type, input.slotIndex);
  const seed = rotationSeed(input.profileId, input.dateKey, kind);
  const message = generatePremiumReminder(input.type, input.slotIndex, ctx, seed);
  return { deliveryKey: "", title: message.title, body: message.body, url: message.url, type: input.type, slotIndex: input.slotIndex };
}

/** Mirrors a sent reminder into the in-app notification center. */
export async function mirrorToNotificationCenter(profileId: string, record: DeliveryRecord): Promise<void> {
  try {
    await tryCreateNotification({
      userId: profileId,
      type: "premium",
      title: record.title,
      body: record.body,
      data: { url: record.url, deliveryKey: record.deliveryKey },
      idempotencyKey: `premium-reminder:${record.deliveryKey}`,
    });
  } catch {
    // The bell mirror is best-effort; push/local delivery already happened.
  }
}
