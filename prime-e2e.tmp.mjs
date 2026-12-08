import { chromium } from "playwright";

const BASE = process.env.BASE ?? "http://localhost:3100";
const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
}

async function runViewport(browser, name, viewport, isMobile) {
  const ctx = await browser.newContext({
    viewport,
    isMobile,
    hasTouch: isMobile,
    deviceScaleFactor: isMobile ? 2 : 1,
  });
  // Local dev only: session cookie presence satisfies the route proxy;
  // the dev-auth stub + server bypass provide the (Premium, Prime) profile.
  await ctx.addCookies([{ name: "energyos_session", value: "dev-e2e", domain: "localhost", path: "/" }]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));

  await page.goto(`${BASE}/dashboard`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await page.waitForSelector(".panel", { timeout: 60000 }).catch(() => {});
  await page.waitForFunction(
    () => document.documentElement.getAttribute("data-season") === "prime",
    null,
    { timeout: 30000 },
  ).catch(() => {});
  await page.waitForTimeout(1500);

  // The dev profile already has Tema Prime selected; assert it, and only
  // force the attribute as a fallback so the CSS is still exercised.
  const seasonAttr = await page.evaluate(() => document.documentElement.getAttribute("data-season"));
  check(`[${name}] Tema Prime active`, seasonAttr === "prime", `data-season=${seasonAttr}`);
  if (seasonAttr !== "prime") {
    await page.evaluate(() => document.documentElement.setAttribute("data-season", "prime"));
  }
  await page.waitForTimeout(400);

  const panel = page.locator(".panel").first();
  const panelCount = await page.locator(".panel").count();
  check(`[${name}] dashboard renders .panel cards`, panelCount > 0, `count=${panelCount}`);

  const box = await panel.boundingBox();
  if (box) {
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.4);
    await page.waitForTimeout(600);
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.7);
    await page.waitForTimeout(600);
  }
  const t = await panel.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { transform: cs.transform, borderImage: cs.borderImageSource, bg: cs.backgroundImage.slice(0, 120), shadow: cs.boxShadow.slice(0, 80) };
  });
  const rotated = /matrix3d|rotate/i.test(t.transform) && !/matrix\(1,\s*0,\s*0,\s*1,\s*0,\s*0\)/.test(t.transform);
  check(`[${name}] panel flat on hover (no 3D rotation)`, !rotated, `transform=${t.transform}`);
  check(`[${name}] panel border is gradient`, /linear-gradient/.test(t.bg), t.bg.slice(0, 90));

  // Horizontal overflow check
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(`[${name}] no horizontal scrolling`, overflow <= 1, `overflowPx=${overflow}`);

  // Habits interactions (RecurringDailyTasks): checkbox / + stepper, drag grip, + button
  const habitPanel = page.locator(".panel", { hasText: "HÁBITOS" }).first();
  const habitVisible = (await habitPanel.count()) > 0;
  check(`[${name}] Hábitos panel present`, habitVisible);
  if (habitVisible) {
    await habitPanel.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);

    // Drag-and-drop via grip handle (pointer sensor, distance>=4)
    const grips = habitPanel.locator('button[aria-label="Reordenar hábito"]');
    const gripCount = await grips.count();
    const habitOrder = () => page.evaluate(() => {
      const panel = [...document.querySelectorAll(".panel")].find((p) => p.textContent?.includes("HÁBITOS"));
      return [...(panel?.querySelectorAll('button[aria-label="Reordenar hábito"]') ?? [])]
        .map((b) => b.closest("div.group")?.textContent?.trim().slice(0, 40) ?? "");
    });
    if (gripCount >= 2) {
      const orderBefore = await habitOrder();
      const first = await grips.nth(0).boundingBox();
      const second = await grips.nth(1).boundingBox();
      if (first && second) {
        const cx = first.x + first.width / 2, cy = first.y + first.height / 2;
        await page.mouse.move(cx, cy);
        await page.mouse.down();
        await page.mouse.move(cx, cy + 10, { steps: 5 });
        await page.mouse.move(second.x + second.width / 2, second.y + second.height / 2 + 24, { steps: 12 });
        await page.waitForTimeout(400);
        await page.mouse.up();
        await page.waitForTimeout(1500);
        const orderAfter = await habitOrder();
        const reordered = JSON.stringify(orderBefore) !== JSON.stringify(orderAfter);
        check(`[${name}] drag-and-drop reorders habits`, reordered, `before0=${orderBefore[0]} after0=${orderAfter[0]}`);
        check(`[${name}] drag-and-drop without page errors`, errors.length === 0, errors[0] ?? "");
      }
    } else {
      check(`[${name}] drag grips present`, false, `count=${gripCount}`);
    }

    // Checkbox / stepper: toggle a daily-target-1 habit open+closed, or use
    // the progress pill + tooltip +/- (net zero) for multi-target habits.
    const checkbox = habitPanel.locator('button[aria-label^="Concluir "], button[aria-label^="Desmarcar "]').first();
    const pill = habitPanel.locator('button[aria-haspopup="dialog"]').first();
    if ((await checkbox.count()) > 0) {
      const labelBefore = await checkbox.getAttribute("aria-label");
      await checkbox.click();
      await page.waitForTimeout(1500);
      const labelAfter = await checkbox.getAttribute("aria-label");
      check(`[${name}] habit checkbox toggles`, labelBefore !== labelAfter, `${labelBefore} -> ${labelAfter}`);
      await checkbox.click();
      await page.waitForTimeout(1500);
    } else if ((await pill.count()) > 0) {
      await pill.click();
      await page.waitForTimeout(900);
      const plus = page.locator('button[aria-label^="Adicionar check-in"]').first();
      const minus = page.locator('button[aria-label^="Diminuir check-ins"]').first();
      const hasPlus = (await plus.count()) > 0;
      check(`[${name}] habit stepper tooltip opens with +/-`, hasPlus);
      if (hasPlus) {
        await plus.click();
        await page.waitForTimeout(1500);
        if ((await minus.count()) > 0) { await minus.click(); await page.waitForTimeout(1500); }
      }
      await page.keyboard.press("Escape");
    } else {
      check(`[${name}] habit checkbox/stepper present`, false);
    }

    // "+" (add habit) button opens the create modal; close without saving.
    const addBtn = habitPanel.locator('button[aria-label="Adicionar hábito"]');
    if ((await addBtn.count()) > 0) {
      await addBtn.first().click();
      await page.waitForTimeout(900);
      const modalVisible = await page.locator('[role="dialog"], .modal, [class*="modal"]').first().isVisible().catch(() => false);
      check(`[${name}] "+" opens create-habit modal`, modalVisible);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(600);
    } else {
      check(`[${name}] "+" button present`, false);
    }
  } else {
    check(`[${name}] drag-and-drop/checkbox/+ tested`, false, "Hábitos panel missing");
  }
  check(`[${name}] no page errors`, errors.length === 0, errors[0] ?? "");
  await ctx.close();
}

const browser = await chromium.launch({ args: ["--no-sandbox"] });
await runViewport(browser, "desktop", { width: 1440, height: 950 }, false);
await runViewport(browser, "mobile", { width: 390, height: 844 }, true);
await browser.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
