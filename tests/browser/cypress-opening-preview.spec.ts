import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const rootPreview = process.env.VITE_TCR_ENABLE_WORLD_PILOT === 'opening';

test('G01/G03/G12/G22 opens the Horseshoe Bay opening preview at / without touching the default save store', async ({page, browserName}, info) => {
  test.skip(browserName !== 'chromium' || !rootPreview, 'Isolated opening preview only.');
  await page.addInitScript(() => localStorage.setItem('transcanada-race:settings:v1', JSON.stringify({
    version: 1, quality: 'Minimum', api: 'webgl2', targetFps: 30, reducedMotion: true,
  })));
  const requests: string[] = [];
  page.on('request', request => requests.push(new URL(request.url()).pathname));
  await page.goto('/');
  await expect(page.getByRole('button', {name: /Start driving/})).toBeEnabled();
  await expect(page.locator('#coverage-label')).toContainText('10.96 km');
  await expect(page.locator('.development-note')).toContainText('The route to Hope is under construction.');
  expect(requests.filter(path => /\/stream-pilot\/tile-.*\.bin$/.test(path))).toHaveLength(2);
  const databases = await page.evaluate(async () => (await indexedDB.databases()).map(database => database.name));
  expect(databases).toEqual(['transcanada-race-stream-pilot-saves']);
  await info.attach('root-opening-preview', {body: JSON.stringify({requests, databases}), contentType: 'application/json'});
  await page.screenshot({path: info.outputPath('opening-preview.jpg'), type: 'jpeg', quality: 85});
});

test('G01/G03/G12/G22 refuses a wrongly mounted legacy world in the Horseshoe Bay opening preview', async ({page, browserName}) => {
  test.skip(browserName !== 'chromium' || !rootPreview, 'Isolated opening preview only.');
  const base = readFileSync('public/world/route-manifest.json');
  await page.route('**/world/route-manifest.json', route => route.fulfill({contentType: 'application/json', body: base}));
  // The old route and terrain are still in the local build, so this tests the
  // preview identity check, not a missing file or a deliberately bad checksum.
  const manifest = JSON.parse(readFileSync(join(process.env.TCR_BROWSER_DIST ?? 'dist', 'world/route-manifest.json'), 'utf-8'));
  expect(manifest.totalLength).toBe(10960);
  const pilotRequests: string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/world/stream-pilot/')) pilotRequests.push(path);
  });
  await page.goto('/');
  await expect(page.getByRole('dialog')).toContainText('This preview requires the 10.960 km Horseshoe Bay opening');
  await expect(page.locator('#menu')).toHaveJSProperty('inert', true);
  await expect(page.getByRole('dialog').getByRole('button', {name: 'Retry'})).toBeVisible();
  expect(pilotRequests).toEqual([]);
  expect(await page.evaluate(() => indexedDB.databases())).toEqual([]);
});
