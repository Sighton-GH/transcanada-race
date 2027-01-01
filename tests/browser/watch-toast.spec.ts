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
