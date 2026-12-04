import { chromium } from "playwright";
const browser = await chromium.launch({
  headless: true,
  executablePath: "/home/gabriel/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell",
  args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-gpu"],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: "America/Sao_Paulo" });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
await page.goto("http://localhost:3000/perfil", { waitUntil: "domcontentloaded", timeout: 120000 });
await page.waitForTimeout(15000);
console.log("URL:", page.url());
console.log("BODY:", (await page.evaluate(() => document.body.innerText)).slice(0, 2500));
console.log("ERRORS:", errors.slice(0, 15).join("\n") || "(none)");
await page.screenshot({ path: "/tmp/opencode/perfil-debug.png" });
await browser.close();
