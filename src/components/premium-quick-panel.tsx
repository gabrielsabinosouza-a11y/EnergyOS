"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CalendarSync,
  Check,
  ChevronDown,
  ExternalLink,
  LoaderCircle,
  LockKeyhole,
  Palette,
  Plane,
  Shield,
  Sparkles,
  X,
} from "lucide-react";
import { CoinIcon } from "@/components/coin-icon";
import { PremiumIcon } from "@/components/premium-icon";
import { api } from "@/lib/api-client";
import { XP_BOOST_COST } from "@/lib/xp-boost";
import { addVacationDays, differenceInVacationDays, getDateKey, type VacationStatus } from "@/lib/vacation";
import { useLanguage } from "@/lib/language-context";
import { getPremiumQuickCopy, formatPremiumQuickCopy } from "@/lib/premium-quick-copy";
import { useTheme } from "@/lib/theme-provider";

const HEADER_POPOVER_OPEN_EVENT = "energyos:header-popover-open";

type Theme = "system" | "light" | "dark";
type NoticeType = "success" | "error";
type CalendarStatus = Awaited<ReturnType<typeof api.getCalendarSyncStatus>>;
type BoostStatus = Awaited<ReturnType<typeof api.getXpBoost>>;

interface PremiumQuickPanelProps {
  isPremium: boolean | null;
  streak: number;
  onCoinsChange?: (coins: number) => void;
  onBoostChange?: (expiresAt: string | null) => void;
  onVacationChange?: (status: VacationStatus) => void;
  onNotice?: (message: string, type: NoticeType) => void;
}

function formatDate(date: string, locale: string): string {
  const parsed = new Date(`${date}T12:00:00`);
  return parsed.toLocaleDateString(locale, { month: "short", day: "numeric", year: "numeric" });
}

