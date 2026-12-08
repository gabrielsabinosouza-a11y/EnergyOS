/**
 * Sono (sleep) page — pure, isomorphic logic.
 *
 * No React, no DB, no `Date.now()`. The server (`src/lib/db/sono.ts`) produces
 * a contiguous list of per-day records; everything here derives buckets,
 * card-2 aggregates, insights, chart geometry helpers and PT-BR formatting
 * from that list so it can be unit-tested and reused on server + client.
 *
 * Data sources (see src/lib/db/sono.ts):
 *   - sleep check-in  → `daily_checkins.sleep_hours` (numeric 0–24; the daily
 *     check-in stores 5 / 6.5 / 7.5 / 8.5 for the 4 options: "Menos de 6h",
 *     "6 a 7 horas", "7 a 8 horas", "Mais de 8h"). A day with no check-in —
 *     or no sleep value — has NO bucket.
 *   - focus minutes   → completed `focus_sessions.duration_minutes`, bucketed
 *     to the user's LOCAL day of `ended_at` (falls back to started_at).
 *   - habits          → canonical habit system `profile_daily_tasks` +
 *     `daily_task_log`; scheduled via `isHabitScheduledOnDate`; completed when
 *     `completion_count >= daily_target` (`is_completed`).
 *   - before-22h      → `daily_sleep_checkins` rows ("Durma antes das 22h"
 *     mission claims).
 */

import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { TZDate } from "@date-fns/tz";
import { addDaysIso } from "@/lib/db/dates";

/* ─────────────────────────── Sleep buckets ─────────────────────────── */

export type SleepBucketId = "lt6" | "s6_7" | "s7_8" | "s8plus";

export interface SleepBucketDef {
  id: SleepBucketId;
  /** Nome curto usado em cards/legenda: "< 6h", "6-7h", "7-8h", "8h+". */
  label: string;
  /** Rótulo do check-in diário ("Menos de 6h"…). Usado nos insights. */
  sleepLabel: string;
  /** Cor base da pílula. */
  color: string;
  /** Tom mais escuro para o fim do gradiente vertical. */
  colorDeep: string;
  /** Ícone 3D da lua (check-in diário) para este bucket. */
  moonImage: string;
}

/** Ordem canônica: < 6h, 6-7h, 7-8h, 8h+. Cores iguais às da lua do check-in. */
export const SLEEP_BUCKETS: readonly SleepBucketDef[] = [
  { id: "lt6", label: "< 6h", sleepLabel: "Menos de 6h", color: "#f87171", colorDeep: "#b91c1c", moonImage: "/sleep/bad_sleep.png" },
  { id: "s6_7", label: "6-7h", sleepLabel: "6 a 7 horas", color: "#fbbf24", colorDeep: "#b45309", moonImage: "/sleep/quite_sleep.png" },
  { id: "s7_8", label: "7-8h", sleepLabel: "7 a 8 horas", color: "#71d4ff", colorDeep: "#0369a1", moonImage: "/sleep/good_sleep.png" },
  { id: "s8plus", label: "8h+", sleepLabel: "Mais de 8h", color: "#b69cff", colorDeep: "#6d28d9", moonImage: "/sleep/very_good_sleep.png" },
] as const;

export const SLEEP_BUCKET_BY_ID: Record<SleepBucketId, SleepBucketDef> = Object.fromEntries(
  SLEEP_BUCKETS.map((b) => [b.id, b]),
) as Record<SleepBucketId, SleepBucketDef>;

/** Cor do "sem check-in" (placeholder cinza tracejado). */
export const NO_CHECKIN_COLOR = "#7c8aa5";
/** Verde do "minutos de foco" (linha + área + legenda). */
export const FOCUS_GREEN = "#4ade80";
export const FOCUS_GREEN_DEEP = "#15803d";
/** Ouro do crown / destaques. */
export const GOLD = "#ffd76b";
/** Roxo do destaque (bucket vencedor). */
export const HIGHLIGHT_PURPLE = "#b69cff";

/** Horas (numérico, 0–24) → bucket. `null`/NaN → sem check-in. */
export function sleepBucketForHours(hours: number | null | undefined): SleepBucketId | null {
  if (hours === null || hours === undefined || !Number.isFinite(hours)) return null;
  const h = Number(hours);
  if (h < 0) return null;
  if (h < 6) return "lt6";
  if (h < 7) return "s6_7";
  if (h < 8) return "s7_8";
  return "s8plus";
}

