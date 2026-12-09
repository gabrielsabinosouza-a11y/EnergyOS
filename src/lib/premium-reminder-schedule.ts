/**
 * Premium Smart Reminders — pure scheduling rules.
 *
 * Everything here is isomorphic and side-effect-free so the cap, quiet-hours,
 * minimum-gap and skip logic can be unit-tested without a database. The DB
 * layer (src/lib/db/premium-reminders.ts) assembles the inputs; the scheduler
 * route (src/app/api/scheduler/reminders) executes the resulting send list.
 */

export const MIN_DAILY_CAP = 4;
export const MAX_DAILY_CAP = 12;
export const DEFAULT_DAILY_CAP = 8;
export const MIN_GAP_MINUTES = 45;
export const DEFAULT_QUIET_START = "22:30";
export const DEFAULT_QUIET_END = "05:00";
/** How many consecutive ignored deliveries trigger a slot-time suggestion. */
export const IGNORE_SUGGESTION_THRESHOLD = 5;
/** Minutes a wind-down slot fires before the bedtime slot. */
export const WIND_DOWN_OFFSET_MINUTES = 60;

export type PremiumReminderType = "focus" | "checkin" | "sleep";

export function clampDailyCap(value: unknown): number {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return DEFAULT_DAILY_CAP;
  return Math.min(MAX_DAILY_CAP, Math.max(MIN_DAILY_CAP, n));
}

/** "HH:MM" → minutes since midnight. Returns null for malformed input. */
export function minutesOfDay(hhmm: string | null | undefined): number | null {
  if (!hhmm) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  return h * 60 + m;
}

