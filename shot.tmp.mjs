import { chromium } from "playwright";
const browser = await chromium.launch({ args: ["--no-sandbox"] });
for (const [name, vp, mobile] of [["desktop", { width: 1440, height: 950 }, false], ["mobile", { width: 390, height: 844 }, true]]) {
  const ctx = await browser.newContext({ viewport: vp, isMobile: mobile, hasTouch: mobile });
  await ctx.addCookies([{ name: "energyos_session", value: "dev-e2e", domain: "localhost", path: "/" }]);
  const page = await ctx.newPage();
  await page.goto("http://localhost:3100/dashboard", { waitUntil: "domcontentloaded", timeout: 120000 });
  await page.waitForSelector(".panel", { timeout: 60000 }).catch(() => {});
  await page.waitForFunction(() => document.documentElement.getAttribute("data-season") === "prime", null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2500);
  const habits = page.locator(".panel", { hasText: "HÁBITOS" }).first();
  await habits.scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(800);
  await page.screenshot({ path: `/tmp/opencode/prime-${name}.png` });
  // hover the Hábitos panel center and re-shot to confirm it stays straight
  const b = await habits.boundingBox().catch(() => null);
  if (b) { await page.mouse.move(b.x + b.width * 0.7, b.y + b.height * 0.5); await page.waitForTimeout(700); await page.screenshot({ path: `/tmp/opencode/prime-${name}-hover.png` }); }
  await ctx.close();
}
await browser.close();
console.log("done");