/** Valores exatos gravados pelo check-in diário → rótulo PT. */
const CHECKIN_HOURS_TO_LABEL: Record<string, string> = {
  "5": "Menos de 6h",
  "6.5": "6 a 7 horas",
  "7.5": "7 a 8 horas",
  "8.5": "Mais de 8h",
};

/** Rótulo PT-BR para um valor de sono (horas). */
export function sleepValueLabel(hours: number | null | undefined): string | null {
  if (hours === null || hours === undefined || !Number.isFinite(hours)) return null;
  const key = String(Number(hours));
  if (CHECKIN_HOURS_TO_LABEL[key]) return CHECKIN_HOURS_TO_LABEL[key];
  const rounded = Math.round(Number(hours) * 10) / 10;
  return `${rounded.toLocaleString("pt-BR")}h`;
}

export function bucketDef(id: SleepBucketId | null): SleepBucketDef | null {
  return id ? SLEEP_BUCKET_BY_ID[id] : null;
}

/* ─────────────────────────── Day model ─────────────────────────── */

export interface SonoDay {
  /** YYYY-MM-DD no fuso local do usuário. */
  date: string;
  /** Horas de sono registradas (null = sem check-in de sono). */
  sleepHours: number | null;
  /** Bucket de sono (null = sem check-in). */
  sleepBucket: SleepBucketId | null;
  /** Rótulo PT da noite (check-in ou horas formatadas; null sem check-in). */
  sleepLabel: string | null;
  /** Minutos de foco no dia (sessões concluídas; 0 se nenhuma). */
  focusMinutes: number;
  /** Hábitos concluídos no dia. */
  habitsDone: number;
  /** Hábitos agendados no dia (denominador; 0 = nenhum). */
  habitsTotal: number;
  /** Noite antes das 22h (missão "Durma antes das 22h"). */
  bedBefore22: boolean;
}

export function hasSleepCheckin(day: Pick<SonoDay, "sleepBucket">): boolean {
  return day.sleepBucket !== null;
}

/** Noite "boa" = 7h+. */
export function isGoodSleepNight(day: Pick<SonoDay, "sleepHours">): boolean {
  return day.sleepHours !== null && day.sleepHours >= 7;
}

/* ─────────────────────────── Card 2: Sono × Foco ─────────────────────────── */

export interface BucketFocusStat {
  bucket: SleepBucketDef;
  /** Média de minutos de foco nos dias do bucket (check-in presente; 0 conta). */
  avgFocusMinutes: number;
  /** Nº de dias com check-in nesse bucket. */
  days: number;
  /** Barra (0–100%) relativa ao bucket com maior média. */
  barPercent: number;
  /** Destaque: maior média entre buckets com ≥3 dias (e dados). */
  highlighted: boolean;
  /** Sem dias com check-in. */
  empty: boolean;
}

export interface SleepFocusResult {
  buckets: BucketFocusStat[];
  /** Média geral nos dias com check-in (denominador dos %). */
  overallAvgFocusMinutes: number;
  /** Total de dias com check-in de sono na janela. */
  totalCheckins: number;
  /** Total de dias na janela. */
  windowDays: number;
}

/** Mínimo de dias por lado para qualquer comparação/destaque. */
export const MIN_SAMPLE_DAYS = 3;

/**
 * Card 2 — média de foco por bucket na janela (sempre últimos 30 dias no
 * servidor; `days` já é a janela). Um dia conta se tem check-in; 0 foco = 0.
 */
export function computeSleepFocus(days: readonly SonoDay[]): SleepFocusResult {
  const checkinDays = days.filter(hasSleepCheckin);
  const totalFocus = checkinDays.reduce((sum, d) => sum + d.focusMinutes, 0);
  const overallAvgFocusMinutes = checkinDays.length > 0 ? totalFocus / checkinDays.length : 0;

  const raw = SLEEP_BUCKETS.map((bucket) => {
    const inBucket = checkinDays.filter((d) => d.sleepBucket === bucket.id);
    const sum = inBucket.reduce((s, d) => s + d.focusMinutes, 0);
    const avg = inBucket.length > 0 ? sum / inBucket.length : 0;
    return { bucket, avgFocusMinutes: avg, days: inBucket.length };
  });

  const maxAvg = raw.reduce((m, r) => Math.max(m, r.avgFocusMinutes), 0);

  // Vencedor = maior média ENTRE buckets com dados; destaque só com ≥3 dias.
  let winner: SleepBucketId | null = null;
  let winnerAvg = -1;
  for (const r of raw) {
    if (r.days >= MIN_SAMPLE_DAYS && r.avgFocusMinutes > winnerAvg) {
      winnerAvg = r.avgFocusMinutes;
      winner = r.bucket.id;
    }
  }

  const buckets: BucketFocusStat[] = raw.map((r) => ({
    bucket: r.bucket,
    avgFocusMinutes: r.avgFocusMinutes,
    days: r.days,
    barPercent: maxAvg > 0 ? (r.avgFocusMinutes / maxAvg) * 100 : 0,
    highlighted: winner !== null && r.bucket.id === winner,
    empty: r.days === 0,
  }));

  return {
    buckets,
    overallAvgFocusMinutes,
    totalCheckins: checkinDays.length,
    windowDays: days.length,
  };
}

