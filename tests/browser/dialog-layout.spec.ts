import { expect, test, type Page } from '@playwright/test';
import { attachStartupOnFailure, ready } from './drive-fixture';

// G24/D19: at the largest text size the game offers, every dialog keeps its title and its close button inside the
// screen. The title may take two lines; it may not push the close button past the right edge, because a phone has no
// Escape key and the backdrop does not close a dialog.
test.afterEach(async ({ page }, info) => { await attachStartupOnFailure(page, info); });

const SIZES = [[320, 568, 1.4], [360, 780, 1.4]] as const;

/** What is outside the screen in the open dialog: the title, the close button, or any button's own words. */
const outside = (page: Page) => page.evaluate(() => {
  const problems: string[] = [];
  const dialog = document.querySelector<HTMLElement>('.dialog');
  if (!dialog) return ['no dialog is open'];
  const inside = (element: Element | null, name: string) => {
    if (!element) { problems.push(`${name} is missing`); return; }
    const box = element.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) problems.push(`${name} is not laid out`);
    else if (box.left < -1 || box.right > innerWidth + 1) problems.push(`${name} is off the screen (${Math.round(box.left)} to ${Math.round(box.right)} in ${innerWidth})`);
  };
  inside(dialog.querySelector('.dialog-header h2'), 'the title');
  inside(dialog.querySelector('.dialog-header .close'), 'the close button');
  for (const button of dialog.querySelectorAll<HTMLElement>('.pause-actions>button')) {
    const box = button.getBoundingClientRect();
    let past = 0;
    const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!(node.textContent ?? '').trim()) continue;
      const range = document.createRange(); range.selectNodeContents(node);
      for (const line of range.getClientRects()) past = Math.max(past, line.right - (box.right - parseFloat(getComputedStyle(button).paddingRight)));
    }
    if (past > 2) problems.push(`“${button.textContent?.trim()}” runs ${Math.round(past)} px past its button`);
  }
  return problems;
});

test('keeps every dialog’s title and close button on the screen at the largest text size', async ({ page, browserName }, info) => {
  test.skip(browserName !== 'chromium', 'The layout check uses Chromium.');
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 360, height: 640 });
  await ready(page, 'Minimum');
  const menus: [string, RegExp][] = [['settings', /^Settings$/], ['garage', /Garage/], ['controls', /^Controls$/], ['saved drive', /Saved drive/], ['credits', /Credits/], ['new drive', /Start driving/]];
  for (const [width, height, text] of SIZES) {
    await page.setViewportSize({ width, height });
    await page.evaluate(scale => document.documentElement.style.setProperty('--text-scale', String(scale)), text);
    const size = `${width} by ${height} at ${Math.round(text * 100)}%`;
    for (const [name, label] of menus) {
      await page.getByRole('button', { name: label }).first().click();
      await expect(page.locator('.dialog'), `${name} opened`).toBeVisible();
      const problems = await outside(page);
      await info.attach(`${name} ${size}`, { body: await page.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
      expect.soft(problems, `${name} at ${size}`).toEqual([]);
      await page.evaluate(() => document.querySelector<HTMLElement>('#overlay [data-action="close"]')?.click());
      await expect(page.locator('.dialog')).toHaveCount(0);
    }
  }
  // The pause menu and the map, whose title is the longest in the game, from a Freeplay drive.
  await page.setViewportSize({ width: 360, height: 780 });
  await page.getByRole('button', { name: /Start driving/ }).first().click();
  await page.locator('#start-mode').selectOption('free-drive');
  await page.getByRole('button', { name: /Begin the drive/ }).click();
  await expect.poll(() => page.evaluate(() => { const state = window.__tcr.driveTelemetry(); return state.mode === 'driving' && !state.paused; }), { timeout: 60_000 }).toBe(true);
  for (const [width, height, text] of SIZES) {
    await page.setViewportSize({ width, height });
    await page.evaluate(scale => document.documentElement.style.setProperty('--text-scale', String(scale)), text);
    const size = `${width} by ${height} at ${Math.round(text * 100)}%`;
    await page.evaluate(() => document.querySelector<HTMLElement>('[data-action="pause"]')?.click());
    await expect(page.locator('.dialog-pause')).toBeVisible();
    const paused = await outside(page);
    await info.attach(`pause ${size}`, { body: await page.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
    expect.soft(paused, `pause menu at ${size}`).toEqual([]);
    await page.locator('#overlay [data-action="map"]').first().click();
    await expect(page.locator('.dialog-map')).toBeVisible();
    const mapped = await outside(page);
    await info.attach(`map ${size}`, { body: await page.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
    expect.soft(mapped, `map at ${size}`).toEqual([]);
    await page.evaluate(() => document.querySelector<HTMLElement>('#overlay [data-action="close"]')?.click());
    await page.evaluate(() => document.querySelector<HTMLElement>('#overlay [data-action="resume"]')?.click());
    await expect.poll(() => page.evaluate(() => window.__tcr.driveTelemetry().mode), { timeout: 30_000 }).toBe('driving');
  }
});
