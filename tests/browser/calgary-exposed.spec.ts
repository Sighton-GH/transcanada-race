import { expect, test } from '@playwright/test';
import type { TransCanadaGame } from '../../src/app/game';
import { attachStartupOnFailure, driveAlongProductionRoad, ready } from './drive-fixture';

test.afterEach(async ({page}, info) => { await attachStartupOnFailure(page, info); });

test('G01/G03/G06/G22 Calgary exposed pilot starts and drives on two loaded tiles', async ({page, browserName}, info) => {
  test.skip(browserName !== 'chromium' || process.env.TCR_CYPRESS_FIXTURE !== 'calgary-exposed', 'Isolated Calgary development build.');
  await ready(page, 'Minimum', '/?diagnostics&stream-pilot');
  const diagnostics = () => page.evaluate(() => window.__tcr.diagnostics() as ReturnType<TransCanadaGame['diagnostics']>);
  const initial = await diagnostics();
  expect(initial.routeMetres).toBe(103846.15384615384 - 100000);
  expect(initial.fullRoute).toBe(false);
  expect(initial.streamingPilot?.seamM).toBe(101923.07692307692 - 100000);
  expect(initial.streamingPilot?.ids).toHaveLength(2);
  expect(await page.evaluate(() => performance.getEntriesByName('tcr-pilot-startup:warmup:fence-ready').length)).toBe(1);
  await page.getByRole('button', {name: /Start driving/}).click();
  await page.locator('#start-mode').selectOption('free-drive');
  await page.getByRole('button', {name: /Begin the drive/}).click();
  await expect.poll(async () => (await diagnostics()).readyToDrive).toBe(true);
  const trace: Awaited<ReturnType<typeof driveAlongProductionRoad>> = [];
  try { await driveAlongProductionRoad(page, {brakeAfterM: 36, followRightLane: true, trace}); }
  finally {
    const final = await page.evaluate(() => ({diagnostics: window.__tcr.diagnostics(), vehicle: window.__tcr.driveTelemetry()}));
    await info.attach('calgary-exposed-departure', {body: JSON.stringify({final, trace}), contentType: 'application/json'});
  }
  const wheels = await page.evaluate(() => window.__tcr.driveTelemetry());
  expect(wheels.progressM).toBeGreaterThan(36);
  expect(wheels.groundedWheels).toBeGreaterThanOrEqual(3);
  expect(Math.abs(wheels.speedMps)).toBeLessThan(.5);
  expect((await diagnostics()).stalls).toBe(0);
  await page.screenshot({path: info.outputPath('calgary-exposed-departure.jpg'), type: 'jpeg', quality: 85});
});
