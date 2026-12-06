/**
 * ── Sistema de Ranks (single source of truth) ──────────────────────────────
 *
 * Quatro ranks em ordem crescente: Explorador → Aprendiz → Veterano → Mestre.
 * O rank exibido é o MENOR de dois critérios:
 *   1. Nível de XP (nível 1 → tier 1, nível 2 → tier 2, nível 3 → tier 3,
 *      nível 4+ → tier 4).
 *   2. Percentual de conquistas desbloqueadas (0% → tier 1, 15% → tier 2,
 *      40% → tier 3, 75% → tier 4), arredondado para cima.
 *
 * O rank nunca cai abaixo do nível mais alto já atingido (max_rank_tier, no
 * banco). Uma celebração "rank-up" dispara quando o tier calculado excede o
 * último tier já visto (seen_rank_tier, no banco).
 *
 * Todos os textos estão em PT-BR. As cores/glow seguem a paleta do app
 * (variáveis CSS de globals.css) e o estilo de medalha com brilho usado nas
 * conquistas de "Destaques".
 */

import type { UserXP } from "@/types";

/** Re-exportado para consumidores (ex.: rank-badge). */
export type { UserXP };

/** IDs estáveis de cada rank. Nunca mude: usados como chave de imagem e CSS. */
export const RANK_IDS = {
  explorador: "explorador",
  aprendiz: "aprendiz",
  veterano: "veterano",
  mestre: "mestre",
} as const;

export type RankId = (typeof RANK_IDS)[keyof typeof RANK_IDS];
export type RankTier = 1 | 2 | 3 | 4;

/**
 * Maps rank ID to the emblem image file in public/Niveis.
 * Uses the pre-optimized webp derivatives (derivatives/nivel{tier}-256.webp)
 * — the original nivel{tier}.png files are 1-2.4 MB each, far too heavy for
 * the 16-84 px emblems in the UI.
 */
export function getRankImage(rank: RankId): string {
  const rankToLevel: Record<RankId, number> = {
    explorador: 1,
    aprendiz: 2,
    veterano: 3,
    mestre: 4,
  };
  const level = rankToLevel[rank] ?? 1;
  return `/Niveis/derivatives/nivel${level}-256.webp`;
}

/** Configuração de identidade de cada rank (emblema, cor, brilho, glifo de fallback). */
export interface RankDef {
  id: RankId;
  /** Nome exibido em PT-BR. */
  name: string;
  /** Cor principal do rank (usada no brilho, texto e barra de progresso). */
  color: string;
  /** Cor de brilho (box-shadow / glow). */
  glow: string;
  /** Glifo do emblema de fallback (SVG inline) quando o PNG ainda não existe. */
  fallbackGlyph: string;
  /** Nome do próximo rank (vazio no Mestre). */
  nextRankId?: RankId;
}

/** Nomes e cores alinhados com a sugestão: Explorador=teal-green, Aprendiz=blue,
 *  Veterano=purple, Mestre=gold/orange. */
export const RANKS: Record<RankId, RankDef> = {
  explorador: {
    id: RANK_IDS.explorador,
    name: "Explorador",
    color: "#4ade80",
    glow: "rgba(74,222,128,0.45)",
    fallbackGlyph: "🧭",
    nextRankId: RANK_IDS.aprendiz,
  },
  aprendiz: {
    id: RANK_IDS.aprendiz,
    name: "Aprendiz",
    color: "#71d4ff",
    glow: "rgba(113,212,255,0.45)",
    fallbackGlyph: "✦",
    nextRankId: RANK_IDS.veterano,
  },
  veterano: {
    id: RANK_IDS.veterano,
    name: "Veterano",
    color: "#b69cff",
    glow: "rgba(182,156,255,0.45)",
    fallbackGlyph: "🏅",
    nextRankId: RANK_IDS.mestre,
  },
  mestre: {
    id: RANK_IDS.mestre,
    name: "Mestre",
    color: "#ffb86b",
    glow: "rgba(255,184,107,0.5)",
    fallbackGlyph: "👑",
  },
} as const;
/** Ordem crescente dos ranks por tier. */
export const RANK_ORDER: readonly RankDef[] = [
  RANKS.explorador,
  RANKS.aprendiz,
  RANKS.veterano,
  RANKS.mestre,
];

/** Thresholds de conquista (percentual, arredondado para cima). Com 12 conquistas
 *  isso vira: 0 / 2 / 5 / 9 desbloqueadas. */
export const RANK_ACHIEVEMENT_THRESHOLDS_PCT: Record<RankTier, number> = {
  1: 0,
  2: 15,
  3: 40,
  4: 75,
};

/** Mapeamento de nível de XP para tier. Nível 4+ → tier 4 (Mestre). */
export function rankForLevel(level: number): RankTier {
  const n = Number.isFinite(level) ? Math.max(1, Math.floor(level)) : 1;
  if (n >= 4) return 4;
  if (n >= 3) return 3;
  if (n >= 2) return 2;
  return 1;
}

/** Tier de conquistas com base na share desbloqueada (arredondado para cima). */
export function rankForAchievements(unlocked: number, total: number): RankTier {
  const u = Number.isFinite(unlocked) ? Math.max(0, Math.floor(unlocked)) : 0;
  const t = Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
  const pct = t === 0 ? 0 : Math.ceil((u / t) * 100);
  if (pct >= 75) return 4;
  if (pct >= 40) return 3;
  if (pct >= 15) return 2;
  return 1;
}

