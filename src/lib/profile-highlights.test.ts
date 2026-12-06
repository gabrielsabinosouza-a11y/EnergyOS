import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { AchievementProgress } from "@/types";
import {
  MAX_FEATURED_ACHIEVEMENTS,
  resolveFeaturedAchievementIds,
  toggleFeaturedAchievement,
} from "./profile-highlights";
import { formatFocusMinutes } from "./profile-format";
import { getRankImage, RANK_ORDER } from "./ranks";

function achievement(id: string, unlockedTier: number): AchievementProgress {
  return {
    id,
    title: id,
    description: "",
    category: "focus",
    thresholds: [1],
    currentValue: unlockedTier,
    unlockedTier,
    previousTier: 0,
    justUnlocked: false,
    isFeatured: false,
  };
}

test("highlight selections add, remove, and retain saved order", () => {
  const unlocked = new Set(["first", "second", "third"]);
  const added = toggleFeaturedAchievement(["first", "second"], "third", unlocked);
  assert.deepEqual(added, { ok: true, achievementIds: ["first", "second", "third"] });

  const removed = toggleFeaturedAchievement(added.ok ? added.achievementIds : [], "second", unlocked);
  assert.deepEqual(removed, { ok: true, achievementIds: ["first", "third"] });
  assert.deepEqual(
    resolveFeaturedAchievementIds(
      [achievement("first", 1), achievement("second", 1), achievement("third", 1)],
      removed.ok ? removed.achievementIds : [],
    ),
    ["first", "third"],
  );
});

test("highlights reject locked achievements and enforce the six-item maximum", () => {
  const current = Array.from({ length: MAX_FEATURED_ACHIEVEMENTS }, (_, index) => `achievement-${index}`);
  const unlocked = new Set([...current, "locked"]);
  assert.deepEqual(toggleFeaturedAchievement(current, "locked", unlocked), {
    ok: false,
    error: `Você já destacou ${MAX_FEATURED_ACHIEVEMENTS} conquistas.`,
  });
  assert.deepEqual(toggleFeaturedAchievement(current, "not-unlocked", unlocked), {
    ok: false,
    error: "Só é possível destacar conquistas desbloqueadas.",
  });
  assert.deepEqual(
    resolveFeaturedAchievementIds(
      [...current.map((id) => achievement(id, 1)), achievement("locked", 0)],
      [...current, "locked"],
    ),
    current,
  );
});

test("lifetime focus formatting includes hours and leftover minutes", () => {
  assert.equal(formatFocusMinutes(0), "0h");
  assert.equal(formatFocusMinutes(60), "1h");
  assert.equal(formatFocusMinutes(750), "12h 30min");
  assert.equal(formatFocusMinutes(45), "45min");
});

test("rank badges resolve to the authored Niveis image for every rank", () => {
  for (const [index, rank] of RANK_ORDER.entries()) {
    const asset = getRankImage(rank.id);
    assert.equal(asset, `/Niveis/derivatives/nivel${index + 1}-256.webp`);
    assert.ok(existsSync(join(process.cwd(), "public", asset)));
  }
});
