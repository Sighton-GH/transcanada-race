import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TransCanadaGame } from '../../src/app/game';
import { createCampaign } from '../../src/race';
import { INTERVAL_CHECKPOINT_M } from '../../src/race/checkpoints';
import { encodeSave } from '../../src/storage';
import { createVehicleState, getVehicleDefinition, VEHICLES } from '../../src/vehicles';
import { ROAD_SURFACE_RISE_M } from '../../src/world/road-surface';
import { WorldRoute, type RoutePackage, type WorldManifest } from '../../src/world/route';
import { attachStartupOnFailure, driveAlongProductionRoad, ready } from './drive-fixture';

const boundaries = [
  {name: 'old cutoff and underpass', start: 7888, stop: 8302, tile: 0, spans: [[7912, 7916], [8264, 8272]]},
  {name: 'tile seam and east bridge', start: 10210, stop: 10366, tile: 1, spans: [[10238, 10242], [10302, 10339]]},
] as const;

// The seed replaces the long approach, not the keyboard drive or its save/reload.
async function seedOpening(page: Page, start: number) {
  const root = process.env.TCR_BROWSER_DIST ?? 'dist';
  const manifest = JSON.parse(readFileSync(join(root, 'world/route-manifest.json'), 'utf8')) as WorldManifest;
  const route = new WorldRoute(JSON.parse(readFileSync(join(root, manifest.route.url), 'utf8')) as RoutePackage);
  expect(route.id).toBe('horseshoe-cypress-native-opening-v1');
  expect(route.length).toBe(10960);
  expect(route.fullRouteComplete).toBe(false);
  const def = getVehicleDefinition('atlas-v16'), p = route.sample(start);
  const vehicle = createVehicleState(def, {x: p.x, y: p.y + ROAD_SURFACE_RISE_M + def.cogHeightM, z: p.z});
  vehicle.heading = p.heading;
  const routeHash = manifest.route.sha256;
  const campaign = createCampaign({carId: def.id, vehicleIds: VEHICLES.map(v => v.id), seed: 0xaca2026});
  Object.assign(campaign, {paused: true, progressM: start, validatedProgressM: start, datasetId: route.id, routeHash});
  const encoded = await encodeSave({
    schemaVersion: 1, releaseId: 'development-v0.1', datasetId: route.id, routeHash, campaign, vehicle,
    globalPosition: route.frame.toGlobal(vehicle.position), settingsRef: 'settings:v1',
  });
  await page.route('**/cypress-opening-seed', route => route.fulfill({contentType: 'text/html', body: ''}), {times: 1});
  await page.goto('/cypress-opening-seed');
  await page.evaluate(save => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('transcanada-race-stream-pilot-saves', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('snapshots');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('snapshots', 'readwrite');
      tx.objectStore('snapshots').add(save, 'current');
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), encoded);
  return {routeHash, campaign, vehicle};
}

test.afterEach(async ({page}, info) => {
  await attachStartupOnFailure(page, info);
  if (info.status === info.expectedStatus || page.isClosed()) return;
  const failure = await page.evaluate(() => ({
    diagnostics: window.__tcr?.diagnostics(),
    telemetry: window.__tcr?.driveTelemetry(),
  })).catch(() => null);
  if (failure) await info.attach('opening-boundary-failure', {body: JSON.stringify(failure), contentType: 'application/json'});
});

