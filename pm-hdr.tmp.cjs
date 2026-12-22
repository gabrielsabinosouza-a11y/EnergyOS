const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/home/gabriel/.cache/ms-playwright/chromium_headless_shell-1259/chrome-headless-shell-linux64/chrome-headless-shell' });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addCookies([{ name: 'energyos_session', value: '1', domain: 'localhost', path: '/' }]);
  const page = await ctx.newPage();
  page.on('request', r => { if (r.url().includes('/api/dashboard')) console.log('REQ headers:', JSON.stringify(r.headers())); });
  page.on('response', r => { if (r.url().includes('/api/dashboard')) console.log('RESP', r.status()); });
  await page.goto('http://localhost:3000/dashboard', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForTimeout(8000);
  await browser.close();
})();