/** Definição de um rank pelo tier (1-4). */
export function rankByTier(tier: RankTier): RankDef {
  return RANK_ORDER[tier - 1] ?? RANKS.explorador;
}

/** Definição de um rank pelo id. */
export function rankById(id: RankId): RankDef {
  return RANKS[id] ?? RANKS.explorador;
}
/**
 * Calcula o rank de um usuário. Única fonte da verdade — usada por perfil,
 * sidebar e qualquer outro lugar que mostre o rank.
 *
 * A regra de "nunca descer" (max_rank_tier) é aplicada pelo chamador
 * (servidor/UI), não aqui: esta função é pura e recebe os dados atuais.
 */
export interface GetRankInput {
  /** Nível de XP atual (1-4). */
  level: number;
  /** Conquistas desbloqueadas (unlocked_tier > 0). */
  unlockedAchievements: number;
  /** Total de conquistas disponíveis. */
  totalAchievements: number;
}

export interface GetRankResult {
  tier: RankTier;
  rank: RankDef;
  /** Tier de conquistas sozinho (útil para o popover de requisitos). */
  achievementTier: RankTier;
  /** Tier de nível de XP sozinho. */
  xpTier: RankTier;
  /** Progresso (0-100) para o próximo rank, ou 100 no rank máximo. */
  progressToNext: number;
  /** Nome do próximo rank, ou null no Mestre. */
  nextRankName: string | null;
  /** Quantos a mais são necessários para o próximo rank por cada critério. */
  requirements: {
    level: { current: number; needed: number; met: boolean };
    achievements: { current: number; needed: number; met: boolean };
  };
}

/**
 * Limite de nível necessário para cada tier (XP tier).
 * Tier 1 → nível 1, tier 2 → nível 2, tier 3 → nível 3, tier 4 → nível 4.
 */
const LEVEL_FOR_TIER: Record<RankTier, number> = { 1: 1, 2: 2, 3: 3, 4: 4 };

/** Quantidade de conquistas necessária para cada tier de conquista (arredondado p/ cima). */
function achievementsNeededForTier(total: number, tier: RankTier): number {
  const pct = RANK_ACHIEVEMENT_THRESHOLDS_PCT[tier];
  if (pct === 0) return 0;
  return Math.ceil((pct / 100) * total);
}

export function getRank(input: GetRankInput): GetRankResult {
  const level = Math.max(1, Math.floor(Number.isFinite(input.level) ? input.level : 1));
  const unlocked = Math.max(0, Math.floor(Number.isFinite(input.unlockedAchievements) ? input.unlockedAchievements : 0));
  const total = Math.max(0, Math.floor(Number.isFinite(input.totalAchievements) ? input.totalAchievements : 0));

  const xpTier = rankForLevel(level);
  const achievementTier = rankForAchievements(unlocked, total);

  // O rank é o MENOR dos dois tiers.
  const tier = Math.min(xpTier, achievementTier) as RankTier;
  const rank = rankByTier(tier);

  const maxTier = 4;
  const progressToNext = tier >= maxTier ? 100 : rankProgress(tier, xpTier, achievementTier, unlocked, total);

  const nextRank = tier < maxTier ? rankByTier((tier + 1) as RankTier) : null;
  const nextRankName = nextRank?.name ?? null;

  const levelNeeded = LEVEL_FOR_TIER[(tier + 1) as RankTier] ?? level;
  const achievementsNeeded = tier < maxTier ? achievementsNeededForTier(total, (tier + 1) as RankTier) : unlocked;

  return {
    tier,
    rank,
    achievementTier,
    xpTier,
    progressToNext,
    nextRankName,
    requirements: {
      level: { current: level, needed: levelNeeded, met: level >= levelNeeded },
      achievements: { current: unlocked, needed: achievementsNeeded, met: unlocked >= achievementsNeeded },
    },
  };
}

/** Progresso (0-100) para o próximo rank com base no critério limitante. */
function rankProgress(
  tier: RankTier,
  xpTier: RankTier,
  achievementTier: RankTier,
  unlocked: number,
  total: number,
): number {
  if (tier >= 4) return 100;
  const next = (tier + 1) as RankTier;

  // Progresso no nível de XP para o próximo tier: (nível atual - nível do tier atual)
  // / (nível do próximo tier - nível do tier atual).
  const levelForCurrent = LEVEL_FOR_TIER[tier];
  const levelForNext = LEVEL_FOR_TIER[next];
  const levelProgress =
    levelForNext === levelForCurrent ? 100 : Math.min(100, Math.round(((xpTier - levelForCurrent) / (levelForNext - levelForCurrent)) * 100));

  // Progresso em conquistas para o próximo tier.
  const needed = achievementsNeededForTier(total, next);
  const currentForTier = achievementsNeededForTier(total, tier);
  const achievementProgress = needed === currentForTier ? 100 : Math.min(100, Math.round(((unlocked - currentForTier) / (needed - currentForTier)) * 100));

  // O rank sobe quando AMBOS os critérios atingem o próximo tier; mostre o menor
  // progresso (o gargalo) para ser honesto com o usuário.
  return Math.min(levelProgress, achievementProgress);
}

/** Convenience: dado um UserXP e contagem de conquistas, retorna o rank. */
export function getRankFromXP(xp: UserXP | null, unlockedAchievements: number, totalAchievements: number): GetRankResult {
  return getRank({
    level: xp?.level ?? 1,
    unlockedAchievements,
    totalAchievements,
  });
}
