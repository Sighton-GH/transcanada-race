import { expect, test, type Page } from '@playwright/test';

// On an upright phone the autopilot instruction repeats what the watch banner already says, so it is hidden while
// watching. Every other message must still show: a police or low-fuel line is the only word the player gets.
// The toast is a sibling of the HUD, not a child, so this also pins the selector shape that makes the rule apply.
const show = (page: Page, kind: 'watch-hint' | '') => page.evaluate(kind => {
  document.documentElement.classList.add('touch');
  const hud = document.querySelector('.hud')!;
  hud.classList.add('watching');
  (hud as HTMLElement).hidden = false;
  const toast = document.querySelector<HTMLElement>('#toast')!;
  toast.className = `toast ${kind}`.trim();
  toast.textContent = 'AUTOPILOT IS DRIVING';
  toast.hidden = false;
  return getComputedStyle(toast).display;
}, kind);

test('hides the autopilot instruction while watching on an upright phone, and only that message', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The layout check uses Chromium.');
  await page.addInitScript(() => localStorage.setItem('transcanada-race:settings:v1', JSON.stringify({ version: 1, quality: 'Low', api: 'webgl2', targetFps: 30, reducedMotion: true })));
  await page.goto('/?diagnostics');
  await expect(page.getByRole('button', { name: /Start driving/ }).first()).toBeVisible();
  for (const scale of [1, 1.4]) {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.evaluate(value => document.documentElement.style.setProperty('--text-scale', String(value)), scale);
    expect(await show(page, 'watch-hint'), `the instruction at ${Math.round(scale * 100)}% text`).toBe('none');
    expect(await show(page, ''), `another message at ${Math.round(scale * 100)}% text`).not.toBe('none');
  }
  await page.setViewportSize({ width: 360, height: 640 });
  expect(await show(page, 'watch-hint'), 'the instruction above the narrow block').not.toBe('none');
});
