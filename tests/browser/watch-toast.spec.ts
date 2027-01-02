import { expect, test, type Page } from '@playwright/test';
import { ready } from './drive-fixture';
import { DEFAULT_BINDINGS } from '../../src/app/settings';

// On an upright phone the autopilot instruction repeats what the watch banner already says, so it is hidden while
// watching. Every other message must still show: a police or low-fuel line is the only word the player gets.
//
// The toast changes parent with the mode: page.ts puts it beside the HUD, and setMode() moves it into #hud-notices
// while driving (interface.ts). .hud.watching only exists while driving, so the driving shape is the one that
// matters, and this pins it rather than assuming it.

/** Put the message in the state the rule is about: the driving column, watching, carrying a kind. */
const show = (page: Page, kind: 'watch-hint' | '') => page.evaluate(kind => {
  const toast = document.querySelector<HTMLElement>('#toast')!;
  const notices = document.querySelector<HTMLElement>('#hud-notices')!;
  if (!notices.contains(toast)) notices.append(toast);
  document.querySelector('.hud')!.classList.add('watching');
  toast.className = `toast ${kind}`.trim();
  toast.textContent = 'AUTOPILOT IS DRIVING';
  toast.hidden = false;
  return { display: getComputedStyle(toast).display, inColumn: notices.contains(toast) };
}, kind);

// The rule lives inside the touch media block, so the page has to be a touch device for it to apply at all: a plain
// desktop Chromium context has no html.touch class and the instruction is correctly shown, which is what this spec caught.
test.use({ hasTouch: true });

test('hides the autopilot instruction while watching on an upright phone, and only that message', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The layout check uses Chromium.');
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 320, height: 568 });
  await ready(page, 'Minimum');
  await page.getByRole('button', { name: /Start driving/ }).first().click();
  await page.locator('#start-mode').selectOption('free-drive');
  await page.getByRole('button', { name: /Begin the drive/ }).click();
  await expect.poll(() => page.evaluate(() => window.__tcr.diagnostics().mode), { timeout: 60_000 }).not.toBe('menu');
  await expect.poll(async () => {
    if (!await page.evaluate(() => window.__tcr.driveTelemetry().autopilot)) await page.keyboard.press(DEFAULT_BINDINGS.autopilot);
    return page.evaluate(() => window.__tcr.driveTelemetry().autopilot);
  }, { timeout: 45_000 }).toBe(true);
  await expect(page.locator('#watch-banner')).toBeVisible();
  // The rule lives in the touch block, and the game turns `html.touch` on from a touch pointer (touch-controls.ts:94), not from
  // the device alone: pressing the autopilot key hides the touch layout again (input.ts:69). One synthetic touch pointer puts the
  // page in the state the rule is written for, with no gameplay effect.
  await page.evaluate(() => { window.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true })); });
  expect(await page.evaluate(() => document.documentElement.classList.contains('touch')), 'the touch layout is on, so the touch rules apply').toBe(true);

  for (const scale of [1, 1.4]) {
    await page.evaluate(value => document.documentElement.style.setProperty('--text-scale', String(value)), scale);
    const at = `${Math.round(scale * 100)}% text`;
    const hint = await show(page, 'watch-hint');
    expect(hint.inColumn, `the message sits in the driving column at ${at}`).toBe(true);
    expect(hint.display, `the instruction at ${at}`).toBe('none');
    expect((await show(page, '')).display, `another message at ${at}`).not.toBe('none');
  }
  await page.setViewportSize({ width: 360, height: 640 });
  expect((await show(page, 'watch-hint')).display, 'the instruction above the narrow block').not.toBe('none');
  expect(errors).toEqual([]);
});

