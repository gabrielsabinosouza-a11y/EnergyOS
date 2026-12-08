import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeSleepFocus,
  computeInsights,
  sleepBucketForHours,
  sleepValueLabel,
  niceTicks,
  monotonePath,
  formatFullDayPtBr,
  formatDayMonth,
  buildWindowDates,
  SLEEP_BUCKETS,
  MIN_SAMPLE_DAYS,
  type SonoDay,
  type SleepBucketId,
} from "./sono";

/* ---------- helpers ---------- */

function day(date: string, partial: Partial<SonoDay> = {}): SonoDay {
  return {
    date,
    sleepHours: null,
    sleepBucket: null,
    sleepLabel: null,
    focusMinutes: 0,
    habitsDone: 0,
    habitsTotal: 0,
    bedBefore22: false,
    ...partial,
  };
}

/** Número de horas exato armazenado pelo check-in por bucket. */
const BUCKET_HOURS: Record<SleepBucketId, number> = { lt6: 5, s6_7: 6.5, s7_8: 7.5, s8plus: 8.5 };

/**
 * Monta 30 dias reproduzindo os números de referência do rascunho:
 * < 6h: 68 / 4 · 6-7h: 115 / 7 · 7-8h: 171 / 10 · 8h+: 212 / 6 · total 27 · média 150.
 */
function reference30d(): SonoDay[] {
  const dates = buildWindowDates("2026-11-30", 30);
  // contagem e soma de foco por bucket
  const spec: { bucket: SleepBucketId; days: number; total: number }[] = [
    { bucket: "lt6", days: 4, total: 68 * 4 },
    { bucket: "s6_7", days: 7, total: 115 * 7 },
    { bucket: "s7_8", days: 10, total: 171 * 10 },
    { bucket: "s8plus", days: 6, total: 212 * 6 },
  ];
  // dia → bucket + foco
  const assign = new Map<string, { bucket: SleepBucketId; focus: number }>();
  let cursor = 0;
  for (const s of spec) {
    for (let i = 0; i < s.days; i++) {
      const date = dates[cursor++];
      // concentra a soma no 1º dia do bucket para simplificar; média idêntica
      const focus = i === 0 ? s.total : 0;
      assign.set(date, { bucket: s.bucket, focus });
    }
  }
  return dates.map((date) => {
    const a = assign.get(date);
    if (!a) return day(date);
    return day(date, {
      sleepHours: BUCKET_HOURS[a.bucket],
      sleepBucket: a.bucket,
      sleepLabel: null,
      focusMinutes: a.focus,
    });
  });
}

/* ---------- buckets ---------- */

test("sleepBucketForHours maps the 4 check-in values + boundaries", () => {
  assert.equal(sleepBucketForHours(5), "lt6"); // "Menos de 6h"
  assert.equal(sleepBucketForHours(6.5), "s6_7"); // "6 a 7 horas"
  assert.equal(sleepBucketForHours(7.5), "s7_8"); // "7 a 8 horas"
  assert.equal(sleepBucketForHours(8.5), "s8plus"); // "Mais de 8h"
  assert.equal(sleepBucketForHours(0), "lt6");
  assert.equal(sleepBucketForHours(5.99), "lt6");
  assert.equal(sleepBucketForHours(6), "s6_7");
  assert.equal(sleepBucketForHours(6.999), "s6_7");
  assert.equal(sleepBucketForHours(7), "s7_8");
  assert.equal(sleepBucketForHours(8), "s8plus");
  assert.equal(sleepBucketForHours(24), "s8plus");
  assert.equal(sleepBucketForHours(null), null);
  assert.equal(sleepBucketForHours(undefined), null);
  assert.equal(sleepBucketForHours(NaN), null);
});

test("sleepValueLabel maps stored check-in hours to PT labels", () => {
  assert.equal(sleepValueLabel(5), "Menos de 6h");
  assert.equal(sleepValueLabel(6.5), "6 a 7 horas");
  assert.equal(sleepValueLabel(7.5), "7 a 8 horas");
  assert.equal(sleepValueLabel(8.5), "Mais de 8h");
  assert.equal(sleepValueLabel(null), null);
  assert.ok(sleepValueLabel(7));
});

