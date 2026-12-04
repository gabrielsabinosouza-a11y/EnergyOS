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
const bad = [];
page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("connect-src")) errors.push(m.text().slice(0, 200)); });
page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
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

// real payload, fetched via the page's own API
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

let gardenCount = base.length; // pass-through until switched
await ctx.route("**/api/garden**", async (route) => {
  if (gardenCount === base.length) return route.continue();
  return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ entries: expand(gardenCount) }) });
});

// login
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

// ── real-data interactions for the recording: rotate, zoom, dblclick, growth
await page.goto(`${BASE}/jardim`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.waitForSelector("canvas", { timeout: 60000 });
await page.evaluate(() => document.querySelector("canvas")?.scrollIntoView({ block: "center" }));
await page.waitForTimeout(7000);
const box = await page.locator("canvas").boundingBox();

await page.mouse.move(box.x + 500, box.y + 420);
await page.mouse.down();
for (let i = 0; i <= 30; i++) { await page.mouse.move(box.x + 500 + i * 5, box.y + 420 - i * 1.5, { steps: 1 }); await page.waitForTimeout(35); }
await page.mouse.up();
await page.waitForTimeout(600);
await page.mouse.wheel(0, -500);
await page.waitForTimeout(1000);
await page.mouse.wheel(0, 500);
await page.waitForTimeout(1000);
await page.mouse.dblclick(box.x + 395, box.y + 385);
await page.waitForTimeout(2500);
await page.getByRole("button", { name: "Resetar visão" }).click().catch(() => {});
await page.waitForTimeout(1500);

// island growth on film: Semana (39) -> Tudo (~73) -> Semana
await page.getByRole("button", { name: "Tudo", exact: true }).click();
await page.waitForTimeout(3000);
await page.getByRole("button", { name: "Semana", exact: true }).click();
await page.waitForTimeout(3000);

// ── 10 trees
gardenCount = 10;
await page.reload({ waitUntil: "domcontentloaded", timeout: 90000 });
await page.waitForSelector("canvas", { timeout: 60000 });
await page.evaluate(() => document.querySelector("canvas")?.scrollIntoView({ block: "center" }));
await page.waitForTimeout(6000);
await shoot("12-ten-trees");

// ── 1000-tree stress
gardenCount = 1000;
await page.reload({ waitUntil: "domcontentloaded", timeout: 90000 });
await page.waitForSelector("canvas", { timeout: 60000 });
await page.evaluate(() => document.querySelector("canvas")?.scrollIntoView({ block: "center" }));
await page.waitForTimeout(9000);
await shoot("13-stress-1000");

// FPS while slowly rotating the 1000-tree island
await page.evaluate(() => {
  const c = document.querySelector("canvas");
  const r = c.getBoundingClientRect();
  c.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1, clientX: r.left + 400, clientY: r.top + 400, bubbles: true }));
  let i = 0;
  window.__drag = setInterval(() => {
    i++;
    c.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, clientX: r.left + 400 + i, clientY: r.top + 400, bubbles: true }));
    if (i > 240) { clearInterval(window.__drag); c.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, clientX: r.left + 640, clientY: r.top + 400, bubbles: true })); }
  }, 16);
});
const fps = await page.evaluate(() => new Promise((res) => {
  let n = 0; const t0 = performance.now();
  (function f() { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else res(Math.round(n / 2)); })();
}));
console.log("fps during 1000-tree drag:", fps);
await shoot("13b-stress-rotated");

// ── empty state (retake with final code)
gardenCount = base.length;
await page.reload({ waitUntil: "domcontentloaded", timeout: 90000 });
await page.waitForSelector("canvas", { timeout: 60000 });
await page.waitForTimeout(6000);
await page.getByRole("button", { name: "Semana", exact: true }).click();
for (let i = 0; i < 6; i++) { await page.click('[aria-label="Período anterior"]'); }
await page.waitForTimeout(2500);
await shoot("5-empty");

console.log("console errors:", errors.length ? errors.slice(0, 8) : "none");
console.log("bad responses:", bad.length ? bad.slice(0, 8) : "none");
await page.close();
await ctx.close();
await browser.close();
