import assert from "node:assert/strict";
import test from "node:test";
import {
  getRank,
  rankForAchievements,
  rankForLevel,
  rankByTier,
  RANK_ACHIEVEMENT_THRESHOLDS_PCT,
  type GetRankResult,
  type RankTier,
} from "./ranks";

/** Teste de conta do usuário: nível 2, 7/12 conquistas → Aprendiz (tier 2). */
test("conta do usuário (Nível 2, 7/12 conquistas) → Aprendiz", () => {
  const r = getRank({ level: 2, unlockedAchievements: 7, totalAchievements: 12 });
  assert.equal(r.tier, 2);
  assert.equal(r.rank.name, "Aprendiz");
  assert.equal(r.xpTier, 2);
  // 7/12 = 58,33% → arredondado p/ cima = 59% → tier 3 (Veterano)
  assert.equal(r.achievementTier, 3);
  assert.equal(r.nextRankName, "Veterano");
});

test("usuário novo (Nível 1, 0 conquistas) → Explorador", () => {
  const r = getRank({ level: 1, unlockedAchievements: 0, totalAchievements: 12 });
  assert.equal(r.tier, 1);
  assert.equal(r.rank.name, "Explorador");
  assert.equal(r.progressToNext, 0);
});

test("12/12 conquistas com Nível 1 → Explorador (menor dos dois vence)", () => {
  const r = getRank({ level: 1, unlockedAchievements: 12, totalAchievements: 12 });
  assert.equal(r.tier, 1);
  assert.equal(r.rank.name, "Explorador");
  assert.equal(r.xpTier, 1);
  assert.equal(r.achievementTier, 4);
});

test("Nível 4+ com poucas conquistas → Explorador (XP não sobe sozinho)", () => {
  const r = getRank({ level: 4, unlockedAchievements: 0, totalAchievements: 12 });
  assert.equal(r.tier, 1);
  assert.equal(r.rank.name, "Explorador");
});

test("Nível 4 e 12/12 conquistas → Mestre (rank máximo)", () => {
  const r = getRank({ level: 4, unlockedAchievements: 12, totalAchievements: 12 });
  assert.equal(r.tier, 4);
  assert.equal(r.rank.name, "Mestre");
  assert.equal(r.progressToNext, 100);
  assert.equal(r.nextRankName, null);
  assert.equal(r.requirements.level.met, true);
  assert.equal(r.requirements.achievements.met, true);
});

test("zero conquistas com total zero → Explorador (não quebra divisão)", () => {
  const r = getRank({ level: 1, unlockedAchievements: 0, totalAchievements: 0 });
  assert.equal(r.tier, 1);
  assert.equal(r.rank.name, "Explorador");
});

test("rank nunca sobe acima do critério limitante (Nível 3, 1 conquista)", () => {
  const r = getRank({ level: 3, unlockedAchievements: 1, totalAchievements: 12 });
  assert.equal(r.tier, 1);
  assert.equal(r.rank.name, "Explorador");
});

test("níveis inválidos caem em Nível 1", () => {
  assert.equal(getRank({ level: 0, unlockedAchievements: 0, totalAchievements: 0 }).tier, 1);
  assert.equal(getRank({ level: NaN as unknown as number, unlockedAchievements: 0, totalAchievements: 0 }).tier, 1);
  assert.equal(getRank({ level: -5, unlockedAchievements: 0, totalAchievements: 0 }).tier, 1);
});

// ── Thresholds de conquista (arredondado para cima) ──────────────────────

test("threshold de conquistas com 12 conquistas: 0 / 2 / 5 / 9", () => {
  const total = 12;
  // tier 2 (15%): ceil(0.15*12)=ceil(1.8)=2
  assert.equal(achievementsNeeded(total, 2), 2);
  // tier 3 (40%): ceil(0.40*12)=ceil(4.8)=5
  assert.equal(achievementsNeeded(total, 3), 5);
  // tier 4 (75%): ceil(0.75*12)=ceil(9)=9
  assert.equal(achievementsNeeded(total, 4), 9);
  // tier 1 é sempre 0
  assert.equal(achievementsNeeded(total, 1), 0);
});

test("rankForAchievements fronteiras com 12 conquistas", () => {
  // 0 conquistas → 0% → tier 1
  assert.equal(rankForAchievements(0, 12), 1);
  // 1 conquista → ceil(1/12*100)=ceil(8.33)=9% → tier 1
  assert.equal(rankForAchievements(1, 12), 1);
  // 2 conquistas → ceil(16.66)=17% → tier 2
  assert.equal(rankForAchievements(2, 12), 2);
  // 4 conquistas → ceil(33.33)=34% → tier 2
  assert.equal(rankForAchievements(4, 12), 2);
  // 5 conquistas → ceil(41.66)=42% → tier 3
  assert.equal(rankForAchievements(5, 12), 3);
  // 8 conquistas → ceil(66.66)=67% → tier 3
  assert.equal(rankForAchievements(8, 12), 3);
  // 9 conquistas → ceil(75)=75% → tier 4
  assert.equal(rankForAchievements(9, 12), 4);
  // 12 conquistas → 100% → tier 4
  assert.equal(rankForAchievements(12, 12), 4);
});

test("rankForLevel mapeamento", () => {
  assert.equal(rankForLevel(1), 1);
  assert.equal(rankForLevel(2), 2);
  assert.equal(rankForLevel(3), 3);
  assert.equal(rankForLevel(4), 4);
  assert.equal(rankForLevel(100), 4);
  assert.equal(rankForLevel(0), 1);
});

test("rankByTier retorna a definição correta", () => {
  assert.equal(rankByTier(1).name, "Explorador");
  assert.equal(rankByTier(2).name, "Aprendiz");
  assert.equal(rankByTier(3).name, "Veterano");
  assert.equal(rankByTier(4).name, "Mestre");
});

// ── progresso e requisitos ───────────────────────────────────────────────

function achievementsNeeded(total: number, tier: RankTier): number {
  const pct = RANK_ACHIEVEMENT_THRESHOLDS_PCT[tier];
  if (pct === 0) return 0;
  return Math.ceil((pct / 100) * total);
}

test("progresso para o próximo rank no Mestre é 100", () => {
  const r = getRank({ level: 4, unlockedAchievements: 12, totalAchievements: 12 });
  assert.equal(r.progressToNext, 100);
});

test("requisitos do popover mostram check/X corretos (Nível 2, 7/12 → próximo Veterano)", () => {
  const r = getRank({ level: 2, unlockedAchievements: 7, totalAchievements: 12 });
  // Próximo rank = Veterano (tier 3): precisa nível 3 e 5 conquistas.
  assert.equal(r.requirements.level.needed, 3);
  assert.equal(r.requirements.level.met, false); // nível 2 < 3
  assert.equal(r.requirements.achievements.needed, 5);
  assert.equal(r.requirements.achievements.met, true); // 7 >= 5
});
