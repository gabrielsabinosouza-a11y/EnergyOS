import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ENERGY_TYPES, isEnergyType, resolveDefaultEnergy } from "./energy-assets";
import { auraStageImageCandidates } from "./aura-images";
import type { TimerGrowthStage } from "./focus-growth";

const STAGES: Array<TimerGrowthStage | "die"> = ["begin", "mid", "full", "die"];

test("energy defaults only select valid owned auras", () => {
  assert.equal(isEnergyType("flame"), true);
  assert.equal(isEnergyType("not-an-energy"), false);
  assert.equal(resolveDefaultEnergy(["water", "unknown"]), "water");
  assert.equal(resolveDefaultEnergy(["unknown", "ice"]), "ice");
  assert.equal(resolveDefaultEnergy([]), "flame");
});

test("every aura/stage resolves to a candidate with a fallback", () => {
  for (const auraId of ENERGY_TYPES) {
    for (const stage of STAGES) {
      const candidates = auraStageImageCandidates(auraId, stage);
      assert.ok(candidates.length >= 1 && candidates[candidates.length - 1].length > 0, `${auraId} ${stage} fallback`);
      // Candidates are unique.
      assert.equal(new Set(candidates).size, candidates.length);
    }
  }
});

test("fallback is derived from the aura's legacy icon", () => {
  const [first, fallback] = auraStageImageCandidates("water", "begin");
  assert.equal(first, "/energies/water/water_begin.png");
  assert.equal(fallback, "/energies/water/water_start.png");

  const iceDie = auraStageImageCandidates("ice", "die");
  assert.equal(iceDie[0], "/energies/ice/ice_die.png");
  assert.ok(iceDie[1]); // ice only ships a legacy "gave_up" icon — must exist
});

test("Premium aura stages use their shipped level-specific artwork", () => {
  const assets = {
    coconut_tree: ["coconut1", "coconut2", "coconut3", "coconut_dead"],
    hotel: ["hotel1", "hotel2", "hotel3", "hotel_dead"],
    sun: ["sun1", "sun2", "sun3", "sun_dead"],
  } as const;
  const stages = ["begin", "mid", "full", "die"] as const;

  for (const [auraId, names] of Object.entries(assets)) {
    stages.forEach((stage, index) => {
      const [asset] = auraStageImageCandidates(auraId, stage);
      assert.equal(asset, `/energies/PREMIUM/${auraId}/${names[index]}.png`);
      assert.ok(existsSync(join(process.cwd(), "public", asset)), `${auraId} ${stage}: ${asset}`);
    });
  }
});

test("seasonal auras resolve stage images under /assets/seasons/", () => {
  // santa_hat is a Christmas seasonal aura — its stage art ships next to the
  // aura's existing asset under /assets/seasons/christmas/auras/.
  const candidates = auraStageImageCandidates("santa_hat", "full");
  assert.ok(candidates.includes("/assets/seasons/christmas/auras/santa_hat_full.png"));
  assert.ok(candidates.some((c) => existsSync(join(process.cwd(), "public", c))));
});

test("seasonal auras resolve stage images with their event-art fallback", () => {
  // Seasonal stage art lives under /assets/seasons/... (ENERGY_CONFIGS), not
  // /energies/{auraId}/ — the generic /energies/ path cannot exist for these,
  // so the derived path next to the existing asset goes FIRST (no guaranteed
  // 404 request) and the generic path is only a later fallback.
  for (const auraId of ["santa_hat", "xmas_wreath", "jack_o_lantern", "bunny"]) {
    for (const stage of STAGES) {
      const candidates = auraStageImageCandidates(auraId, stage);
      assert.ok(candidates[0].startsWith("/assets/seasons/"), `${auraId} ${stage} first -> ${candidates[0]}`);
      assert.ok(candidates[0].endsWith(`_${stage}.png`), `${auraId} ${stage} is stage art`);
      assert.ok(candidates.includes(`/energies/${auraId}/${auraId}_${stage}.png`), `${auraId} ${stage} generic fallback kept`);
      assert.ok(candidates.length >= 2, `${auraId} ${stage} must have a fallback`);
    }
  }
});

test("the first candidate exists on disk for shipped seasonal auras", () => {
  // Seasonal first candidates used to be the generic /energies/ path, which
  // never exists for these auras — a guaranteed 404 on every probe. The
  // derived path next to the existing asset must be present on disk. Only
  // covers seasons whose art actually ships (christmas/newyear); halloween
  // and easter ship no art at all yet.
  for (const auraId of ["santa_hat", "xmas_wreath"]) {
    for (const stage of STAGES) {
      const [first] = auraStageImageCandidates(auraId, stage);
      assert.ok(
        existsSync(join(process.cwd(), "public", first)),
        `${auraId}_${stage}: missing ${first}`,
      );
    }
  }
});
