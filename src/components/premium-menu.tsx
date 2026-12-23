"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  AlertCircle,
  ArrowUpRight,
  CalendarClock,
  ChevronDown,
  Loader2,
  Lock,
  Pause,
  Play,
  RefreshCw,
  Settings,
  Unplug,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { GoogleIcon } from "@/components/planning/google-events";
import { usePathname } from "next/navigation";
import { api } from "@/lib/api-client";
import { useLanguage } from "@/lib/language-context";
import { type VacationStatus } from "@/lib/vacation";
import { PremiumBadge } from "@/components/premium-badge";
import { PremiumIcon } from "@/components/premium-icon";

const HEADER_POPOVER_OPEN_EVENT = "energyos:header-popover-open";

type VacationConfirm = "start" | "end" | null;
type CalendarSyncAction = "sync" | "pause" | "resume" | "disconnect";

// Row accent colors — tinted tiles, hover glow and focus ring per feature.
const ACCENT_VACATION = "#34d399";
const ACCENT_CALENDAR = "#22d3ee";
const CHIP_OK = "#34d399";
const CHIP_WARN = "#fbbf24";
const CHIP_INFO = "#71d4ff";
const CHIP_MUTED = "var(--text-muted)";
const CHIP_PREMIUM = "#a78bfa";

interface CalendarStatusPayload {
  configured: boolean;
  connected: boolean;
  needsReconnect: boolean;
  needsWriteScope: boolean;
  canWrite: boolean;
  email: string | null;
  enabled: boolean;
  premium: boolean;
  lastSyncAt: string | null;
  lastSyncError: string | null;
}

interface PremiumMenuProps {
  vacation: VacationStatus | null;
  vacationLoading: boolean;
  vacationLoadError: boolean;
  vacationDate: string;
  vacationMaxDate: string;
  vacationConfirm: VacationConfirm;
  vacationAction: "start" | "end" | null;
  vacationError: string | null;
  setVacationDate: (date: string) => void;
  setVacationConfirm: (confirm: VacationConfirm) => void;
  onVacationRefresh: () => Promise<void>;
  onVacationSubmit: () => Promise<void>;
}

interface StatusChip {
  accent: string;
  icon?: ReactNode;
  label: string;
}

function interpolate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_match: string, key: string) => String(vars[key] ?? ""));
}

function relativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diffMs) || diffMs < 0) return "just now";
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} d ago`;
}

function accentStyle(accent: string): CSSProperties {
  return { "--pm-row-accent": accent } as CSSProperties;
}

function chipStyle(accent: string): CSSProperties {
  return { "--pm-chip-accent": accent } as CSSProperties;
}

function StatusChipView({ chip }: { chip: StatusChip }) {
  return (
    <span className="premium-menu-chip" style={chipStyle(chip.accent)}>
      {chip.icon}
      <span className="truncate">{chip.label}</span>
    </span>
  );
}

function DetailsRegion({ id, children }: { id: string; children: ReactNode }) {
  return (
    <motion.div
      id={id}
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      className="overflow-hidden"
    >
      <div className="premium-menu-details" aria-live="polite">
        {children}
      </div>
    </motion.div>
  );
}

export function PremiumMenu({
  vacation,
  vacationLoading,
  vacationLoadError,
  vacationDate,
  vacationMaxDate,
  vacationConfirm,
  vacationAction,
  vacationError,
  setVacationDate,
  setVacationConfirm,
  onVacationRefresh,
  onVacationSubmit,
}: PremiumMenuProps) {
  const { t, language } = useLanguage();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [tilt, setTilt] = useState<{ id: string; x: number; y: number } | null>(null);
  const [calendarStatus, setCalendarStatus] = useState<CalendarStatusPayload | null>(null);
  const [calendarLoading, setCalendarLoading] = useState(true);
  const [calendarBusy, setCalendarBusy] = useState<string | null>(null);
  const [calendarNotice, setCalendarNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const gearRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const restoreFocusRef = useRef(false);

  // ---------- Calendar sync (Google Calendar) ----------
  // Fetch only when the dropdown opens; subsequent opens refresh silently
  // (stale data stays visible while the request is in flight).
  useEffect(() => {
    if (!open) return;
    let active = true;
    api.getCalendarSyncStatus()
      .then((status) => {
        if (active) setCalendarStatus(status);
      })
      .catch(() => {
        if (active) setCalendarStatus(null);
      })
      .finally(() => {
        if (active) setCalendarLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open]);

  const refreshCalendar = useCallback(async () => {
    try {
      const status = await api.getCalendarSyncStatus();
      setCalendarStatus(status);
    } catch {
      // keep previous state
    }
  }, []);

  async function connectCalendar() {
    setCalendarBusy("connect");
    try {
      const { url } = await api.getCalendarConnectUrl();
      // In the Tauri shell, window.location.assign is blocked for external
      // URLs — hand off to the system browser via the shell plugin instead.
      if (typeof window !== "undefined" && "__TAURI__" in window) {
        const { open } = await import("@tauri-apps/plugin-shell");
        await open(url);
      } else {
        window.location.assign(url);
      }
    } catch {
      setCalendarNotice({
        ok: false,
        text: t("premiumMenu.calendar.unavailable", "Google Calendar is temporarily unavailable. Please try again later."),
      });
    } finally {
      setCalendarBusy(null);
    }
  }

  async function actCalendar(action: CalendarSyncAction) {
    setCalendarBusy(action);
    try {
      const result = await api.calendarSyncAction(action);
      if (action === "sync" && !result.ok) {
        setCalendarNotice({
          ok: false,
          text: result.error === "reconnect_required"
            ? t("premiumMenu.calendar.reconnect", "Your Google connection expired or was revoked. Reconnect your account to resume sync.")
            : t("premiumMenu.calendar.syncFailed", "Google Calendar could not sync. Please try again."),
        });
      }
      await refreshCalendar();
    } catch {
      setCalendarNotice({ ok: false, text: t("premiumMenu.calendar.syncFailed", "Google Calendar could not sync. Please try again.") });
    } finally {
      setCalendarBusy(null);
    }
  }

  function disconnectCalendarWithConfirm() {
    if (window.confirm(t("premiumMenu.calendar.disconnectConfirm", "Desconectar o Google Calendar? A sincronização para e os eventos importados somem."))) {
      void actCalendar("disconnect");
    }
  }

  // ---------- Menu open/close behaviors ----------
  const closeMenu = useCallback(() => {
    setOpen(false);
    setExpandedId(null);
  }, []);

  // Mutual exclusion: another header popover opening closes this one.
  useEffect(() => {
    const onOtherPopoverOpen = () => setOpen(false);
    window.addEventListener(HEADER_POPOVER_OPEN_EVENT, onOtherPopoverOpen);
    return () => window.removeEventListener(HEADER_POPOVER_OPEN_EVENT, onOtherPopoverOpen);
  }, []);

  // Close on route change.
  const pathname = usePathname();
  const prevPathname = useRef(pathname);
  useEffect(() => {
    if (prevPathname.current !== pathname) {
      prevPathname.current = pathname;
      if (open) {
        restoreFocusRef.current = true;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- close the menu on navigation
        closeMenu();
      }
    }
  }, [pathname, open, closeMenu]);

  // Outside click + Escape + arrow navigation.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      if (gearRef.current?.contains(event.target as Node)) return;
      restoreFocusRef.current = true;
      closeMenu();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        restoreFocusRef.current = true;
        closeMenu();
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
        const items = itemRefs.current.filter(Boolean) as HTMLButtonElement[];
        if (items.length === 0) return;
        const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
        let nextIndex = 0;
        if (event.key === "ArrowDown") nextIndex = (currentIndex + 1) % items.length;
        else if (event.key === "ArrowUp") nextIndex = currentIndex <= 0 ? items.length - 1 : currentIndex - 1;
        else if (event.key === "Home") nextIndex = 0;
        else nextIndex = items.length - 1;
        event.preventDefault();
        items[nextIndex]?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, closeMenu]);

  // Restore focus to the gear button when the menu closes.
  useEffect(() => {
    if (!open) {
      if (restoreFocusRef.current) {
        gearRef.current?.focus();
        restoreFocusRef.current = false;
      }
    }
  }, [open]);

  // Move focus into the menu when it opens.
  useEffect(() => {
    if (open) {
      const first = itemRefs.current.find(Boolean) as HTMLButtonElement | undefined;
      first?.focus();
    }
  }, [open]);

  function toggleMenu() {
    if (!open) {
      window.dispatchEvent(new Event(HEADER_POPOVER_OPEN_EVENT));
    }
    setOpen((value) => !value);
  }

  function toggleRow(id: string) {
    setExpandedId((current) => (current === id ? null : id));
  }

  function onRowPointerMove(id: string, event: React.PointerEvent<HTMLButtonElement>) {
    if (reduced || event.pointerType !== "mouse") return;
    const rect = event.currentTarget.getBoundingClientRect();
    setTilt({
      id,
      x: -((event.clientY - rect.top) / rect.height - 0.5) * 5,
      y: ((event.clientX - rect.left) / rect.width - 0.5) * 5,
    });
  }

  // ---------- Vacation details (ported from the removed header pill panel) ----------
  const vacationToday = vacation?.today ?? "";

  function formatVacationDate(value: string, timezone?: string): string {
    if (!value) return "";
    const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleDateString(language === "en" ? "en-US" : language, timezone ? { timeZone: timezone } : undefined);
  }

  const vacationUnlockDate = vacation
    ? vacation.budget.nextUnlockAt ?? vacation.cooldownUntil
    : null;

  const vacationChip = ((): StatusChip | null => {
    if (!vacation) return null;
    if (vacation.active) {
      return {
        accent: CHIP_OK,
        icon: <span className="h-1.5 w-1.5 rounded-full bg-emerald-300 shadow-[0_0_8px_rgba(52,211,153,.9)]" />,
        label: interpolate(t("vacationHeader.chipActiveUntil", "Active until {date}"), {
          date: formatVacationDate(`${vacation.active.plannedEndDate}T12:00:00`, vacation.timezone),
        }),
      };
    }
    if (vacation.state === "off") {
      return { accent: CHIP_INFO, label: t("vacationHeader.statusOff", "Available now") };
    }
    if (vacation.unavailableReason === "premium_required") {
      return { accent: CHIP_PREMIUM, icon: <Lock size={10} />, label: t("premiumMenu.headerTitle", "Premium") };
    }
    if (vacationUnlockDate) {
      return {
        accent: CHIP_WARN,
        icon: <Lock size={10} />,
        label: interpolate(t("vacationHeader.chipLockedUntil", "Locked until {date}"), {
          date: formatVacationDate(vacationUnlockDate, vacation.timezone),
        }),
      };
    }
    return { accent: CHIP_WARN, icon: <Lock size={10} />, label: t("vacationHeader.statusLocked", "Locked") };
  })();

  // Vacation expands whenever there is something actionable inside.
  const vacationExpandable = Boolean(
    vacationLoading ||
    !vacation ||
    vacation.active ||
    vacation.state === "off" ||
    vacation.unavailableReason === "premium_required",
  );

  const vacationDetails = (() => {
    if (vacationLoading) {
      return (
        <p className="flex items-center gap-2 py-1 text-xs text-[var(--text-muted)]">
          <Loader2 size={14} className="animate-spin" />
          {t("common.loading", "Loading...")}
        </p>
      );
    }
    if (!vacation) {
      return (
        <div className="space-y-3 py-1 text-xs text-[var(--text-muted)]">
          <p role="alert" className="text-rose-300">{t("vacationHeader.loadError", "Could not load vacation status. Try again.")}</p>
          <button
            type="button"
            onClick={() => { void onVacationRefresh().catch(() => undefined); }}
            disabled={vacationLoading}
            className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 font-semibold text-[var(--text)] disabled:opacity-50"
          >
            {vacationLoading && <Loader2 size={13} className="animate-spin" />}
            {t("vacationHeader.retry", "Retry")}
          </button>
        </div>
      );
    }

    return (
      <div className="space-y-3 py-1 text-xs leading-5 text-[var(--text-muted)]">
        <p>{t("vacationHeader.explanation", "Take time away while your streak stays safe.")}</p>
        {vacation.welcomeBack && (
          <p className="rounded-xl border border-emerald-300/15 bg-emerald-300/[.06] px-3 py-2 text-emerald-100">
            {!vacation.premium
              ? t("vacationHeader.premiumEndedWelcomeBack", "Your Premium subscription has ended, but your streak is still saved.")
              : t("vacationHeader.welcomeBack", "Welcome back! Your streak stayed safe while you were away.")}
          </p>
        )}
        {vacation.active ? (
          <>
            <p className="rounded-xl border border-emerald-300/15 bg-emerald-300/[.06] px-3 py-2 text-emerald-100">
              {t("vacationHeader.enjoy", "You're on vacation, enjoy :D")}
            </p>
            <p>
              {interpolate(t("vacationHeader.activeDates", "From {start} through {end} · {days} days left"), {
                start: formatVacationDate(vacation.active.startAt, vacation.timezone),
                end: formatVacationDate(`${vacation.active.plannedEndDate}T12:00:00`, vacation.timezone),
                days: String(vacation.active.daysLeft),
              })}
            </p>
          </>
        ) : vacation.unavailableReason === "premium_required" ? (
          <>
            <p>{t("vacationHeader.premiumRequired", "Vacation mode is available with Premium.")}</p>
            <Link href="/premium" onClick={closeMenu} className="inline-flex items-center gap-1.5 rounded-full border border-violet-300/30 bg-violet-400/10 px-3 py-2 font-semibold text-violet-100">
              <Lock size={13} />
              {t("vacationHeader.getPremium", "Explore Premium")}
            </Link>
          </>
        ) : vacation.state === "off" ? (
          <>
            <p>{interpolate(t("vacationHeader.available", "You have {days} vacation days available, up to 15 days every 6 months."), { days: String(vacation.budget.remainingDays) })}</p>
            <label className="block space-y-1">
              <span>{t("vacationHeader.endDate", "Last day of vacation")}</span>
              <input
                type="date"
                min={vacationToday}
                max={vacationMaxDate}
                value={vacationDate}
                onChange={(event) => setVacationDate(event.target.value)}
                className="w-full rounded-lg border border-white/10 bg-[var(--bg-surface)] px-3 py-2 text-[var(--text)]"
              />
            </label>
          </>
        ) : null}

        {vacationConfirm === "end" && (
          <div className="rounded-xl border border-amber-300/20 bg-amber-300/[.06] p-3" role="alertdialog" aria-label={t("vacationHeader.confirmTitle", "Confirm vacation change")}>
            <p className="leading-5 text-amber-100">{t("vacationHeader.confirmEnd", "Turn off vacation mode now? Ending early loses the unused days.")}</p>
            <p className="mt-1 text-amber-100/80">{t("vacationHeader.earlyLoss", "Turning it off early loses the unused days.")}</p>
            <div className="mt-3 flex justify-end gap-2">
              <button type="button" onClick={() => setVacationConfirm(null)} disabled={vacationAction !== null} className="rounded-lg px-3 py-2 hover:bg-white/[.06]">{t("common.cancel", "Cancel")}</button>
              <button type="button" onClick={() => { void onVacationSubmit(); }} disabled={vacationAction !== null} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-300/15 px-3 py-2 font-semibold text-emerald-100 disabled:opacity-50">{vacationAction === "end" && <Loader2 size={13} className="animate-spin" />}{t("common.confirm", "Confirm")}</button>
            </div>
          </div>
        )}
        {!vacationConfirm && (vacation.active ? (
          <button type="button" onClick={() => setVacationConfirm("end")} disabled={vacationAction !== null} className="w-full rounded-xl border border-white/10 px-3 py-2.5 font-semibold text-[var(--text)] hover:bg-white/[.05] disabled:opacity-50">{t("vacationHeader.endVacationNow", "End vacation now")}</button>
        ) : vacation.state === "off" ? (
          <button type="button" onClick={() => { setOpen(false); setVacationConfirm("start"); }} disabled={!vacationDate || vacationDate > vacationMaxDate || vacationAction !== null} className="w-full rounded-xl bg-emerald-300/15 px-3 py-2.5 font-semibold text-emerald-100 hover:bg-emerald-300/20 disabled:opacity-45">{vacationAction === "start" && <Loader2 size={14} className="mr-2 inline animate-spin" />}{t("vacationHeader.startVacation", "Start vacation")}</button>
        ) : null)}
        {(vacationError || vacationLoadError) && (
          <div className="flex items-center justify-between gap-2" role="alert">
            <p className="text-rose-300">{vacationError ?? t("vacationHeader.loadError", "Could not load vacation status. Try again.")}</p>
            <button type="button" onClick={() => { void onVacationRefresh().catch(() => undefined); }} disabled={vacationLoading} className="shrink-0 rounded-md px-2 py-1 font-semibold text-[var(--text)] disabled:opacity-50">{t("vacationHeader.retry", "Retry")}</button>
          </div>
        )}
      </div>
    );
  })();

  // ---------- Calendar details ----------
  const calendarDetails = (() => {
    if (calendarLoading) {
      return (
        <p className="flex items-center gap-2 py-1 text-xs text-[var(--text-muted)]">
          <Loader2 size={14} className="animate-spin" />
          {t("common.loading", "Loading...")}
        </p>
      );
    }
    if (!calendarStatus) {
      return (
        <div className="space-y-3 py-1 text-xs text-[var(--text-muted)]">
          <p role="alert" className="text-rose-300">{t("premiumMenu.calendar.loadError", "Could not load Google Calendar status.")}</p>
          <button type="button" onClick={() => { void refreshCalendar(); }} className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 font-semibold text-[var(--text)]">{t("vacationHeader.retry", "Retry")}</button>
        </div>
      );
    }
    const status = calendarStatus;
    if (!status.premium) {
      return (
        <div className="space-y-3 py-1">
          <p className="text-xs leading-5 text-[var(--text-muted)]">{t("premiumMenu.calendar.requiresPremium", "Google Calendar Sync requires Premium.")}</p>
          <Link href="/premium" onClick={closeMenu} className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-violet-500 to-cyan-500 px-3 py-2 text-xs font-bold text-white transition hover:scale-[1.02]">
            <PremiumIcon size={13} alt="" />
            {t("vacationHeader.getPremium", "Explore Premium")}
          </Link>
        </div>
      );
    }
    if (!status.configured) {
      return <p className="py-1 text-xs leading-5 text-[var(--text-muted)]">{t("premiumMenu.calendar.notConfigured", "Google Calendar is not available right now.")}</p>;
    }
    if (!status.connected) {
      return (
        <div className="space-y-3 py-1">
          <p className="text-xs leading-5 text-[var(--text-muted)]">{t("premiumMenu.calendar.connectHint", "The energyOS calendar is dedicated, and energyOS reads and edits events in your main calendar when you manage them here.")}</p>
          <button
            type="button"
            onClick={() => { void connectCalendar(); }}
            disabled={calendarBusy !== null}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-violet-500 to-cyan-500 px-3 py-2 text-xs font-bold text-white transition hover:scale-[1.02] disabled:opacity-50"
          >
            {calendarBusy === "connect" ? <Loader2 size={13} className="animate-spin" /> : <GoogleIcon size={14} />}
            {t("premiumMenu.calendar.connect", "Connect Google Calendar")}
          </button>
        </div>
      );
    }
    const needsReconnectAction = status.needsReconnect || status.needsWriteScope;
    const lastSyncAt = status.lastSyncAt;
    return (
      <div className="space-y-2 py-1">
        {status.email && (
          <p className="text-xs text-[var(--text-muted)]">
            {interpolate(t("premiumMenu.calendar.connectedAs", "Connected as {email}"), { email: status.email })}
          </p>
        )}
        {lastSyncAt && (
          <p className="text-[11px] text-[var(--text-faint)]">
            {interpolate(t("premiumMenu.calendar.lastSynced", "Last synced {when}"), { when: relativeTime(lastSyncAt) })}
          </p>
        )}
        {!status.enabled && !needsReconnectAction && (
          <p className="text-[11px] text-[var(--text-faint)]">{t("premiumMenu.calendar.pausedNote", "Sync is paused.")}</p>
        )}
        {status.needsReconnect && (
          <p className="flex items-center gap-1.5 text-xs text-amber-300" role="alert">
            <AlertCircle size={13} />
            {t("premiumQuickPanel.calendarSync.reconnect", "Your Google connection expired or was revoked. Reconnect your account to resume sync.")}
          </p>
        )}
        {status.needsWriteScope && (
          <p className="flex items-center gap-1.5 text-xs text-amber-300" role="alert">
            <AlertCircle size={13} />
            {t("premiumQuickPanel.calendarSync.reconnectScope", "Your current access only allows reading events. Reconnect to create and edit events.")}
          </p>
        )}
        {status.lastSyncError && !needsReconnectAction && (
          <p className="flex items-center gap-1.5 text-xs text-rose-300" role="alert">
            <AlertCircle size={13} />
            {status.lastSyncError}
          </p>
        )}
        {calendarNotice && (
          <p className={`flex items-center gap-1.5 text-xs ${calendarNotice.ok ? "text-emerald-300" : "text-red-300"}`} role="status">
            {calendarNotice.text}
          </p>
        )}
        <div className="flex flex-wrap gap-2 pt-1">
          {needsReconnectAction ? (
            <button
              type="button"
              onClick={() => { void connectCalendar(); }}
              disabled={calendarBusy !== null}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-violet-500 to-cyan-500 px-3 py-2 text-xs font-bold text-white transition hover:scale-[1.02] disabled:opacity-50"
            >
              {calendarBusy === "connect" ? <Loader2 size={13} className="animate-spin" /> : <GoogleIcon size={14} />}
              {t("premiumQuickPanel.reconnectCalendar", "Reconnect Google")}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => { void actCalendar("sync"); }}
              disabled={calendarBusy !== null || !status.enabled}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[.05] px-3 py-2 text-xs font-semibold text-[var(--text)] transition hover:bg-white/[.09] disabled:opacity-50"
            >
              {calendarBusy === "sync" ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
              {t("premiumMenu.calendar.sync", "Sync now")}
            </button>
          )}
          <button
            type="button"
            onClick={() => { void actCalendar(status.enabled ? "pause" : "resume"); }}
            disabled={calendarBusy !== null}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[.05] px-3 py-2 text-xs font-semibold text-[var(--text)] transition hover:bg-white/[.09] disabled:opacity-50"
          >
            {calendarBusy === (status.enabled ? "pause" : "resume") ? <Loader2 size={13} className="animate-spin" /> : status.enabled ? <Pause size={13} /> : <Play size={13} />}
            {status.enabled ? t("premiumMenu.calendar.pause", "Pause sync") : t("premiumMenu.calendar.resume", "Resume sync")}
          </button>
          <button
            type="button"
            onClick={disconnectCalendarWithConfirm}
            disabled={calendarBusy !== null}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-400/25 bg-red-500/[.07] px-3 py-2 text-xs font-semibold text-red-300 transition hover:bg-red-500/[.14] disabled:opacity-50"
          >
            {calendarBusy === "disconnect" ? <Loader2 size={13} className="animate-spin" /> : <Unplug size={13} />}
            {t("premiumMenu.calendar.disconnect", "Disconnect")}
          </button>
          <Link
            href="/configuracoes#integrations"
            onClick={closeMenu}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[.05] px-3 py-2 text-xs font-semibold text-[var(--text)] transition hover:bg-white/[.09]"
          >
            <Settings size={13} />
            {t("premiumMenu.calendar.manage", "Manage")}
          </Link>
        </div>
      </div>
    );
  })();

  // ---------- Calendar row chip + note ----------
  const calendarChip = ((): StatusChip | null => {
    if (calendarLoading) {
      return { accent: CHIP_MUTED, icon: <Loader2 size={10} className="animate-spin" />, label: t("common.loading", "Loading...") };
    }
    if (!calendarStatus) {
      return { accent: CHIP_WARN, label: t("common.error", "Error") };
    }
    const status = calendarStatus;
    if (!status.premium) return { accent: CHIP_PREMIUM, icon: <Lock size={10} />, label: t("premiumMenu.headerTitle", "Premium") };
    if (!status.configured) {
      return { accent: CHIP_WARN, label: t("premiumMenu.calendar.unavailableChip", "Unavailable") };
    }
    if (!status.connected) return { accent: CHIP_MUTED, label: t("premiumMenu.calendar.notConnected", "Not connected") };
    if (status.needsReconnect) return { accent: CHIP_WARN, label: t("premiumMenu.calendar.reconnect", "Reconnect required") };
    if (status.needsWriteScope) return { accent: CHIP_WARN, label: t("premiumMenu.calendar.reconnectScope", "Reconnect to edit") };
    if (!status.enabled) return { accent: CHIP_MUTED, label: t("premiumMenu.calendar.paused", "Paused") };
    return { accent: CHIP_OK, icon: <span className="h-1.5 w-1.5 rounded-full bg-emerald-300 shadow-[0_0_8px_rgba(52,211,153,.9)]" />, label: t("premiumMenu.calendar.connected", "Connected") };
  })();

  const calendarNote = (() => {
    if (!calendarStatus?.connected || !calendarStatus.email) return null;
    return interpolate(t("premiumMenu.calendar.connectedAs", "Connected as {email}"), { email: calendarStatus.email });
  })();

  const rows: Array<{
    id: string;
    icon: ReactNode;
    title: string;
    description: string;
    note?: string | null;
    chip: StatusChip | null;
    accent: string;
    expandable: boolean;
    details: ReactNode;
  }> = [
    {
      id: "vacation",
      icon: (
        <Image src="/VACATION_MODE_ICON/iocn.png" alt="" width={22} height={22} unoptimized className="object-contain" />
      ),
      title: t("vacationHeader.title", "Vacation mode"),
      description: t("vacationHeader.rowDescription", "Relax without losing your streak."),
      note: vacation && !vacation.active && vacation.state !== "off" && vacationUnlockDate
        ? interpolate(t("vacationHeader.availableOn", "Available on {date}."), { date: formatVacationDate(vacationUnlockDate, vacation.timezone) })
        : null,
      chip: vacationLoading
        ? { accent: CHIP_MUTED, icon: <Loader2 size={10} className="animate-spin" />, label: t("common.loading", "Loading...") }
        : vacation
          ? vacationChip
          : { accent: CHIP_WARN, label: t("common.error", "Error") },
      accent: ACCENT_VACATION,
      expandable: vacationExpandable,
      details: vacationDetails,
    },
    {
      id: "calendar",
      icon: <GoogleIcon size={19} />,
      title: t("premiumMenu.calendar.title", "Sync with Google Calendar"),
      description: t("premiumMenu.calendar.rowDescription", "Tasks and focus sessions appear in your calendar."),
      note: calendarNote,
      chip: calendarChip,
      accent: ACCENT_CALENDAR,
      expandable: true,
      details: calendarDetails,
    },
  ];

  const expanded = expandedId !== null && rows.some((row) => row.id === expandedId && row.expandable);

  return (
    <div className="relative shrink-0">
      {/* Gear button */}
      <motion.button
        ref={gearRef}
        type="button"
        aria-label={t("premiumMenu.menuButtonAriaLabel", "Premium menu")}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggleMenu}
        whileHover={reduced ? undefined : { scale: 1.05 }}
        whileTap={reduced ? undefined : { scale: 0.94 }}
        className="relative flex h-[34px] w-[38px] items-center justify-center rounded-full border border-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-primary)]"
      >
        <motion.span
          className="absolute inset-[-1.5px] rounded-full bg-gradient-to-b from-violet-500 via-blue-500 to-cyan-500 p-[1.5px]"
          whileHover={reduced ? undefined : { scale: 1.05, boxShadow: "0 0 24px rgba(139,92,246,.55)" }}
          whileTap={reduced ? undefined : { scale: 0.94 }}
        >
          <span className="flex h-[32px] w-[36px] items-center justify-center rounded-full border border-white/10 bg-[var(--bg-surface)]">
            <motion.span
              animate={{ rotate: open ? 90 : 0 }}
              transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 320, damping: 22 }}
              className="flex"
            >
              <Settings size={16} />
            </motion.span>
          </span>
        </motion.span>
      </motion.button>

      <AnimatePresence>
        {open && (
          <motion.div
            ref={menuRef}
            role="menu"
            aria-label={t("premiumMenu.menuButtonAriaLabel", "Premium menu")}
            initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: -6 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -4 }}
            transition={{ type: "spring", stiffness: 380, damping: 30 }}
            style={{ transformOrigin: "top right", perspective: 900 }}
            className="premium-menu-panel fixed inset-x-3 bottom-[calc(84px+env(safe-area-inset-bottom,0px))] z-[120] flex max-h-[min(76vh,680px)] flex-col border border-[color-mix(in_srgb,var(--border-strong)_75%,transparent)] bg-[color-mix(in_srgb,var(--bg-primary)_93%,transparent)] shadow-[inset_0_1px_0_rgba(255,255,255,.09),0_24px_70px_rgba(0,0,0,.55),0_0_44px_rgba(124,58,237,.16)] backdrop-blur-2xl sm:inset-x-auto sm:right-4 sm:w-[min(23rem,calc(100vw-2rem))] md:absolute md:inset-x-auto md:bottom-auto md:right-0 md:top-[calc(100%+10px)] md:z-50 max-w-[calc(100vw-24px)]"
          >
            <div className="premium-menu-mesh" aria-hidden="true" />
            <div className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-cyan-200/50 to-transparent" aria-hidden="true" />

            <div className="premium-menu-content flex max-h-[min(76vh,680px)] min-h-0 flex-col overflow-hidden rounded-[22px]">
              <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-white/20 md:hidden" aria-hidden="true" />
              {/* Header: icon tile + title/subtitle + PREMIUM pill */}
              <header className="flex items-center gap-3 px-4 pb-3 pt-4">
                <span className="premium-menu-icon" style={accentStyle("#a78bfa")}>
                  <PremiumIcon size={24} alt="" />
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="font-display text-[15px] font-semibold leading-tight text-[var(--text)]">
                    {t("premiumMenu.headerTitle", "Premium")}
                  </h2>
                  <p className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                    {t("premiumMenu.subtitle", "Benefits & integrations")}
                  </p>
                </div>
                <PremiumBadge />
              </header>

              {/* Rows */}
              <div className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain px-2.5 pb-2">
                {rows.map((row, index) => {
                  const isExpanded = expanded && expandedId === row.id;
                  return (
                    <motion.div
                      key={row.id}
                      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 10 }}
                      animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
                      transition={{ duration: 0.28, delay: reduced ? 0 : 0.06 + index * 0.05, ease: [0.22, 1, 0.36, 1] }}
                      style={{ perspective: 700 }}
                    >
                      <button
                        ref={(el) => { itemRefs.current[index] = el; }}
                        type="button"
                        role="menuitem"
                        aria-expanded={row.expandable ? isExpanded : undefined}
                        aria-controls={row.expandable ? `premium-menu-details-${row.id}` : undefined}
                        aria-disabled={!row.expandable || undefined}
                        tabIndex={-1}
                        onClick={() => row.expandable && toggleRow(row.id)}
                        onPointerMove={(event) => onRowPointerMove(row.id, event)}
                        onPointerLeave={() => setTilt(null)}
                        className="premium-menu-row"
                        style={{
                          ...accentStyle(row.accent),
                          ...(reduced || tilt?.id !== row.id ? {} : {
                            transform: `perspective(700px) rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)`,
                            transformStyle: "preserve-3d",
                            transition: "transform 120ms ease-out, background .18s ease, border-color .18s ease, box-shadow .18s ease",
                          }),
                        }}
                      >
                        <span className="premium-menu-icon" aria-hidden="true">
                          {row.icon}
                        </span>
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="text-[13px] font-semibold leading-snug text-[var(--text)]">
                              {row.title}
                            </span>
                            {row.chip && <StatusChipView chip={row.chip} />}
                          </span>
                          <span className="mt-0.5 block text-[11px] leading-4 text-[var(--text-muted)]">
                            {row.description}
                          </span>
                          {row.note && (
                            <span className="premium-menu-note">
                              <CalendarClock size={11} aria-hidden="true" />
                              {row.note}
                            </span>
                          )}
                        </span>
                        {row.expandable && (
                          <ChevronDown
                            size={13}
                            aria-hidden="true"
                            className="justify-self-end text-[var(--text-faint)] transition-transform duration-200"
                            style={isExpanded ? { transform: "rotate(180deg)" } : undefined}
                          />
                        )}
                      </button>

                      <AnimatePresence>
                        {isExpanded && row.expandable && (
                          <DetailsRegion id={`premium-menu-details-${row.id}`}>
                            {row.details}
                          </DetailsRegion>
                        )}
                      </AnimatePresence>
                    </motion.div>
                  );
                })}
              </div>

              {/* Footer */}
              <footer className="border-t border-white/[.07] px-4 py-2.5">
                <Link
                  href="/premium"
                  onClick={closeMenu}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-[var(--text-muted)] transition hover:bg-white/[.05] hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200"
                >
                  <PremiumIcon size={14} alt="" />
                  {t("premiumMenu.managePremium", "Manage Premium")}
                  <ArrowUpRight size={13} aria-hidden="true" />
                </Link>
              </footer>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