function PanelButton({
  children,
  onClick,
  disabled,
  variant = "primary",
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 ${
        variant === "primary"
          ? "bg-violet-500/20 text-violet-100 hover:bg-violet-500/30"
          : "border border-white/10 bg-white/[.04] text-[var(--text)] hover:bg-white/[.08]"
      } ${className ?? ""}`}
      {...props}
    >
      {children}
    </button>
  );
}

function Card({
  icon,
  title,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-white/[.07] bg-white/[.025] p-3">
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
        <span className="text-violet-300">{icon}</span>
        <h3>{title}</h3>
      </div>
      {children}
    </section>
  );
}

export function PremiumQuickPanel({
  isPremium,
  streak,
  onCoinsChange,
  onBoostChange,
  onVacationChange,
  onNotice,
}: PremiumQuickPanelProps) {
  const router = useRouter();
  const { language } = useLanguage();
  const { theme, setTheme } = useTheme();
  const copy = getPremiumQuickCopy(language);
  const locale = language === "en" ? "en-US" : language;
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [vacation, setVacation] = useState<VacationStatus | null>(null);
  const [boost, setBoost] = useState<BoostStatus | null>(null);
  const [shields, setShields] = useState<number | null>(null);
  const [calendar, setCalendar] = useState<CalendarStatus | null>(null);
  const [cooldownDays, setCooldownDays] = useState(0);
  const [activationStep, setActivationStep] = useState(false);
  const [endDate, setEndDate] = useState("");
  const [ending, setEnding] = useState(false);
  const [calendarError, setCalendarError] = useState(false);

  const message = (key: keyof typeof copy, values: Record<string, string | number> = {}) =>
    formatPremiumQuickCopy(copy[key], values);

  async function loadPanel() {
    setLoading(true);
    setLoadError(false);
    const [vacationResult, boostResult, shieldsResult, calendarResult] = await Promise.allSettled([
      api.getVacationStatus(),
      api.getXpBoost(),
      api.getStreakShieldCount(),
      api.getCalendarSyncStatus(),
    ]);
    let failed = false;
    if (vacationResult.status === "fulfilled") {
      setVacation(vacationResult.value);
      setCooldownDays(vacationResult.value.cooldownUntil
        ? Math.max(1, Math.ceil((Date.parse(vacationResult.value.cooldownUntil) - Date.now()) / 86_400_000))
        : 0);
      onVacationChange?.(vacationResult.value);
    } else failed = true;
    if (boostResult.status === "fulfilled") setBoost(boostResult.value);
    else failed = true;
    if (shieldsResult.status === "fulfilled") setShields(shieldsResult.value.shieldCount);
    else failed = true;
    if (calendarResult.status === "fulfilled") setCalendar(calendarResult.value);
    else failed = true;
    setLoadError(failed);
    setLoading(false);
  }

  useEffect(() => {
    if (!open || !isPremium) return;
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadPanel();
    });
    return () => { active = false; };
    // Load only when the popover opens; action handlers refresh their own data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isPremium]);

  useEffect(() => {
    if (!open) return;
    const onOutsidePointer = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;
      const focusable = panelRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("pointerdown", onOutsidePointer);
    document.addEventListener("keydown", onKeyDown);
    const focusFrame = requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus());
    return () => {
      cancelAnimationFrame(focusFrame);
      document.removeEventListener("pointerdown", onOutsidePointer);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const today = useMemo(
    () => vacation ? getDateKey(new Date(), vacation.timezone) : "",
    [vacation],
  );
  const maxEndDate = vacation?.budget.remainingDays
    ? addVacationDays(today, vacation.budget.remainingDays - 1)
    : today;
  const selectedDays = endDate && today ? differenceInVacationDays(endDate, today) + 1 : 0;
  const dateAvailable = Boolean(
    vacation?.state === "off"
      && vacation.budget.remainingDays > 0
      && endDate >= today
      && endDate <= maxEndDate,
  );

  const showNotice = (key: "successActivated" | "successEnded", type: NoticeType) => {
    onNotice?.(message(key), type);
  };

  async function activateVacation() {
    if (!dateAvailable || !endDate) return;
    setBusy("vacation");
    try {
      const result = await api.activateVacation(endDate, crypto.randomUUID());
      setVacation(result);
      onVacationChange?.(result);
      setActivationStep(false);
      setEndDate("");
      showNotice("successActivated", "success");
    } catch (error) {
      console.error("Could not activate vacation mode.", error);
      onNotice?.(message("error"), "error");
    } finally {
      setBusy(null);
    }
  }

  async function endVacation() {
    if (!vacation?.active) return;
    setBusy("vacation");
    try {
      const result = await api.endVacation(vacation.active.id);
      setVacation(result);
      onVacationChange?.(result);
      setEnding(false);
      showNotice("successEnded", "success");
    } catch (error) {
      console.error("Could not end vacation mode.", error);
      onNotice?.(message("error"), "error");
    } finally {
      setBusy(null);
    }
  }

  async function buyPotion() {
    setBusy("potion");
    try {
      const result = await api.purchaseXpBoost();
      onCoinsChange?.(result.balance);
      setBoost(await api.getXpBoost());
      onNotice?.(message("successPotionPurchased"), "success");
    } catch (error) {
      console.error("Could not purchase an XP potion.", error);
      onNotice?.(message("error"), "error");
    } finally {
      setBusy(null);
    }
  }

  async function activatePotion() {
    setBusy("potion");
    try {
      const result = await api.activateXpBoost();
      setBoost(await api.getXpBoost());
      onBoostChange?.(result.boost.expiresAt);
      onNotice?.(message("successPotionActivated"), "success");
    } catch (error) {
      console.error("Could not activate an XP potion.", error);
      onNotice?.(message("error"), "error");
    } finally {
      setBusy(null);
    }
  }

  async function calendarAction(action: "connect" | "disconnect") {
    setBusy("calendar");
    setCalendarError(false);
    try {
      if (action === "connect") {
        const { url } = await api.getCalendarConnectUrl();
        window.location.assign(url);
        return;
      }
      await api.calendarSyncAction("disconnect");
      setCalendar(await api.getCalendarSyncStatus());
    } catch (error) {
      console.error("Could not update Google Calendar connection.", error);
      setCalendarError(true);
    } finally {
      setBusy(null);
    }
  }

  const themes: { value: Theme; label: string }[] = [
    { value: "dark", label: message("themeDark") },
    { value: "light", label: message("themeLight") },
    { value: "system", label: message("themeSystem") },
  ];

  return (
    <div className="relative" ref={containerRef}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={isPremium ? message("panelTitle") : message("lockedLabel")}
        aria-expanded={open}
        aria-controls="premium-quick-panel"
        onClick={() => {
          window.dispatchEvent(new Event(HEADER_POPOVER_OPEN_EVENT));
          setOpen((value) => !value);
        }}
        className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold shadow-lg backdrop-blur-md transition hover:scale-[1.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 ${
          isPremium
            ? "border-violet-400/40 bg-gradient-to-r from-violet-500/20 to-cyan-400/15 text-violet-100 shadow-[0_0_16px_rgba(139,92,246,.25)] hover:border-violet-300/60"
            : "border-white/15 bg-[color-mix(in_srgb,var(--bg-surface)_88%,transparent)] text-[var(--text-muted)] hover:border-violet-300/40"
        }`}
      >
        {isPremium ? <PremiumIcon size={16} alt="" /> : <LockKeyhole size={14} aria-hidden="true" />}
        <span>{message("premiumLabel")}</span>
        <ChevronDown size={12} className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div
          ref={panelRef}
          id="premium-quick-panel"
          role="dialog"
          aria-modal="false"
          aria-labelledby="premium-quick-panel-title"
          className="absolute right-0 z-[70] mt-2 max-h-[min(80vh,42rem)] w-[min(24rem,calc(100vw-1.5rem))] overflow-y-auto rounded-2xl border border-violet-300/20 bg-[var(--bg-primary)] p-3 shadow-[0_20px_70px_rgba(0,0,0,.62),0_0_28px_rgba(139,92,246,.12)]"
        >
          <div className="mb-3 flex items-start justify-between gap-3 px-1">
            <div>
              <h2 id="premium-quick-panel-title" className="flex items-center gap-2 text-sm font-bold text-violet-100">
                <PremiumIcon size={17} alt="" />
                {message("panelTitle")}
              </h2>
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">{message("panelDescription")}</p>
            </div>
            <button
              type="button"
              data-autofocus
              aria-label={message("closePanel")}
              onClick={() => setOpen(false)}
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-white/[.08] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300"
            >
              <X size={15} />
            </button>
          </div>

          {isPremium === null ? (
            <div className="flex items-center gap-2 rounded-xl bg-white/[.03] p-4 text-xs text-[var(--text-muted)]" role="status">
              <LoaderCircle size={15} className="animate-spin" /> {message("loading")}
            </div>
          ) : isPremium === false ? (
            <div className="rounded-xl border border-violet-300/15 bg-violet-500/[.07] p-4">
              <p className="text-sm text-[var(--text-muted)]">{message("premiumRequired")}</p>
              <Link
                href="/premium"
                onClick={() => setOpen(false)}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-violet-500 to-cyan-500 px-3 py-2 text-xs font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300"
              >
                <PremiumIcon size={15} alt="" /> {message("upgrade")} <ExternalLink size={12} />
              </Link>
            </div>
          ) : loading ? (
            <div className="flex items-center gap-2 rounded-xl bg-white/[.03] p-4 text-xs text-[var(--text-muted)]" role="status">
              <LoaderCircle size={15} className="animate-spin" /> {message("loading")}
            </div>
          ) : (
            <div className="space-y-2.5">
              {loadError && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-rose-400/20 bg-rose-500/[.07] px-3 py-2 text-xs text-rose-200" role="alert">
                  <span>{message("error")}</span>
                  <PanelButton variant="secondary" onClick={() => void loadPanel()}>{message("retry")}</PanelButton>
                </div>
              )}

              <Card icon={<Plane size={15} />} title={message("vacation")}>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-[var(--text-muted)]">{message("vacationRule")}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    vacation?.state === "active" ? "bg-emerald-400/10 text-emerald-300" : "bg-white/[.06] text-[var(--text-muted)]"
                  }`}>
                    {vacation?.state === "active" ? message("statusActive") : vacation?.state === "off" ? message("statusOff") : message("statusUnavailable")}
                  </span>
                </div>
                {vacation && (
                  <div className="mt-2 space-y-1 text-xs text-[var(--text-muted)]">
                    <p>{message("budgetAvailable", { remaining: vacation.budget.remainingDays })}</p>
                    <p>{message("budgetUsed", { used: vacation.budget.usedDays })}</p>
                    {vacation.budget.oldestReleaseDate && vacation.unavailableReason !== "budget_exhausted" && (
                      <p>{message("oldestRelease", { date: formatDate(vacation.budget.oldestReleaseDate, locale) })}</p>
                    )}
                    {vacation.state === "unavailable" && vacation.unavailableReason === "cooldown" && vacation.cooldownUntil && (
                      <p>{message("cooldown", { days: cooldownDays })}</p>
                    )}
                    {vacation.state === "unavailable" && vacation.unavailableReason === "budget_exhausted" && vacation.budget.oldestReleaseDate && (
                      <p>{message("budgetExhausted", { date: formatDate(vacation.budget.oldestReleaseDate, locale) })}</p>
                    )}
                    {vacation.active && (
                      <>
                        <p>{message("activeBanner", { date: formatDate(vacation.active.plannedEndDate, locale) })}</p>
                        <p>{message("daysLeft", { days: vacation.active.daysLeft })}</p>
                      </>
                    )}
                  </div>
                )}
                {vacation?.state === "active" ? (
                  ending ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <PanelButton onClick={() => void endVacation()} disabled={busy === "vacation"}>
                        {busy === "vacation" && <LoaderCircle size={13} className="animate-spin" />}
                        {message("confirmEnd")}
                      </PanelButton>
                      <PanelButton variant="secondary" onClick={() => setEnding(false)}>{message("cancel")}</PanelButton>
                    </div>
                  ) : (
                    <PanelButton variant="secondary" onClick={() => setEnding(true)} className="mt-3">
                      {message("endVacation")}
                    </PanelButton>
                  )
                ) : activationStep ? (
                  <div className="mt-3 space-y-2.5">
                    <label className="block text-xs font-medium text-[var(--text)]" htmlFor="vacation-end-date">{message("chooseEndDate")}</label>
                    <input
                      id="vacation-end-date"
                      type="date"
                      value={endDate}
                      min={today}
                      max={maxEndDate}
                      onChange={(event) => setEndDate(event.target.value)}
                      className="w-full rounded-lg border border-white/10 bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300"
                    />
                    {dateAvailable && (
                      <div className="rounded-lg bg-violet-400/[.07] px-3 py-2 text-xs leading-relaxed text-violet-100">
                        <p>{message("activateSummary", { streak, date: formatDate(endDate, locale) })}</p>
                        <p className="mt-1">{message("remainingAfter", { days: vacation!.budget.remainingDays - selectedDays })}</p>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <PanelButton onClick={() => void activateVacation()} disabled={!dateAvailable || busy === "vacation"}>
                        {busy === "vacation" && <LoaderCircle size={13} className="animate-spin" />}
                        {message("confirmActivation")}
                      </PanelButton>
                      <PanelButton variant="secondary" onClick={() => setActivationStep(false)}>{message("cancel")}</PanelButton>
                    </div>
                  </div>
                ) : (
                  <PanelButton
                    onClick={() => {
                      setEndDate(today);
                      setActivationStep(true);
                    }}
                    disabled={!vacation || vacation.state !== "off" || vacation.budget.remainingDays < 1}
                    className="mt-3"
                  >
                    {message("activate")}
                  </PanelButton>
                )}
              </Card>

              <Card icon={<Sparkles size={15} />} title={message("xpPotions")}>
                {boost ? (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 text-[var(--text-muted)]">
                      <p>{message("xpBoostInventory", { count: boost.quantity })}</p>
                      {boost.boost && <p className="mt-1 text-violet-200">{message("xpBoostActive")}: {message("activeUntil", { date: new Date(boost.boost.expiresAt).toLocaleString(locale, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) })}</p>}
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      <PanelButton variant="secondary" onClick={() => void buyPotion()} disabled={busy === "potion"}>
                        {busy === "potion" ? <LoaderCircle size={13} className="animate-spin" /> : <><CoinIcon size={13} /> {message("buyPotion")} {XP_BOOST_COST}</>}
                      </PanelButton>
                      <PanelButton onClick={() => void activatePotion()} disabled={busy === "potion" || boost.quantity < 1}>
                        {message("usePotion")}
                      </PanelButton>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[var(--text-muted)]">{message("error")}</p>
                )}
              </Card>

              <Card icon={<Shield size={15} />} title={message("shields")}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-[var(--text-muted)]">
                    {shields === null ? message("error") : message("shieldsCount", { count: shields })}
                  </p>
                  <PanelButton variant="secondary" onClick={() => router.push("/loja")}>{message("shieldStoreAction")}</PanelButton>
                </div>
              </Card>

              <Card icon={<CalendarSync size={15} />} title={message("calendar")}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-[var(--text-muted)]">
                    {calendar?.connected ? message("connected") : message("notConnected")}
                    {calendar?.connected && calendar.email ? ` · ${calendar.email}` : ""}
                  </p>
                  {calendar?.configured ? (
                    <PanelButton
                      variant="secondary"
                      disabled={busy === "calendar"}
                      onClick={() => void calendarAction(calendar.connected ? "disconnect" : "connect")}
                    >
                      {busy === "calendar" ? <LoaderCircle size={13} className="animate-spin" /> : null}
                      {calendar.connected ? message("disconnectCalendar") : message("connectCalendar")}
                    </PanelButton>
                  ) : (
                    <Link href="/configuracoes" onClick={() => setOpen(false)} className="text-xs text-violet-200 underline underline-offset-2">
                      {message("configureCalendar")}
                    </Link>
                  )}
                </div>
                {calendarError && <p className="mt-1 text-xs text-rose-300" role="alert">{message("error")}</p>}
              </Card>

              <Card icon={<Palette size={15} />} title={message("themes")}>
                <div className="grid grid-cols-3 gap-1.5">
                  {themes.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={theme === option.value}
                      onClick={() => setTheme(option.value)}
                      className={`rounded-lg border px-2 py-1.5 text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 ${
                        theme === option.value
                          ? "border-violet-300/40 bg-violet-400/15 text-violet-100"
                          : "border-white/[.07] text-[var(--text-muted)] hover:bg-white/[.05]"
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </Card>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function VacationBanner({
  status,
  onVacationChange,
  onNotice,
}: {
  status: VacationStatus | null;
  onVacationChange?: (status: VacationStatus) => void;
  onNotice?: (message: string, type: NoticeType) => void;
}) {
  const { language } = useLanguage();
  const copy = getPremiumQuickCopy(language);
  const locale = language === "en" ? "en-US" : language;
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!status?.active) return null;

  const end = async () => {
    setBusy(true);
    try {
      const result = await api.endVacation(status.active!.id);
      onVacationChange?.(result);
      setConfirming(false);
      onNotice?.(copy.successEnded, "success");
    } catch (error) {
      console.error("Could not end vacation mode.", error);
      onNotice?.(copy.error, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label={copy.vacation} className="mb-4 rounded-2xl border border-violet-300/20 bg-gradient-to-r from-violet-500/[.12] to-cyan-400/[.06] px-4 py-3 shadow-[0_0_24px_rgba(139,92,246,.08)]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 rounded-lg bg-violet-400/15 p-2 text-violet-200"><Plane size={16} /></span>
          <div>
            <p className="text-sm font-semibold text-violet-100">{copy.activeBanner.replace("{date}", formatDate(status.active.plannedEndDate, locale))}</p>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">{copy.daysLeft.replace("{days}", String(status.active.daysLeft))}</p>
          </div>
        </div>
        {confirming ? (
          <div className="flex flex-wrap gap-2">
            <PanelButton onClick={() => void end()} disabled={busy}>
              {busy && <LoaderCircle size={13} className="animate-spin" />}{copy.confirmEnd}
            </PanelButton>
            <PanelButton variant="secondary" onClick={() => setConfirming(false)}>{copy.cancel}</PanelButton>
          </div>
        ) : (
          <PanelButton variant="secondary" onClick={() => setConfirming(true)}>{copy.endVacation}</PanelButton>
        )}
      </div>
    </section>
  );
}

export function VacationWelcomeModal({
  status,
  onClose,
}: {
  status: VacationStatus | null;
  onClose: () => void;
}) {
  const { language } = useLanguage();
  const copy = getPremiumQuickCopy(language);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const router = useRouter();
  const welcome = status?.welcomeBack;
  if (!welcome) return null;

  const acknowledge = async (goToCheckin: boolean) => {
    setBusy(true);
    try {
      await api.acknowledgeVacationWelcomeBack(welcome.id);
      onClose();
      if (goToCheckin) {
        window.setTimeout(() => {
          const target = document.getElementById("daily-check-in");
          if (target) target.scrollIntoView({ behavior: "smooth", block: "center" });
          else router.push("/dashboard#daily-check-in");
        }, 50);
      }
    } catch (error) {
      console.error("Could not acknowledge vacation welcome-back.", error);
      setError(true);
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-black/65 p-4 backdrop-blur-sm" role="presentation">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="vacation-welcome-title"
        className="w-full max-w-sm rounded-2xl border border-violet-300/20 bg-[var(--bg-primary)] p-5 shadow-[0_25px_80px_rgba(0,0,0,.6)]"
      >
        <div className="mb-3 grid h-11 w-11 place-items-center rounded-xl bg-violet-400/15 text-violet-200"><Check size={21} /></div>
        <h2 id="vacation-welcome-title" className="text-lg font-bold text-[var(--text)]">{copy.welcomeTitle}</h2>
        <p className="mt-2 text-sm text-[var(--text-muted)]">{copy.welcomeMessage.replace("{streak}", String(welcome.streakAtFreeze))}</p>
        <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-violet-200">{copy.welcomeAction}</p>
        {error && <p className="mt-2 text-xs text-rose-300" role="alert">{copy.error}</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          <PanelButton onClick={() => void acknowledge(true)} disabled={busy}>
            {busy && <LoaderCircle size={13} className="animate-spin" />}{copy.checkinNow}
          </PanelButton>
          <PanelButton variant="secondary" onClick={() => void acknowledge(false)} disabled={busy}>{copy.cancel}</PanelButton>
        </div>
      </section>
    </div>
  );
}
