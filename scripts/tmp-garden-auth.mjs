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
  return [
    b64({ alg: "none", typ: "JWT" }),
    b64({
      sub: UID,
      user_id: UID,
      email: EMAIL,
      email_verified: true,
      provider_id: "password",
      firebase: { identities: { email: [EMAIL] }, sign_in_provider: "password" },
      iat: now,
      exp: now + 3600,
      aud: apiKey,
      auth_time: now,
    }),
    "sig",
  ].join(".");
}

const browser = await chromium.launch({ executablePath: "/home/gabriel/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell" });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(`[console] ${m.text()}`); });
page.on("pageerror", (e) => errors.push(`[pageerror] ${e}`));

const fbCalls = [];
await ctx.route("**/identitytoolkit.googleapis.com/**", async (route) => {
  const url = route.request().url();
  const body = (() => { try { return JSON.parse(route.request().postData() || "{}"); } catch { return {}; } })();
  fbCalls.push(url.split("?")[0].split("/v1/")[1]);
  if (url.includes("accounts:signInWithPassword")) {
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        idToken: fakeIdToken(),
        email: EMAIL,
        displayName: "CAFÉ",
        localId: UID,
        registered: true,
        refreshToken: "fake-refresh-token",
        expiresIn: "3600",
      }),
    });
  }
  if (url.includes("accounts:lookup")) {
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        users: [{
          localId: UID,
          email: EMAIL,
          emailVerified: true,
          displayName: "CAFÉ",
          providerUserInfo: [{ providerId: "password", displayName: "CAFÉ", email: EMAIL }],
        }],
      }),
    });
  }
  return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
});
await ctx.route("**/securetoken.googleapis.com/**", (route) =>
  route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      access_token: "fake-access",
      id_token: fakeIdToken(),
      refresh_token: "fake-refresh-token",
      expires_in: "3600",
      token_type: "Bearer",
      project_id: "energyos",
    }),
  })
);

// 1) drive the real login form
await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.fill("#login-email", EMAIL);
await page.fill("#login-password", "not-a-real-password");
await page.click('form button[type="submit"]');
try {
  await page.waitForURL("**/dashboard**", { timeout: 60000 });
} catch {
  console.log("did not reach dashboard, url:", page.url());
}
await page.waitForTimeout(2500); // AuthProvider sets energyos_session cookie
const cookies = await ctx.cookies();
const session = cookies.find((c) => c.name === "energyos_session");
console.log("session cookie:", session ? "present" : "MISSING");
if (!session) {
  console.log("firebase calls:", fbCalls.join(", "));
  console.log("console errors:", errors.slice(0, 10).join("\n"));
  await page.screenshot({ path: `${OUT}/0-login-fail.png` });
  await browser.close();
  process.exit(1);
}

// 2) garden shots
await page.goto(`${BASE}/jardim`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.waitForSelector("canvas", { timeout: 30000 });

const shoot = async (name) => {
  await page.evaluate(() => {
    document.querySelector("canvas")?.scrollIntoView({ block: "center" });
  });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/${name}.png` });
};

await page.waitForTimeout(8000); // engine start, texture loads, first frames
await shoot("1-garden-week");

await page.click('[aria-label="Visão aérea"]');
await page.waitForTimeout(1600);
await shoot("2-aerial");

await page.click('[aria-label="Visão de perto"]');
await page.waitForTimeout(1600);
await shoot("3-close");

// Tudo tab (all energies ever planted)
await page.getByRole("button", { name: "Tudo", exact: true }).click();
await page.waitForTimeout(4000);
await shoot("4-tudo");

// a period with no entries (empty state)
await page.getByRole("button", { name: "Semana", exact: true }).click();
for (let i = 0; i < 6; i++) { await page.click('[aria-label="Período anterior"]'); }
await page.waitForTimeout(2500);
await shoot("5-empty");

console.log("firebase calls:", fbCalls.join(", "));
console.log("console errors:", errors.length);
for (const e of errors.slice(0, 15)) console.log("  ", e.slice(0, 300));
await browser.close();