/* ─────────────────────────── Card 3: insights ─────────────────────────── */

export type InsightTone = "positive" | "negative" | "neutral";
export type InsightIcon = "brain" | "moon" | "habit" | "clock" | "calendar";

export interface SonoInsight {
  id: string;
  /** Tag mono caps ("FOCO", "SONO", "HÁBITOS"). */
  category: string;
  icon: InsightIcon;
  /** Frase principal (correlação, nunca causa/medicina). */
  title: string;
  /** Linha de destaque ("55% a menos"). */
  stat: string;
  /** Número puro da stat para count-up (null = sem número). */
  statNumber: number | null;
  /** Sufixo depois do número ("% a menos"). */
  statSuffix: string;
  tone: InsightTone;
  /** Linha muted. */
  detail: string;
  /** Força do efeito para ordenação (|Δ|). */
  effect: number;
  /** Dias de cada lado (ambos ≥ MIN_SAMPLE_DAYS). */
  sampleA: number;
  sampleB: number;
}

export const MAX_INSIGHTS = 6;
/** Frase exigida quando não há check-ins suficientes. */
export const NOT_ENOUGH_PATTERNS_MESSAGE = "Faça mais alguns check-ins para ver seus padrões";
export const MIN_TOTAL_CHECKINS_FOR_PATTERNS = MIN_SAMPLE_DAYS;

const WEEKDAY_NAMES_PT = [
  "domingo", "segunda-feira", "terça-feira", "quarta-feira",
  "quinta-feira", "sexta-feira", "sábado",
];

