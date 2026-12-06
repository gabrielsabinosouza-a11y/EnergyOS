"use client";

import { useMemo } from "react";
import Image from "next/image";
import { motion, useReducedMotion } from "framer-motion";
import { levelFromXP } from "@/lib/xp-levels";
import { getRank, getRankAsset, rankByTier, type RankTier, type UserXP } from "@/lib/ranks";
import { XpProgressBar, xpProgress } from "@/components/xp-progress-bar";
import { RankBadgeFromData } from "@/components/rank-badge";

interface LevelCardProps {
  xp: UserXP | null;
  unlockedAchievements: number;
  totalAchievements: number;
  loading?: boolean;
  maxRankTier?: RankTier;
  seenRankTier?: RankTier;
  markSeen?: (tier: RankTier) => void | Promise<void>;
  showCelebration?: boolean;
}

/**
 * Premium level/rank card for the profile header.
 * 3D emblem medallion (PNG artwork from /Niveis), rank name, level,
 * real XP progress bar and next-rank milestone. The legacy RankBadge stays
 * mounted inside a clipped wrapper purely for the rank-up celebration
 * overlay — it renders no visible UI.
 */
export function LevelCard({
  xp,
  unlockedAchievements,
  totalAchievements,
  loading,
  maxRankTier,
  seenRankTier,
  markSeen,
  showCelebration = true,
}: LevelCardProps) {
  const reduced = useReducedMotion() ?? false;
  const totalXP = xp?.totalXP ?? 0;
  const info = useMemo(() => levelFromXP(totalXP), [totalXP]);
  const progress = useMemo(() => xpProgress(totalXP), [totalXP]);
  const calculatedTier = getRank({
    level: info.level,
    unlockedAchievements,
    totalAchievements,
  }).tier;
  const tier = (maxRankTier ? Math.max(calculatedTier, maxRankTier) : calculatedTier) as RankTier;
  const rank = rankByTier(tier);
  const nextRank = tier < 4 ? rankByTier((tier + 1) as RankTier) : null;

  if (loading && !xp) {
    return (
      <div className="h-full min-h-[118px] w-full animate-pulse rounded-xl border border-white/[.07] bg-white/[.03]" />
    );
  }

  return (
    <div data-level-card className="relative flex h-full w-full min-w-0 flex-col">
      {/* celebration engine — visually clipped, overlay still renders */}
      {showCelebration && (
        <div
          aria-hidden
          className="pointer-events-none absolute h-px w-px overflow-hidden"
          style={{ clip: "rect(0 0 0 0)", clipPath: "inset(50%)" }}
        >
          <RankBadgeFromData
            xp={xp}
            unlockedAchievements={unlockedAchievements}
            totalAchievements={totalAchievements}
            size="sm"
            loading={loading}
            maxRankTier={maxRankTier}
            seenRankTier={seenRankTier}
            markSeen={markSeen}
          />
        </div>
      )}

      <motion.div
        initial={reduced ? false : { opacity: 0, y: 14, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
        whileHover={reduced ? undefined : { y: -3 }}
        className="relative mt-auto flex flex-1 flex-col justify-between overflow-hidden rounded-xl border p-3 backdrop-blur-md"
        style={{
          borderColor: `${rank.color}33`,
          background: `linear-gradient(150deg, ${rank.color}14 0%, rgba(8,20,32,.92) 45%, rgba(6,16,26,.95) 100%)`,
          boxShadow: `0 18px 40px -18px ${rank.glow}, inset 0 1px 0 rgba(255,255,255,.07)`,
        }}
      >
        {/* atmospheric top-light */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-24"
          style={{ background: `radial-gradient(ellipse at 50% -20%, ${rank.glow}, transparent 70%)` }}
        />

        <div className="relative flex items-center gap-3">
          {/* 3D emblem medallion */}
          <motion.div
            className="relative grid shrink-0 place-items-center"
            style={{ width: 56, height: 56 }}
            animate={reduced ? undefined : { y: [0, -4, 0] }}
            transition={reduced ? undefined : { duration: 4.5, repeat: Infinity, ease: "easeInOut" }}
            whileHover={reduced ? undefined : { rotateY: 10, rotateX: -6, scale: 1.05 }}
          >
            {/* conic ring */}
            <div
              aria-hidden
              className="absolute inset-0 rounded-full"
              style={{
                background: `conic-gradient(from 210deg, transparent 0%, ${rank.color} 30%, #67e8f9 50%, ${rank.color} 70%, transparent 100%)`,
                WebkitMask: "radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 1.5px))",
                mask: "radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 1.5px))",
                opacity: 0.85,
              }}
            />
            {/* aura */}
            <div
              aria-hidden
              className="absolute inset-[-18%] rounded-full"
              style={{ background: `radial-gradient(circle, ${rank.glow} 0%, transparent 65%)`, filter: "blur(10px)" }}
            />
            <div
              className="relative grid h-12 w-12 place-items-center rounded-full"
              style={{
                background: "radial-gradient(circle at 35% 30%, rgba(255,255,255,.14), rgba(4,12,20,.9) 70%)",
                boxShadow: `inset 0 2px 6px rgba(0,0,0,.65), 0 6px 18px -4px ${rank.glow}`,
              }}
            >
              <Image
                src={getRankAsset(rank.id)}
                alt={`Ícone do nível ${rank.name}`}
                width={40}
                height={40}
                className="object-contain"
                style={{ filter: `drop-shadow(0 0 8px ${rank.glow})` }}
              />
            </div>
          </motion.div>

          {/* info */}
          <div className="min-w-0 flex-1">
            <p
              className="font-display text-xs font-bold uppercase tracking-[.14em]"
              style={{ color: rank.color, textShadow: `0 0 14px ${rank.glow}` }}
            >
              {rank.name}
            </p>
            <p className="mt-0.5 text-[10px] leading-snug text-[var(--text-muted)]">
              Nível {info.level}
              {progress.isMax ? " · Nível máximo" : ` · ${progress.remaining.toLocaleString("pt-BR")} XP para ${progress.nextRankName ?? "o próximo"}`}
            </p>
          </div>
        </div>

        {/* progress */}
        <div className="relative mt-2.5">
          <XpProgressBar totalXP={totalXP} variant="profile" />
          <div className="mt-1 flex items-center justify-between gap-2 text-[9px] text-[var(--text-muted)]">
            <span className="whitespace-nowrap font-mono tabular-nums">
              {totalXP.toLocaleString("pt-BR")} / {progress.isMax ? "MAX" : levelFromXP(totalXP).nextThreshold!.toLocaleString("pt-BR")} XP
            </span>
            {nextRank ? (
              <span className="inline-flex shrink-0 items-center gap-1 uppercase tracking-[.08em]">
                Próximo:
                <LevelChip rank={nextRank} />
              </span>
            ) : (
              <span className="uppercase tracking-[.12em] text-amber-200/90">Nível máximo</span>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
}

function LevelChip({ rank }: { rank: ReturnType<typeof rankByTier> }) {
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[8px] font-semibold"
      style={{ borderColor: `${rank.color}44`, color: rank.color, background: `${rank.color}14` }}
    >
      {rank.name}
    </span>
  );
}
