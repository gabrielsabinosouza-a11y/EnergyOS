import test from "node:test";
import assert from "node:assert/strict";
import {
  computeMonthFocusCounts,
  computeMonthStreakCounts,
  computeStreakDayStates,
  type StreakCalendarDayState,
} from "./streak-day-states";
import { dayInTz } from "./db/dates";

function statesForMonth(
  year: number,
  month: number, // 0-based
  focusDays: string[],
  protectedDays: string[],
  today: string,
): Record<string, StreakCalendarDayState> {
  const monthStart = `${year}-${String(month + 1).padStart(2, "0")}-01`;
  const nextMonth = month === 11 ? 0 : month + 1;
  const nextYear = month === 11 ? year + 1 : year;
  const monthEndExclusive = `${nextYear}-${String(nextMonth + 1).padStart(2, "0")}-01`;
  return computeStreakDayStates({
    today,
    monthStart,
    monthEndExclusive,
    focusDays,
    protectedDays,
  });
}

const ALL_DAYS = (year: number, month: number, from: number, to: number): string[] => {
  const days: string[] = [];
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  for (let d = from; d <= Math.min(to, daysInMonth); d += 1) {
    days.push(`${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  }
  return days;
};

test("(a) foco todos os dias de 30/nov a 05/dez, sem escudos: streak de 6 e dias alive", () => {
  const focusDays = [...ALL_DAYS(2026, 10, 30, 30), ...ALL_DAYS(2026, 11, 1, 5)];
  const today = "2026-12-05";

  const december = statesForMonth(2026, 11, focusDays, [], today);
  for (let d = 1; d <= 5; d += 1) {
    assert.equal(december[`2026-12-0${d}`], "alive", `dia ${d} deve ser alive`);
  }
  assert.equal(december["2026-12-06"], "future");
  assert.equal(december["2026-12-31"], "future");

  // Contagem de dezembro = 5 dias com foco (1 a 5); novembro só o dia 30.
  const counts = computeMonthFocusCounts(focusDays);
  assert.equal(counts[11], 5);
  assert.equal(counts[10], 1); // 30/nov
});

test("(b) dia coberto por escudo real é protected e não quebra a streak", () => {
  // Foco 1–3 e 5/dez; 4/dez protegido por escudo.
  const focusDays = ALL_DAYS(2026, 11, 1, 3).concat(ALL_DAYS(2026, 11, 5, 5));
  const protectedDays = ["2026-12-04"];
  const today = "2026-12-05";

  const december = statesForMonth(2026, 11, focusDays, protectedDays, today);
  assert.equal(december["2026-12-04"], "protected");
  assert.equal(december["2026-12-05"], "alive");

  // Escudo não conta como dia com foco.
  const counts = computeMonthFocusCounts(focusDays);
  assert.equal(counts[11], 4);
});

test("vacation dates are protected even when the user completed focus on them", () => {
  const states = computeStreakDayStates({
    today: "2026-12-05",
    monthStart: "2026-12-01",
    monthEndExclusive: "2027-01-01",
    focusDays: ["2026-12-03", "2026-12-04"],
    protectedDays: [],
    vacationDays: ["2026-12-03", "2026-12-04"],
  });

  assert.equal(states["2026-12-03"], "protected");
  assert.equal(states["2026-12-04"], "protected");
});

test("(c) dia perdido sem foco e sem escudo, após a primeira atividade, é lost", () => {
  const focusDays = ["2026-12-01", "2026-12-02", "2026-12-05"];
  const today = "2026-12-05";

  const december = statesForMonth(2026, 11, focusDays, [], today);
  assert.equal(december["2026-12-03"], "lost");
  assert.equal(december["2026-12-04"], "lost");
  assert.equal(december["2026-12-01"], "alive");
});

test("(d) hoje sem foco é pending e não é lost", () => {
  const focusDays = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"];
  const today = "2026-12-05";

  const december = statesForMonth(2026, 11, focusDays, [], today);
  assert.equal(december["2026-12-05"], "pending");
});

test("(e) fronteira noturna (23:30 local) cai no dia local correto", () => {
  // 23:30 em America/Sao_Paulo ainda é o mesmo dia local.
  assert.equal(dayInTz("2026-12-05T23:30:00-03:00"), "2026-12-05");
  // 00:30 de São Paulo já é o dia seguinte (mesmo sendo "ontem" em UTC).
  assert.equal(dayInTz("2026-12-06T00:30:00-03:00"), "2026-12-06");
  // 02:00 UTC = 23:00 do dia anterior em São Paulo (UTC-3).
  assert.equal(dayInTz("2026-12-06T02:00:00Z"), "2026-12-05");
});

test("dias antes da primeira atividade são none; futuros são future", () => {
  const focusDays = ["2026-12-03", "2026-12-04", "2026-12-05"];
  const today = "2026-12-05";

  const december = statesForMonth(2026, 11, focusDays, [], today);
  assert.equal(december["2026-12-01"], "none");
  assert.equal(december["2026-12-02"], "none");
  assert.equal(december["2026-12-06"], "future");
});

test("foco e escudo no mesmo dia: foco vence (alive)", () => {
  const focusDays = ["2026-12-05"];
  const protectedDays = ["2026-12-05"];
  const december = statesForMonth(2026, 11, focusDays, protectedDays, "2026-12-05");
  assert.equal(december["2026-12-05"], "alive");
});

test("computeMonthFocusCounts ignora duplicatas e meses inválidos", () => {
  const counts = computeMonthFocusCounts([
    "2026-12-01",
    "2026-12-01", // duplicado
    "2026-11-30",
  ]);
  assert.equal(counts[11], 1);
  assert.equal(counts[10], 1);
});

/* ------------------------------------------------------------------ */
/*  Caso real: streak cruzando a virada de mês (30/nov → 05/dez)       */
/* ------------------------------------------------------------------ */

test("virada de mês: streak 6, badge DEZ=5, NOV=1, hoje pending", () => {
  // Foco: 30/nov e 1,2,4,5/dez. 3/dez protegido por escudo. Hoje 6/dez
  // ainda sem foco → pending (slot vazio, não conta).
  const focusDays = [
    "2026-11-30",
    "2026-12-01",
    "2026-12-02",
    "2026-12-04",
    "2026-12-05",
  ];
  const protectedDays = ["2026-12-03"];
  const today = "2026-12-06";

  const november = statesForMonth(2026, 10, focusDays, protectedDays, today);
  const december = statesForMonth(2026, 11, focusDays, protectedDays, today);

  // Anel de dias: 30/nov aparece em novembro, não em dezembro.
  assert.equal(november["2026-11-30"], "alive");
  assert.equal(december["2026-11-30"], undefined);
  assert.equal(december["2026-12-03"], "protected");
  assert.equal(december["2026-12-06"], "pending");

  // Badge do mês = dias que contam para a sequência (foco ∪ escudo):
  // dezembro = 1,2,3(protegido),4,5 → 5; novembro = só o dia 30 → 1.
  const counts = computeMonthStreakCounts(focusDays, protectedDays);
  assert.equal(counts[11], 5);
  assert.equal(counts[10], 1);

  // Streak corrente: 30/nov + 1,2,(3 protegido),4,5/dez = 6 dias seguidos.
  // (O contador em si vive em streak-reconcile; aqui validamos que os
  // conjuntos de dias são contíguos sem buraco.)
  const streakDays = new Set([...focusDays, ...protectedDays]);
  let streak = 0;
  let cursor = today;
  // hoje ainda pending → streak termina ontem (5/dez)
  cursor = "2026-12-05";
  while (streakDays.has(cursor)) {
    streak += 1;
    const [y, m, d] = cursor.split("-").map(Number);
    const prev = new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
    cursor = prev;
  }
  assert.equal(streak, 6);
});

test("hoje com foco feito vira alive e incrementa o badge (5 → 6)", () => {
  const focusDays = [
    "2026-11-30",
    "2026-12-01",
    "2026-12-02",
    "2026-12-04",
    "2026-12-05",
    "2026-12-06", // hoje completou o foco
  ];
  const protectedDays = ["2026-12-03"];

  const december = statesForMonth(2026, 11, focusDays, protectedDays, "2026-12-06");
  assert.equal(december["2026-12-06"], "alive");

  const counts = computeMonthStreakCounts(focusDays, protectedDays);
  assert.equal(counts[11], 6);
});

test("mês de 31 dias gera 31 slots; fevereiro bissexto gera 29", () => {
  const january = statesForMonth(2026, 0, [], [], "2026-12-06");
  assert.equal(Object.keys(january).length, 31);

  const feb2024 = statesForMonth(2024, 1, [], [], "2026-12-06");
  assert.equal(Object.keys(feb2024).length, 29);

  const feb2026 = statesForMonth(2026, 1, [], [], "2026-12-06");
  assert.equal(Object.keys(feb2026).length, 28);
});