function pct(from: number, to: number): number {
  if (from <= 0) return 0;
  return ((to / from) - 1) * 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function ptNum(n: number): string {
  return round1(n).toLocaleString("pt-BR");
}

function weekdayIndex(isoDate: string): number {
  // UTC noon evita deslocamento de fuso; calendar date puro.
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay();
}

/**
 * Card 3 — insights da janela (últimos 30 dias). Regras:
 *  - correlação, nunca "causa" e nunca recomendação médica ("costuma"/"em média");
 *  - só aparece com ambos os lados com ≥ MIN_SAMPLE_DAYS dias;
 *  - ordenado por força do efeito, no máximo MAX_INSIGHTS.
 */
export function computeInsights(
  days: readonly SonoDay[],
  opts?: { bedtimeLabel?: string },
): SonoInsight[] {
  const checkinDays = days.filter(hasSleepCheckin);
  const insights: SonoInsight[] = [];

  const totalFocus = checkinDays.reduce((s, d) => s + d.focusMinutes, 0);
  const overallAvg = checkinDays.length > 0 ? totalFocus / checkinDays.length : 0;
  const overallRounded = Math.round(overallAvg);

  /* (A) Cada bucket vs. média geral (base dos dois insights do rascunho). */
  const bucketAvg = new Map<SleepBucketId, { avg: number; days: number }>();
  for (const bucket of SLEEP_BUCKETS) {
    const inBucket = checkinDays.filter((d) => d.sleepBucket === bucket.id);
    const avg = inBucket.length > 0
      ? inBucket.reduce((s, d) => s + d.focusMinutes, 0) / inBucket.length
      : 0;
    bucketAvg.set(bucket.id, { avg, days: inBucket.length });
  }

  for (const bucket of SLEEP_BUCKETS) {
    const info = bucketAvg.get(bucket.id)!;
    if (info.days < MIN_SAMPLE_DAYS || checkinDays.length < MIN_SAMPLE_DAYS) continue;
    const percent = pct(overallAvg, info.avg);
    if (Math.abs(percent) < 3) continue; // efeito ~zero não é insight
    const less = percent < 0;
    insights.push({
      id: `bucket-vs-overall-${bucket.id}`,
      category: "FOCO",
      icon: "brain",
      title: `Você foca ${less ? "menos" : "mais"} quando dorme ${bucket.sleepLabel}.`,
      stat: `${Math.abs(Math.round(percent))}% a ${less ? "menos" : "mais"}`,
      statNumber: Math.abs(Math.round(percent)),
      statSuffix: `% a ${less ? "menos" : "mais"}`,
      tone: less ? "negative" : "positive",
      detail: `${ptNum(info.avg)} min de foco em média, comparados a ${overallRounded} min no geral.`,
      effect: Math.abs(percent),
      sampleA: info.days,
      sampleB: checkinDays.length,
    });
  }

  /* (B) Melhor bucket vs. pior bucket. */
  const withData = SLEEP_BUCKETS
    .map((b) => ({ bucket: b, ...bucketAvg.get(b.id)! }))
    .filter((x) => x.days >= MIN_SAMPLE_DAYS);
  if (withData.length >= 2) {
    const best = withData.reduce((a, b) => (b.avg > a.avg ? b : a));
    const worst = withData.reduce((a, b) => (b.avg < a.avg ? b : a));
    if (best.bucket.id !== worst.bucket.id && worst.avg > 0) {
      const percent = pct(worst.avg, best.avg);
      if (percent >= 3) {
        insights.push({
          id: "best-vs-worst-bucket",
          category: "FOCO",
          icon: "brain",
          title: `Suas noites de ${best.bucket.sleepLabel} rendem mais foco que suas noites de ${worst.bucket.sleepLabel}.`,
          stat: `${Math.round(percent)}% a mais`,
          statNumber: Math.round(percent),
          statSuffix: "% a mais",
          tone: "positive",
          detail: `${ptNum(best.avg)} min vs. ${ptNum(worst.avg)} min de foco em média.`,
          effect: Math.abs(percent),
          sampleA: best.days,
          sampleB: worst.days,
        });
      }
    }
  }

  /* (C) Dia da semana em que o usuário dorme melhor. */
  const byWeekday = new Map<number, { sum: number; nights: number }>();
  for (const d of checkinDays) {
    const hours = d.sleepHours ?? 0;
    const wd = weekdayIndex(d.date);
    const cur = byWeekday.get(wd) ?? { sum: 0, nights: 0 };
    cur.sum += hours;
    cur.nights += 1;
    byWeekday.set(wd, cur);
  }
  let bestWeekday: { wd: number; avg: number; nights: number } | null = null;
  let restSum = 0;
  let restNights = 0;
  for (const [wd, v] of byWeekday) {
    if (!bestWeekday || v.sum / v.nights > bestWeekday.avg) {
      bestWeekday = { wd, avg: v.sum / v.nights, nights: v.nights };
    }
  }
  if (bestWeekday) {
    for (const [wd, v] of byWeekday) {
      if (wd === bestWeekday.wd) continue;
      restSum += v.sum;
      restNights += v.nights;
    }
  }
  const restAvgSleep = restNights > 0 ? restSum / restNights : 0;
  if (
    bestWeekday &&
    bestWeekday.nights >= MIN_SAMPLE_DAYS &&
    restNights >= MIN_SAMPLE_DAYS &&
    bestWeekday.avg - restAvgSleep >= 0.2
  ) {
    insights.push({
      id: "best-sleep-weekday",
      category: "SONO",
      icon: "moon",
      title: `Você costuma dormir melhor ${WEEKDAY_NAMES_PT[bestWeekday.wd]}.`,
      stat: `${ptNum(bestWeekday.avg)}h em média`,
      statNumber: round1(bestWeekday.avg),
      statSuffix: "h em média",
      tone: "positive",
      detail: `As demais noites ficam em ${ptNum(restAvgSleep)}h em média.`,
      effect: (bestWeekday.avg - restAvgSleep) * 25, // horas → escala comparável
      sampleA: bestWeekday.nights,
      sampleB: restNights,
    });
  }

  /* (D) Sequência de noites seguidas com 7h+. */
  let currentStreak = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    if (isGoodSleepNight(days[i]) && hasSleepCheckin(days[i])) currentStreak += 1;
    else break;
  }
  const goodNights = checkinDays.filter(isGoodSleepNight).length;
  if (currentStreak >= MIN_SAMPLE_DAYS && checkinDays.length >= MIN_SAMPLE_DAYS) {
    insights.push({
      id: "streak-7h-plus",
      category: "SONO",
      icon: "moon",
      title: "Você está em uma sequência de noites bem dormidas.",
      stat: `${currentStreak} noites seguidas`,
      statNumber: currentStreak,
      statSuffix: " noites seguidas",
      tone: "positive",
      detail: `Noites com 7h+ de sono. No total, ${goodNights} de ${checkinDays.length} noites registradas.`,
      effect: currentStreak,
      sampleA: currentStreak,
      sampleB: checkinDays.length,
    });
  }

  /* (E) Hábitos concluídos em noites boas vs. ruins. */
  const goodSleepNights = checkinDays.filter(isGoodSleepNight);
  const badSleepNights = checkinDays.filter((d) => !isGoodSleepNight(d));
  const rate = (arr: SonoDay[]): number | null => {
    const withHabits = arr.filter((d) => d.habitsTotal > 0);
    if (withHabits.length === 0) return null;
    const done = withHabits.reduce((s, d) => s + d.habitsDone, 0);
    const total = withHabits.reduce((s, d) => s + d.habitsTotal, 0);
    return total > 0 ? done / total : null;
  };
  const goodRate = rate(goodSleepNights);
  const badRate = rate(badSleepNights);
  if (
    goodRate !== null && badRate !== null &&
    goodSleepNights.filter((d) => d.habitsTotal > 0).length >= MIN_SAMPLE_DAYS &&
    badSleepNights.filter((d) => d.habitsTotal > 0).length >= MIN_SAMPLE_DAYS
  ) {
    const goodPct = Math.round(goodRate * 100);
    const badPct = Math.round(badRate * 100);
    const diffPctPoints = goodPct - badPct;
    if (Math.abs(diffPctPoints) >= 3) {
      const more = diffPctPoints > 0;
      insights.push({
        id: "habits-good-vs-bad-sleep",
        category: "HÁBITOS",
        icon: "habit",
        title: more
          ? "Você costuma completar mais hábitos em noites bem dormidas."
          : "Você costuma completar mais hábitos em noites com menos sono.",
        stat: `${Math.abs(diffPctPoints)} p.p. ${more ? "a mais" : "a menos"}`,
        statNumber: Math.abs(diffPctPoints),
        statSuffix: ` p.p. ${more ? "a mais" : "a menos"}`,
        tone: more ? "positive" : "negative",
        detail: `${goodPct}% dos hábitos em noites boas vs. ${badPct}% em noites ruins.`,
        effect: Math.abs(diffPctPoints),
        sampleA: goodSleepNights.filter((d) => d.habitsTotal > 0).length,
        sampleB: badSleepNights.filter((d) => d.habitsTotal > 0).length,
      });
    }
  }

  /* (F) Proporção de noites com o check-in de sono ("Durma antes das {horário}"). */
  const bedtimeRef = opts?.bedtimeLabel ? `das ${opts.bedtimeLabel}` : "do horário de sono";
  const before22 = checkinDays.filter((d) => d.bedBefore22).length;
  const notBefore22 = checkinDays.length - before22;
  if (
    checkinDays.length >= MIN_SAMPLE_DAYS &&
    before22 >= MIN_SAMPLE_DAYS &&
    notBefore22 >= MIN_SAMPLE_DAYS
  ) {
    const sharePct = Math.round((before22 / checkinDays.length) * 100);
    insights.push({
      id: "bedtime-checkin",
      category: "SONO",
      icon: "clock",
      title: `Você costuma dormir antes ${bedtimeRef}.`,
      stat: `${sharePct}% das noites`,
      statNumber: sharePct,
      statSuffix: "% das noites",
      tone: "positive",
      detail: `${before22} de ${checkinDays.length} noites registradas antes ${bedtimeRef}.`,
      effect: Math.abs(sharePct - 50), // distância de 50% define "força"
      sampleA: before22,
      sampleB: notBefore22,
    });
  }

  insights.sort((a, b) => b.effect - a.effect);
  return insights.slice(0, MAX_INSIGHTS);
}

