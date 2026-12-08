"use client";

import { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { Leaf, ChevronLeft, ChevronRight, Sprout, Timer, Grid3X3, List } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Header } from "@/components/navigation";
import { useAuthRedirect, useAuth } from "@/lib/auth-context";
import { api } from "@/lib/api-client";
import { ENERGY_CONFIGS, isGardenDead, type EnergyType } from "@/lib/energy-assets";
import { AuraStageImage } from "@/components/aura-stage-image";
import { GardenIsland } from "@/components/garden/garden-island";
import type { TimerGrowthStage } from "@/lib/focus-growth";
import type { GardenEntry } from "@/lib/db/focus";
import { getMonthPeriod } from "@/lib/month-period";
import { selectPlantedEnergies } from "@/lib/garden-period";
import { APP_TIMEZONE } from "@/lib/db/dates";

type Period = "day" | "week" | "month" | "year";
type PeriodKey = Period | "all";

const PERIOD_TABS: { key: PeriodKey; label: string }[] = [
  { key: "day", label: "Dia" },
  { key: "week", label: "Semana" },
  { key: "month", label: "Mês" },
  { key: "year", label: "Ano" },
  { key: "all", label: "Tudo" },
];

const EMPTY_TEXT: Record<PeriodKey, string> = {
  day: "Nenhuma energia plantada neste dia.",
  week: "Nenhuma energia plantada nesta semana.",
  month: "Nenhuma energia plantada neste mês.",
  year: "Nenhuma energia plantada neste ano.",
  all: "Nenhuma energia plantada ainda.",
};

const WEEKDAY_SHORT = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const MONTH_SHORT = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

const stagger = { hidden: {}, visible: { transition: { staggerChildren: 0.03 } } };
const fadeUp = { hidden: { opacity: 0, y: 10 }, visible: { opacity: 1, y: 0, transition: { duration: 0.28 } } };

// ── Period math ───────────────────────────────────────────────────────────────

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function startOfWeek(d: Date): Date {
  const day = startOfDay(d);
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  return day;
}

interface PeriodRange {
  start: Date;
  end: Date;
  label: string;
}

function getPeriodRange(period: Period, anchor: Date): PeriodRange {
  if (period === "day") {
    const start = startOfDay(anchor);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
    const label = start.toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });
    return { start, end, label };
  }
  if (period === "week") {
    const start = startOfWeek(anchor);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
    const last = new Date(end.getTime() - 1);
    const sameMonth = start.getMonth() === last.getMonth();
    const fmt = (d: Date) => d.toLocaleDateString("pt-BR", { day: "2-digit", month: sameMonth ? undefined : "short" });
    const label = `${fmt(start)} – ${fmt(last)} de ${last.getFullYear()}`;
    return { start, end, label };
  }
  if (period === "month") {
    const monthKey = `${anchor.getFullYear()}-${String(anchor.getMonth() + 1).padStart(2, "0")}-01`;
    const monthPeriod = getMonthPeriod(monthKey);
    const start = new Date(monthPeriod.start);
    const end = new Date(monthPeriod.end);
    const label = start.toLocaleDateString("pt-BR", {
      month: "long",
      year: "numeric",
      timeZone: APP_TIMEZONE,
    });
    return { start, end, label };
  }
  const start = new Date(anchor.getFullYear(), 0, 1);
  const end = new Date(anchor.getFullYear() + 1, 0, 1);
  return { start, end, label: String(anchor.getFullYear()) };
}

function shiftAnchor(period: Period, anchor: Date, dir: 1 | -1): Date {
  const next = new Date(anchor);
  if (period === "day") next.setDate(next.getDate() + dir);
  else if (period === "week") next.setDate(next.getDate() + 7 * dir);
  else if (period === "month") {
    next.setDate(1);
    next.setMonth(next.getMonth() + dir);
  } else {
    next.setFullYear(next.getFullYear() + dir);
  }
  return next;
}

