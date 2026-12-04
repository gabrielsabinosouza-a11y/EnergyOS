import { chromium } from "playwright";
import { readFileSync } from "node:fs";

const BASE = "http://localhost:3000";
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
await ctx.route("**/identitytoolkit.googleapis.com/**", async (route) => {
  const url = route.request().url();
  if (url.includes("accounts:signInWithPassword")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ idToken: fakeIdToken(), email: EMAIL, displayName: "CAFÉ", localId: UID, registered: true, refreshToken: "r", expiresIn: "3600" }) });
  if (url.includes("accounts:lookup")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ users: [{ localId: UID, email: EMAIL, emailVerified: true, displayName: "CAFÉ", providerUserInfo: [] }] }) });
  return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
});
await ctx.route("**/securetoken.googleapis.com/**", (route) =>
  route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ access_token: "a", id_token: fakeIdToken(), refresh_token: "r", expires_in: "3600", token_type: "Bearer", project_id: "energyos" }) })
);
await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.fill("#login-email", EMAIL);
await page.fill("#login-password", "x");
await page.click('form button[type="submit"]');
await page.waitForURL("**/dashboard**", { timeout: 60000 });
await page.goto(`${BASE}/jardim`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.waitForSelector("canvas", { timeout: 60000 });
await page.waitForTimeout(7000);

async function dragFps() {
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
  return page.evaluate(() => new Promise((res) => {
    let n = 0; const t0 = performance.now();
    (function f() { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else res(Math.round(n / 2)); })();
  }));
}
console.log("39-tree fps during drag:", await dragFps());
await browser.close();