test("SLEEP_BUCKETS order + colors", () => {
  assert.deepEqual(SLEEP_BUCKETS.map((b) => b.label), ["< 6h", "6-7h", "7-8h", "8h+"]);
  assert.equal(SLEEP_BUCKETS[0].color, "#f87171"); // red
  assert.equal(SLEEP_BUCKETS[1].color, "#fbbf24"); // amber/gold
  assert.equal(SLEEP_BUCKETS[2].color, "#71d4ff"); // blue
  assert.equal(SLEEP_BUCKETS[3].color, "#b69cff"); // purple
});

/* ---------- card 2 ---------- */

test("computeSleepFocus reproduces draft reference numbers", () => {
  const r = computeSleepFocus(reference30d());
  assert.equal(r.totalCheckins, 27);
  assert.equal(Math.round(r.overallAvgFocusMinutes), 150);
  const byId = Object.fromEntries(r.buckets.map((b) => [b.bucket.id, b]));
  assert.equal(Math.round(byId.lt6.avgFocusMinutes), 68);
  assert.equal(byId.lt6.days, 4);
  assert.equal(Math.round(byId.s6_7.avgFocusMinutes), 115);
  assert.equal(byId.s6_7.days, 7);
  assert.equal(Math.round(byId.s7_8.avgFocusMinutes), 171);
  assert.equal(byId.s7_8.days, 10);
  assert.equal(Math.round(byId.s8plus.avgFocusMinutes), 212);
  assert.equal(byId.s8plus.days, 6);
});

test("computeSleepFocus highlights highest avg with >=3 days; bar % relative to max", () => {
  const r = computeSleepFocus(reference30d());
  const winner = r.buckets.find((b) => b.highlighted);
  assert.equal(winner?.bucket.id, "s8plus");
  assert.equal(winner?.barPercent, 100);
  assert.equal(r.buckets.find((b) => b.bucket.id === "lt6")?.barPercent, (68 / 212) * 100);
});

test("days with check-in + 0 focus count as 0; no-check-in days don't count", () => {
  const days: SonoDay[] = [
    day("2026-11-01", { sleepHours: 5, sleepBucket: "lt6", focusMinutes: 0 }),
    day("2026-11-02", { sleepHours: 5, sleepBucket: "lt6", focusMinutes: 0 }),
    day("2026-11-03", { sleepHours: 5, sleepBucket: "lt6", focusMinutes: 90 }),
    day("2026-11-04", { focusMinutes: 999 }), // foco sem check-in → não conta
  ];
  const r = computeSleepFocus(days);
  const lt6 = r.buckets.find((b) => b.bucket.id === "lt6")!;
  assert.equal(lt6.days, 3);
  assert.equal(lt6.avgFocusMinutes, 30); // (0 + 0 + 90) / 3
  assert.equal(r.totalCheckins, 3);
  assert.equal(r.overallAvgFocusMinutes, 30);
});

test("empty bucket shows sem dados; no highlight when <3 days", () => {
  const days: SonoDay[] = [
    day("2026-11-01", { sleepHours: 8.5, sleepBucket: "s8plus", focusMinutes: 500 }),
    day("2026-11-02", { sleepHours: 8.5, sleepBucket: "s8plus", focusMinutes: 500 }),
  ];
  const r = computeSleepFocus(days);
  const s8 = r.buckets.find((b) => b.bucket.id === "s8plus")!;
  assert.equal(s8.days, 2);
  assert.equal(r.buckets.find((b) => b.bucket.id === "lt6")!.empty, true);
  // só 2 dias no bucket vencedor → sem destaque
  assert.equal(r.buckets.some((b) => b.highlighted), false);
});

test("MIN_SAMPLE_DAYS is 3", () => assert.equal(MIN_SAMPLE_DAYS, 3));

/* ---------- card 3 ---------- */

