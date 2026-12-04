import { chromium } from "playwright";
import { readFileSync, mkdirSync } from "node:fs";

const BASE = "http://localhost:3000";
const env = readFileSync(".env.local", "utf8");
const apiKey = env.match(/NEXT_PUBLIC_FIREBASE_API_KEY=(.+)/)[1].trim();

const browser = await chromium.launch({ executablePath: "/home/gabriel/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell" });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.on("console", (m) => { const t = m.text(); if (/auth|Auth|firebase|error|Error|warn/.test(t)) console.log(`[${m.type()}]`, t.slice(0, 250)); });
page.on("pageerror", (e) => console.log("[pageerror]", String(e).slice(0, 300)));

await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(2500);
console.log("url1:", page.url());

const user = {
  uid: "tmpshotsuid000000000000",
  email: "shots@example.com",
  emailVerified: true,
  isAnonymous: false,
  displayName: "CAFÉ",
  providerData: [{ providerId: "password", uid: "shots@example.com", displayName: "CAFÉ", email: "shots@example.com" }],
  stsTokenManager: { accessToken: "fake", refreshToken: "fake", expirationTime: Date.now() + 3600e3 },
  apiKey, appName: "[DEFAULT]",
};
await page.evaluate(async ({ apiKey, user }) => {
  const req = indexedDB.open("firebaseLocalStorageDb", 1);
  req.onupgradeneeded = () => { req.result.createObjectStore("firebaseLocalStorage"); };
  const db = await new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
  const dbs = await indexedDB.databases();
  console.log("dbs before:", JSON.stringify(dbs));
  await new Promise((res, rej) => {
    const tx = db.transaction("firebaseLocalStorage", "readwrite");
    tx.objectStore("firebaseLocalStorage").put(user, `firebase:authUser:${apiKey}:[DEFAULT]`);
    tx.oncomplete = res; tx.onerror = () => rej(tx.error);
  });
  const got = await new Promise((res) => {
    const tx = db.transaction("firebaseLocalStorage", "readonly");
    const r = tx.objectStore("firebaseLocalStorage").get(`firebase:authUser:${apiKey}:[DEFAULT]`);
    r.onsuccess = () => res(r.result); r.onerror = () => res(null);
  });
  console.log("seeded readback:", got ? "OK uid=" + got.uid : "MISSING");
}, { apiKey, user });

await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForTimeout(5000);
console.log("url2:", page.url());
const cookies = await ctx.cookies();
console.log("session cookie:", cookies.some((c) => c.name === "energyos_session"));
await page.goto(`${BASE}/jardim`, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(6000);
console.log("url3:", page.url());
console.log("has canvas:", await page.locator("canvas").count());
await page.screenshot({ path: "/tmp/garden-debug.png" });
await browser.close();
