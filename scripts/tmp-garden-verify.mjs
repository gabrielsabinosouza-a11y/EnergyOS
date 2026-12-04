import { chromium } from "playwright";
import { readFileSync, mkdirSync } from "node:fs";

const BASE = "http://localhost:3000";
const OUT = "/tmp/garden-shots";
const VID = "/tmp/garden-video";
mkdirSync(OUT, { recursive: true });
mkdirSync(VID, { recursive: true });
const env = readFileSync(".env.local", "utf8");
const apiKey = env.match(/NEXT_PUBLIC_FIREBASE_API_KEY=(.+)/)[1].trim();
const UID = "tmpshotsuid000000000000";
const EMAIL = "shots@example.com";

function fakeIdToken() {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  return [b64({ alg: "none", typ: "JWT" }), b64({ sub: UID, user_id: UID, email: EMAIL, email_verified: true, provider_id: "password", firebase: { identities: { email: [EMAIL] }, sign_in_provider: "password" }, iat: now, exp: now + 3600, aud: apiKey, auth_time: now }), "sig"].join(".");
}

const browser = await chromium.launch({ executablePath: "/home/gabriel/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell" });
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  recordVideo: { dir: VID, size: { width: 1280, height: 720 } },
});
const page = await ctx.newPage();
const errors = [];
const badResponses = [];
page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("connect-src")) errors.push(m.text().slice(0, 250)); });
page.on("pageerror", (e) => errors.push(`[pageerror] ${String(e).slice(0, 250)}`));
page.on("response", (r) => { if (r.status() >= 400) badResponses.push(`${r.status()} ${r.url().slice(0, 120)}`); });

await ctx.route("**/identitytoolkit.googleapis.com/**", async (route) => {
  const url = route.request().url();
  if (url.includes("accounts:signInWithPassword")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ idToken: fakeIdToken(), email: EMAIL, displayName: "CAFÉ", localId: UID, registered: true, refreshToken: "r", expiresIn: "3600" }) });
  if (url.includes("accounts:lookup")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ users: [{ localId: UID, email: EMAIL, emailVerified: true, displayName: "CAFÉ", providerUserInfo: [] }] }) });
  return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
});
await ctx.route("**/securetoken.googleapis.com/**", (route) =>
  route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ access_token: "a", id_token: fakeIdToken(), refresh_token: "r", expires_in: "3600", token_type: "Bearer", project_id: "energyos" }) })
);

// ── login
await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.fill("#login-email", EMAIL);
await page.fill("#login-password", "x");
await page.click('form button[type="submit"]');
await page.waitForURL("**/dashboard**", { timeout: 60000 });
await page.waitForTimeout(1500);

// ── garden
await page.goto(`${BASE}/jardim`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.waitForSelector("canvas", { timeout: 60000 });
const canvas = page.locator("canvas");
const shoot = async (name) => {
  await page.evaluate(() => document.querySelector("canvas")?.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/${name}.png` });
};
await page.waitForTimeout(8000);
await shoot("1-garden-week");

// reset disabled at home?
const resetDisabledHome = await page.locator('[aria-label="Resetar visão"]').isDisabled();
console.log("reset disabled at home:", resetDisabledHome);

// ── presets
await page.click('[aria-label="Visão aérea"]');
await page.waitForTimeout(1800);
await shoot("2-aerial");
await page.click('[aria-label="Visão de perto"]');
await page.waitForTimeout(1800);
await shoot("3-close");
await page.click('[aria-label="Resetar visão"]');
await page.waitForTimeout(1800);

// ── list card -> fly to its tree (use a gave_up "0min" card = dead tree)
const box = await canvas.boundingBox();
const deadCard = page.getByText("0min", { exact: true }).first();
await deadCard.scrollIntoViewIfNeeded().catch(() => {});
await deadCard.click().catch((e) => console.log("dead card click failed:", String(e).slice(0, 120)));
await page.waitForTimeout(3000);
await page.getByRole("button", { name: "Fechar", exact: true }).click().catch(() => {});
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/8-dead-fly.png` });

// ── hover the flown-to tree (now centered): label chip + highlight
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 10 });
await page.waitForTimeout(900);
await page.screenshot({ path: `${OUT}/7-hover.png` });

// ── click select (detail sheet)
await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
await page.waitForTimeout(900);
await page.screenshot({ path: `${OUT}/6-selected.png` });
await page.getByRole("button", { name: "Fechar", exact: true }).click().catch(() => {});
await page.waitForTimeout(500);

// ── effects toggle
await page.click('[aria-label="Ativar modo leve"]');
await page.waitForTimeout(1200);
await shoot("9-effects-off");
await page.click('[aria-label="Ativar efeitos visuais"]');
await page.waitForTimeout(1200);
await shoot("10-effects-on");

// ── keyboard controls (canvas focused)
await page.evaluate(() => { const c = document.querySelector("canvas"); c?.focus(); });
const before = await page.screenshot({ path: `${OUT}/tmp-kb-before.png` });
await page.keyboard.press("ArrowLeft");
await page.keyboard.press("ArrowLeft");
await page.keyboard.press("ArrowLeft");
await page.waitForTimeout(1200);
await shoot("11-keyboard-rotated");
// reset disabled should now be enabled
const resetEnabledAfterRotate = !(await page.locator('[aria-label="Resetar visão"]').isDisabled());
console.log("reset enabled after rotate:", resetEnabledAfterRotate);
await page.keyboard.press("ArrowUp");
await page.waitForTimeout(1200);

// ── Tudo (73) — island grows
await page.getByRole("button", { name: "Tudo", exact: true }).click();
await page.waitForTimeout(3500);
await shoot("4-tudo");

// ── back to Semana (35) — island shrinks
await page.getByRole("button", { name: "Semana", exact: true }).click();
await page.waitForTimeout(3500);

// ── empty state
await page.getByRole("button", { name: "Semana", exact: true }).click();
for (let i = 0; i < 6; i++) { await page.click('[aria-label="Período anterior"]'); }
await page.waitForTimeout(2500);
await shoot("5-empty");

// ── drag rotate + wheel zoom (for the recording)
await page.getByRole("button", { name: "Semana", exact: true }).click().catch(() => {});
for (let i = 0; i < 6; i++) { await page.click('[aria-label="Próximo período"]').catch(() => {}); }
await page.waitForTimeout(1500);
await page.mouse.move(box.x + 600, box.y + 400);
await page.mouse.down();
for (let i = 0; i <= 40; i++) { await page.mouse.move(box.x + 600 + i * 4, box.y + 400 - i, { steps: 1 }); await page.waitForTimeout(40); }
await page.mouse.up();
await page.waitForTimeout(800);
await page.mouse.wheel(0, -600);
await page.waitForTimeout(1200);
await page.mouse.wheel(0, 600);
await page.waitForTimeout(1200);

// ── double-click fly-to (recorded)
await page.mouse.dblclick(box.x + 395, box.y + 385);
await page.waitForTimeout(2600);

console.log("console errors:", errors.length ? errors.slice(0, 10) : "none");
console.log("bad responses:", badResponses.length ? badResponses.slice(0, 10) : "none");
await page.close();
await ctx.close(); // flushes video
await browser.close();