function rangeIsCurrent(period: Period, anchor: Date): boolean {
  const now = new Date();
  if (period === "day") return startOfDay(now).getTime() === startOfDay(anchor).getTime();
  if (period === "week") return startOfWeek(now).getTime() === startOfWeek(anchor).getTime();
  if (period === "month") return now.getFullYear() === anchor.getFullYear() && now.getMonth() === anchor.getMonth();
  return now.getFullYear() === anchor.getFullYear();
}

// ── Distribution chart data ───────────────────────────────────────────────────

interface BarDatum {
  label: string;
  fullLabel: string;
  minutes: number;
}

function buildChartData(period: Period, entries: GardenEntry[], range: PeriodRange): BarDatum[] {
  const distribute = (entry: GardenEntry, buckets: BarDatum[], step: "hour" | "day" | "month", bucketIndex: (date: Date) => number) => {
    const start = new Date(entry.startedAt ?? entry.plantedAt).getTime();
    const end = new Date(entry.endedAt ?? entry.plantedAt).getTime();
    // If timestamps are missing or invalid, bucket the entire entry by its plantedAt.
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      const fallback = new Date(entry.plantedAt);
      const index = bucketIndex(fallback);
      if (index >= 0 && index < buckets.length) {
        buckets[index].minutes += entry.durationMinutes;
      }
      return;
    }
    // For entries with valid start/end, distribute proportionally across buckets.
    // Cap the iteration to avoid infinite loops on pathological data.
    const elapsed = end - start;
    let cursor = start;
    let iterations = 0;
    const maxIterations = 1000;
    while (cursor < end && iterations < maxIterations) {
      iterations++;
      const date = new Date(cursor);
      const next = new Date(date);
      if (step === "hour") next.setHours(date.getHours() + 1, 0, 0, 0);
      else if (step === "day") next.setHours(24, 0, 0, 0);
      else {
        next.setMonth(date.getMonth() + 1, 1);
        next.setHours(0, 0, 0, 0);
      }
      const segmentEnd = Math.min(end, next.getTime());
      const index = bucketIndex(date);
      if (index >= 0 && index < buckets.length) {
        buckets[index].minutes += entry.durationMinutes * ((segmentEnd - cursor) / elapsed);
      }
      cursor = segmentEnd;
    }
  };
  if (period === "day") {
    const buckets = Array.from({ length: 24 }, (_, h) => ({
      label: String(h).padStart(2, "0"),
      fullLabel: `${String(h).padStart(2, "0")}:00`,
      minutes: 0,
    }));
    for (const e of entries) distribute(e, buckets, "hour", (date) => date.getHours());
    return buckets;
  }
  if (period === "week") {
    const buckets = WEEKDAY_SHORT.map((label) => ({ label, fullLabel: label, minutes: 0 }));
    for (const e of entries) distribute(e, buckets, "day", (date) => (date.getDay() + 6) % 7);
    return buckets;
  }
  if (period === "month") {
    const start = range.start;
    const daysInMonth = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
    const buckets = Array.from({ length: daysInMonth }, (_, i) => {
      const day = i + 1;
      const full = new Date(start.getFullYear(), start.getMonth(), day);
      return {
        label: String(day),
        fullLabel: full.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }),
        minutes: 0,
      };
    });
    for (const e of entries) distribute(e, buckets, "day", (date) => date.getFullYear() === start.getFullYear() && date.getMonth() === start.getMonth() ? date.getDate() - 1 : -1);
    return buckets;
  }
  const buckets = MONTH_SHORT.map((label) => ({ label, fullLabel: label, minutes: 0 }));
  for (const e of entries) distribute(e, buckets, "month", (date) => date.getFullYear() === range.start.getFullYear() ? date.getMonth() : -1);
  return buckets;
}

function labelStepFor(period: Period, len: number): number {
  if (period === "day") return 3;
  if (period === "month") return Math.max(1, Math.ceil(len / 7));
  return 1;
}

