import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TransCanadaGame } from '../../src/app/game';
import { createCampaign } from '../../src/race';
import { encodeSave } from '../../src/storage';
import { createVehicleState, getVehicleDefinition } from '../../src/vehicles';
import type { NationalManifest } from '../../src/world/national-data';
import { ROAD_SURFACE_RISE_M } from '../../src/world/road-surface';
import { loadWorldRoute, WorldRoute, type WorldManifest, type RoutePackage } from '../../src/world/route';
import { attachStartupOnFailure, driveAlongProductionRoad, readBrowserSave, ready } from './drive-fixture';

const extended = process.env.TCR_CYPRESS_FIXTURE === 'calgary-span';
const hope = process.env.TCR_CYPRESS_FIXTURE === 'hope-checkpoint';
const hopeHandoffs = new Map([
  ['hope-checkpoint-75', {checkpointM: 75_000, offset: 73076.92307692308, id: 'calgary-exposed-pilot-2c43f55c68fee243'}],
  ['hope-checkpoint-100', {checkpointM: 100_000, offset: 98675.9800780379, id: 'calgary-exposed-pilot-1bb52dd1d7a4001e'}],
]);
const through = process.env.TCR_CYPRESS_FIXTURE === 'hope-drive';
const hopeCheckpointsM = [25_000, 50_000, 75_000, 100_000, 125_000, 150_000];
const isolatedHandoff = hopeHandoffs.get(process.env.TCR_CYPRESS_FIXTURE ?? '');
const checkpointCases = through
  ? hopeCheckpointsM.map(checkpointM => ({checkpointM, offset: 0, id: 'nrn-bc-hope-offline-v1'}))
  : [isolatedHandoff ?? {checkpointM: extended ? 350_000 : hope ? 25_000 : 75_000}];
const handoff = extended || through || Boolean(isolatedHandoff);
const saveDb = handoff ? 'transcanada-race-handoff-pilot-saves' : 'transcanada-race-stream-pilot-saves';

test.afterEach(async ({page}, info) => { await attachStartupOnFailure(page, info); });

