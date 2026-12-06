"use client";

import { useMemo } from "react";
import { useReducedMotion } from "framer-motion";
import { levelFromXP } from "@/lib/xp-levels";
import { rankByTier, rankForLevel } from "@/lib/ranks";

const SEGMENTS = 24;

/** Accent gradient per level tier (bronze/cyan, silver/blue, gold/purple, prismatic). */
const LEVEL_GRADIENTS: Record<number, string> = {
  1: "linear-gradient(90deg,#b45309,#22d3ee)",
  2: "linear-gradient(90deg,#94a3b8,#3b82f6)",
  3: "linear-gradient(90deg,#d4a017,#8b5cf6)",
  4: "linear-gradient(90deg,#8b5cf6,#22d3ee,#f0abfc)",
};

interface XpProgressInfo {
  level: number;
  label: string;
  pct: number;
  intoLevel: number;
  needed: number;
  remaining: number;
  isMax: boolean;
  rankName: string;
  nextRankName: string | null;
}

/** Shared level-progress math — same numbers as the header XP dropdown. */
export function xpProgress(totalXP: number): XpProgressInfo {
  const info = levelFromXP(totalXP);
  const xp = Math.max(0, Math.floor(totalXP));
  const isMax = info.nextThreshold === null;
  const span = isMax ? 1 : info.nextThreshold! - info.thresholdStart;
  const into = isMax ? span : xp - info.thresholdStart;
  const pct = isMax ? 100 : Math.min(100, Math.max(0, (into / span) * 100));
  const rank = rankByTier(rankForLevel(info.level));
  const next = rank.nextRankId ? rankByTier(rankForLevel(info.level + 1)) : null;
  return {
    level: info.level,
    label: info.label,
    pct,
    intoLevel: into,
    needed: span,
    remaining: isMax ? 0 : info.nextThreshold! - xp,
    isMax,
    rankName: rank.name,
    nextRankName: next?.name ?? null,
  };
}

interface XpProgressBarProps {
  totalXP: number;
  variant?: "profile" | "header" | "sidebar";
  className?: string;
  /** Show the "faltam X XP" caption under the bar. */
  showCaption?: boolean;
}

/**
 * LED-segmented XP progress bar. Dark glass track, gradient fill in the
 * level's accent colors, shimmer sweep, glowing pulsing tip, aria progressbar.
 * Reduced motion → static fill, no shimmer/tip animation.
 */
export function XpProgressBar({ totalXP, variant = "profile", className, showCaption }: XpProgressBarProps) {
  const reduced = useReducedMotion() ?? false;
  const p = useMemo(() => xpProgress(totalXP), [totalXP]);
  const height = variant === "profile" ? 10 : variant === "header" ? 8 : 6;
  const lit = Math.round((p.pct / 100) * SEGMENTS);
  const nearMax = !p.isMax && p.pct >= 90;
  const gradient = LEVEL_GRADIENTS[Math.min(p.level, 4)] ?? LEVEL_GRADIENTS[1];
  const ariaText = p.isMax
    ? `Nível máximo ${p.rankName}, ${totalXP.toLocaleString("pt-BR")} XP`
    : `${totalXP.toLocaleString("pt-BR")} de ${levelFromXP(totalXP).nextThreshold!.toLocaleString("pt-BR")} XP, faltam ${p.remaining.toLocaleString("pt-BR")} para ${p.nextRankName ?? "o próximo nível"}`;

  return (
    <div className={className}>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(p.pct)}
        aria-valuetext={ariaText}
        aria-label={`Progresso de XP — Nível ${p.level} ${p.rankName}`}
        className="relative w-full overflow-hidden rounded-full border border-white/[.08] bg-[#050d14]/80 shadow-[inset_0_2px_6px_rgba(0,0,0,.6)]"
        style={{ height }}
      >
        {/* LED segments */}
        <div className="absolute inset-0 flex">
          {Array.from({ length: SEGMENTS }).map((_, i) => (
            <span
              key={i}
              className="h-full flex-1 border-r border-black/50 last:border-r-0"
              style={{
                background: i < lit ? "rgba(255,255,255,.06)" : "transparent",
                transition: reduced ? "none" : "background .3s",
              }}
            />
          ))}
        </div>
        {/* Fill */}
        <div
          className="absolute inset-y-0 left-0 rounded-full"
          style={{
            width: `${p.pct}%`,
            background: `var(--xp-progress-gradient, ${gradient})`,
            boxShadow: "var(--xp-progress-glow, 0 0 8px rgba(103,232,249,.35))",
            transition: reduced ? "none" : "width .8s cubic-bezier(.22,1,.36,1)",
          }}
        >
          {!reduced && (
            <span
              aria-hidden
              className="absolute inset-0 animate-[xp-shimmer_2.8s_ease-in-out_infinite]"
              style={{ background: "linear-gradient(110deg,transparent 30%,rgba(255,255,255,.5) 50%,transparent 70%)", backgroundSize: "200% 100%" }}
            />
          )}
          {/* LED tip */}
          {!p.isMax && !reduced && (
            <span
              aria-hidden
              className={`absolute top-1/2 h-[180%] w-[3px] -translate-y-1/2 rounded-full ${nearMax ? "animate-pulse" : ""}`}
              style={{
                left: "calc(100% - 2px)",
                background: "#fff",
                boxShadow: `0 0 8px 2px rgba(255,255,255,.8), 0 0 14px 4px ${nearMax ? "rgba(250,204,21,.7)" : "rgba(103,232,249,.55)"}`,
              }}
            />
          )}
        </div>
        {p.isMax && (
          <div className="absolute inset-0 rounded-full" style={{ background: "linear-gradient(110deg,transparent 40%,rgba(255,255,255,.18) 50%,transparent 60%)" }} />
        )}
      </div>
      {showCaption && (
        <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">
          {p.isMax
            ? `Nível máximo · ${totalXP.toLocaleString("pt-BR")} XP`
            : `${totalXP.toLocaleString("pt-BR")} / ${levelFromXP(totalXP).nextThreshold!.toLocaleString("pt-BR")} XP · faltam ${p.remaining.toLocaleString("pt-BR")} para ${p.nextRankName ?? "o próximo nível"}`}
          {nearMax && <span className="ml-1.5 font-semibold text-amber-200">· quase lá</span>}
        </p>
      )}
    </div>
  );
}
