"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import Image from "next/image";
import { Check, X, Crown } from "lucide-react";
import {
  getRank,
  rankByTier,
  type GetRankResult,
  type RankDef,
  type RankTier,
  type UserXP,
} from "@/lib/ranks";

/** Tamanhos do badge. lg = ~80px emblema (desktop), sm = ícone pequeno (sidebar). */
export type RankBadgeSize = "sm" | "md" | "lg";

interface RankBadgeProps {
  /** Nível de XP atual (1-4). */
  level: number;
  /** Conquistas desbloqueadas. */
  unlockedAchievements: number;
  /** Total de conquistas disponíveis. */
  totalAchievements: number;
  /** Tamanho visual. */
  size?: RankBadgeSize;
  /** Se true, mostra um skeleton enquanto os dados carregam. */
  loading?: boolean;
  /** Callback opcional quando o rank sobe (novo tier > seen). */
  onRankUp?: (from: RankTier, to: RankTier, rank: RankDef) => void;
  /** Tier mais alto já atingido (para o rank exibido nunca descer). */
  maxRankTier?: RankTier;
  /** Tier mais alto já visto (para celebração). Se omitido, não celebra. */
  seenRankTier?: RankTier;
  /** Função para persistir o seen_rank_tier após a celebração ser exibida. */
  markSeen?: (tier: RankTier) => void | Promise<void>;
  /** Acessível: nome do usuário (opcional). */
  "aria-labelledby"?: string;
}

const SIZE_CONFIG: Record<RankBadgeSize, { emblem: number; gap: number; p: string }> = {
  sm: { emblem: 28, gap: 1.5, p: "px-2.5 py-1.5" },
  md: { emblem: 48, gap: 2, p: "px-3 py-2" },
  lg: { emblem: 84, gap: 3, p: "px-3.5 py-2.5" },
};

