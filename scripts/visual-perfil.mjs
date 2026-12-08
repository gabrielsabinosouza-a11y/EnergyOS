import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const OUT = "/tmp/perfil-shots";
mkdirSync(OUT, { recursive: true });

const widths = [1920, 1440, 1280, 1024, 768, 390];
const browser = await chromium.launch({
  executablePath: "/home/gabriel/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell",
  args: ["--no-sandbox"],
});

async function measure(page, label) {
  return page.evaluate(() => {
    const r = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, width: b.width, height: b.height };
    };
    return {
      avatar: r("[data-perfil-avatar]"),
      identity: r("[data-perfil-identity]"),
      card: r("[data-level-card] > div:last-child"), // inner motion card (visible box)
      cardOuter: r("[data-level-card]"),
      stats: r("[data-perfil-stats]"),
    };
  });
}

const rows = [];
for (const w of widths) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
  await ctx.addCookies([{ name: "energyos_session", value: "dev-bypass", domain: "localhost", path: "/" }]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("PAGEERROR", w, e.message));
  await page.goto(`${BASE}/perfil`, { waitUntil: "domcontentloaded", timeout: 120000 }).catch(async () => {
    await page.waitForTimeout(4000);
  });
  await page.waitForSelector("[data-level-card]", { timeout: 90000 }).catch(() => console.log("no card", w));
  await page.waitForTimeout(2500);
  const m = await measure(page);
  const card = m.card ?? m.cardOuter;
  const row = {
    w,
    topDiff: m.avatar && card ? +(card.top - m.avatar.top).toFixed(1) : null,
    botDiff: m.identity && card ? +(m.identity.bottom - card.bottom).toFixed(1) : null,
    gapStats: card && m.stats ? +(m.stats.top - card.bottom).toFixed(1) : null,
  };
  rows.push(row);
  await page.screenshot({ path: `${OUT}/perfil-${w}.png`, fullPage: false });
  await ctx.close();
}

console.table(rows);
await browser.close();
