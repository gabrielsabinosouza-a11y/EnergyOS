import { chromium } from "playwright";
import { readFileSync } from "node:fs";

const BASE = "http://localhost:3000";
const OUT = "/tmp/garden-shots";
import { mkdirSync } from "node:fs";
mkdirSync(OUT, { recursive: true });

const env = readFileSync(".env.local", "utf8");
const apiKey = env.match(/NEXT_PUBLIC_FIREBASE_API_KEY=(.+)/)[1].trim();

const browser = await chromium.launch({ executablePath: "/home/gabriel/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell" });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(`[console] ${m.text()}`); });
page.on("pageerror", (e) => errors.push(`[pageerror] ${e}`));

await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(1500);

const user = {
  uid: "tmpshotsuid000000000000",
  email: "shots@example.com",
  emailVerified: true,
  isAnonymous: false,
  displayName: "CAFÉ",
  providerData: [{ providerId: "password", uid: "shots@example.com", displayName: "CAFÉ", email: "shots@example.com" }],
  stsTokenManager: { accessToken: "fake", refreshToken: "fake", expirationTime: Date.now() + 3600e3 },
  apiKey,
  appName: "[DEFAULT]",
};
await page.evaluate(async ({ apiKey, user }) => {
  const db = await new Promise((res, rej) => {
    const req = indexedDB.open("firebaseLocalStorageDb", 1);
    req.onupgradeneeded = () => { req.result.createObjectStore("firebaseLocalStorage"); };
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
  await new Promise((res, rej) => {
    const tx = db.transaction("firebaseLocalStorage", "readwrite");
    tx.objectStore("firebaseLocalStorage").put(user, `firebase:authUser:${apiKey}:[DEFAULT]`);
    tx.oncomplete = res;
    tx.onerror = () => rej(tx.error);
  });
}, { apiKey, user });

await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForTimeout(4000);
console.log("after seed, url:", page.url());

await page.goto(`${BASE}/jardim`, { waitUntil: "domcontentloaded" });
await page.waitForSelector("canvas", { timeout: 30000 });
await page.waitForTimeout(8000); // engine start, texture loads, first frames
await page.screenshot({ path: `${OUT}/1-garden-week.png` });

await page.click('[aria-label="Visão aérea"]');
await page.waitForTimeout(1600);
await page.screenshot({ path: `${OUT}/2-aerial.png` });

await page.click('[aria-label="Visão de perto"]');
await page.waitForTimeout(1600);
await page.screenshot({ path: `${OUT}/3-close.png` });

// Tudo tab (all energies ever planted)
await page.getByRole("button", { name: "Tudo", exact: true }).click();
await page.waitForTimeout(4000);
await page.screenshot({ path: `${OUT}/4-tudo.png` });

// a period with no entries (empty state): Ano far past — navigate back a few times
await page.getByRole("button", { name: "Semana", exact: true }).click();
for (let i = 0; i < 6; i++) { await page.click('[aria-label="Período anterior"]'); }
await page.waitForTimeout(2500);
await page.screenshot({ path: `${OUT}/5-empty.png` });

console.log("console errors:", errors.length);
for (const e of errors.slice(0, 15)) console.log("  ", e.slice(0, 300));
await browser.close();