/* ─────────────────────────── Chart helpers ─────────────────────────── */

/** Eixo "nice": 0 … teto arredondado, ticks redondos (ex.: 0, 90, 180, 270). */
export function niceTicks(maxValue: number, maxTicks = 4): number[] {
  if (!Number.isFinite(maxValue) || maxValue <= 0) return [0, 1];
  const rough = maxValue / maxTicks;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rough)));
  const normalized = rough / magnitude;
  let step: number;
  if (normalized <= 1) step = 1;
  else if (normalized <= 2) step = 2;
  else if (normalized <= 2.5) step = 2.5;
  else if (normalized <= 5) step = 5;
  else step = 10;
  step *= magnitude;
  const niceMax = Math.ceil(maxValue / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= niceMax + 1e-9; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return ticks;
}

export interface Point { x: number; y: number }

/** Curva monotone (Fritsch–Carlson) → path SVG suave sem overshoot. */
export function monotonePath(points: readonly Point[]): string {
  const n = points.length;
  if (n === 0) return "";
  if (n === 1) return `M ${fmt(points[0].x)} ${fmt(points[0].y)}`;
  if (n === 2) {
    return `M ${fmt(points[0].x)} ${fmt(points[0].y)} L ${fmt(points[1].x)} ${fmt(points[1].y)}`;
  }

  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = xs[i + 1] - xs[i];
    slopes.push(dx === 0 ? 0 : (ys[i + 1] - ys[i]) / dx);
  }

  const tangents: number[] = new Array(n);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i++) {
    const mPrev = slopes[i - 1];
    const mNext = slopes[i];
    if (mPrev * mNext <= 0) tangents[i] = 0;
    else tangents[i] = (mPrev + mNext) / 2;
  }
  // Fritsch–Carlson: limita tangentes para manter monotonicidade.
  for (let i = 0; i < n - 1; i++) {
    const m = slopes[i];
    if (m === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
      continue;
    }
    const a = tangents[i] / m;
    const b = tangents[i + 1] / m;
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      tangents[i] = t * a * m;
      tangents[i + 1] = t * b * m;
    }
  }

  let d = `M ${fmt(xs[0])} ${fmt(ys[0])}`;
  for (let i = 0; i < n - 1; i++) {
    const dx = xs[i + 1] - xs[i];
    const c1x = xs[i] + dx / 3;
    const c1y = ys[i] + (tangents[i] * dx) / 3;
    const c2x = xs[i + 1] - dx / 3;
    const c2y = ys[i + 1] - (tangents[i + 1] * dx) / 3;
    d += ` C ${fmt(c1x)} ${fmt(c1y)} ${fmt(c2x)} ${fmt(c2y)} ${fmt(xs[i + 1])} ${fmt(ys[i + 1])}`;
  }
  return d;
}

