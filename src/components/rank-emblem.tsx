"use client";

import { useState, type CSSProperties } from "react";
import Image from "next/image";
import { getRankImage, type RankDef, type RankId } from "@/lib/ranks";

interface RankEmblemProps {
  rank: RankDef;
  /** Rendered width/height in px (square). */
  size: number;
  className?: string;
  style?: CSSProperties;
  priority?: boolean;
  loading?: "eager" | "lazy";
}

/**
 * Rank emblem from public/Niveis, identical in every surface (LevelCard,
 * RankBadge, LevelBadge/sidebar). If the file for a rank is missing, renders
 * a neutral medallion with the rank glyph instead of crashing, and warns in
 * development.
 */
export function RankEmblem({ rank, size, className, style, priority, loading }: RankEmblemProps) {
  const [failedRankId, setFailedRankId] = useState<RankId | null>(null);
  const failed = failedRankId === rank.id;

  if (failed) {
    return (
      <span
        role="img"
        aria-label={`Emblema ${rank.name}`}
        className={`grid place-items-center rounded-full ${className ?? ""}`}
        style={{
          width: size,
          height: size,
          background: `radial-gradient(circle at 35% 30%, ${rank.color}55, ${rank.color}22 70%)`,
          color: rank.color,
          fontSize: Math.round(size * 0.5),
          lineHeight: 1,
          ...style,
        }}
      >
        {rank.fallbackGlyph}
      </span>
    );
  }

  return (
    <Image
      src={getRankImage(rank.id)}
      alt={`Ícone do nível ${rank.name}`}
      width={size}
      height={size}
      priority={priority}
      loading={loading}
      className={`object-contain ${className ?? ""}`}
      style={style}
      onError={() => {
        if (process.env.NODE_ENV !== "production") {
          console.warn(`[ranks] Emblem image missing for rank "${rank.id}": ${getRankImage(rank.id)}`);
        }
        setFailedRankId(rank.id);
      }}
    />
  );
}
