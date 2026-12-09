"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { useLanguage } from "@/lib/language-context";
import {
  SLEEP_BUCKETS,
  NO_CHECKIN_COLOR,
  FOCUS_GREEN,
  FOCUS_GREEN_DEEP,
  hasSleepCheckin,
  monotonePath,
  niceTicks,
  formatDayMonth,
  formatFullDayPtBr,
  chartSummary,
  bucketDef,
  type SonoDay,
} from "@/lib/sono";

export type SonoRange = 7 | 30;

const HEIGHT = 268;
const PAD = { top: 16, right: 14, bottom: 30, left: 46 };

interface TooltipState {
  index: number;
  /** posição do alvo (centro da barra, topo) em px dentro do container */
  cx: number;
  cy: number;
}

/** Segmented toggle 7 dias | 30 dias (mono, ativo destacado). */
export function SonoRangeToggle({ range, onRangeChange }: { range: SonoRange; onRangeChange: (r: SonoRange) => void }) {
  const { t } = useLanguage();
  return (
    <div
      role="tablist"
      aria-label={t("sono.chartPeriod", "Período do gráfico")}
      className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] p-0.5 font-mono text-[11px]"
    >
      {([7, 30] as const).map((r) => (
        <button
          key={r}
          role="tab"
          aria-selected={range === r}
          onClick={() => onRangeChange(r)}
          className={`rounded-[7px] px-3 py-1.5 font-medium transition-colors ${
            range === r
              ? "bg-[var(--accent-bg)] text-[var(--accent)] shadow-[inset_0_0_0_1px_var(--accent-glow)]"
              : "text-[var(--text-muted)] hover:text-[var(--text)]"
          }`}
        >
          {r} {t("sono.days", "dias")}
        </button>
      ))}
    </div>
  );
}