for (const segment of boundaries) test(`G03/G12/G22 crosses the ${segment.name} in the Horseshoe Bay opening from a local seed`, async ({page, browser, browserName}, info) => {
  test.skip(browserName !== 'chromium' || process.env.TCR_CYPRESS_FIXTURE !== 'opening'
    || process.env.TCR_CYPRESS_OPENING_BOUNDARIES !== '1', 'Opt-in on the full opening fixture only.');
  test.setTimeout(200_000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const cdp = await browser.newBrowserCDPSession();
  try {
    const {gpu} = await cdp.send('SystemInfo.getInfo');
    const renderer = String(gpu.auxAttributes?.glRenderer ?? '');
    await info.attach('opening-boundary-environment', {body: JSON.stringify({chromium: browser.version(), renderer}), contentType: 'application/json'});
    if (process.env.TCR_CHROMIUM_GPU === '1') {
      expect(renderer).not.toBe('');
      expect(renderer).not.toMatch(/swiftshader|llvmpipe|softpipe|software/i);
    } else expect(renderer).toMatch(/swiftshader/i);
  } finally { await cdp.detach(); }
  const seed = await seedOpening(page, segment.start);
  const diagnostics = () => page.evaluate(() => window.__tcr.diagnostics() as ReturnType<TransCanadaGame['diagnostics']>);
  const snapshot = () => page.evaluate(() => window.__tcr.snapshot());
  const restoration = () => page.evaluate(() => (performance.getEntriesByName('tcr-restore:before-resume').at(-1) as PerformanceMark | undefined)?.detail as {
    position: {x: number; y: number; z: number}; runId: string; elapsedS: number; distanceM: number; clockPaused: boolean;
  } | undefined);
  await ready(page, 'Minimum', '/?diagnostics&stream-pilot');
  const pre = await diagnostics();
  expect(pre.worldHash).toBe(seed.routeHash);
  expect(pre.streamingPilot?.seamM).toBe(10240);
  expect(pre.streamingPilot?.ids).toHaveLength(2);
  expect(await page.evaluate(() => performance.getEntriesByName('tcr-pilot-startup:warmup:fence-ready').length)).toBe(1);
  await page.getByRole('button', {name: /Continue journey/}).click();
  await expect.poll(async () => (await diagnostics()).readyToDrive).toBe(true);
  const seeded = await restoration();
  expect(seeded).toMatchObject({runId: seed.campaign.runId, elapsedS: 0, distanceM: 0, clockPaused: true});
  const from = seed.vehicle.position;
  expect(Math.hypot(seeded!.position.x - from.x, seeded!.position.y - from.y, seeded!.position.z - from.z)).toBeLessThan(.02);

  const trace = await driveAlongProductionRoad(page, {brakeAfterM: segment.stop, driveTimeoutMs: 85_000});
  const driven = await snapshot(), after = await diagnostics();
  const wheels = await page.evaluate(() => window.__tcr.driveTelemetry());
  await info.attach('opening-boundary-drive', {body: JSON.stringify({segment, trace, after, wheels}), contentType: 'application/json'});
  for (const [lo, hi] of segment.spans) {
    const crossing = trace.filter(p => p.chainageM >= lo && p.chainageM <= hi);
    expect(crossing.length, `No telemetry across ${lo}-${hi} m`).toBeGreaterThan(0);
    expect(Math.min(...crossing.map(p => p.groundedWheels)), `Lost wheel contact at ${lo}-${hi} m`).toBeGreaterThanOrEqual(3);
  }
  expect(driven.vehicle.distanceM).toBeGreaterThan(segment.stop - segment.start - 8);
  expect(driven.campaign.validatedProgressM).toBeGreaterThan(segment.stop - 2);
  expect(after.streamingPilot?.currentTileId).toBe(pre.streamingPilot!.ids[segment.tile]);
  expect(after.streamingPilot?.originShifts).toBe(segment.tile);
  expect(after.stalls).toBe(0);
  expect(Math.abs(wheels.speedMps)).toBeLessThan(.5);
  expect(wheels.groundedWheels).toBeGreaterThanOrEqual(3);
  await page.screenshot({path: info.outputPath('opening-boundary-drive.jpg'), type: 'jpeg', quality: 85});

  await page.getByRole('button', {name: /Pause/}).click();
  await page.getByRole('button', {name: 'Save drive', exact: true}).click();
  await expect(page.getByRole('status')).toContainText(/saved/i);
  const saved = await snapshot();
  await page.reload();
  await page.getByRole('button', {name: /Continue journey/}).click();
  await expect.poll(async () => (await diagnostics()).readyToDrive).toBe(true);
  const restored = await restoration(), loaded = await snapshot();
  await info.attach('opening-boundary-restore', {body: JSON.stringify({restored, saved: saved.vehicle.position, after: await diagnostics()}), contentType: 'application/json'});
  const p = saved.vehicle.position;
  expect(restored).toMatchObject({runId: saved.campaign.runId, elapsedS: saved.campaign.elapsedS, distanceM: saved.vehicle.distanceM, clockPaused: true});
  expect(Math.hypot(restored!.position.x - p.x, restored!.position.y - p.y, restored!.position.z - p.z)).toBeLessThan(.02);
  expect(loaded.routeHash).toBe(seed.routeHash);
  expect(loaded.campaign.validatedProgressM).toBeGreaterThanOrEqual(saved.campaign.validatedProgressM);
  expect(loaded.campaign.nextCheckpointM).toBe((Math.floor(loaded.campaign.validatedProgressM / INTERVAL_CHECKPOINT_M) + 1) * INTERVAL_CHECKPOINT_M);
  expect(loaded.campaign.rivals.map(r => r.id)).toEqual(seed.campaign.rivals.map(r => r.id));
  expect((await diagnostics()).streamingPilot?.currentTileId).toBe(pre.streamingPilot!.ids[segment.tile]);
  await expect.poll(async () => (await diagnostics()).simulationSeconds).toBeGreaterThan(saved.campaign.elapsedS + .5);
  expect((await diagnostics()).stalls).toBe(0);
  expect(errors).toEqual([]);
});
