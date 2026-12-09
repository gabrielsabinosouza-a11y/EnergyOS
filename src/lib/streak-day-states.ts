/**
 * Fonte ÚNICA de verdade para o estado de cada dia do calendário de
 * sequência — usada pelo contador de streak (server), pelo calendário
 * circular e pelas contagens mensais.
 *
 * Definições (idênticas às do contador de streak em `computeStreak`):
 * - "alive": dia com pelo menos UMA sessão de foco completada (finalizada,
 *   duração ≥ 1 min) no fuso do produto. Dias da streak atual são alive.
 * - "protected": dia em que um escudo foi realmente consumido
 *   (streak_shield_usage) e não houve foco.
 * - "lost": dia passado, depois da primeira atividade do usuário, sem foco
 *   e sem escudo.
 * - "pending": hoje ainda sem foco completo (não quebra a streak).
 * - "future": dias após hoje.
 * - "none": dias passados ANTES da primeira atividade do usuário.
 *
 * Todas as chaves de dia são strings locais "yyyy-MM-dd" no fuso do produto
 * (America/Sao_Paulo) — nunca fronteiras UTC.
 */

export type StreakCalendarDayState =
  | "alive"
  | "protected"
  | "lost"
  | "pending"
  | "future"
  | "none";

export interface StreakDayStatesInput {
  /** Data de hoje (yyyy-MM-dd local). */
  today: string;
  /** Primeiro dia do mês exibido (yyyy-MM-dd local). */
  monthStart: string;
  /** Dia seguinte ao fim do mês exibido (yyyy-MM-dd local). */
  monthEndExclusive: string;
  /** Dias (yyyy-MM-dd local) com pelo menos uma sessão de foco completada. */
  focusDays: readonly string[];
  /** Dias (yyyy-MM-dd local) em que um escudo foi realmente consumido. */
  protectedDays: readonly string[];
  /** Dias de férias: preservam a sequência sem contar como foco ou escudo. */
  vacationDays?: readonly string[];
}

/**
 * Função pura: dado o conjunto de dias com foco e os dias protegidos,
 * retorna o estado de CADA dia do mês exibido (chave "yyyy-MM-dd").
 */
export function computeStreakDayStates({
  today,
  monthStart,
  monthEndExclusive,
  focusDays,
  protectedDays,
  vacationDays = [],
}: StreakDayStatesInput): Record<string, StreakCalendarDayState> {
  const focusSet = new Set(focusDays);
  const protectedSet = new Set(protectedDays);
  const vacationSet = new Set(vacationDays);

  // Primeira atividade = primeiro dia com foco (ou escudo, se anterior).
  const knownDays = [...focusSet, ...protectedSet, ...vacationSet].sort();
  const firstActivity = knownDays[0] ?? null;

  const states: Record<string, StreakCalendarDayState> = {};
  let cursor = monthStart;
  while (cursor < monthEndExclusive) {
    if (cursor > today) {
      states[cursor] = "future";
    } else if (vacationSet.has(cursor)) {
      states[cursor] = "protected";
    } else if (focusSet.has(cursor)) {
      // Foco completo vence escudo (nunca rebaixa um dia com foco real).
      states[cursor] = "alive";
    } else if (cursor === today) {
      states[cursor] = "pending";
    } else if (protectedSet.has(cursor)) {
      states[cursor] = "protected";
    } else if (firstActivity !== null && cursor < firstActivity) {
      states[cursor] = "none";
    } else {
      states[cursor] = "lost";
    }
    cursor = nextDay(cursor);
  }
  return states;
}

/** Contagem de DIAS DISTINTOS com foco por mês, a partir dos dias com foco. */
export function computeMonthFocusCounts(
  focusDays: readonly string[],
): number[] {
  const counts = Array.from({ length: 12 }, () => 0);
  for (const day of new Set(focusDays)) {
    const month = Number(day.slice(5, 7)) - 1;
    if (month >= 0 && month <= 11) counts[month] += 1;
  }
  return counts;
}

/**
 * Contagem de dias que CONTAM PARA A SEQUÊNCIA em cada mês: foco completo
 * (alive) ∪ dia protegido por escudo (protected). Um dia com foco e escudo
 * conta uma única vez. É a fonte do badge numérico do anel de meses —
 * deve ser computada dos mesmos conjuntos que computeStreakDayStates usa.
 */
export function computeMonthStreakCounts(
  focusDays: readonly string[],
  protectedDays: readonly string[],
): number[] {
  const counts = Array.from({ length: 12 }, () => 0);
  const seen = new Set<string>();
  for (const day of [...focusDays, ...protectedDays]) {
    if (seen.has(day)) continue;
    seen.add(day);
    const month = Number(day.slice(5, 7)) - 1;
    if (month >= 0 && month <= 11) counts[month] += 1;
  }
  return counts;
}

/** Dia seguinte a uma data "yyyy-MM-dd" (calendário, sem fuso envolvido). */
function nextDay(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}
