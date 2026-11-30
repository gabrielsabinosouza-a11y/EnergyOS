/**
 * Títulos de nível ("Nível {n} · {title}").
 *
 * O nível vem de `levelFromXP(totalXP)` (src/lib/xp-levels.ts); os níveis são
 * 1–4. Não existia mapeamento de título no app (o recap mensal usa tags
 * próprias), então criamos um mapeamento simples por faixa de nível.
 */
export interface LevelTitleDef {
  /** Nível mínimo (inclusive) para este título. */
  minLevel: number;
  title: string;
}

/** Ordem crescente por `minLevel`. */
export const LEVEL_TITLES: readonly LevelTitleDef[] = [
  { minLevel: 1, title: "Explorador" }, // Nível 1 · Explorador
  { minLevel: 2, title: "Aprendiz" }, // Nível 2 · Aprendiz
  { minLevel: 3, title: "Focado" }, // Nível 3 · Focado
  { minLevel: 4, title: "Mestre" }, // Nível 4 · Mestre
] as const;

/** Título para um nível (clampado à faixa mais alta). */
export function levelTitle(level: number): string {
  const n = Number.isFinite(level) ? Math.max(1, Math.floor(level)) : 1;
  let title = LEVEL_TITLES[0].title;
  for (const def of LEVEL_TITLES) {
    if (n >= def.minLevel) title = def.title;
    else break;
  }
  return title;
}
