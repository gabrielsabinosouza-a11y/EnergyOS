/**
 * Pure shared types for Google Calendar events (safe to import on client and
 * server — must not import `pg`, `next/server`, or other server-only modules).
 */

export type GoogleCalendarEventScope = "this" | "all";

/** Payload accepted by POST /api/calendar/events and PATCH /api/calendar/events/[id]. */
export interface GoogleCalendarEventInput {
  title: string;
  description?: string | null;
  /** Local planning date in YYYY-MM-DD (America/Sao_Paulo calendar). */
  date: string;
  allDay: boolean;
  /** "HH:MM" in America/Sao_Paulo; required when allDay is false. */
  startTime?: string | null;
  /** "HH:MM" in America/Sao_Paulo; required when allDay is false. */
  endTime?: string | null;
  /** Required for recurring events on edit/delete; ignored otherwise. */
  scope?: GoogleCalendarEventScope;
}

export interface GoogleCalendarEvent {
  id: string;
  title: string;
  description: string | null;
  startAt: string | null;
  endAt: string | null;
  isAllDay: boolean;
  htmlLink: string | null;
  etag: string | null;
  recurringEventId: string | null;
  isRecurring: boolean;
}

export interface CalendarSyncState {
  configured: boolean;
  connected: boolean;
  email: string | null;
  enabled: boolean;
  premium: boolean;
  needsReconnect: boolean;
  needsWriteScope: boolean;
  canWrite: boolean;
  lastSyncAt: string | null;
  lastSyncError: string | null;
}
