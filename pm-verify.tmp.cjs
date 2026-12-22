const { chromium } = require('playwright');
const EXE = '/home/gabriel/.cache/ms-playwright/chromium_headless_shell-1259/chrome-headless-shell-linux64/chrome-headless-shell';
async function session(width, height = 900) {
  const browser = await chromium.launch({ executablePath: EXE });
  const ctx = await browser.newContext({ viewport: { width, height } });
  await ctx.addCookies([{ name: 'energyos_session', value: '1', domain: 'localhost', path: '/' }]);
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log(`[${width}] PAGEERR`, String(e).slice(0,150)));
  await page.goto('http://localhost:3000/dashboard', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForSelector('.streak-badge', { timeout: 60000 });
  await page.waitForTimeout(2500);
  return { browser, page };
}
const headerSnapshot = (page) => page.evaluate(() => {
  const r = sel => { const el = document.querySelector(sel); if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y) }; };
  const gear = [...document.querySelectorAll('button[aria-haspopup="menu"]')].find(b => /premium/i.test(b.getAttribute('aria-label')||''));
  const gb = gear?.getBoundingClientRect();
  return {
    gear: gb ? { x: Math.round(gb.x), y: Math.round(gb.y) } : null,
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth,
  };
});

(async () => {
  for (const w of [1440, 768, 375, 320]) {
    const { browser, page } = await session(w, w < 500 ? 800 : 900);
    const before = await headerSnapshot(page);
    const gear = page.locator('button[aria-haspopup="menu"][aria-label*="remium" i]').first();
    await gear.click();
    await page.waitForTimeout(900);
    const mid = await headerSnapshot(page);
    const panel = await page.evaluate(() => {
      const p = document.querySelector('.premium-menu-panel');
      if (!p) return null;
      const b = p.getBoundingClientRect();
      return { pos: getComputedStyle(p).position, x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), overflowX: b.right > window.innerWidth + 1 };
    });
    // expand vacation row if present
    const vac = page.locator('.premium-menu-row, [role="menuitem"]').filter({ hasText: /f[ée]rias|Vacation/i }).first();
    let expanded = false;
    if (await vac.count()) { await vac.click(); await page.waitForTimeout(700); expanded = true; }
    const afterExpand = await headerSnapshot(page);
    // Escape close
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    const closed = await page.evaluate(() => !document.querySelector('.premium-menu-panel'));
    console.log(`W${w}:`, JSON.stringify({ before, panel, expanded, afterExpand, closed }));
    await page.screenshot({ path: `/tmp/pm-${w}.png` });
    await browser.close();
  }
})();
