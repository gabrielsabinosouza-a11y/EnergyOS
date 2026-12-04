import { chromium } from "playwright";
import { readFileSync, mkdirSync } from "node:fs";

const BASE = "http://localhost:3000";
const OUT = "/tmp/garden-shots";
mkdirSync(OUT, { recursive: true });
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
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errors = [];
const warns = [];
const bad = [];
page.on("console", (m) => {
  if (m.type() === "error" && !m.text().includes("connect-src")) errors.push(m.text().slice(0, 300));
  if (m.type() === "warning" && !m.text().includes("connect-src") && !/React DevTools|Download the React/.test(m.text())) warns.push(m.text().slice(0, 200));
});
page.on("pageerror", (e) => errors.push(String(e).slice(0, 300)));
page.on("response", (r) => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url().slice(0, 100)}`); });

await ctx.route("**/identitytoolkit.googleapis.com/**", async (route) => {
  const url = route.request().url();
  if (url.includes("accounts:signInWithPassword")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ idToken: fakeIdToken(), email: EMAIL, displayName: "CAFÉ", localId: UID, registered: true, refreshToken: "r", expiresIn: "3600" }) });
  if (url.includes("accounts:lookup")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ users: [{ localId: UID, email: EMAIL, emailVerified: true, displayName: "CAFÉ", providerUserInfo: [] }] }) });
  return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
});
await ctx.route("**/securetoken.googleapis.com/**", (route) =>
  route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ access_token: "a", id_token: fakeIdToken(), refresh_token: "r", expires_in: "3600", token_type: "Bearer", project_id: "energyos" }) })
);

const real = await (await fetch(`${BASE}/api/garden`)).json();
const base = real.entries;
console.log("real entries:", base.length);
const TYPES = ["santa_hat", "flame", "ice", "light", "water", "earth"];
function expand(n) {
  const now = Date.now();
  return Array.from({ length: n }, (_, i) => {
    const src = base[i % base.length];
    const status = i % 20 === 0 ? "gave_up" : i % 7 === 0 ? "active" : "completed";
    return {
      ...src,
      id: 900000 + i,
      energyType: TYPES[i % TYPES.length],
      auraId: TYPES[i % TYPES.length],
      status,
      growthStage: status === "gave_up" ? "sprout" : i % 3 === 0 ? "young" : "mature",
      plantedAt: new Date(now - (i % 7) * 86400e3 - i * 60e3).toISOString(),
      durationMinutes: [0, 15, 25, 30, 50][i % 5],
    };
  });
}
let gardenCount = base.length;
await ctx.route("**/api/garden**", async (route) => {
  if (gardenCount === base.length) return route.continue();
  return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ entries: expand(gardenCount) }) });
});

await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.fill("#login-email", EMAIL);
await page.fill("#login-password", "x");
await page.click('form button[type="submit"]');
await page.waitForURL("**/dashboard**", { timeout: 60000 });

const shoot = async (name) => {
  await page.evaluate(() => document.querySelector("canvas")?.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/${name}.png` });
};

await page.goto(`${BASE}/jardim`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.waitForSelector("canvas", { timeout: 60000 });
await page.evaluate(() => document.querySelector("canvas")?.scrollIntoView({ block: "center" }));
await page.waitForTimeout(9000);
await shoot("v2-1-home-week");

// interactions still work: rotate, zoom, presets, hover, dblclick
const box = await page.locator("canvas").boundingBox();
await page.mouse.move(box.x + 500, box.y + 420);
await page.mouse.down();
for (let i = 0; i <= 24; i++) { await page.mouse.move(box.x + 500 + i * 6, box.y + 420 - i * 1.2, { steps: 1 }); await page.waitForTimeout(30); }
await page.mouse.up();
await page.waitForTimeout(700);
await shoot("v2-2-rotated");

// hover a tree: sweep until cursor is pointer
let hover = null;
outer: for (let y = 200; y < 640; y += 24) {
  for (let x = 60; x < 720; x += 24) {
    await page.mouse.move(box.x + x, box.y + y);
    const onTree = await page.evaluate(() => document.querySelector("canvas")?.style.cursor === "pointer");
    if (onTree) { hover = { x, y }; break outer; }
  }
  await page.mouse.move(box.x + 20, box.y + 40);
  await page.waitForTimeout(50);
}
if (hover) {
  await page.waitForTimeout(400);
  await shoot("v2-3-hover");
  await page.mouse.dblclick(box.x + hover.x, box.y + hover.y);
  await page.waitForTimeout(2500);
  await shoot("v2-4-fly-close");
  await page.getByRole("button", { name: "Resetar visão" }).click().catch(() => {});
  await page.waitForTimeout(1500);
} else {
  console.log("no tree hovered");
}

await page.getByRole("button", { name: "Visão aérea" }).click();
await page.waitForTimeout(2200);
await shoot("v2-5-aerial");
await page.getByRole("button", { name: "Visão de perto" }).click();
await page.waitForTimeout(2200);
await shoot("v2-6-close");
await page.getByRole("button", { name: "Resetar visão" }).click().catch(() => {});
await page.waitForTimeout(1500);

// growth on film: Semana -> Tudo
await page.getByRole("button", { name: "Tudo", exact: true }).click();
await page.waitForTimeout(3200);
await shoot("v2-7-tudo");

// 1000-tree stress
gardenCount = 1000;
await page.reload({ waitUntil: "domcontentloaded", timeout: 90000 });
await page.waitForSelector("canvas", { timeout: 60000 });
await page.evaluate(() => document.querySelector("canvas")?.scrollIntoView({ block: "center" }));
await page.waitForTimeout(12000);
await shoot("v2-8-stress-1000");

// empty state
gardenCount = base.length;
await page.reload({ waitUntil: "domcontentloaded", timeout: 90000 });
await page.waitForSelector("canvas", { timeout: 60000 });
await page.waitForTimeout(6000);
await page.getByRole("button", { name: "Semana", exact: true }).click();
for (let i = 0; i < 6; i++) { await page.click('[aria-label="Período anterior"]'); }
await page.waitForTimeout(2500);
await shoot("v2-9-empty");

console.log("console errors:", errors.length ? errors.slice(0, 8) : "none");
console.log("console warnings:", warns.length ? warns.slice(0, 6) : "none");
console.log("bad responses:", bad.length ? bad.slice(0, 8) : "none");
await page.close();
await ctx.close();
await browser.close();
