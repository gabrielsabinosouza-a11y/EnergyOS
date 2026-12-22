const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/home/gabriel/.cache/ms-playwright/chromium_headless_shell-1259/chrome-headless-shell-linux64/chrome-headless-shell' });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addCookies([{ name: 'energyos_session', value: '1', domain: 'localhost', path: '/' }]);
  const page = await ctx.newPage();
  await page.goto('http://localhost:3000/dashboard', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForSelector('button[aria-haspopup="menu"]', { timeout: 60000 });
  await page.waitForTimeout(3000);

  const snapshot = () => page.evaluate(() => {
    const gear = [...document.querySelectorAll('button[aria-haspopup="menu"]')].find(b => (b.getAttribute('aria-label')||'').match(/premium|menu/i));
    const all = [...document.querySelectorAll('button')];
    const coin = all.find(b => /loja|coin/i.test(b.getAttribute('aria-label')||''));
    const xp = all.find(b => /xp/i.test(b.getAttribute('aria-label')||b.textContent||''));
    const panel = document.querySelector('.premium-menu-panel');
    const r = el => el ? { x: Math.round(el.getBoundingClientRect().x), y: Math.round(el.getBoundingClientRect().y), w: Math.round(el.getBoundingClientRect().width) } : null;
    return { coin: r(coin), xp: r(xp), gear: r(gear), gearLabel: gear?.getAttribute('aria-label'), panel: panel ? { ...r(panel), pos: getComputedStyle(panel).position } : null };
  });

  console.log('BEFORE:', JSON.stringify(await snapshot()));
  // click the premium gear (last menu button likely)
  const menus = await page.locator('button[aria-haspopup="menu"]').all();
  console.log('menu buttons:', menus.length);
  for (const m of menus) console.log(' -', await m.getAttribute('aria-label'));
  // click premium one
  const premiumBtn = page.locator('button[aria-haspopup="menu"][aria-label*="remium" i], button[aria-haspopup="menu"][aria-label*="Menu" i]').first();
  await premiumBtn.click();
  await page.waitForTimeout(1000);
  console.log('OPEN  :', JSON.stringify(await snapshot()));
  await page.screenshot({ path: '/tmp/pm-open.png' });
  await browser.close();
})();
