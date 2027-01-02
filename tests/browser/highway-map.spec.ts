import { expect, test } from '@playwright/test';
import { attachStartupOnFailure, ready } from './drive-fixture';

test.use({ hasTouch: true, viewport: { width: 800, height: 600 } });
test.afterEach(async ({ page }, info) => { await attachStartupOnFailure(page, info); });

test('G08/G12/G17 Freeplay picks a highway point or town and resumes there with the chosen season', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await ready(page, 'Minimum');
  await page.getByRole('button', { name: /Start driving/ }).click();
  await expect(page.locator('[data-for=start-difficulty][data-choose=off]')).toBeHidden();
  await expect(page.locator('[data-action=begin-autopilot]')).toBeHidden();
  const modes = page.locator('[data-for=start-mode]');
  const heights = await modes.evaluateAll(cards => cards.map(card => card.clientHeight));
  expect(heights).toHaveLength(2);
  expect(heights[0]).toBe(heights[1]);
  await modes.filter({ hasText: 'Freeplay' }).click();
  await expect(page.locator('#start-rivals')).toHaveValue('off');
  await expect(page.locator('#start-difficulty')).toHaveValue('off');
  await page.getByRole('button', { name: /Begin the drive/ }).click();
  const driving = () => page.evaluate(() => {
    const state = window.__tcr.driveTelemetry();
    return state.mode === 'driving' && !state.paused;
  });
  await expect.poll(driving).toBe(true);
  await page.keyboard.press('Escape');
  await page.locator('[data-for=pause-season][data-choose=winter]').click();
  await page.locator('[data-for=pause-police][data-choose=relaxed]').click();
  await page.locator('[data-action=map]').click();
  await page.setViewportSize({ width: 390, height: 844 });
  const slider = page.getByRole('slider', { name: 'Along the road' });
  await expect(slider).toBeFocused();
  await slider.press('ArrowRight');
  const go = page.locator('#map-go');
  await expect(go).toHaveAttribute('data-value', '1000');
  // Send a single D-pad step through the browser's gamepad polling path.
  await page.evaluate(() => {
    const pad = { id: 'Test controller', index: 0, mapping: 'standard', connected: true, axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === 15, touched: false, value: 0 })) };
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] });
    document.querySelector('#map-place')!.addEventListener('input', () => { pad.buttons[15]!.pressed = false; }, { once: true });
    window.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: pad }));
  });
  await expect(go).toHaveAttribute('data-value', '2000');
  const canvas = page.locator('#highway-map');
  const { width, height } = (await canvas.boundingBox())!;
  await canvas.click({ position: { x: width / 2, y: height / 2 } });
  const middle = Number(await go.getAttribute('data-value'));
  expect(middle).toBeGreaterThan(100_000);
  await canvas.tap({ position: { x: width * .8, y: height * .35 } });
  expect(Number(await go.getAttribute('data-value'))).toBeGreaterThan(middle);
  // The land lies under the road: far more than the map's few flat colours.
  await expect.poll(() => canvas.evaluate(element => {
    const map = element as HTMLCanvasElement, pixels = map.getContext('2d')!.getImageData(0, 0, map.width, map.height).data, seen = new Set<number>();
    for (let i = 0; i < pixels.length; i += 4 * 97) seen.add(pixels[i]! << 16 | pixels[i + 1]! << 8 | pixels[i + 2]!);
    return seen.size;
  }), { timeout: 30_000 }).toBeGreaterThan(200);
  const town = page.getByRole('button', { name: 'Revelstoke', exact: true });
  await town.click();
  await expect(page.locator('#map-choice-place')).toHaveText('Revelstoke');
  await page.getByRole('button', { name: 'Close up' }).click();
  await expect(slider).toHaveAttribute('step', '0.02');
  const destination = Number(await go.getAttribute('data-value'));
  await go.click();
  await expect.poll(driving, { timeout: 60_000 }).toBe(true);
  const drive = await page.evaluate(() => window.__tcr.snapshot().campaign);
  expect(drive).toMatchObject({ mode: 'free-drive', jumps: 1, police: true, seasonNow: 'winter', rivals: [] });
  expect(Math.abs(drive.checkpointM - destination)).toBeLessThan(1000);
  expect(Math.abs(drive.progressM - drive.checkpointM)).toBeLessThan(5);
  expect(errors).toEqual([]);
});
