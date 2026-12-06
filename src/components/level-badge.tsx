"use client";

import Image from "next/image";
import { getRankAsset, rankByTier, rankForLevel } from "@/lib/ranks";
import { levelFromXP } from "@/lib/xp-levels";

export type LevelBadgeSize = "xs" | "sm" | "md" | "lg" | "xl";

const SIZE_PX: Record<LevelBadgeSize, number> = {
  xs: 16,
  sm: 24,
  md: 40,
  lg: 64,
  xl: 88,
};

/** Derivative bucket per display size (keeps downloads tiny). */
function derivativeFor(px: number): 64 | 128 | 256 {
  return px <= 20 ? 64 : px <= 48 ? 128 : 256;
}

export function levelIconSrc(level: number, px: number): string {
  const tier = Math.min(Math.max(Math.floor(level) || 1, 1), 4);
  return `/Niveis/derivatives/nivel${tier}-${derivativeFor(px)}.webp`;
}

export function levelTitleFor(levelOrXP: number, isXP = false): string {
  const level = isXP ? levelFromXP(levelOrXP).level : Math.min(Math.max(Math.floor(levelOrXP) || 1, 1), 4);
  return rankByTier(rankForLevel(level)).name;
}

interface LevelBadgeProps {
  /** XP level 1-4 (from levelFromXP) or, with `xp`, derived automatically. */
  level?: number;
  /** Total XP — alternative to `level`; level is derived via levelFromXP. */
  xp?: number;
  size?: LevelBadgeSize;
  /** Soft accent glow behind the icon (default true for md+). */
  glow?: boolean;
  className?: string;
}

/**
 * Level icon (public/Niveis) with the rank title as alt text.
 * Fixed width/height — no layout shift. Respects reduced motion (static).
 */
export function LevelBadge({ level, xp, size = "md", glow, className }: LevelBadgeProps) {
  const resolved = xp !== undefined ? levelFromXP(xp).level : (level ?? 1);
  const tier = rankForLevel(resolved);
  const rank = rankByTier(tier);
  const px = SIZE_PX[size];
  const showGlow = glow ?? px >= 40;
  return (
    <span
      className={`relative inline-grid shrink-0 place-items-center ${className ?? ""}`}
      style={{ width: px, height: px }}
      title={`${rank.name} · Nível ${resolved}`}
    >
      {showGlow && (
        <span
          aria-hidden
          className="absolute inset-0 rounded-full"
          style={{ background: `radial-gradient(circle, ${rank.glow} 0%, transparent 68%)`, filter: "blur(6px)" }}
        />
      )}
      <Image
        src={getRankAsset(rank.id)}
        alt={`Ícone do nível ${rank.name}`}
        width={px}
        height={px}
        unoptimized={false}
        className="relative h-full w-full object-contain"
        style={{ filter: `drop-shadow(0 0 ${px >= 64 ? 10 : 4}px ${rank.glow})` }}
      />
    </span>
  );
}
