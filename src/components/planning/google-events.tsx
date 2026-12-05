"use client";

import { CalendarSync } from "lucide-react";

/** Evento Google (read-only) vindo de /api/calendar/events. */
export interface GoogleCalendarEvent {
  id: string;
  title: string;
  description: string | null;
  startAt: string | null;
  endAt: string | null;
  isAllDay: boolean;
  htmlLink: string | null;
}

export interface CalendarSyncState {
  configured: boolean;
  connected: boolean;
  email: string | null;
  enabled: boolean;
  premium: boolean;
  lastSyncAt: string | null;
  lastSyncError: string | null;
}

/** "YYYY-MM-DD" no fuso America/Sao_Paulo para um ISO instant. */
export function isoToPlanDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

/** Agrupa eventos Google por data do planejamento (dia de início). */
export function groupGoogleEventsByDate(events: GoogleCalendarEvent[]): Map<string, GoogleCalendarEvent[]> {
  const map = new Map<string, GoogleCalendarEvent[]>();
  for (const ev of events) {
    const date = isoToPlanDate(ev.startAt);
    if (!date) continue;
    const list = map.get(date) ?? [];
    list.push(ev);
    map.set(date, list);
  }
  return map;
}

/** "HH:MM" no fuso de SP para posicionar na timeline do DayView. */
export function isoToPlanTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  return new Date(iso).toLocaleTimeString("en-GB", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/** Chip "Google" consistente com os pills de plano, cor distinta. */
export function GoogleChip({ className = "" }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border border-cyan-300/40 bg-cyan-400/10 px-1.5 py-px text-[9px] font-bold uppercase tracking-wide text-cyan-200 ${className}`}
    >
      <CalendarSync size={9} aria-hidden />
      Google
    </span>
  );
}

/** Pill de evento Google dentro das células/linhas do Planejamento (read-only). */
export function GoogleEventChip({ event, compact = false }: { event: GoogleCalendarEvent; compact?: boolean }) {
  const time = isoToPlanTime(event.startAt);
  return (
    <span
      className="inline-flex min-w-0 items-center gap-1 rounded-md border border-cyan-300/30 bg-cyan-400/[.08] px-1.5 py-0.5 text-[10px] text-cyan-100"
      title={`${event.title}${time ? ` · ${time}` : ""} — evento do Google Calendar (somente leitura)`}
    >
      <CalendarSync size={10} className="shrink-0 text-cyan-300" aria-hidden />
      {!compact && time && <span className="shrink-0 font-mono text-[9px] text-cyan-300/80">{time}</span>}
      <span className="truncate">{event.title}</span>
    </span>
  );
}
