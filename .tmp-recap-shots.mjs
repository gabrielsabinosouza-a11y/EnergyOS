import { chromium } from "playwright";
import fs from "node:fs";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const OUT = "/tmp/opencode/recap-shots-fixed";
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM ?? "/home/gabriel/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell",
  args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-gpu"],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  timezoneId: "America/Sao_Paulo",
});
await context.addCookies([
  { name: "energyos_session", value: "1", domain: "localhost", path: "/" },
]);
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });

await page.goto(`${BASE}/perfil`, { waitUntil: "domcontentloaded", timeout: 120000 });
await page.getByText("Recap mensal").waitFor({ state: "visible", timeout: 120000 });

// Force a fresh generation through the real button.
const generate = page.getByRole("button", { name: /Gerar recap|Gerando/ });
await generate.click();
await page.getByText(/atualizado com sucesso/).waitFor({ state: "visible", timeout: 120000 });
await page.screenshot({ path: `${OUT}/00-perfil-generated.png` });

// Open the current-month recap.
await page.getByRole("button", { name: /Ver recap de/ }).first().click();
await page.locator('[role="dialog"]').waitFor({ state: "visible", timeout: 60000 });
await page.waitForTimeout(1200);

// Slide 0 is the intro; advance to slide 3 (Liga do mês) and slide 4 (Jardim).
for (let i = 0; i < 3; i++) {
  await page.getByRole("button", { name: "Próximo slide" }).click();
  await page.waitForTimeout(1400);
}
await page.screenshot({ path: `${OUT}/01-liga-do-mes.png` });

await page.getByRole("button", { name: "Próximo slide" }).click();
await page.waitForTimeout(1600);
await page.screenshot({ path: `${OUT}/02-energias-plantadas.png` });

console.log("saved:", fs.readdirSync(OUT).join(", "));
console.log("ERRORS:", errors.length ? errors.slice(0, 10).join("\n") : "(none)");
await browser.close();
