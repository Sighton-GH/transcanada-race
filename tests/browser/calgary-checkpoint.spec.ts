import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TransCanadaGame } from '../../src/app/game';
import { createCampaign } from '../../src/race';
import { decodeSave, encodeSave } from '../../src/storage';
import { createVehicleState, getVehicleDefinition, type VehicleState } from '../../src/vehicles';
import { ROAD_SURFACE_RISE_M } from '../../src/world/road-surface';
import { WorldRoute, type WorldManifest, type RoutePackage } from '../../src/world/route';
import { attachStartupOnFailure, driveAlongProductionRoad, ready } from './drive-fixture';

async function readCheckpointSave(page: Page, datasetId: string, routeHash: string) {
  const text = await page.evaluate(() => new Promise<string>((resolve, reject) => {
    const open = indexedDB.open('transcanada-race-stream-pilot-saves', 1);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction('snapshots', 'readonly');
      const request = tx.objectStore('snapshots').get('current');
      tx.oncomplete = () => { db.close(); resolve(request.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }));
  return decodeSave<VehicleState>(text, {datasetId, routeHash});
}

test.afterEach(async ({page}, info) => { await attachStartupOnFailure(page, info); });

test('G03/G06/G12/G24 Calgary checkpoint autosaves the km 75 crossing and restores it', async ({page, browser, browserName}, info) => {
  test.skip(browserName !== 'chromium' || process.env.TCR_CYPRESS_FIXTURE !== 'calgary-checkpoint', 'Isolated Calgary checkpoint build.');
  test.setTimeout(200_000);
  const cdp = await browser.newBrowserCDPSession();
  try {
    const {gpu} = await cdp.send('SystemInfo.getInfo');
    const renderer = String(gpu.auxAttributes?.glRenderer ?? '');
    await info.attach('checkpoint-environment', {body: JSON.stringify({chromium: browser.version(), renderer}), contentType: 'application/json'});
    expect(renderer).toMatch(process.env.TCR_CHROMIUM_GPU === '1' ? /NVIDIA.*GTX 745/i : /SwiftShader/i);
  } finally { await cdp.detach(); }
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const root = process.env.TCR_BROWSER_DIST ?? 'dist';
  const manifest = JSON.parse(readFileSync(join(root, 'world/route-manifest.json'), 'utf8')) as WorldManifest;
  const route = new WorldRoute(JSON.parse(readFileSync(join(root, manifest.route.url), 'utf8')) as RoutePackage);
  const offset = route.data.nationalChainageOffsetMetres!;
  expect(offset).toBe(73076.92307692308);
  expect(route.id).toBe('calgary-exposed-pilot-d17ad710e0b99f7e');
  expect(route.fullRouteComplete).toBe(false);
  const seam = 75000 - offset, from = seam - 22;
  const def = getVehicleDefinition('atlas-v16'), p = route.sample(from), routeHash = manifest.route.sha256;
  const vehicle = createVehicleState(def, {x: p.x, y: p.y + ROAD_SURFACE_RISE_M + def.cogHeightM, z: p.z});
  vehicle.heading = p.heading;
  const campaign = createCampaign({carId: def.id, mode: 'free-drive', seed: 0xaca2026, canonicalChainageOffsetM: offset});
  Object.assign(campaign, {paused: true, progressM: from, validatedProgressM: from, datasetId: route.id, routeHash});
  expect(campaign.nextCheckpointM).toBe(seam);
  const encoded = await encodeSave({schemaVersion: 1, releaseId: 'development-v0.1', datasetId: route.id, routeHash, campaign, vehicle, globalPosition: route.frame.toGlobal(vehicle.position), settingsRef: 'settings:v1'});
  await page.route('**/calgary-checkpoint-seed', mock => mock.fulfill({contentType: 'text/html', body: ''}), {times: 1});
  await page.goto('/calgary-checkpoint-seed');
  await page.evaluate(save => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('transcanada-race-stream-pilot-saves', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('snapshots');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction('snapshots', 'readwrite');
      tx.objectStore('snapshots').add(save, 'current');
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), encoded);
  const diagnostics = () => page.evaluate(() => window.__tcr.diagnostics() as ReturnType<TransCanadaGame['diagnostics']>);
  const restoration = () => page.evaluate(() => (performance.getEntriesByName('tcr-restore:before-resume').at(-1) as PerformanceMark | undefined)?.detail as {
    position: {x: number; y: number; z: number}; runId: string; elapsedS: number; distanceM: number; clockPaused: boolean;
  } | undefined);
  await ready(page, 'Minimum', '/?diagnostics&stream-pilot');
  const initial = await diagnostics();
  expect(initial.streamingPilot?.ids).toHaveLength(2);
  expect(initial.streamingPilot?.seamM).toBe(seam);
  expect(await page.evaluate(() => performance.getEntriesByName('tcr-pilot-startup:warmup:fence-ready').length)).toBe(1);
  await page.getByRole('button', {name: /Continue journey/}).click();
  await expect.poll(async () => (await diagnostics()).readyToDrive).toBe(true);
  const trace: Awaited<ReturnType<typeof driveAlongProductionRoad>> = [];
  try { await driveAlongProductionRoad(page, {brakeAfterM: seam + 18, driveTimeoutMs: 40_000, trace}); }
  finally {
    const final = await page.evaluate(() => ({diagnostics: window.__tcr.diagnostics(), vehicle: window.__tcr.driveTelemetry()}));
    await info.attach('checkpoint-drive', {body: JSON.stringify({from, seam, final, trace}), contentType: 'application/json'});
  }
  const drive = await diagnostics();
  expect(drive.stalls).toBe(0);
  expect(drive.streamingPilot?.currentTileId).toBe(initial.streamingPilot!.ids[1]);
  expect(drive.streamingPilot?.originShifts).toBe(1);
  const nearSeam = trace.filter(t => Math.abs(t.chainageM - seam) <= 4);
  expect(nearSeam.length).toBeGreaterThan(2);
  expect(nearSeam.every(t => t.groundedWheels === 4)).toBe(true);
  const stopped = await page.evaluate(() => window.__tcr.driveTelemetry());
  expect(stopped.progressM).toBeGreaterThan(seam + 18);
  expect(Math.abs(stopped.speedMps)).toBeLessThan(.5);
  await expect.poll(async () => (await readCheckpointSave(page, route.id, routeHash)).campaign.checkpointM).toBe(seam);
  const auto = await readCheckpointSave(page, route.id, routeHash);
  expect(auto.campaign.nextCheckpointM).toBeCloseTo(100000 - offset, 8);
  expect(auto.campaign.validatedProgressM + offset).toBeGreaterThanOrEqual(75000);
  expect(auto.campaign.validatedProgressM + offset).toBeLessThan(75001);
  expect(auto.recovery?.vehicle).toEqual(auto.vehicle);
  expect(auto.vehicle.distanceM).toBeGreaterThan(20);
  expect(Object.values(auto.vehicle.wheels).every(wheel => wheel.grounded)).toBe(true);
  await page.screenshot({path: info.outputPath('calgary-checkpoint-road.jpg'), type: 'jpeg', quality: 85});
  await page.getByRole('button', {name: /Pause/}).click();
  await page.getByRole('button', {name: 'Save drive', exact: true}).click();
  await expect(page.getByRole('status')).toContainText(/saved/i);
  const manual = await readCheckpointSave(page, route.id, routeHash);
  expect(manual.campaign.progressM - auto.campaign.progressM).toBeGreaterThan(16);
  expect(manual.recovery).toEqual(auto.recovery);
  await page.reload();
  await page.getByRole('button', {name: /Continue journey/}).click();
  await expect.poll(async () => (await diagnostics()).readyToDrive).toBe(true);
  const reloaded = await restoration();
  expect(reloaded).toMatchObject({runId: manual.campaign.runId, elapsedS: manual.campaign.elapsedS, distanceM: manual.vehicle.distanceM, clockPaused: true});
  const drift = (a: {x: number; y: number; z: number}, b: {x: number; y: number; z: number}) => Math.hypot(a.x-b.x, a.y-b.y, a.z-b.z);
  expect(drift(reloaded!.position, manual.vehicle.position)).toBeLessThan(.02);
  await page.getByRole('button', {name: /Pause/}).click();
  await page.getByRole('button', {name: 'Restore checkpoint', exact: true}).click();
  await expect.poll(async () => (await diagnostics()).readyToDrive).toBe(true);
  const recovered = await restoration();
  expect(recovered).toMatchObject({runId: auto.campaign.runId, elapsedS: auto.campaign.elapsedS, distanceM: auto.vehicle.distanceM, clockPaused: true});
  expect(drift(recovered!.position, auto.vehicle.position)).toBeLessThan(.02);
  const restored = await page.evaluate(() => window.__tcr.snapshot());
  expect(restored.campaign.stats.retries).toBe(manual.campaign.stats.retries + 1);
  expect(restored.campaign.checkpointM).toBe(seam);
  expect(restored.campaign.nextCheckpointM).toBe(auto.campaign.nextCheckpointM);
  expect((await diagnostics()).stalls).toBe(0);
  expect(errors).toEqual([]);
  await info.attach('checkpoint-restore', {body: JSON.stringify({checkpointCanonicalM: offset + auto.campaign.checkpointM, auto: auto.campaign.progressM, manual: manual.campaign.progressM, autosaveWheels: Object.values(auto.vehicle.wheels).filter(w => w.grounded).length, reloadDriftM: drift(reloaded!.position, manual.vehicle.position), recoveryDriftM: drift(recovered!.position, auto.vehicle.position), retryCount: restored.campaign.stats.retries}), contentType: 'application/json'});
});