// A short window with a keyboard has the same collision to answer as the upright phone: under about 440 px tall the
// corner map and the watch banner leave the message above them no room, so the autopilot instruction steps aside here
// too, and any other message keeps two whole lines while the map gives up its caption (style.css, the short-window
// block). The rule is height-based and outside the touch block, so this one needs a plain desktop context instead.
test.describe('a short window with a keyboard', () => {
  test.use({ hasTouch: false, viewport: { width: 844, height: 390 } });

  test('keeps the message clear of the watch banner and the corner map under 440 px tall', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'The layout check uses Chromium.');
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await ready(page, 'Minimum');
    await page.getByRole('button', { name: /Start driving/ }).first().click();
    await page.locator('#start-mode').selectOption('free-drive');
    await page.getByRole('button', { name: /Begin the drive/ }).click();
    await expect.poll(() => page.evaluate(() => window.__tcr.diagnostics().mode), { timeout: 60_000 }).not.toBe('menu');
    await expect.poll(async () => {
      if (!await page.evaluate(() => window.__tcr.driveTelemetry().autopilot)) await page.keyboard.press(DEFAULT_BINDINGS.autopilot);
      return page.evaluate(() => window.__tcr.driveTelemetry().autopilot);
    }, { timeout: 45_000 }).toBe(true);
    // Waking the HUD is when the banner is at its tallest, so that is the state to read the layout in.
    await page.mouse.move(400, 200); await page.mouse.move(404, 203);
    for (const [width, height] of [[844, 390], [640, 380]] as const) {
      await page.setViewportSize({ width, height });
      const at = `${width} by ${height}`;
      expect(await page.evaluate(() => document.documentElement.classList.contains('touch')), `the touch layout is off at ${at}`).toBe(false);
      expect((await show(page, 'watch-hint')).display, `the instruction at ${at}`).toBe('none');
      // Another message is the only word the player gets about fuel or police: it stays, clipped to whole lines.
      expect((await show(page, '')).display, `another message at ${at}`).not.toBe('none');
      const message = await page.evaluate(() => {
        const toast = document.querySelector<HTMLElement>('#toast')!;
        // Long enough to need more than the two lines the short-window rule allows at any width this test uses.
        toast.textContent = 'Refuelling truck called. Hold a steady speed under 112 km/h: it pulls up beside you and fills the tank on the move, then drops back and leaves you to drive on.';
        const r = toast.getBoundingClientRect();
        return { clipped: toast.scrollHeight > toast.clientHeight + 1, height: Math.round(r.height), top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width), scrollH: toast.scrollHeight, clientH: toast.clientHeight, maxH: getComputedStyle(toast).maxHeight };
      });
      const clash = await page.evaluate(() => {
        const box = (selector: string) => { const el = document.querySelector<HTMLElement>(selector); if (!el || !el.checkVisibility()) return null; const r = el.getBoundingClientRect(); return { t: r.top, b: r.bottom, l: r.left, r: r.right }; };
        const pairs: [string, string][] = [['#toast', '#watch-banner'], ['#toast', '.map-card']];
        const found = pairs.flatMap(([one, two]) => { const a = box(one), b = box(two); if (!a || !b) return []; const overlap = Math.min(a.b, b.b) - Math.max(a.t, b.t); return overlap > 1 ? [`${one} runs ${Math.round(overlap)} px into ${two}`] : []; });
        const banner = box('#watch-banner'), map = box('.map-card');
        return { found, banner, map };
      });
      console.log(`GEOM ${at} ` + JSON.stringify({ message, clash }));
      expect(message.clipped, `the long message is held to whole lines at ${at}`).toBe(true);
      expect(clash.found, `at ${at}`).toEqual([]);
    }
    expect(errors).toEqual([]);
  });
});

// A small window with a keyboard, at 820 px and under: the hint strip used to lie across the corner map and the
// instruments, because that block lifted it by a fixed amount and stretched it the whole width. The shortcut row and
// the full key list now step back at that width, as they already do at 620, and what is left sits in the gap between
// the panels, so the one-line floor has to be there to keep how to drive and pause on screen (style.css).
test.describe('a small window with a keyboard', () => {
  test.use({ hasTouch: false, viewport: { width: 800, height: 600 } });

  test('keeps the hint strip out of the corner map and the instruments at 820 px and under', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'The layout check uses Chromium.');
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await ready(page, 'Minimum');
    await page.getByRole('button', { name: /Start driving/ }).first().click();
    await page.locator('#start-mode').selectOption('free-drive');
    await page.getByRole('button', { name: /Begin the drive/ }).click();
    await expect.poll(() => page.evaluate(() => window.__tcr.diagnostics().mode), { timeout: 60_000 }).not.toBe('menu');
    await expect.poll(async () => {
      if (!await page.evaluate(() => window.__tcr.driveTelemetry().autopilot)) await page.keyboard.press(DEFAULT_BINDINGS.autopilot);
      return page.evaluate(() => window.__tcr.driveTelemetry().autopilot);
    }, { timeout: 45_000 }).toBe(true);
    await page.mouse.move(400, 300); await page.mouse.move(404, 303);
    for (const [width, height] of [[800, 600], [640, 380]] as const) {
      await page.setViewportSize({ width, height });
      const at = `${width} by ${height}`;
      // The banner is the autopilot control surface and never steps back; the rows that do are the shortcuts and the keys.
      await expect(page.locator('#watch-banner'), `the banner at ${at}`).toBeVisible();
      await expect(page.locator('.driving-shortcuts'), `the shortcut row at ${at}`).toBeHidden();
      await expect(page.locator('.control-floor'), `the drive and pause hint at ${at}`).toBeVisible();
      const clash = await page.evaluate(() => {
        const box = (selector: string) => { const el = document.querySelector<HTMLElement>(selector); if (!el || !el.checkVisibility()) return null; const r = el.getBoundingClientRect(); return { selector, t: r.top, b: r.bottom, l: r.left, r: r.right }; };
        const hints = ['#watch-banner', '.drive-keys', '.control-floor'].map(box).filter(Boolean);
        const panels = ['.map-card', '.telemetry'].map(box).filter(Boolean);
        const problems: string[] = [];
        for (const one of hints) for (const two of panels) {
          const across = Math.min(one!.r, two!.r) - Math.max(one!.l, two!.l), down = Math.min(one!.b, two!.b) - Math.max(one!.t, two!.t);
          // Name both, so a failure in the log says what to move instead of only how far.
          if (across > 1 && down > 1) problems.push(`${one!.selector} runs ${Math.round(down)} px into ${two!.selector}`);
        }
        return problems;
      });
      expect(clash, `at ${at}`).toEqual([]);
    }
    expect(errors).toEqual([]);
  });
});
