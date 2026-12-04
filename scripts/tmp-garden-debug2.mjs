import { chromium } from "playwright";
import { readFileSync } from "node:fs";

const BASE = "http://localhost:3000";
const env = readFileSync(".env.local", "utf8");
const apiKey = env.match(/NEXT_PUBLIC_FIREBASE_API_KEY=(.+)/)[1].trim();

const browser = await chromium.launch({ executablePath: "/home/gabriel/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell" });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();

const user = {
  uid: "tmpshotsuid000000000000",
  email: "shots@example.com",
  emailVerified: true,
  isAnonymous: false,
  displayName: "CAFÉ",
  providerData: [{ providerId: "password", uid: "shots@example.com", displayName: "CAFÉ", email: "shots@example.com" }],
  stsTokenManager: { accessToken: "fake", refreshToken: "fake", expirationTime: Date.now() + 3600e3 },
  apiKey, appName: "[DEFAULT]",
  createdAt: String(Date.now()),
  lastLoginAt: String(Date.now()),
};

// Fake Firebase Auth endpoints: the sandbox has no internet, and the SDK
// drops a persisted user when it cannot reload it. Answers are valid-shaped
// but inert (the server-side API uses DEV_AUTH_BYPASS instead of tokens).
await ctx.route("**/identitytoolkit.googleapis.com/**", (route) => {
  const url = route.request().url();
  if (url.includes("accounts:lookup")) {
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ users: [{ localId: user.uid, email: user.email, displayName: "CAFÉ", emailVerified: true, passwordHash: "x", providerUserInfo: [] }] }),
    });
  }
  return route.fulfill({ contentType: "application/json", body: "{}" });
});
await ctx.route("**/securetoken.googleapis.com/**", (route) =>
  route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({ access_token: "fake", id_token: "fake", expires_in: "3600", token_type: "Bearer", refresh_token: "fake", user_id: user.uid, project_id: "energyos" }),
  }));

page.on("console", (m) => console.log(`[${m.type()}]`, m.text().slice(0, 220)));
page.on("pageerror", (e) => console.log("[pageerror]", String(e).slice(0, 300)));

await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(2000);
await page.evaluate(async ({ apiKey, user }) => {
  const req = indexedDB.open("firebaseLocalStorageDb", 1);
  req.onupgradeneeded = () => { req.result.createObjectStore("firebaseLocalStorage", { keyPath: "fbaseKey" }); };
  const db = await new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
  const record = { fbaseKey: `firebase:authUser:${apiKey}:[DEFAULT]`, value: user };
  await new Promise((res, rej) => {
    const tx = db.transaction("firebaseLocalStorage", "readwrite");
    tx.objectStore("firebaseLocalStorage").put(record);
    tx.oncomplete = res; tx.onerror = () => rej(tx.error);
  });
}, { apiKey, user });

await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForTimeout(6000);
const kept = await page.evaluate(async (apiKey) => {
  const req = indexedDB.open("firebaseLocalStorageDb");
  const db = await new Promise((res) => { req.onsuccess = () => res(req.result); });
  return await new Promise((res) => {
    const tx = db.transaction("firebaseLocalStorage", "readonly");
    const r = tx.objectStore("firebaseLocalStorage").get(`firebase:authUser:${apiKey}:[DEFAULT]`);
    r.onsuccess = () => res(r.result ? "kept" : "dropped");
    r.onerror = () => res("error");
  });
}, apiKey);
console.log("persisted entry:", kept);
console.log("url:", page.url());
await browser.close();
