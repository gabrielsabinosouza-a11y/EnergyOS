import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

const globals = read("../app/globals.css");
const provider = read("../components/seasonal/season-provider.tsx");
const tiltCard = read("../components/ui/tilt-card.tsx");
const motion = read("../lib/motion.ts");

test("Prime cards: shared provider no longer tilts or parallaxes cards", () => {
  assert.ok(!provider.includes("rotateX("), "provider must not rotate cards");
  assert.ok(!provider.includes("prime-parallax-layer\")"), "provider must not parallax layers");
  assert.ok(!provider.includes("--prime-specular"), "provider must not track specular highlight");
  assert.ok(!provider.includes("perspective(1000px)"), "provider must not apply perspective");
});

test("Prime cards: shared tilt utilities are flat (no rotation values applied)", () => {
  assert.ok(!/rotateX\s*:/.test(tiltCard.replace(/^\s*\*/gm, "")), "tilt-card must not set rotateX");
  assert.ok(!tiltCard.includes("preserve-3d"), "tilt-card must not use preserve-3d");
  assert.ok(!motion.includes("transformPerspective"), "useCardTilt must not set a perspective");
});

test("Synthwave (Prime) cards: CSS is a flat 1px magenta→violet→cyan LED border with soft glow", () => {
  const gradient = globals.match(/--prime-border-gradient:\s*([^;]+);/)?.[1] ?? "";
  assert.ok(gradient.includes("240, 85, 212"), "border starts at synthwave magenta");
  assert.ok(gradient.includes("124, 90, 255"), "border passes through synthwave violet");
  assert.ok(gradient.includes("58, 231, 255"), "border ends at synthwave cyan");

  const cardRule = globals.match(/\[data-season="prime"\] :is\(\.panel[^\{]+\{([\s\S]*?)\n\}/)?.[1] ?? "";
  assert.ok(cardRule.includes("border: 1px solid transparent"), "thin 1px border");
  assert.ok(cardRule.includes("var(--prime-border-gradient) border-box"), "gradient border-box LED");
  assert.ok(!cardRule.includes("transform"), "card rule must not transition/apply transform");
  assert.ok(globals.includes("--prime-led-glow: 0 0 18px rgba(124, 90, 255, .13)"), "soft low-opacity glow");

  const hover = globals.match(/\[data-season="prime"\] :is\(\.panel[^\{]*\):hover \{([\s\S]*?)\n\}/)?.[1] ?? "";
  assert.ok(hover.includes("--prime-led-glow-hover"), "hover brightens glow slightly");
  assert.ok(!hover.includes("rotate"), "hover must not rotate the card");

  assert.ok(!globals.includes("prime-card-led-travel"), "travelling LED animation removed");
  assert.ok(!globals.includes("prime-parallax-slow"), "scroll parallax keyframes removed");
});

test("Prime copy no longer mentions 3D/depth/parallax as card effects", () => {
  const premium = read("../app/premium/page.tsx");
  assert.ok(!premium.includes("efeitos 3D"), "premium page must not mention 3D effects");
  for (const lang of ["pt-BR", "en", "es"]) {
    const messages = JSON.parse(read(`../messages/${lang}.json`)) as {
      settings?: { appearance?: { primeEffectsDesc?: string } };
    };
    const desc = messages.settings?.appearance?.primeEffectsDesc ?? "";
    assert.ok(!/3D|parallax|paralaje|profundidade|depth|profundidad/i.test(desc), `${lang} primeEffectsDesc`);
  }
});