test("draft insights: 55% a menos / 41% a mais vs overall", () => {
  const insights = computeInsights(reference30d());
  const less = insights.find((i) => i.id === "bucket-vs-overall-lt6");
  const more = insights.find((i) => i.id === "bucket-vs-overall-s8plus");
  assert.ok(less, "insight <6h");
  assert.equal(less!.title, "Você foca menos quando dorme Menos de 6h.");
  assert.equal(less!.statNumber, 55);
  assert.equal(less!.statSuffix, "% a menos");
  assert.equal(less!.tone, "negative");
  assert.match(less!.detail, /68 min de foco em média, comparados a 150 min no geral\./);
  assert.ok(more, "insight 8h+");
  assert.equal(more!.title, "Você foca mais quando dorme Mais de 8h.");
  assert.equal(more!.statNumber, 41);
  assert.equal(more!.statSuffix, "% a mais");
  assert.equal(more!.tone, "positive");
  assert.match(more!.detail, /212 min de foco em média, comparados a 150 min no geral\./);
});

test("insights ordered by strongest effect, max 6, both sides >=3", () => {
  const insights = computeInsights(reference30d());
  assert.ok(insights.length <= 6);
  for (let i = 1; i < insights.length; i++) {
    assert.ok(insights[i - 1].effect >= insights[i].effect, "ordenado por efeito");
  }
  for (const ins of insights) {
    assert.ok(ins.sampleA >= 3, `sampleA>=3 (${ins.id})`);
    assert.ok(ins.sampleB >= 3, `sampleB>=3 (${ins.id})`);
  }
});

test("insights: nothing with <3 total check-ins", () => {
  const days: SonoDay[] = [
    day("2026-11-01", { sleepHours: 5, sleepBucket: "lt6", focusMinutes: 10 }),
    day("2026-11-02", { sleepHours: 8.5, sleepBucket: "s8plus", focusMinutes: 200 }),
  ];
  assert.deepEqual(computeInsights(days), []);
});

test("best-vs-worst bucket insight", () => {
  const insights = computeInsights(reference30d());
  assert.ok(insights.some((i) => i.id === "best-vs-worst-bucket"));
});

test("7h+ streak insight", () => {
  const dates = buildWindowDates("2026-11-30", 30);
  const days = dates.map((d, i) =>
    i >= dates.length - 4
      ? day(d, { sleepHours: 7.5, sleepBucket: "s7_8", focusMinutes: 60 })
      : day(d, { sleepHours: 5, sleepBucket: "lt6" }),
  );
  const insights = computeInsights(days);
  const streak = insights.find((i) => i.id === "streak-7h-plus");
  assert.ok(streak);
  assert.equal(streak!.statNumber, 4);
});

/* ---------- chart helpers ---------- */

test("niceTicks produces rounded ticks from 0", () => {
  // clean rounded ticks computed from data (não 0/90/260 cru); ex. 0,90,180,270 válido
  const t = niceTicks(260);
  assert.equal(t[0], 0);
  assert.ok(t.every((v) => Number.isFinite(v)));
  assert.ok(t[t.length - 1] >= 260);
  assert.ok(t.length >= 3 && t.length <= 7);
  // passo uniforme
  const steps = t.slice(1).map((v, i) => v - t[i]);
  assert.ok(steps.every((s) => s === steps[0]), "passo uniforme");
  assert.deepEqual(niceTicks(0), [0, 1]);
  assert.equal(niceTicks(250)[0], 0);
  assert.ok(niceTicks(250)[niceTicks(250).length - 1] >= 250);
});

test("monotonePath smooth curve", () => {
  const p = monotonePath([{ x: 0, y: 10 }, { x: 10, y: 0 }, { x: 20, y: 10 }]);
  assert.ok(p.startsWith("M 0 10"));
  assert.ok(p.includes("C "));
  assert.equal(monotonePath([{ x: 1, y: 1 }]), "M 1 1");
});

/* ---------- dates PT-BR ---------- */

test("formatFullDayPtBr → ter., 24 de nov.", () => {
  assert.equal(formatFullDayPtBr("2026-11-24"), "ter., 24 de nov.");
});

test("formatDayMonth → dd/MM", () => assert.equal(formatDayMonth("2026-11-20"), "20/11"));

test("buildWindowDates contiguous", () => {
  const w = buildWindowDates("2026-11-30", 7);
  assert.equal(w.length, 7);
  assert.equal(w[0], "2026-11-24");
  assert.equal(w[6], "2026-11-30");
});
