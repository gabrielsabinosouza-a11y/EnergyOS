"use client";

import { useState } from "react";
import { CalendarSync } from "lucide-react";
import type {
  CalendarSyncState,
  GoogleCalendarEvent,
  GoogleCalendarEventInput,
  GoogleCalendarEventScope,
} from "@/lib/google-calendar-types";

export type {
  CalendarSyncState,
  GoogleCalendarEvent,
  GoogleCalendarEventInput,
  GoogleCalendarEventScope,
};

const PLAN_TIMEZONE = "America/Sao_Paulo";

/**
 * Google Calendar icon from /public/google/google_calendar.png, falling back
 * to the existing lucide CalendarSync icon when the image is unavailable.
 */
export function GoogleIcon({ size = 12, className = "" }: { size?: number; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <CalendarSync size={size} className={className} aria-hidden />;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/google/google_calendar.png"
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      onError={() => setFailed(true)}
      className={`shrink-0 object-contain ${className}`}
    />
  );
}

/** "YYYY-MM-DD" no fuso America/Sao_Paulo para um ISO instant. */
export function isoToPlanDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString("en-CA", { timeZone: PLAN_TIMEZONE });
}

/**
 * Planning date for a Google event. All-day events store an exclusive UTC
 * date string (`YYYY-MM-DDT00:00:00Z`), so we read the UTC date directly to
 * avoid shifting to the previous day in Sao Paulo.
 */
export function googleEventPlanDate(event: Pick<GoogleCalendarEvent, "startAt" | "isAllDay">): string | null {
  if (!event.startAt) return null;
  if (event.isAllDay) {
    const parsed = new Date(event.startAt);
    if (Number.isNaN(parsed.getTime())) return null;
    return parsed.toISOString().slice(0, 10);
  }
  return isoToPlanDate(event.startAt);
}

/** "HH:MM" no fuso de SP para posicionar na timeline do DayView. */
export function isoToPlanTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleTimeString("en-GB", {
    timeZone: PLAN_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/** Time label for a Google event: null for all-day events. */
export function googleEventPlanTime(event: Pick<GoogleCalendarEvent, "startAt" | "isAllDay">): string | null {
  if (event.isAllDay) return null;
  return isoToPlanTime(event.startAt);
}

/** End time "HH:MM" in SP for editing a Google event (null for all-day). */
export function googleEventPlanEndTime(
  event: Pick<GoogleCalendarEvent, "endAt" | "isAllDay">,
): string | null {
  if (event.isAllDay) return null;
  return isoToPlanTime(event.endAt);
}

/** Agrupa eventos Google por data do planejamento (dia de início). */
export function groupGoogleEventsByDate(events: GoogleCalendarEvent[]): Map<string, GoogleCalendarEvent[]> {
  const map = new Map<string, GoogleCalendarEvent[]>();
  for (const ev of events) {
    const date = googleEventPlanDate(ev);
    if (!date) continue;
    const list = map.get(date) ?? [];
    list.push(ev);
    map.set(date, list);
  }
  return map;
}

/** Chip "Google" consistente com os pills de plano, cor distinta. */
export function GoogleChip({ className = "" }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border border-cyan-300/40 bg-cyan-400/10 px-1.5 py-px text-[9px] font-bold uppercase tracking-wide text-cyan-200 ${className}`}
    >
      <GoogleIcon size={10} />
      Google
    </span>
  );
}

/** Pill de evento Google dentro das células/linhas do Planejamento. */
export function GoogleEventChip({
  event,
  compact = false,
  readOnly = false,
}: {
  event: GoogleCalendarEvent;
  compact?: boolean;
  readOnly?: boolean;
}) {
  const time = googleEventPlanTime(event);
  const suffix = readOnly ? " — evento do Google Calendar (somente leitura)" : " — Google Calendar";
  return (
    <span
      className="inline-flex min-w-0 items-center gap-1 rounded-md border border-cyan-300/30 bg-cyan-400/[.08] px-1.5 py-0.5 text-[10px] text-cyan-100"
      title={`${event.title}${time ? ` · ${time}` : ""}${suffix}`}
    >
      <GoogleIcon size={10} />
      {!compact && time && <span className="shrink-0 font-mono text-[9px] text-cyan-300/80">{time}</span>}
      <span className="truncate">{event.title}</span>
    </span>
  );
}