/** Emblema de fallback (medalha ornada em SVG) quando o PNG ainda não existe. */
function RankEmblemFallback({ rank, size, className }: { rank: RankDef; size: number; className?: string }) {
  const colors = {
    explorador: { ring: "#4ade80", center: "#22c55e" },
    aprendiz: { ring: "#71d4ff", center: "#38bdf8" },
    veterano: { ring: "#b69cff", center: "#a78bfa" },
    mestre: { ring: "#ffb86b", center: "#fb923c" },
  };
  const c = colors[rank.id as keyof typeof colors] ?? colors.mestre;
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 200 200"
      role="img"
      aria-label={`Emblema ${rank.name}`}
    >
      <defs>
        <radialGradient id={`grad-${rank.id}`} cx="50%" cy="50%" r="50%" fx="40%" fy="40%">
          <stop offset="0%" stopColor={c.center} stopOpacity={0.95} />
          <stop offset="60%" stopColor={c.ring} stopOpacity={0.85} />
          <stop offset="100%" stopColor={c.ring} stopOpacity={0.55} />
        </radialGradient>
        <filter id={`glow-${rank.id}`} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="6" result="blur" />
          <feComposite in="SourceGraphic" in2="blur" operator="over" />
        </filter>
      </defs>
      <path
        d="M100 15 C130 15 160 40 175 80 C185 115 170 145 145 155 C130 160 110 160 100 165 C90 160 70 160 55 155 C30 145 15 115 25 80 C40 40 70 15 100 15 Z"
        fill={`url(#grad-${rank.id})`}
        stroke={c.ring}
        strokeWidth="3"
        filter={rank.id === "mestre" ? `url(#glow-${rank.id})` : undefined}
      />
      <text
        x="100"
        y="115"
        textAnchor="middle"
        fontSize={size < 40 ? 48 : 64}
        fontFamily="serif"
        fill="#0b1016"
        fontWeight="bold"
        letterSpacing="-2"
      >
        {rank.fallbackGlyph}
      </text>
    </svg>
  );
}
export function RankBadge({
  level,
  unlockedAchievements,
  totalAchievements,
  size = "lg",
  loading = false,
  onRankUp,
  seenRankTier,
  markSeen,
  maxRankTier,
  "aria-labelledby": ariaLabelledBy,
}: RankBadgeProps) {
  const reduced = useReducedMotion() ?? false;
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [celebrating, setCelebrating] = useState(false);
  const [celebrationRank, setCelebrationRank] = useState<GetRankResult | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const shineRef = useRef<HTMLSpanElement>(null);
  const [emblemLoaded, setEmblemLoaded] = useState<boolean>(false);
  const result: GetRankResult = loading
    ? ({
        tier: 1 as RankTier,
        ...rankByTier(1),
        progressToNext: 0,
        nextRankName: "Aprendiz",
        achievementTier: 1,
        xpTier: 1,
        requirements: {
          level: { current: 1, needed: 1, met: true },
          achievements: { current: 0, needed: 0, met: true },
        },
      } as unknown as GetRankResult)
    : getRank({ level, unlockedAchievements, totalAchievements });

  const cfg = SIZE_CONFIG[size];

  // O rank exibido nunca desce abaixo do mais alto já atingido (maxRankTier).
  const displayTier = (maxRankTier ? Math.max(result.tier, maxRankTier) : result.tier) as RankTier;
  const displayRank = rankByTier(displayTier);
  const isMax = displayTier >= 4;
  const nextRank = isMax ? null : rankByTier((displayTier + 1) as RankTier);
  const ariaLabel = `Rank: ${displayRank.name}, nível ${result.xpTier}${loading ? ", carregando" : ""}`;

  useEffect(() => {
    if (loading || !seenRankTier || displayTier <= seenRankTier) return;
    const alreadySeen = seenRankTier >= displayTier;
    if (!alreadySeen) {
      setCelebrationRank(result);
      setCelebrating(true);
      onRankUp?.(seenRankTier, displayTier, displayRank);
    }
  }, [loading, seenRankTier, displayTier, result, displayRank, onRankUp]);

  async function handleCelebrationDismiss() {
    setCelebrating(false);
    setCelebrationRank(null);
    if (markSeen) {
      try { await markSeen(result.tier); } catch { /* best-effort */ }
    }
  }


  useEffect(() => {
    if (reduced || loading || !shineRef.current) return;
    const el = shineRef.current;
    let raf: number;
    function sweep() {
      el.style.opacity = "0";
      el.style.transform = "translateX(-120%)";
      void el.offsetHeight;
      el.style.transition = "all 0.7s ease";
      el.style.opacity = "0.55";
      el.style.transform = "translateX(220%)";
      raf = requestAnimationFrame(() => {
        setTimeout(() => {
          el.style.transition = "none";
          el.style.opacity = "0";
          el.style.transform = "translateX(-120%)";
          const next = 4000 + Math.random() * 5000;
          setTimeout(sweep, next);
        }, 700);
      });
    }
    sweep();
    return () => cancelAnimationFrame(raf);
  }, [reduced, loading]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && popoverOpen) setPopoverOpen(false);
    }
    function onClickOutside(e: MouseEvent) {
      if (
        popoverOpen &&
        btnRef.current &&
        !btnRef.current.contains(e.target as Node) &&
        !popoverRef.current?.contains(e.target as Node)
      ) {
        setPopoverOpen(false);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onClickOutside);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onClickOutside);
    };
  }, [popoverOpen]);

  if (loading) {
    return <RankBadgeSkeleton size={size} aria-label="Carregando rank…" />;
  }

  return (
    <div className="rank-badge-wrapper" style={{ position: "relative", display: "inline-block" }}>
      <button
        ref={btnRef}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={popoverOpen}
        aria-haspopup="true"
        id="rank-badge-button"
        onClick={() => setPopoverOpen((o) => !o)}
        onFocus={() => setPopoverOpen(true)}
        onBlur={() => setPopoverOpen(false)}
        className={`
          group relative inline-flex items-center gap-2 ${cfg.p}
          rounded-2xl border border-[var(--border-subtle)]
          bg-[var(--bg-surface)] shadow-[0_0_20px_-6px_rgba(0,0,0,0.5)]
          transition-all hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)]
          focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]
          focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-primary)]
        `}
        style={{
          boxShadow: `0 0 24px -4px ${displayRank.glow}`,
        }}
      >
        <div
          className="relative shrink-0 overflow-hidden"
          style={{ width: cfg.emblem, height: cfg.emblem, borderRadius: "50%" }}
        >
          <span
            ref={shineRef}
            className="absolute inset-0 rounded-full bg-gradient-to-r from-transparent via-white/20 to-transparent"
            style={{ transform: "translateX(-120%)", opacity: 0 }}
            aria-hidden
          />
          {displayRank.emblemPath && emblemLoaded ? (
            <Image
              src={displayRank.emblemPath}
              alt={`${displayRank.name} emblem`}
              width={cfg.emblem}
              height={cfg.emblem}
              priority={size === "lg"}
              loading={size === "lg" ? "eager" : "lazy"}
              className="block w-full h-full object-contain drop-shadow-[0_0_14px_rgba(0,0,0,0.45)]"
              onLoad={() => setEmblemLoaded(true)}
              onError={() => setEmblemLoaded(false)}
            />
          ) : null}
          {!displayRank.emblemPath || !emblemLoaded ? (
            <RankEmblemFallback rank={displayRank} size={cfg.emblem} className="block w-full h-full" />
          ) : null}
          <motion.div
            className="absolute inset-0 pointer-events-none"
            animate={{ y: [0, -4, 0] }}
            transition={{
              duration: 4,
              repeat: Infinity,
              ease: "easeInOut",
              ...(reduced ? { duration: 0 } : {}),
            }}
          />
        </div>

        <div className="min-w-0 flex flex-col">
          <div className="flex items-baseline gap-1.5">
            <span className="font-bold text-[var(--text)] leading-none">{displayRank.name}</span>
            {nextRank && !isMax && (
              <span className="text-[10px] font-mono text-[var(--text-muted)]">Nível {result.xpTier}</span>
            )}
          </div>
          {!isMax && nextRank ? (
            <div className="mt-1.5 w-full h-1.5 rounded-full border border-[var(--border)] bg-[var(--bg-surface-hover)] overflow-hidden">
              <motion.div
                className="h-full rounded-full"
                animate={{ width: `${result.progressToNext}%` }}
                transition={{ duration: 0.6, ease: "easeOut" }}
                style={{ background: `linear-gradient(90deg, ${displayRank.color}, ${displayRank.color}cc)` }}
              />
            </div>
          ) : null}
          {!isMax ? (
            <p className="mt-0.5 text-[10px] text-[var(--text-faint)] leading-tight">
              Próximo: {nextRank?.name}
            </p>
          ) : (
            <p className="mt-0.5 text-[10px] font-bold text-[var(--accent)]">Rank máximo</p>
          )}
        </div>
      </button>

      {popoverOpen && !isMax && (
        <RankPopover anchor={btnRef.current} result={result} rank={displayRank} onClose={() => setPopoverOpen(false)} />
      )}
      {popoverOpen && isMax && (
        <RankMaxPopover anchor={btnRef.current} rank={displayRank} onClose={() => setPopoverOpen(false)} />
      )}
      {celebrating && celebrationRank && (
        <RankUpCelebration
          rank={celebrationRank.rank}
          from={celebrationRank.xpTier}
          onDismiss={handleCelebrationDismiss}
        />
      )}
    </div>
  );
}

