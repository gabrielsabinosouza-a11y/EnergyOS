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
page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("connect-src")) console.log("[err]", m.text().slice(0, 200)); });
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
await page.evaluate(() => document.querySelector("canvas")?.scrollIntoView({ block: "center" }));
await page.waitForTimeout(7000);

const box = await page.locator("canvas").boundingBox();

// fly to a tree via the list (the "0min" gave_up card), then hover its position
const deadCard = page.getByText("0min", { exact: true }).first();
await deadCard.scrollIntoViewIfNeeded().catch(() => {});
await deadCard.click().catch((e) => console.log("card click failed:", String(e).slice(0, 120)));
await page.waitForTimeout(3000);
await page.getByRole("button", { name: "Fechar", exact: true }).click().catch(() => {});
await page.waitForTimeout(600);

// count pointer events reaching the canvas
await page.evaluate(() => {
  const c = document.querySelector("canvas");
  window.__pm = 0;
  c.addEventListener("pointermove", () => { window.__pm++; });
});

const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
await page.mouse.move(cx - 60, cy - 60, { steps: 5 });
await page.mouse.move(cx, cy, { steps: 15 });
await page.waitForTimeout(1000);

const probe = await page.evaluate(() => {
  const layer = document.querySelector(".pointer-events-none.absolute.inset-0");
  const label = layer?.firstElementChild;
  return {
    pointerMoves: window.__pm,
    cursor: document.querySelector("canvas").style.cursor,
    labelVisibility: label ? getComputedStyle(label).visibility : "no-element",
    labelText: label ? label.textContent?.slice(0, 120) : null,
  };
});
console.log("hover probe:", probe);
await page.screenshot({ path: "/tmp/garden-shots/probe-hover.png" });
await browser.close();
