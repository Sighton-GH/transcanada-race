import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TransCanadaGame } from '../../src/app/game';
import { createCampaign } from '../../src/race';
import { INTERVAL_CHECKPOINT_M } from '../../src/race/checkpoints';
import { encodeSave } from '../../src/storage';
import { createVehicleState, getVehicleDefinition } from '../../src/vehicles';
import type { NationalManifest } from '../../src/world/national-data';
import { ROAD_SURFACE_RISE_M } from '../../src/world/road-surface';
import { WorldRoute, type RoutePackage, type WorldManifest } from '../../src/world/route';
import { attachStartupOnFailure, driveAlongProductionRoad, ready } from './drive-fixture';

const fixtures = new Map([
  ['hope-second-bridge', {datasetId: 'horseshoe-hope-development-a1821f7e85a52d43', fromM: 15376, fillStartM: 15385, capM: 15403.290455453722,
    tiles: 11, eastStartM: 14438.638677991576}],
  ['hope-embankment', {datasetId: 'horseshoe-hope-measured-49682796ff26bd81', fromM: 11555, fillStartM: 11566, capM: 11582,
    tiles: 5, eastStartM: 11506}],
  ['hope-breaklines', {datasetId: 'horseshoe-hope-measured-b9430a745a52efb1', fromM: 11871, fillStartM: 11570, capM: 11898,
    tiles: 5, eastStartM: 11506}],
  ['hope-bridge-west', {datasetId: 'horseshoe-hope-measured-1453e9a9a5d31122', fromM: 12799, fillStartM: 12502, capM: 12826,
    tiles: 6, eastStartM: 12502}],
]);
const limiterKph = 10;

async function seedApproach(page: Page, route: WorldRoute, hash: string, fromM: number) {
  const datasetId = route.id;
  const {x, y, z, heading, width} = route.sample(fromM);
  const def = getVehicleDefinition('atlas-v16'), lane = Math.min(2.2, width * .23);
  const vehicle = createVehicleState(def, {x: x + Math.cos(heading) * lane, y: y + ROAD_SURFACE_RISE_M + def.cogHeightM, z: z - Math.sin(heading) * lane});
  vehicle.heading = heading;
  vehicle.limiterTargetMps = limiterKph / 3.6;
  const campaign = createCampaign({carId: def.id, mode: 'free-drive', seed: 0xaca2026, initialWeather: 'clear'});
  campaign.traffic.density = 0;
  Object.assign(campaign, {progressM: fromM, validatedProgressM: fromM, paused: true, datasetId, routeHash: hash});
  const text = await encodeSave({schemaVersion: 1, releaseId: 'development-v0.1', datasetId, routeHash: hash, campaign,
    vehicle, globalPosition: route.frame.toGlobal(vehicle.position), settingsRef: 'settings:v1'});
  await page.route('**/hope-embankment-seed', request => request.fulfill({contentType: 'text/html', body: ''}), {times: 1});
  await page.goto('/hope-embankment-seed');
  await page.evaluate(save => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('transcanada-race-handoff-pilot-saves', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('snapshots');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction('snapshots', 'readwrite');
      tx.objectStore('snapshots').add(save, 'current');
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), text);
  return campaign.runId;
}

test.afterEach(async ({page}, info) => { await attachStartupOnFailure(page, info); });

