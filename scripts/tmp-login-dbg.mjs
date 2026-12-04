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
page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.log(`[${m.type()}]`, m.text().slice(0, 200)); });
page.on("pageerror", (e) => console.log("[pageerror]", String(e).slice(0, 300)));

const fbCalls = [];
await ctx.route("**/identitytoolkit.googleapis.com/**", async (route) => {
  const url = route.request().url();
  fbCalls.push(url.split("?")[0].split("/v1/")[1]);
  if (url.includes("accounts:signInWithPassword")) {
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ idToken: fakeIdToken(), email: EMAIL, displayName: "CAFÉ", localId: UID, registered: true, refreshToken: "fake-refresh-token", expiresIn: "3600" }) });
  }
  if (url.includes("accounts:lookup")) {
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ users: [{ localId: UID, email: EMAIL, emailVerified: true, displayName: "CAFÉ", providerUserInfo: [{ providerId: "password", displayName: "CAFÉ", email: EMAIL }] }] }) });
  }
  return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
});
await ctx.route("**/securetoken.googleapis.com/**", (route) =>
  route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ access_token: "fake-access", id_token: fakeIdToken(), refresh_token: "fake-refresh-token", expires_in: "3600", token_type: "Bearer", project_id: "energyos" }) })
);

await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
await page.fill("#login-email", EMAIL);
await page.fill("#login-password", "not-a-real-password");
await page.click('form button[type="submit"]');

for (let i = 0; i < 16; i++) {
  await page.waitForTimeout(1000);
  const err = await page.evaluate(() => document.querySelector('[role="alert"], .auth-error, [class*="error"]')?.textContent?.slice(0, 120) || null);
  console.log(i, page.url(), err ? `ERR: ${err}` : "");
  if (page.url().includes("dashboard")) break;
}
console.log("fb calls:", fbCalls.join(", "));
await page.screenshot({ path: "/tmp/garden-shots/dbg-login.png" });
await browser.close();