const registerCheckpointTest = (fixture: typeof checkpointCases[number]) => test(`G03/G06/G12/G24 ${hope ? 'Hope measured' : 'id' in fixture ? 'Hope' : 'Calgary'} checkpoint autosaves the km ${fixture.checkpointM / 1000} crossing and restores it`, async ({page, browser, browserName, baseURL}, info) => {
  const {checkpointM} = fixture;
  const hopeHandoff = 'id' in fixture ? fixture : undefined;
  test.skip(browserName !== 'chromium' || (!handoff && !hope && process.env.TCR_CYPRESS_FIXTURE !== 'calgary-checkpoint'), 'Isolated checkpoint build.');
  test.setTimeout(200_000);
  if (hope || hopeHandoff) await page.setViewportSize({width: 800, height: 500});
  const cdp = await browser.newBrowserCDPSession();
  try {
    const {gpu} = await cdp.send('SystemInfo.getInfo');
    const renderer = String(gpu.auxAttributes?.glRenderer ?? '');
    await info.attach('checkpoint-environment', {body: JSON.stringify({chromium: browser.version(), renderer}), contentType: 'application/json'});
    expect(renderer).toMatch(process.env.TCR_CHROMIUM_GPU === '1' ? /NVIDIA.*GTX 745/i : /SwiftShader/i);
  } finally { await cdp.detach(); }
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const requested = new Set<string>(), external = new Set<string>();
  if (handoff) {
    const origin = new URL(baseURL!).origin;
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.pathname.endsWith('.bin')) requested.add(url.pathname);
      if ((url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== origin) external.add(request.url());
    });
  }
  const root = process.env.TCR_BROWSER_DIST ?? 'dist';
  const manifest = JSON.parse(readFileSync(join(root, 'world/route-manifest.json'), 'utf8')) as WorldManifest;
  const route = through
    ? await loadWorldRoute(async input => new Response(Uint8Array.from(readFileSync(join(root, String(input))))), manifest, 'hope-preview')
    : new WorldRoute(JSON.parse(readFileSync(join(root, manifest.route.url), 'utf8')) as RoutePackage);
  const offset = route.data.nationalChainageOffsetMetres ?? 0;
  expect(offset).toBe(hopeHandoff?.offset ?? (extended ? 342307.6923076923 : hope ? 24964 : 73076.92307692308));
  expect(route.id).toBe(hopeHandoff?.id ?? (extended ? 'calgary-exposed-pilot-2bf1b64b142a73bf' : hope ? 'hope-checkpoint-25000-c2fbbe5e0b848037' : 'calgary-exposed-pilot-d17ad710e0b99f7e'));
  expect(route.fullRouteComplete).toBe(false);
  const seam = checkpointM - offset, from = seam - (handoff ? 58 : 22);
  const tiles = handoff ? (JSON.parse(readFileSync(join(root, 'world/stream-pilot/manifest.json'), 'utf8')) as NationalManifest).tiles : [];
  const crossingTile = through ? tiles.findIndex(tile => tile.startChainage <= seam && tile.endChainage > seam) : extended ? 4 : 1;
  if (through) {
    expect(tiles).toHaveLength(78);
    expect(crossingTile).toBeGreaterThan(0);
    expect(tiles[crossingTile]!.startChainage).toBeLessThan(from);
    expect(tiles[crossingTile]!.endChainage).toBeGreaterThan(seam + 18);
  } else if (handoff) {
    expect(tiles).toHaveLength(extended ? 6 : 3);
    expect(tiles[crossingTile]!.startChainage).toBe(seam);
  }
  const def = getVehicleDefinition('atlas-v16'), p = route.sample(from), routeHash = manifest.route.sha256;
  const vehicle = createVehicleState(def, {x: p.x, y: p.y + ROAD_SURFACE_RISE_M + def.cogHeightM, z: p.z});
  vehicle.heading = p.heading;
  const campaign = createCampaign({carId: def.id, mode: 'free-drive', seed: 0xaca2026, canonicalChainageOffsetM: offset});
  if (handoff || hope) campaign.traffic.density = 0;
  Object.assign(campaign, {paused: true, progressM: from, validatedProgressM: from, datasetId: route.id, routeHash});
  if (through) Object.assign(campaign, {checkpointM: checkpointM - 25_000, nextCheckpointM: checkpointM});
  expect(campaign.nextCheckpointM).toBe(seam);
  const encoded = await encodeSave({schemaVersion: 1, releaseId: 'development-v0.1', datasetId: route.id, routeHash, campaign, vehicle, globalPosition: route.frame.toGlobal(vehicle.position), settingsRef: 'settings:v1'});
  await page.route('**/calgary-checkpoint-seed', mock => mock.fulfill({contentType: 'text/html', body: ''}), {times: 1});
  await page.goto('/calgary-checkpoint-seed');
  await page.evaluate(({text, db}) => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open(db, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('snapshots');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction('snapshots', 'readwrite');
      tx.objectStore('snapshots').add(text, 'current');
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), {text: encoded, db: saveDb});
  const diagnostics = () => page.evaluate(() => window.__tcr.diagnostics() as ReturnType<TransCanadaGame['diagnostics']>);
  const restoration = () => page.evaluate(() => (performance.getEntriesByName('tcr-restore:before-resume').at(-1) as PerformanceMark | undefined)?.detail as {
    position: {x: number; y: number; z: number}; runId: string; elapsedS: number; distanceM: number; clockPaused: boolean; installedTileIds?: string[];
  } | undefined);
  const observeStage = async <T>(stage: string, run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (error) {
      const final = await page.evaluate(() => ({
        diagnostics: window.__tcr?.diagnostics() ?? null,
        vehicle: window.__tcr?.driveTelemetry() ?? null,
        pauseText: document.querySelector('[role="dialog"]')?.textContent ?? null,
        tileTiming: performance.getEntriesByType('mark')
          .filter(entry => entry.name.startsWith('tcr-pilot-startup:tile:'))
          .map(({name, startTime}) => ({name, startTime})),
        activationTiming: performance.getEntriesByType('mark')
          .filter(entry => entry.name === 'tcr-drive:layout' || entry.name === 'tcr-drive:active')
          .map(({name, startTime}) => ({name, startTime})),
        restorationMarks: performance.getEntriesByName('tcr-restore:before-resume').map(entry => ({
          startTime: entry.startTime, detail: (entry as PerformanceMark).detail,
        })),
      })).catch((observationError: unknown) => ({observationError: String(observationError)}));
      await info.attach('checkpoint-stage-failure', {
        body: JSON.stringify({stage, from, seam, final}), contentType: 'application/json',
      }).catch(() => undefined);
      throw error;
    }
  };
  await observeStage('startup', () => ready(page, 'Minimum', through ? '/?diagnostics' : '/?diagnostics&stream-pilot'));
  const initial = await diagnostics();
  if (handoff) expect(initial.streamingPilot?.ids).toEqual([tiles[0]!.id]);
  else expect(initial.streamingPilot?.ids).toHaveLength(2);
  // The span resumes near a later seam, but diagnostics reports only the first.
  expect(initial.streamingPilot?.seamM).toBe(handoff ? tiles[0]!.endChainage : seam);
  expect(await page.evaluate(() => performance.getEntriesByName('tcr-pilot-startup:warmup:fence-ready').length)).toBe(1);
  const continueJourney = async () => {
    await page.getByRole('button', {name: /Continue journey/}).click();
    await expect.poll(async () => (await diagnostics()).readyToDrive).toBe(true);
  };
  await observeStage('initial resume', continueJourney);
  if (through) {
    const mark = await restoration();
    expect(mark?.clockPaused).toBe(true);
    expect(mark?.installedTileIds).toContain(tiles[crossingTile]!.id);
    if (checkpointM === 150_000) expect(mark?.installedTileIds).toContain(tiles[crossingTile - 1]!.id);
    expect((await diagnostics()).streamingPilot?.currentTileId).toBe(tiles[crossingTile]!.id);
  }
  else if (handoff) expect((await diagnostics()).streamingPilot?.ids).toEqual([tiles[crossingTile - 1]!.id]);
  const trace: Awaited<ReturnType<typeof driveAlongProductionRoad>> = [];
  try { await driveAlongProductionRoad(page, {brakeAfterM: seam + 18, driveTimeoutMs: 40_000, trace, route,
    stopOnPause: Boolean(hopeHandoff), ...(hope || hopeHandoff ? {limiterKph: 20} : {})}); }
  finally {
    const final = await page.evaluate(() => ({
      diagnostics: window.__tcr.diagnostics(), vehicle: window.__tcr.driveTelemetry(),
      tileTiming: performance.getEntriesByType('mark')
        .filter(entry => entry.name.startsWith('tcr-pilot-startup:tile:'))
        .map(entry => ({name: entry.name, startTime: entry.startTime})),
      activationTiming: performance.getEntriesByType('mark')
        .filter(entry => entry.name === 'tcr-drive:layout' || entry.name === 'tcr-drive:active')
        .map(({name, startTime}) => ({name, startTime})),
    }));
    await info.attach('checkpoint-drive', {body: JSON.stringify({from, seam, final, trace}), contentType: 'application/json'});
  }
  const drive = await diagnostics();
  expect(drive.stalls, JSON.stringify(drive.lastStall)).toBe(0);
  expect(drive.streamingPilot?.currentTileId).toBe(handoff ? tiles[crossingTile]!.id : initial.streamingPilot!.ids[1]);
  if (handoff) {
    if (!through || checkpointM === 150_000) expect(drive.streamingPilot?.peakInstalledTiles).toBe(2);
    else expect(drive.streamingPilot?.peakInstalledTiles).toBeLessThanOrEqual(2);
    const requestPath = (index: number) => `/${tiles[index]!.path}`;
    expect([...requested]).toContain(requestPath(crossingTile));
    if (through && checkpointM === 150_000) expect([...requested]).toContain(requestPath(crossingTile - 1));
    const allowed = new Set([0, crossingTile - 1, crossingTile, ...(through ? [crossingTile + 1] : [])].map(requestPath));
    expect([...requested].filter(path => !allowed.has(path))).toEqual([]);
  } else {
    // The counter tracks proactive shifts at the first seam, not resume or periodic rebases.
    expect(drive.streamingPilot?.originShifts).toBe(1);
    if (hope) expect(drive.streamingPilot?.peakInstalledTiles).toBe(2);
  }
  const nearSeam = trace.filter(t => Math.abs(t.chainageM - seam) <= 4);
  expect(nearSeam.length).toBeGreaterThan(2);
  expect(nearSeam.every(t => t.groundedWheels === 4)).toBe(true);
  const stopped = await page.evaluate(() => window.__tcr.driveTelemetry());
  expect(stopped.progressM).toBeGreaterThan(seam + 18);
  expect(Math.abs(stopped.speedMps)).toBeLessThan(.5);
  const readCheckpointSave = () => readBrowserSave(page, saveDb, route.id, routeHash);
  await expect.poll(async () => (await readCheckpointSave()).campaign.checkpointM).toBe(seam);
  const auto = await readCheckpointSave();
  expect(auto.campaign.nextCheckpointM).toBeCloseTo(checkpointM + 25000 - offset, 8);
  expect(auto.campaign.validatedProgressM + offset).toBeGreaterThanOrEqual(checkpointM);
  expect(auto.campaign.validatedProgressM + offset).toBeLessThan(checkpointM + 1);
  expect(auto.recovery?.vehicle).toEqual(auto.vehicle);
  expect(auto.vehicle.distanceM).toBeGreaterThan(20);
  expect(Object.values(auto.vehicle.wheels).every(wheel => wheel.grounded)).toBe(true);
  if (through && checkpointM === 150_000) {
    const trees = await page.evaluate(() => window.__tcr.diagnostics().render.trees);
    expect(trees).toBeGreaterThan(0);
    expect(trees).toBeLessThanOrEqual(150);
    await expect(page.locator('#objective-copy')).toContainText('21.3 km to Hope');
    const instruments = await page.locator('.telemetry').boundingBox();
    expect(instruments!.x).toBeGreaterThan(500);
  }
  await page.screenshot({path: info.outputPath(`${hope || hopeHandoff ? 'hope' : 'calgary'}-checkpoint-road.jpg`), type: 'jpeg', quality: 85});
  await page.getByRole('button', {name: /Pause/}).click();
  await page.getByRole('button', {name: 'Save drive', exact: true}).click();
  await expect(page.getByRole('status')).toContainText(/saved/i);
  const manual = await readCheckpointSave();
  expect(manual.campaign.progressM - auto.campaign.progressM).toBeGreaterThan(16);
  expect(manual.recovery).toEqual(auto.recovery);
  await observeStage('manual save reload', async () => {
    await page.reload();
    await continueJourney();
  });
  const reloaded = await restoration();
  expect(reloaded).toMatchObject({runId: manual.campaign.runId, elapsedS: manual.campaign.elapsedS, distanceM: manual.vehicle.distanceM, clockPaused: true});
  const drift = (a: {x: number; y: number; z: number}, b: {x: number; y: number; z: number}) => Math.hypot(a.x-b.x, a.y-b.y, a.z-b.z);
  expect(drift(reloaded!.position, manual.vehicle.position)).toBeLessThan(.02);
  await page.getByRole('button', {name: /Pause/}).click();
  await observeStage('checkpoint restore', async () => {
    await page.getByRole('button', {name: 'Restore checkpoint', exact: true}).click();
    await expect.poll(async () => (await diagnostics()).readyToDrive).toBe(true);
  });
  const recovered = await restoration();
  expect(recovered).toMatchObject({runId: auto.campaign.runId, elapsedS: auto.campaign.elapsedS, distanceM: auto.vehicle.distanceM, clockPaused: true});
  expect(drift(recovered!.position, auto.vehicle.position)).toBeLessThan(.02);
  const restored = await page.evaluate(() => window.__tcr.snapshot());
  expect(restored.campaign.stats.retries).toBe(manual.campaign.stats.retries + 1);
  expect(restored.campaign.checkpointM).toBe(seam);
  expect(restored.campaign.nextCheckpointM).toBe(auto.campaign.nextCheckpointM);
  expect((await diagnostics()).stalls).toBe(0);
  if (handoff) expect([...external]).toEqual([]);
  expect(errors).toEqual([]);
  await info.attach('checkpoint-restore', {body: JSON.stringify({checkpointCanonicalM: offset + auto.campaign.checkpointM, auto: auto.campaign.progressM, manual: manual.campaign.progressM, autosaveWheels: Object.values(auto.vehicle.wheels).filter(w => w.grounded).length, reloadDriftM: drift(reloaded!.position, manual.vehicle.position), recoveryDriftM: drift(recovered!.position, auto.vehicle.position), retryCount: restored.campaign.stats.retries}), contentType: 'application/json'});
});
checkpointCases.forEach(registerCheckpointTest);