function formatMinutes(total: number): string {
  const rounded = Math.round(total * 100) / 100;
  const h = Math.floor(rounded / 60);
  const m = Math.round(rounded % 60);
  if (h === 0) return `${m}min`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

/** Formato estendido pt-BR para valores de um único dia: "55 minutos", "1 hora", "1 hora 5 minutos", "5 horas 45 minutos". */
function formatMinutesLong(total: number): string {
  const rounded = Math.round(total * 100) / 100;
  const h = Math.floor(rounded / 60);
  const m = Math.round(rounded % 60);
  if (h === 0) return m === 1 ? "1 minuto" : `${m} minutos`;
  const hours = h === 1 ? "1 hora" : `${h} horas`;
  if (m === 0) return hours;
  return `${hours} ${m === 1 ? "1 minuto" : `${m} minutos`}`;
}

// ── Bar chart ─────────────────────────────────────────────────────────────────

function DistributionChart({ data, labelStep, height = 168 }: { data: BarDatum[]; labelStep: number; height?: number }) {
  const reduced = useReducedMotion() ?? false;
  const maxMinutes = Math.max(1, ...data.map((d) => d.minutes));
  const peakIndex = data.findIndex((d) => d.minutes === maxMinutes);

  return (
    <div className="flex flex-col">
      <div className="flex items-end gap-[2px] sm:gap-1" style={{ height }}>
        {data.map((d, i) => {
          const pct = (d.minutes / maxMinutes) * 100;
          const isActive = d.minutes > 0;
          const isPeak = isActive && i === peakIndex;
          // LED accent: peak bar glows amber (same hue as the focus-total badge), the rest cyan.
          const accent = isPeak ? "#ffb86b" : "#71d4ff";
          const glowRGB = isPeak ? "255,184,107" : "113,212,255";
          const background = `linear-gradient(180deg, ${accent} 0%, rgba(${glowRGB},.55) 45%, rgba(${glowRGB},.12) 100%)`;
          const baseShadow = `0 0 14px -3px rgba(${glowRGB},.55), 0 10px 18px -10px rgba(6,16,32,.85), inset 0 1px 0 rgba(255,255,255,.25)`;
          const hoverShadow = `0 0 26px -2px rgba(${glowRGB},.75), 0 16px 26px -12px rgba(6,16,32,.9), inset 0 1px 0 rgba(255,255,255,.35)`;
          return (
            <div key={`${i}-${d.label}`} className="group relative flex h-full min-w-0 flex-1 flex-col items-center justify-end">
              <div className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-md border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2 py-1 text-[10px] opacity-0 shadow-xl backdrop-blur-md transition-all duration-200 group-hover:opacity-100 motion-reduce:transition-none">
                <span className="block origin-bottom scale-90 transition-transform duration-200 group-hover:scale-100 motion-reduce:transition-none motion-reduce:group-hover:scale-100">
                  <span className="font-semibold" style={{ color: isActive ? accent : undefined }}>{d.fullLabel}</span>
                  <span className="ml-1 font-normal text-[var(--text-muted)]">{formatMinutesLong(d.minutes)}</span>
                </span>
              </div>
              <motion.div
                key={`${i}-${d.label}`}
                initial={reduced ? { height: `${pct}%` } : { height: 0 }}
                animate={{ height: `${pct}%` }}
                transition={reduced ? undefined : { type: "spring", stiffness: 320, damping: 30, delay: i * 0.03 }}
                whileHover={reduced || !isActive ? undefined : { scaleX: 1.06, y: -2, boxShadow: hoverShadow }}
                className={`w-full max-w-[26px] rounded-t-[3px] ${isActive ? "cursor-pointer" : ""}`}
                style={{
                  background,
                  opacity: isActive ? 1 : 0.12,
                  boxShadow: isActive ? baseShadow : "none",
                  minHeight: isActive ? 6 : 0,
                }}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex">
        {data.map((d, i) => (
          <div
            key={`x-${i}`}
            className="flex-1 truncate text-center font-mono text-[9px] leading-tight text-[var(--text-faint)]"
            style={{ opacity: i % labelStep === 0 ? 1 : 0 }}
          >
            {d.label}
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function JardimPage() {
  const { loading } = useAuthRedirect({ ifGuest: "/" });
  const { user } = useAuth();
  const [entries, setEntries] = useState<GardenEntry[]>([]);
  const [gardenLoading, setGardenLoading] = useState(true);
  const [period, setPeriod] = useState<PeriodKey>("week");
  const [anchor, setAnchor] = useState(() => new Date());
  const [viewMode, setViewMode] = useState<"garden" | "list">("garden");
  const [selectedEntry, setSelectedEntry] = useState<GardenEntry | null>(null);
  const [gardenError, setGardenError] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [flyTarget, setFlyTarget] = useState<{ id: number; nonce: number } | null>(null);

  // Garden data is read from completed server-side focus sessions only.
  useEffect(() => {
    if (loading || !user) return;
    let cancelled = false;

    const load = async () => {
      try {
        setGardenError(false);
        const { entries: dbEntries } = await api.getGarden();
        if (!cancelled) setEntries(dbEntries);
      } catch {
        if (!cancelled) {
          setEntries([]);
          setGardenError(true);
        }
      } finally {
        if (!cancelled) setGardenLoading(false);
      }
    };

    load();
    return () => { cancelled = true; };
  }, [loading, user, reloadNonce]);

  // A click anywhere in the app's lists selects the energy and flies to its
  // tree in the 3D island (the island clicks fly the other way round).
  const selectFromList = (entry: GardenEntry) => {
    setSelectedEntry(entry);
    setFlyTarget({ id: entry.id, nonce: Date.now() });
  };


  const range = useMemo(() => (period === "all" ? null : getPeriodRange(period, anchor)), [period, anchor]);

  // Single source of truth: filter entries by plantedAt (session start time)
  // within the selected period. Both the counter/grid and the chart/total
  // derive from this same array so they can never disagree. "Tudo" shows
  // every energy ever planted.
  const periodEntries = useMemo(() => {
    if (period === "all" || !range) return entries;
    // Same selector used by the recap: plantedAt inside [start, end).
    return selectPlantedEnergies(entries, {
      start: range.start.toISOString(),
      end: range.end.toISOString(),
    });
  }, [entries, range, period]);

  // Total minutes is the sum of durationMinutes across all period entries.
  // Each entry's durationMinutes is already the fraction of the session
  // (split evenly across energies), so the sum equals the real focused time.
  // Round to avoid floating-point artifacts (e.g., 25.000000001).
  const totalMinutes = Math.round(periodEntries.reduce((sum, entry) => sum + Math.max(0, entry.durationMinutes), 0) * 100) / 100;

  // Chart data uses the same period entries, distributed by weekday/hour/month.
  const chartData = useMemo(() => (range ? buildChartData(period as Period, periodEntries, range) : []), [period, periodEntries, range]);
  const chartLabelStep = labelStepFor(period as Period, chartData.length);
  const isCurrent = range !== null && rangeIsCurrent(period as Period, anchor);

  const selectPeriod = (p: PeriodKey) => {
    setPeriod(p);
    setAnchor(new Date());
  };

  if (loading) return null;

  return (
    <AppShell>
      <main className="min-h-screen px-5 py-10 sm:px-8 lg:px-12">
        <div className="mx-auto max-w-3xl">
          <Header eyebrow="JARDIM" title="Meu jardim" />

          {gardenLoading && (
            <div className="panel p-12 flex flex-col items-center gap-3 text-center">
              <Leaf size={32} className="text-[var(--text-faint)] animate-pulse" />
              <p className="text-sm text-[var(--text-muted)]">Carregando seu jardim…</p>
            </div>
          )}

          {!gardenLoading && (
            <>
          {/* Period tabs */}
          <div className="mb-3 flex w-fit items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] p-1">
            {PERIOD_TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => selectPeriod(t.key)}
                className={`rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors ${
                  period === t.key
                    ? "bg-[var(--accent)] text-[var(--bg-primary)] shadow-[0_0_16px_-2px_var(--accent-glow)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text)]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* View mode toggle */}
          <div className="mb-6 flex justify-end">
            <div className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] p-1">
              <button
                type="button"
                onClick={() => setViewMode("garden")}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  viewMode === "garden"
                    ? "bg-[var(--accent)] text-[var(--bg-primary)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text)]"
                }`}
              >
                <Grid3X3 size={14} className="inline mr-1" />
                Jardim
              </button>
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  viewMode === "list"
                    ? "bg-[var(--accent)] text-[var(--bg-primary)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text)]"
                }`}
              >
                <List size={14} className="inline mr-1" />
                Lista
              </button>
            </div>
          </div>

          {/* Date navigator (hidden in "Tudo", which spans every period) */}
          {range && (
          <div className="mb-8 flex items-center justify-center gap-3">
            <button
              type="button"
              aria-label="Período anterior"
              onClick={() => setAnchor((a) => shiftAnchor(period as Period, a, -1))}
              className="grid h-9 w-9 place-items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--accent)]"
            >
              <ChevronLeft size={16} />
            </button>
            <div className="min-w-[180px] text-center font-mono text-sm font-semibold text-[var(--text-secondary)]">
              {range.label}
            </div>
            <button
              type="button"
              aria-label="Próximo período"
              onClick={() => setAnchor((a) => shiftAnchor(period as Period, a, 1))}
              className="grid h-9 w-9 place-items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--accent)]"
            >
              <ChevronRight size={16} />
            </button>
            {!isCurrent && (
              <button
                type="button"
                onClick={() => setAnchor(new Date())}
                className="rounded-lg border border-dashed border-[var(--border-strong)] px-2.5 py-1.5 text-[10px] font-semibold text-[var(--text-muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                Atual
              </button>
            )}
          </div>
          )}

          {/* Counters */}
          <div className="mb-8 grid grid-cols-2 gap-3">
            <div className="panel p-4 text-center">
              <div className="text-2xl font-mono font-bold text-[var(--accent)]">{periodEntries.length}</div>
              <div className="text-[10px] text-[var(--text-faint)] mt-0.5 uppercase tracking-wider">energias plantadas</div>
            </div>
            <div className="panel p-4 text-center">
              <div className="text-2xl font-mono font-bold text-[#ffb86b]">{formatMinutes(totalMinutes)}</div>
              <div className="text-[10px] text-[var(--text-faint)] mt-0.5 uppercase tracking-wider">tempo de foco</div>
            </div>
          </div>

          {/* Garden view: the 3D island, with the energies of the period listed below */}
          <motion.section variants={stagger} initial="hidden" animate="visible" className="mb-8">
            <div className="mb-3 flex items-center gap-2">
              <SpriteLine count={periodEntries.length} />
            </div>

            {gardenError ? (
              <div className="panel p-12 flex flex-col items-center gap-3 text-center">
                <Leaf size={32} className="text-[var(--text-faint)]" />
                <p className="text-sm text-[var(--text-muted)]">Não foi possível carregar seu jardim agora.</p>
                <button
                  type="button"
                  onClick={() => setReloadNonce((n) => n + 1)}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] px-4 py-2 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                >
                  Tentar novamente
                </button>
              </div>
            ) : viewMode === "garden" ? (
              <>
                <GardenIsland
                  entries={periodEntries}
                  allEntries={entries}
                  seed={user?.uid ?? "energyos"}
                  onEntryClick={setSelectedEntry}
                  flyTarget={flyTarget}
                />
                {periodEntries.length > 0 && (
                  <div className="mt-6">
                    <GardenTileList entries={periodEntries} onSelect={selectFromList} />
                  </div>
                )}
              </>
            ) : periodEntries.length === 0 ? (
              <div className="panel p-12 flex flex-col items-center gap-3 text-center">
                <Leaf size={32} className="text-[var(--text-faint)]" />
                <p className="text-sm text-[var(--text-muted)]">{EMPTY_TEXT[period]}</p>
                <p className="text-xs text-[var(--text-faint)]">Complete uma sessão de foco para plantar sua primeira energia.</p>
              </div>
            ) : (
              <GardenTileList entries={periodEntries} onSelect={selectFromList} />
            )}
          </motion.section>

          {/* Focused time distribution (needs a bounded period) */}
          {range && (
          <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }}>
            <div
              className="panel relative p-5 sm:p-6"
              style={{ boxShadow: "0 0 40px -16px rgba(113,212,255,.4), 0 0 0 1px rgba(113,212,255,.08)" }}
            >
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0"
                style={{ background: "radial-gradient(ellipse at 85% 0%, rgba(113,212,255,.1), transparent 55%)", borderRadius: "inherit" }}
              />
              <div className="relative mb-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Timer size={15} className="text-[var(--accent)]" />
                  <span className="eyebrow">DISTRIBUIÇÃO DE TEMPO FOCADO</span>
                </div>
                <div className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] px-2.5 py-1">
                  <Timer size={11} className="text-[#ffb86b]" />
                  <span className="font-mono text-[10px] font-bold text-[#ffb86b]">{formatMinutes(totalMinutes)}</span>
                </div>
              </div>
              <div className="relative">
                <DistributionChart data={chartData} labelStep={chartLabelStep} />
                <p className="mt-3 text-center text-[10px] text-[var(--text-faint)]">
                  {period === "day"
                    ? "Minutos de foco por hora do dia"
                    : period === "week"
                      ? "Minutos de foco por dia da semana"
                      : period === "month"
                        ? "Minutos de foco por dia do mês"
                        : "Minutos de foco por mês"}
                </p>
              </div>
            </div>
          </motion.section>
          )}
            </>
          )}

          {/* Entry detail popup */}
          <AnimatePresence>
            {selectedEntry && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
                onClick={() => setSelectedEntry(null)}
              >
                <motion.div
                  initial={{ scale: 0.9, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.9, opacity: 0 }}
                  className="panel max-w-sm w-full p-6"
                  onClick={(e) => e.stopPropagation()}
                >
                  {(() => {
                    const auraId = selectedEntry.auraId || selectedEntry.energyType;
                    const cfg = ENERGY_CONFIGS[auraId as EnergyType] ?? ENERGY_CONFIGS[selectedEntry.energyType as EnergyType];
                    if (!cfg) {
                      if (process.env.NODE_ENV !== "production") {
                        throw new Error(`Unknown garden energy type: ${auraId}`);
                      }
                      return null;
                    }
                    const isDead = isGardenDead(selectedEntry.status);
                    const auraStage: TimerGrowthStage | "die" = isDead ? "die" : "full";
                    const planted = new Date(selectedEntry.plantedAt);
                    const datetime = planted.toLocaleDateString("pt-BR", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    });
                    const isGrowing = selectedEntry.status === "growing";

                    return (
                      <>
                        <div className="flex flex-col items-center gap-4">
                          <div className="relative h-24 w-24">
                            <AuraStageImage
                              auraId={auraId}
                              stage={auraStage}
                              cfg={cfg}
                              label={cfg.label}
                              size={96}
                              style={{ width: "100%", height: "100%" }}
                            />
                          </div>

                          <div className="text-center">
                            <h3 className="text-lg font-bold" style={{ color: cfg.accent }}>
                              {cfg.label}
                            </h3>
                            <div className="mt-2 space-y-1">
                              <p className="text-sm text-[var(--text-muted)]">
                                Plantada em {datetime}
                              </p>
                              <p className="text-sm text-[var(--text-muted)]">
                                {selectedEntry.durationMinutes}min de foco
                              </p>
                              <div className="flex items-center justify-center gap-2 mt-2">
                                {isGrowing && (
                                  <span className="text-xs px-2 py-1 rounded-full bg-[var(--accent)] text-[var(--bg-primary)]">
                                    Crescendo...
                                  </span>
                                )}
                                {isDead && (
                                  <span className="text-xs px-2 py-1 rounded-full bg-slate-500/20 text-slate-300">
                                    🥀 Sessão abandonada
                                  </span>
                                )}
                                {selectedEntry.status === "alive" && (
                                  <span className="text-xs px-2 py-1 rounded-full bg-green-500/20 text-green-400">
                                    ✓ Completo
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <button
                            onClick={() => setSelectedEntry(null)}
                            className="mt-4 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] px-4 py-2 text-sm font-medium text-[var(--text)] hover:bg-[var(--bg-surface-active)] transition-colors"
                          >
                            Fechar
                          </button>
                        </div>
                      </>
                    );
                  })()}
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>
    </AppShell>
  );
}

function SpriteLine({ count }: { count: number }) {
  return (
    <>
      <Sprout size={15} className="text-[#6bffb8]" />
      <span className="eyebrow">PLANTADAS NO PERÍODO</span>
      <span className="ml-auto font-mono text-[10px] text-[var(--text-faint)]">{count}</span>
    </>
  );
}

/** The accessible list of the period's energies: name, date and minutes. */
function GardenTileList({ entries, onSelect }: { entries: GardenEntry[]; onSelect: (entry: GardenEntry) => void }) {
  return (
    <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5">
      {entries.map((entry) => {
        const auraId = entry.auraId || entry.energyType;
        const cfg = ENERGY_CONFIGS[auraId as EnergyType] ?? ENERGY_CONFIGS[entry.energyType as EnergyType];
        if (!cfg) {
          if (process.env.NODE_ENV !== "production") {
            throw new Error(`Unknown garden energy type: ${auraId}`);
          }
          return null;
        }
        const isDead = isGardenDead(entry.status);
        const auraStage: TimerGrowthStage | "die" = isDead ? "die" : "full";
        const planted = new Date(entry.plantedAt);
        const date = planted.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
        const datetime = planted.toLocaleDateString("pt-BR", {
          day: "2-digit",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });
        const isGrowing = entry.status === "growing";

        return (
          <motion.div
            key={entry.id}
            variants={fadeUp}
            className="group relative flex flex-col items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] p-3"
            style={{
              boxShadow: `0 0 16px -6px ${cfg.glow}`,
              opacity: isDead ? 0.6 : 1,
            }}
            onClick={() => onSelect(entry)}
          >
            {/* Status indicator */}
            {isGrowing && (
              <div className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-[var(--accent)] animate-pulse" />
            )}
            {isDead && (
              <div className="absolute -top-1 -right-1 text-xs">🥀</div>
            )}

            {/* Tooltip */}
            <div className="pointer-events-none absolute -top-2 left-1/2 z-20 hidden -translate-x-1/2 -translate-y-full flex-col items-center gap-0.5 whitespace-nowrap rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-2.5 py-1.5 text-center shadow-xl group-hover:flex">
              <span className="text-[10px] font-bold" style={{ color: cfg.accent }}>{cfg.label}</span>
              <span className="text-[9px] text-[var(--text-muted)]">plantada em {datetime}</span>
              <span className="text-[9px] text-[var(--text-faint)]">{entry.durationMinutes}min de foco</span>
              {isDead && <span className="text-[9px] text-red-400">Sessão abandonada</span>}
              {isGrowing && <span className="text-[9px] text-[var(--accent)]">Crescendo...</span>}
            </div>

            <div className="relative h-14 w-14">
              <AuraStageImage
                auraId={auraId}
                stage={auraStage}
                cfg={cfg}
                label={cfg.label}
                size={56}
                style={{ width: "100%", height: "100%" }}
              />
            </div>
            <span className="text-[10px] font-medium text-[var(--text-secondary)]" style={{ color: cfg.accent }}>
              {cfg.label}
            </span>
            <span className="text-[9px] text-[var(--text-faint)]">{date}</span>
            <span className="text-[9px] text-[var(--text-faint)]">{entry.durationMinutes}min</span>
          </motion.div>
        );
      })}
    </div>
  );
}