function RankBadgeSkeleton({ size, "aria-label": ariaLabel }: { size: RankBadgeSize; "aria-label": string }) {
  const cfg = SIZE_CONFIG[size];
  return (
    <div
      role="status"
      aria-label={ariaLabel}
      className={`inline-flex items-center gap-2 ${cfg.p} rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0`}
      style={{ width: cfg.emblem + 70, height: cfg.emblem + 16 }}
    >
      <span className="shrink-0 rounded-full bg-[var(--bg-surface-hover)]" style={{ width: cfg.emblem, height: cfg.emblem }} />
      <div className="flex flex-col gap-1.5">
        <span className="h-3 w-16 rounded bg-[var(--bg-surface-hover)] animate-pulse" />
        <span className="h-3 w-24 rounded bg-[var(--bg-surface-hover)] animate-pulse" />
        <span className="h-1.5 w-full rounded-full bg-[var(--bg-surface-hover)] animate-pulse" />
      </div>
    </div>
  );
}

function RankPopover({
  anchor,
  result,
  rank,
  onClose,
}: {
  anchor: HTMLElement | null;
  result: GetRankResult;
  rank: RankDef;
  onClose: () => void;
}) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const req = result.requirements;
  const tick = (met: boolean) => (
    <span className={met ? "text-green-400" : "text-red-400"} aria-hidden="true">
      {met ? <Check size={12} /> : <X size={12} />}
    </span>
  );
  const rect = anchor?.getBoundingClientRect();
  return (
    <div
      ref={popoverRef}
      className="z-50 absolute mt-2 rounded-xl border border-[var(--border)] bg-[var(--bg-primary)] p-3 shadow-2xl shadow-black/60 text-sm"
      style={{
        left: rect ? rect.left : 0,
        top: rect ? rect.bottom + 8 : 0,
        minWidth: "210px",
      }}
    >
      <div className="mb-2 flex items-center gap-2">
        <span className="font-bold text-[var(--text)]">Próximo: {result.nextRankName}</span>
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[var(--text-muted)]">Nível {req.level.current}/{req.level.needed}</span>
          {tick(req.level.met)}
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[var(--text-muted)]">Conquistas {req.achievements.current}/{req.achievements.needed}</span>
          {tick(req.achievements.met)}
        </div>
      </div>
      <p className="mt-2 text-[10px] text-[var(--text-faint)]">
        O seu rank é o menor entre nível de XP e conquistas.
      </p>
      <button
        type="button"
        onClick={onClose}
        className="mt-2 w-full rounded-lg bg-[var(--accent)] px-2 py-1 text-[10px] font-bold text-black disabled:opacity-50"
      >
        Fechar
      </button>
    </div>
  );
}

