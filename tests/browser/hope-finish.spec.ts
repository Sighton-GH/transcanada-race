import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TransCanadaGame } from '../../src/app/game';
import { createCampaign } from '../../src/race';
import { encodeSave } from '../../src/storage';
import { createVehicleState, getVehicleDefinition } from '../../src/vehicles';
import type { NationalManifest } from '../../src/world/national-data';
import { ROAD_SURFACE_RISE_M } from '../../src/world/road-surface';
import { WorldRoute, type RoutePackage, type WorldManifest } from '../../src/world/route';
import { attachStartupOnFailure, driveAlongProductionRoad, ready } from './drive-fixture';

// Isolated three-tile fixture from hope-parallel-corridor.json. The packaged
// route predates national offsets, so only the test maps its local stations.
const through = process.env.TCR_CYPRESS_FIXTURE === 'hope-drive';
const offsetM = through ? 0 : 170553.06318210647;
const lineM = 171274.7337128037 - offsetM;
const fromM = lineM - 44;
const limiterKph = 20;

async function seedApproach(page: Page, route: WorldRoute, hash: string, fromM: number) {
  const datasetId = route.id;
  const {x, y, z, heading, width} = route.sample(fromM);
  const def = getVehicleDefinition('atlas-v16'), lane = Math.min(2.2, width * .23);
  const vehicle = createVehicleState(def, {x: x + Math.cos(heading) * lane, y: y + ROAD_SURFACE_RISE_M + def.cogHeightM, z: z - Math.sin(heading) * lane});
  vehicle.heading = heading;
  vehicle.limiterTargetMps = limiterKph / 3.6;
  const campaign = createCampaign({carId: def.id, mode: through ? 'campaign' : 'free-drive', seed: 0xaca2026, initialWeather: 'clear'});
  if (through) Object.assign(campaign, {checkpointM: 150_000, nextCheckpointM: 175_000});
  campaign.traffic.density = 0;
  Object.assign(campaign, {progressM: fromM, validatedProgressM: fromM, paused: true, datasetId, routeHash: hash});
  const text = await encodeSave({schemaVersion: 1, releaseId: 'development-v0.1', datasetId, routeHash: hash, campaign,
    vehicle, globalPosition: route.frame.toGlobal(vehicle.position), settingsRef: 'settings:v1'});
  await page.route('**/hope-finish-seed', request => request.fulfill({contentType: 'text/html', body: ''}), {times: 1});
  await page.goto('/hope-finish-seed');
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

test('G03/G06/G16/G22 Water Avenue crosses Douglas and brakes inside the paved runout', async ({page, browser, browserName}, info) => {
  test.skip(browserName !== 'chromium' || (!through && process.env.TCR_CYPRESS_FIXTURE !== 'hope-finish'), 'Isolated Hope finish fixture.');
  const viewport = {width: 800, height: 500};
  await page.setViewportSize(viewport);
  const cdp = await browser.newBrowserCDPSession();
  try {
    const {gpu} = await cdp.send('SystemInfo.getInfo');
    const renderer = String(gpu.auxAttributes?.glRenderer ?? '');
    await info.attach('hope-finish-environment', {body: JSON.stringify({chromium: browser.version(), renderer, viewport}), contentType: 'application/json'});
    expect(renderer).toMatch(process.env.TCR_CHROMIUM_GPU === '1' ? /^(?!.*(swiftshader|llvmpipe|softpipe|software)).+$/i : /SwiftShader/i);
  } finally { await cdp.detach(); }

  const root = process.env.TCR_BROWSER_DIST!;
  const read = (path: string) => JSON.parse(readFileSync(join(root, path), 'utf8'));
  const manifest = read('world/route-manifest.json') as WorldManifest;
  const route = new WorldRoute(read(manifest.route.url) as RoutePackage);
  const tiles = (read('world/stream-pilot/manifest.json') as NationalManifest).tiles;
  expect(manifest.route.sha256).toBe(through ? 'b49a78331277f9873686c02c58909c1b4003cbf0984fda97c21cb06a84952f0f' : '7ffe40175bd2b7b496f1fb49625b087b4566e0aa4970434c61b330fd1188454a');
  expect(route.length).toBe(lineM + 90);
  expect(route.fullRouteComplete).toBe(false);
  expect(tiles).toHaveLength(through ? 78 : 3);
  if (!through) {
    expect(tiles[1]!.endChainage).toBe(lineM);
    expect(tiles[2]!.startChainage).toBe(lineM);
  }
  const last = tiles.at(-1)!;
  expect(last.endChainage).toBe(route.length);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const runId = await seedApproach(page, route, manifest.route.sha256, fromM);
  const state = () => page.evaluate(() => {
    const {campaign, vehicle} = window.__tcr.snapshot();
    return {diagnostics: window.__tcr.diagnostics() as ReturnType<TransCanadaGame['diagnostics']>,
      telemetry: window.__tcr.driveTelemetry(), campaignStatus: campaign.status, runId: campaign.runId,
      finishTimeS: campaign.finishTimeS, finishRank: campaign.finishRank, destroyed: vehicle.destroyed};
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
    expect((await state()).diagnostics.streamingPilot?.currentTileId).toBe(through ? last.id : tiles[1]!.id);
    await driveAlongProductionRoad(page, {brakeAfterM: through ? route.length : lineM + 58, stopOnPause: through, limiterKph, driveTimeoutMs: 45_000, followRightLane: true, trace});
    await page.waitForTimeout(1100);
  } finally {
    final = await state();
    await info.attach('hope-finish-drive', {body: JSON.stringify({offsetM, fromM, lineM, trace, final, errors}), contentType: 'application/json'});
  }
  const {diagnostics, telemetry} = final;
  expect(diagnostics.stalls, JSON.stringify(diagnostics.lastStall)).toBe(0);
  expect(diagnostics.errors).toBe(0);
  expect(diagnostics.impactCount).toBe(0);
  expect(diagnostics.streamingPilot?.coverageError).toBeNull();
  expect(diagnostics.streamingPilot?.currentTileId).toBe(last.id);
  expect(diagnostics.streamingPilot?.ids).toContain(last.id);
  if (!through) expect(diagnostics.streamingPilot?.peakInstalledTiles).toBe(2);
  else expect(diagnostics.streamingPilot?.peakInstalledTiles).toBeLessThanOrEqual(2);
  expect(telemetry.paused).toBe(through);
  expect(final.runId).toBe(runId);
  expect(final.destroyed).toBe(false);
  if (through) {
    expect(final.campaignStatus).toBe('finished');
    await expect(page.getByRole('heading', {name: 'Welcome to Hope.'})).toBeVisible();
    expect(final.finishTimeS).toBeGreaterThan(0);
    expect(final.finishTimeS).toBeLessThan(telemetry.elapsedS - .99);
    expect(final.finishRank).toBe(1);
    await expect(page.getByText(/Hope preview complete/)).toBeVisible();
  } else {
    // Excerpts must never award a result.
    expect(final.finishTimeS).toBeNull();
    expect(final.finishRank).toBeNull();
  }
  const crossing = trace.filter(sample => Math.abs(sample.chainageM - lineM) <= 6);
  expect(crossing.length).toBeGreaterThan(3);
  expect(crossing[0]!.chainageM).toBeLessThan(lineM);
  expect(crossing.at(-1)!.chainageM).toBeGreaterThan(lineM);
  expect(crossing.every(sample => sample.groundedWheels === 4 && sample.speedMps > 0)).toBe(true);
  expect(trace.every(sample => sample.distanceFromCentreM < 3)).toBe(true);
  const station = route.project(telemetry.x, telemetry.z, telemetry.progressM, 150).chainage;
  expect(station - lineM).toBeGreaterThan(58);
  expect(station - lineM).toBeLessThan(72);
  expect(telemetry.groundedWheels).toBe(4);
  expect(Math.hypot(telemetry.speedMps, telemetry.lateralSpeedMps)).toBeLessThan(.15);
  expect(errors).toEqual([]);
  await expect(page.locator('#hud .region h2')).toHaveText('Hope');
  await expect(page.locator('#objective-copy')).toContainText('Water Avenue');
  await page.screenshot({path: info.outputPath('hope-finish-stop.jpg'), type: 'jpeg', quality: 85});
  if (through) {
    await page.reload();
    await page.getByRole('button', {name: /Continue journey/}).click();
    await expect(page.getByText(/Hope preview complete/)).toBeVisible();
    expect(await state()).toMatchObject({campaignStatus: 'finished', runId, finishTimeS: final.finishTimeS, finishRank: 1});
    expect(errors).toEqual([]);
  }
});