function fmt(n: number): string {
  return (Math.round(n * 1000) / 1000).toString();
}

/* ─────────────────────────── PT-BR dates (date-fns + ptBR) ─────────────────────────── */

/** Calendar date (YYYY-MM-DD) → TZDate em UTC ao meio-dia (imune a fuso local). */
export function calendarTZ(isoDate: string): TZDate {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new TZDate(y, m - 1, d, 12, "UTC");
}

/** "20/11". */
export function formatDayMonth(isoDate: string): string {
  return format(calendarTZ(isoDate), "dd/MM", { locale: ptBR });
}

/** "ter., 24 de nov." — dia da semana curto minúsculo + data + mês curto. */
export function formatFullDayPtBr(isoDate: string): string {
  const d = calendarTZ(isoDate);
  const weekday = format(d, "EEEEEE", { locale: ptBR }).toLowerCase();
  const rest = format(d, "d 'de' MMM.", { locale: ptBR }).toLowerCase().trim();
  return `${weekday}., ${rest}`;
}

/** "terça-feira". */
export function formatWeekdayPtBr(isoDate: string): string {
  return format(calendarTZ(isoDate), "EEEE", { locale: ptBR });
}

/** Janela contígua de N dias terminando em `today` (YYYY-MM-DD), ordenada. */
export function buildWindowDates(today: string, windowDays: number): string[] {
  const out: string[] = [];
  for (let i = windowDays - 1; i >= 0; i--) out.push(addDaysIso(today, -i));
  return out;
}

/* ─────────────────────────── Summary for sr-only ─────────────────────────── */

export function chartSummary(days: readonly SonoDay[]): string {
  const checkins = days.filter(hasSleepCheckin).length;
  const totalFocus = days.reduce((s, d) => s + d.focusMinutes, 0);
  const first = days[0]?.date;
  const last = days[days.length - 1]?.date;
  const range = first && last ? ` de ${formatDayMonth(first)} a ${formatDayMonth(last)}` : "";
  return `Gráfico de sono e foco${range}: ${days.length} dias, ${checkins} com check-in de sono, ${totalFocus} minutos de foco no total.`;
}