test('G03/G06/G16/G22 Hope embankment reaches the development coverage stop', async ({page, browser, browserName}, info) => {
  const fixture = fixtures.get(process.env.TCR_CYPRESS_FIXTURE ?? '');
  if (browserName !== 'chromium' || !fixture) {
    test.skip(true, 'Isolated Hope embankment build.');
    return;
  }
  const {datasetId, fromM, fillStartM, capM} = fixture;
  const coverageStopM = capM - 8;
  const viewport = {width: 800, height: 500};
  await page.setViewportSize(viewport);
  const cdp = await browser.newBrowserCDPSession();
  try {
    const {gpu} = await cdp.send('SystemInfo.getInfo');
    const renderer = String(gpu.auxAttributes?.glRenderer ?? '');
    await info.attach('hope-embankment-environment', {body: JSON.stringify({chromium: browser.version(), renderer, viewport}), contentType: 'application/json'});
    expect(renderer).toMatch(process.env.TCR_CHROMIUM_GPU === '1' ? /^(?!.*(swiftshader|llvmpipe|softpipe|software)).+$/i : /SwiftShader/i);
  } finally { await cdp.detach(); }

  const root = process.env.TCR_BROWSER_DIST!;
  const read = (path: string) => JSON.parse(readFileSync(join(root, path), 'utf8'));
  const manifest = read('world/route-manifest.json') as WorldManifest;
  const route = new WorldRoute(read(manifest.route.url) as RoutePackage);
  const tiles = (read('world/stream-pilot/manifest.json') as NationalManifest).tiles;
  expect(route.id).toBe(datasetId);
  expect(route.length).toBe(capM);
  expect(route.fullRouteComplete).toBe(false);
  expect(tiles).toHaveLength(fixture.tiles);
  const east = tiles.at(-1)!;
  expect(east.startChainage).toBe(fixture.eastStartM);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const runId = await seedApproach(page, route, manifest.route.sha256, fromM);
  const state = () => page.evaluate(() => {
    const {campaign, vehicle} = window.__tcr.snapshot();
    return {diagnostics: window.__tcr.diagnostics() as ReturnType<TransCanadaGame['diagnostics']>,
      telemetry: window.__tcr.driveTelemetry(), campaignStatus: campaign.status, runId: campaign.runId,
      nextCheckpointM: campaign.nextCheckpointM, destroyed: vehicle.destroyed};
  });
  await ready(page, 'Minimum', '/?diagnostics&stream-pilot');
  const startup = await state();
  expect(startup.diagnostics.worldHash).toBe(manifest.route.sha256);
  expect(startup.diagnostics.streamingPilot?.ids).toEqual([tiles[0]!.id]);
  const trace: Awaited<ReturnType<typeof driveAlongProductionRoad>> = [];
  let final: Awaited<ReturnType<typeof state>>;
  try {
    await page.getByRole('button', {name: /Continue journey/}).click();
    await expect.poll(async () => (await state()).diagnostics.readyToDrive).toBe(true);
    await driveAlongProductionRoad(page, {brakeAfterM: capM, limiterKph, driveTimeoutMs: 35_000, followRightLane: true, stopOnPause: true, trace});
  } finally {
    final = await state();
    await info.attach('hope-embankment-drive', {body: JSON.stringify({fromM, fillStartM, coverageStopM, capM, trace, final, errors}), contentType: 'application/json'});
  }
  const {diagnostics, telemetry} = final;
  expect(diagnostics.stalls, `unexpected simulation pause ${JSON.stringify(diagnostics.lastStall)}`).toBe(0);
  expect(final.campaignStatus).toBe('coverage-end');
  expect(final.runId).toBe(runId);
  const station = route.project(telemetry.x, telemetry.z, telemetry.progressM, 150).chainage;
  expect(station).toBeGreaterThanOrEqual(coverageStopM);
  expect(station).toBeLessThan(coverageStopM + .2);
  expect(final.nextCheckpointM).toBe((Math.floor(station / INTERVAL_CHECKPOINT_M) + 1) * INTERVAL_CHECKPOINT_M);
  expect(telemetry.groundedWheels).toBe(4);
  expect(Math.abs(telemetry.speedMps)).toBeLessThan(4);
  expect(final.destroyed).toBe(false);
  expect(diagnostics.impactCount).toBe(0);
  expect(diagnostics.streamingPilot?.ids).toEqual([east.id]);
  expect(diagnostics.streamingPilot?.peakInstalledTiles).toBeLessThanOrEqual(2);
  const crossing = trace.filter(sample => sample.chainageM >= fillStartM);
  expect(crossing.length).toBeGreaterThan(2);
  expect(crossing.every(sample => sample.groundedWheels === 4)).toBe(true);
  await expect(page.getByRole('dialog')).toContainText('You reached the end of the verified development section.');
  await expect(page.getByRole('button', {name: /Continue driving/})).toBeDisabled();
  const stoppedSteps = diagnostics.clockSteps;
  await page.waitForTimeout(350);
  expect((await state()).diagnostics.clockSteps).toBe(stoppedSteps);
  expect(errors).toEqual([]);
  await page.screenshot({path: info.outputPath('hope-embankment-stop.jpg'), type: 'jpeg', quality: 85});
});