/** Minutes since midnight → "HH:MM". */
export function hhmm(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** Offset "HH:MM" by a minute delta (wraps across midnight). */
export function shiftTime(hhmmTime: string, deltaMinutes: number): string {
  const base = minutesOfDay(hhmmTime) ?? 0;
  return hhmm(base + deltaMinutes);
}

/**
 * Quiet hours may wrap midnight (22:30 → 05:00). `minute` is minutes since
 * midnight. Quiet when start <= t OR t < end, i.e. the interval [start, 24h) ∪
 * [0, end).
 */
export function isInQuietHours(minute: number, quietStart: string, quietEnd: string): boolean {
  const start = minutesOfDay(quietStart);
  const end = minutesOfDay(quietEnd);
  if (start === null || end === null) return false;
  if (start === end) return false; // degenerate interval = no quiet hours
  if (start < end) return minute >= start && minute < end;
  return minute >= start || minute < end;
}

export interface SlotCandidate {
  reminderType: PremiumReminderType;
  slotIndex: 1 | 2;
  /** "HH:MM" in the user's timezone. */
  time: string;
}

/**
 * Default slot times derived from the user's base settings. Slot 1 follows the
 * existing single-reminder time; slot 2 is the Premium addition:
 *  - Focus:    morning = focus time,        afternoon = focus + 6h
 *  - Check-in: morning   = focus time,      evening   = 20:00 (day review)
 *  - Sleep:    wind-down = bedtime − 60min, final    = bedtime
 */
export function defaultSlots(input: { focusTime?: string | null; sleepTime?: string | null; checkinTime?: string | null }): SlotCandidate[] {
  const focus = minutesOfDay(input.focusTime ?? undefined) ?? 8 * 60;
  const sleep = minutesOfDay(input.sleepTime ?? undefined) ?? 23 * 60;
  const checkin = minutesOfDay(input.checkinTime ?? undefined) ?? focus;
  return [
    { reminderType: "focus", slotIndex: 1, time: hhmm(focus) },
    { reminderType: "focus", slotIndex: 2, time: hhmm(focus + 6 * 60) },
    { reminderType: "checkin", slotIndex: 1, time: hhmm(checkin) },
    { reminderType: "checkin", slotIndex: 2, time: "20:00" },
    { reminderType: "sleep", slotIndex: 1, time: hhmm(sleep - WIND_DOWN_OFFSET_MINUTES) },
    { reminderType: "sleep", slotIndex: 2, time: hhmm(sleep) },
  ];
}

/**
 * Slots due at `currentMinute`. Free-tier reminder types (single slot, slot
 * index 1) are passed through untouched — callers only invoke this for
 * Premium users whose master toggle is on.
 */
export function dueSlots(slots: SlotCandidate[], currentMinute: number): SlotCandidate[] {
  return slots.filter((s) => (minutesOfDay(s.time) ?? -1) === currentMinute);
}

export type BlockedReason = "quiet_hours" | "daily_cap" | "min_gap";

export interface GuardrailInput {
  candidates: SlotCandidate[];
  /** Minutes-since-midnight of notifications already sent today. */
  sentTodayMinutes: number[];
  quietStart: string;
  quietEnd: string;
  dailyCap: number;
  currentMinute: number;
}

export interface GuardrailResult {
  allowed: SlotCandidate[];
  blocked: Array<{ slot: SlotCandidate; reason: BlockedReason }>;
}

/**
 * Apply the three sending guardrails in order: quiet hours, daily cap,
 * minimum gap. Sleep slots (the user's own Bedtime reminder and its wind-down)
 * are exempt from quiet hours by design.
 */
export function applyGuardrails(input: GuardrailInput): GuardrailResult {
  const allowed: SlotCandidate[] = [];
  const blocked: Array<{ slot: SlotCandidate; reason: BlockedReason }> = [];
  const sentMinutes = [...input.sentTodayMinutes];
  let capLeft = clampDailyCap(input.dailyCap) - sentMinutes.length;

  for (const slot of input.candidates) {
    const minute = minutesOfDay(slot.time);
    if (minute === null) continue;

    if (slot.reminderType !== "sleep" && isInQuietHours(minute, input.quietStart, input.quietEnd)) {
      blocked.push({ slot, reason: "quiet_hours" });
      continue;
    }
    if (capLeft <= 0) {
      blocked.push({ slot, reason: "daily_cap" });
      continue;
    }
    const tooClose = sentMinutes.some((sent) => Math.abs(sent - minute) < MIN_GAP_MINUTES);
    if (tooClose) {
      blocked.push({ slot, reason: "min_gap" });
      continue;
    }
    sentMinutes.push(minute);
    capLeft -= 1;
    allowed.push(slot);
  }
  return { allowed, blocked };
}

/**
 * A slot whose last N deliveries were all ignored gets an automatic new-time
 * suggestion: the slot time shifted later, clamped out of quiet hours. Sleep
 * slots never move (the user's bedtime is theirs to choose).
 */
export function suggestNewTime(
  slot: SlotCandidate,
  currentSuggestion: string | null,
  quietStart: string,
  quietEnd: string,
): string | null {
  if (slot.reminderType === "sleep") return null;
  const original = minutesOfDay(slot.time);
  if (original === null) return null;

  for (let step = 1; step <= 8; step += 1) {
    const candidate = hhmm(original + step * 60);
    const candidateMinute = minutesOfDay(candidate) ?? original;
    if (!isInQuietHours(candidateMinute, quietStart, quietEnd)) {
      return candidate === currentSuggestion ? null : candidate;
    }
  }
  return null;
}

/** A click/action within this many minutes of the send counts as fast action. */
export const FAST_ACTION_MINUTES = 10;

/** "Often acts fast" heuristic: at least 3 fast actions recorded on the slot. */
export const FAST_ACTOR_THRESHOLD = 3;

export function isFastActor(actedWithin10mCount: number): boolean {
  return actedWithin10mCount >= FAST_ACTOR_THRESHOLD;
}

/** Deterministic rotation seed → stable pick per (user, day, slot). */
export function rotationIndex(seed: string, length: number): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash) % length;
}