function RankMaxPopover({
  anchor,
  rank,
  onClose,
}: {
  anchor: HTMLElement | null;
  rank: RankDef;
  onClose: () => void;
}) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const rect = anchor?.getBoundingClientRect();
  return (
    <div
      ref={popoverRef}
      className="z-50 absolute mt-2 rounded-xl border border-[var(--border)] bg-[var(--bg-primary)] p-3 shadow-2xl shadow-black/60 text-sm"
      style={{
        left: rect ? rect.left : 0,
        top: rect ? rect.bottom + 8 : 0,
        minWidth: "180px",
      }}
    >
      <div className="mb-2 flex items-center gap-2">
        <Crown size={14} className="text-[var(--orange)]" />
        <span className="font-bold text-[var(--text)]">Rank máximo</span>
      </div>
      <p className="text-[10px] text-[var(--text-muted)]">
        Você já alcançou o topo: <span className="font-bold text-[var(--text)]">{rank.name}</span>. Continue focando!
      </p>
      <button
        type="button"
        onClick={onClose}
        className="mt-2 w-full rounded-lg bg-[var(--accent)] px-2 py-1 text-[10px] font-bold text-black"
      >
        Fechar
      </button>
    </div>
  );
}

function RankUpCelebration({
  rank,
  from,
  onDismiss,
}: {
  rank: RankDef;
  from: RankTier;
  onDismiss: () => void;
}) {
  const reduced = useReducedMotion() ?? false;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Novo rank alcançado"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.9 }}
        transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 300, damping: 26 }}
        className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--bg-primary)] p-6 shadow-2xl shadow-black/70 text-center"
      >
        <div
          className="mb-4 inline-flex items-center justify-center rounded-full"
          style={{
            width: 80,
            height: 80,
            boxShadow: `0 0 32px -4px ${rank.glow}`,
            background: `radial-gradient(circle at 40% 40%, ${rank.color}22, transparent 70%)`,
          }}
        >
          <RankEmblemFallback rank={rank} size={64} className="block" />
        </div>
        <h2 className="mb-1 font-display text-xl font-bold text-[var(--text)]">
          Novo rank: <span style={{ color: rank.color }} className="font-bold">{rank.name}</span>!
        </h2>
        <p className="mb-5 text-sm text-[var(--text-muted)]">
          Você evoluiu de {rankByTier(from).name} para {rank.name}. Continue focando para subir ainda mais.
        </p>
        <button
          type="button"
          onClick={onDismiss}
          className="w-full rounded-lg bg-[var(--accent)] px-4 py-2 font-bold text-black shadow-[0_0_20px_rgba(113,212,255,0.3)] hover:bg-[var(--accent)]/90"
        >
          Incrível!
        </button>
      </motion.div>
    </div>
  );
}

/**
 * Convenience wrapper: recebe UserXP + contagem de conquistas (dados já
 * carregados na página) e renderiza o badge. Usado no perfil e na sidebar.
 */
export function RankBadgeFromData({
  xp,
  unlockedAchievements,
  totalAchievements,
  ...rest
}: {
  xp: UserXP | null;
  unlockedAchievements: number;
  totalAchievements: number;
} & Omit<RankBadgeProps, "level" | "unlockedAchievements" | "totalAchievements">) {
  return (
    <RankBadge
      level={xp?.level ?? 1}
      unlockedAchievements={unlockedAchievements}
      totalAchievements={totalAchievements}
      {...rest}
    />
  );
}