export function SonoTrendChart({
  days,
  range,
}: {
  days: readonly SonoDay[];
  range: SonoRange;
}) {
  const reduced = useReducedMotion() ?? false;
  const { t } = useLanguage();
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const gradPrefix = useId().replace(/:/g, "");

  // mede largura (responsivo)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => setWidth(Math.max(240, el.clientWidth));
    const ro = new ResizeObserver(update);
    ro.observe(el); // dispara com o tamanho inicial
    return () => ro.disconnect();
  }, []);

  const visible = useMemo(() => days.slice(Math.max(0, days.length - range)), [days, range]);
  const n = visible.length;

  const summary = useMemo(() => chartSummary(visible), [visible]);

  const plotW = Math.max(60, width - PAD.left - PAD.right);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const baselineY = PAD.top + plotH;

  const maxFocus = visible.reduce((m, d) => Math.max(m, d.focusMinutes), 0);
  const ticks = niceTicks(maxFocus, 4);
  const yMax = ticks[ticks.length - 1] || 1;

  const xAt = (i: number) => PAD.left + (i + 0.5) * (plotW / Math.max(1, n));
  const yAt = (v: number) => PAD.top + plotH - (v / yMax) * plotH;

  const slot = plotW / Math.max(1, n);
  const barW = Math.max(3, Math.min(slot * 0.56, 34));

  const points = visible.map((d, i) => ({ x: xAt(i), y: yAt(d.focusMinutes) }));
  const linePath = monotonePath(points);
  const areaPath = useMemo(() => {
    if (points.length === 0) return "";
    const first = points[0];
    const last = points[points.length - 1];
    return `${linePath} L ${last.x} ${baselineY} L ${first.x} ${baselineY} Z`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linePath, baselineY]);

  // espaçamento dos rótulos do eixo X (30 dias + telas estreitas → afina)
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(3, Math.floor(plotW / 46))));

  const replayKey = `${range}-${n}-${visible[0]?.date ?? ""}-${visible[n - 1]?.date ?? ""}-${Math.round(maxFocus)}`;

  /* ── tooltip ── */
  const TIP_W = 216;
  const TIP_H = 132;
  const active = tooltip ? visible[tooltip.index] : null;
  const tipLeft = tooltip ? Math.max(6, Math.min(tooltip.cx - TIP_W / 2, width - TIP_W - 6)) : 0;
  const tipTop = tooltip ? Math.max(6, Math.min(tooltip.cy - TIP_H - 12, HEIGHT - TIP_H - 6 + 40)) : 0;

  function showTip(index: number) {
    const d = visible[index];
    if (!d) return;
    const barTop = yAt(d.focusMinutes);
    setTooltip({ index, cx: xAt(index), cy: barTop });
  }

  const rangeId = `sonoFocusArea-${gradPrefix}`;

  return (
    <div>
      <p className="sr-only" aria-live="polite">{summary}</p>

      <div ref={containerRef} className="relative w-full" style={{ height: HEIGHT + 40 }}>
        <svg
          width={width}
          height={HEIGHT}
          viewBox={`0 0 ${width} ${HEIGHT}`}
          role="img"
          aria-label={summary}
          className="block w-full"
        >
          <defs>
            {/* gradiente vertical verde suave sob a linha */}
            <linearGradient id={rangeId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={FOCUS_GREEN} stopOpacity={0.28} />
              <stop offset="100%" stopColor={FOCUS_GREEN} stopOpacity={0} />
            </linearGradient>
            {/* gradiente vertical por bucket */}
            {SLEEP_BUCKETS.map((b) => (
              <linearGradient key={b.id} id={`sonoBar-${gradPrefix}-${b.id}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={b.color} stopOpacity={1} />
                <stop offset="100%" stopColor={b.colorDeep} stopOpacity={0.85} />
              </linearGradient>
            ))}
            {/* brilho ao pairar */}
            <filter id={`sonoGlow-${gradPrefix}`} x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="3" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* grade + ticks Y */}
          {ticks.map((t) => {
            const y = yAt(t);
            return (
              <g key={t}>
                <line
                  x1={PAD.left}
                  x2={PAD.left + plotW}
                  y1={y}
                  y2={y}
                  stroke="var(--border-subtle)"
                  strokeDasharray="3 4"
                  strokeWidth={1}
                />
                <text
                  x={PAD.left - 8}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-[var(--text-muted)] font-mono"
                  style={{ fontSize: 10 }}
                >
                  {t}
                </text>
              </g>
            );
          })}

          {/* eixo base */}
          <line x1={PAD.left} x2={PAD.left + plotW} y1={baselineY} y2={baselineY} stroke="var(--border)" strokeWidth={1} />

          {/* área verde sob a linha */}
          {n > 0 && (
            <motion.path
              key={`area-${replayKey}`}
              d={areaPath}
              fill={`url(#${rangeId})`}
              initial={reduced ? { opacity: 1 } : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: reduced ? 0 : 0.7, delay: reduced ? 0 : n * 0.025 + 0.15, ease: "easeOut" }}
            />
          )}

          {/* barras */}
          {visible.map((d, i) => {
            const h = Math.max(0, baselineY - yAt(d.focusMinutes));
            const x = xAt(i) - barW / 2;
            const y = baselineY - h;
            const bucket = bucketDef(d.sleepBucket);
            const checkin = hasSleepCheckin(d);
            const isActive = tooltip?.index === i;
            const hoverProps = {
              onMouseEnter: () => showTip(i),
              onMouseLeave: () => setTooltip((t) => (t?.index === i ? null : t)),
              onFocus: () => showTip(i),
              onBlur: () => setTooltip((t) => (t?.index === i ? null : t)),
            };
            const common = {
              x,
              width: barW,
              rx: Math.min(4, barW / 2),
              ry: Math.min(4, barW / 2),
            };
            return (
              <motion.g
                key={`bar-${replayKey}-${d.date}`}
                style={{ cursor: "pointer", outline: "none" }}
                filter={isActive ? `url(#sonoGlow-${gradPrefix})` : undefined}
                tabIndex={0}
                role="button"
                aria-label={dayAriaLabel(d, t)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); showTip(i); }
                  if (e.key === "Escape") setTooltip(null);
                }}
                {...hoverProps}
              >
                {/* guide line */}
                {isActive && (
                  <line
                    x1={xAt(i)}
                    x2={xAt(i)}
                    y1={PAD.top}
                    y2={baselineY}
                    stroke="var(--border-strong)"
                    strokeWidth={1}
                    strokeDasharray="0"
                  />
                )}
                {checkin ? (
                  <motion.rect
                    {...common}
                    fill={`url(#sonoBar-${gradPrefix}-${bucket!.id})`}
                    initial={reduced ? { y, height: h } : { y: baselineY, height: 0 }}
                    animate={{ y, height: h }}
                    transition={{ duration: reduced ? 0 : 0.55, delay: reduced ? 0 : i * 0.025, ease: [0.16, 1, 0.3, 1] }}
                  />
                ) : (
                  <motion.rect
                    {...common}
                    fill="transparent"
                    stroke={NO_CHECKIN_COLOR}
                    strokeWidth={1.25}
                    strokeDasharray="3 3"
                    initial={reduced ? { y, height: h } : { y: baselineY, height: 0 }}
                    animate={{ y: h > 2 ? y : baselineY - 3, height: h > 2 ? h : 3 }}
                    transition={{ duration: reduced ? 0 : 0.55, delay: reduced ? 0 : i * 0.025, ease: [0.16, 1, 0.3, 1] }}
                  />
                )}
              </motion.g>
            );
          })}

          {/* linha verde monotone */}
          {n > 0 && (
            <motion.path
              key={`line-${replayKey}`}
              d={linePath}
              fill="none"
              stroke={FOCUS_GREEN}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={reduced ? { pathLength: 1, opacity: 1 } : { pathLength: 0, opacity: 0 }}
              animate={{ pathLength: 1, opacity: 1 }}
              transition={{ duration: reduced ? 0 : 0.85, delay: reduced ? 0 : n * 0.025 + 0.1, ease: [0.16, 1, 0.3, 1] }}
              style={{ filter: `drop-shadow(0 0 4px ${FOCUS_GREEN_DEEP})` }}
            />
          )}

          {/* pontos no topo + rótulos X */}
          {visible.map((d, i) => {
            const showLabel = i % labelEvery === 0 || i === n - 1;
            return (
              <g key={`x-${d.date}`} aria-hidden>
                <circle cx={xAt(i)} cy={yAt(d.focusMinutes)} r={2.2} fill={FOCUS_GREEN} opacity={0.9} />
                {showLabel && (
                  <text
                    x={xAt(i)}
                    y={HEIGHT - 10}
                    textAnchor="middle"
                    className="fill-[var(--text-muted)] font-mono"
                    style={{ fontSize: n > 14 ? 9 : 10 }}
                  >
                    {formatDayMonth(d.date)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>

        {/* tooltip HTML (nunca ultrapassa o card) */}
        {active && tooltip && (
          <motion.div
            role="tooltip"
            initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1, left: tipLeft, top: tipTop }}
            transition={{ duration: reduced ? 0 : 0.14, ease: "easeOut" }}
            className="pointer-events-none absolute z-20 w-[216px] rounded-xl border border-[var(--border)] bg-[rgba(7,17,31,0.96)] p-3 shadow-2xl backdrop-blur-md"
            style={{ left: tipLeft, top: tipTop }}
          >
            <p className="mb-2 font-mono text-[11px] lowercase text-[var(--text)]">{formatFullDayPtBr(active.date)}</p>
            <div className="space-y-1.5 text-[11px]">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--text-muted)]">{t("sono.sleep", "Sono")}</span>
                {hasSleepCheckin(active) ? (
                  <span className="font-mono font-medium" style={{ color: bucketDef(active.sleepBucket)!.color }}>
                    {active.sleepLabel}
                  </span>
                ) : (
                  <span className="font-mono text-[var(--text-muted)]">{t("sono.noCheckin", "Sem check-in")}</span>
                )}
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--text-muted)]">{t("sono.focus", "Foco")}</span>
                <span className="font-mono font-medium text-[var(--text)]">{active.focusMinutes} min</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--text-muted)]">{t("sono.habits", "Hábitos")}</span>
                <span className="font-mono font-medium text-[var(--text)]">{active.habitsDone} {t("sono.of", "de")} {active.habitsTotal}</span>
              </div>
            </div>
          </motion.div>
        )}
      </div>

      {/* legenda */}
      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-[var(--text-muted)]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ background: FOCUS_GREEN }} /> {t("sono.focusMinutes", "Minutos de foco")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full border border-dashed" style={{ borderColor: NO_CHECKIN_COLOR }} /> {t("sono.noSleepCheckin", "Sem check-in de sono")}
        </span>
        <span className="mx-1 hidden h-3 w-px bg-[var(--border)] sm:inline-block" aria-hidden />
        {SLEEP_BUCKETS.map((b) => (
          <span key={b.id} className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: `linear-gradient(180deg, ${b.color}, ${b.colorDeep})` }} />
            {b.label}
          </span>
        ))}
      </div>
    </div>
  );
}

function dayAriaLabel(d: SonoDay, t: (key: string, fallback: string) => string): string {
  const sleep = hasSleepCheckin(d) ? (d.sleepLabel ?? t("sono.withCheckin", "com check-in")) : t("sono.noSleepCheckin", "Sem check-in de sono");
  return `${formatFullDayPtBr(d.date)}. ${t("sono.sleep", "Sono")}: ${sleep}. ${t("sono.focus", "Foco")}: ${d.focusMinutes} min. ${t("sono.habits", "Hábitos")}: ${d.habitsDone} ${t("sono.of", "de")} ${d.habitsTotal}.`;
}
