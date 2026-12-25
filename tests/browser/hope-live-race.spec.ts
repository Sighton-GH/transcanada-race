import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { TransCanadaGame } from '../../src/app/game';
import { INTERVAL_CHECKPOINT_M } from '../../src/race/checkpoints';
import type { NationalManifest } from '../../src/world/national-data';
import { HOPE_COLLISION_CAP_M, HOPE_SCORING_CHAINAGE_M, loadWorldRoute, type WorldManifest } from '../../src/world/route';
import { attachStartupOnFailure, readBrowserSave, ready } from './drive-fixture';
import { driveHopeRace } from './hope-live-input';

const DB_NAME = 'transcanada-race-handoff-pilot-saves';
const SEED = 0xaca2026;
const CHECKPOINT_INTERVAL_M = INTERVAL_CHECKPOINT_M;

test.afterEach(async ({page}, info) => { await attachStartupOnFailure(page, info); });

test('G01/G03/G06/G09/G12/G16/G22/G24 drives the live Hope race from a fresh start', async ({page, browser, browserName, baseURL}, info) => {
  test.skip(browserName !== 'chromium' || process.env.TCR_CYPRESS_FIXTURE !== 'hope-drive' ||
    process.env.TCR_HOPE_LIVE !== '1', 'Opt-in real-time Hope race.');
  const targetM = Number(process.env.TCR_HOPE_LIVE_TARGET_M ?? HOPE_SCORING_CHAINAGE_M);
  expect(targetM).toBeGreaterThanOrEqual(100);
  expect(targetM).toBeLessThanOrEqual(HOPE_SCORING_CHAINAGE_M);
  const fullDrive = targetM === HOPE_SCORING_CHAINAGE_M;
  const timeoutMs = Math.max(180_000, Math.ceil(targetM / 8) * 1000 + 120_000);
  test.setTimeout(timeoutMs + 180_000);

  const root = process.env.TCR_BROWSER_DIST ?? 'dist';
  const read = (path: string) => JSON.parse(readFileSync(join(root, path), 'utf8'));
  const build = read('build-manifest.json') as {sourceSha: string; dirty: boolean; buildHash: string};
  const manifest = read('world/route-manifest.json') as WorldManifest;
  // Use the same rounded centreline and lane widths as the browser's streamed road.
  const route = await loadWorldRoute(async input => new Response(Uint8Array.from(readFileSync(join(root, String(input))))), manifest, 'hope-preview');
  const index = read('world/stream-pilot/manifest.json') as NationalManifest;
  expect(route.length).toBe(HOPE_COLLISION_CAP_M);
  expect(route.id).toBe('nrn-bc-hope-offline-v1');
  const diagnostics = () => page.evaluate(() => window.__tcr.diagnostics() as ReturnType<TransCanadaGame['diagnostics']>);
  const snapshot = () => page.evaluate(() => window.__tcr.snapshot());
  const saved = () => readBrowserSave(page, DB_NAME, route.id, manifest.route.sha256);
  const evidence = info.outputPath('hope-live-race.jsonl');
  const record = (event: string, data: unknown) => appendFileSync(evidence, JSON.stringify({event, data}) + '\n');
  const failures: string[] = [], external = new Set<string>(), requests = new Map<string, number>();
  page.on('pageerror', error => failures.push(error.message));
  const origin = new URL(baseURL!).origin;
  page.on('request', request => {
    const url = new URL(request.url());
    if ((url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== origin) external.add(url.href);
    if (url.pathname.startsWith('/world/stream-pilot/') && url.pathname.endsWith('.bin')) {
      const count = (requests.get(url.pathname) ?? 0) + 1;
      requests.set(url.pathname, count);
      record('tile-request', {path: url.pathname, count});
    }
  });

  const viewport = page.viewportSize();
  const cdp = await browser.newBrowserCDPSession();
  try {
    const {gpu} = await cdp.send('SystemInfo.getInfo');
    const renderer = String(gpu.auxAttributes?.glRenderer ?? '');
    record('configuration', {sourceSha: build.sourceSha, dirty: build.dirty, buildHash: build.buildHash,
      routeHash: manifest.route.sha256, targetM, seed: SEED, chromium: browser.version(), renderer, viewport});
    expect(renderer).toMatch(process.env.TCR_CHROMIUM_GPU === '1' ? /NVIDIA.*GTX 745/i : /SwiftShader/i);
  } finally { await cdp.detach(); }

  // Pin the normal New Journey seed. The save, runtime and physics are produced by the game.
  await page.addInitScript(seed => {
    const original = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = array => {
      if (array instanceof Uint32Array && array.length === 1) {
        array[0] = seed;
        return array;
      }
      return original(array);
    };
  }, SEED);

  let nextCheckpointM = CHECKPOINT_INTERVAL_M;
  const observedCheckpoints: number[] = [];
  try {
    await ready(page, 'Minimum');
    const startup = await diagnostics();
    expect(startup.worldHash).toBe(manifest.route.sha256);
    expect(startup.routeMetres).toBe(route.length);
    expect(route.source).not.toBe(route);
    record('steering-route', [index.tiles[0]!.endChainage, 24710, CHECKPOINT_INTERVAL_M].map(chainageM => {
      const corrected = route.sample(chainageM), raw = route.source.sample(chainageM);
      return {chainageM, offsetFromSourceM: Math.hypot(corrected.x - raw.x, corrected.z - raw.z),
        correctedWidthM: corrected.width, sourceWidthM: raw.width};
    }));
    await page.getByRole('button', {name: /Start driving/}).click();
    await page.locator('#start-mode').selectOption('campaign');
    await page.locator('#start-season').selectOption('summer');
    await page.locator('#start-weather').selectOption('clear');
    await page.locator('#start-difficulty').selectOption('balanced');
    await page.getByRole('button', {name: /Begin the drive/}).click();
    await expect.poll(async () => (await diagnostics()).readyToDrive).toBe(true);
    const departure = await snapshot();
    const runId = departure.campaign.runId;
    const rivals = departure.campaign.rivals.map(rival => rival.id);
    expect(departure.campaign).toMatchObject({seed: SEED, mode: 'campaign', checkpointM: 0, nextCheckpointM: CHECKPOINT_INTERVAL_M});
    expect(departure.campaign.validatedProgressM).toBeLessThan(1);
    expect(rivals).toHaveLength(15);
    expect(new Set(rivals).size).toBe(15);
    record('departure', {runId, checkpointM: departure.campaign.checkpointM, rivalIds: rivals});

    const observeCheckpoint = async () => {
      const current = await saved();
      if (current.campaign.checkpointM < nextCheckpointM) return false;
      const recovery = current.recovery;
      expect(current.campaign).toMatchObject({runId, checkpointM: nextCheckpointM, nextCheckpointM: nextCheckpointM + CHECKPOINT_INTERVAL_M});
      expect(recovery?.campaign).toMatchObject({runId, checkpointM: nextCheckpointM});
      expect(recovery?.campaign.validatedProgressM).toBeGreaterThanOrEqual(nextCheckpointM);
      expect(recovery?.campaign.validatedProgressM).toBeLessThan(nextCheckpointM + 1);
      record('checkpoint', {stationM: nextCheckpointM, progressM: recovery!.campaign.validatedProgressM,
        elapsedS: recovery!.campaign.elapsedS, groundedWheels: Object.values(recovery!.vehicle.wheels).filter(wheel => wheel.grounded).length});
      observedCheckpoints.push(nextCheckpointM);
      nextCheckpointM += CHECKPOINT_INTERVAL_M;
      return true;
    };
    const result = await driveHopeRace(page, route, {targetM, timeoutMs, onSample: async sample => {
      record('drive', sample);
      if (sample.progressM >= nextCheckpointM) await observeCheckpoint();
    }});
    const end = await snapshot(), diag = await diagnostics();
    record('drive-end', {outcome: result.outcome, telemetry: result.last, maxProgressM: result.maxProgressM,
      diag, campaignStatus: end.campaign.status, finishTimeS: end.campaign.finishTimeS, finishRank: end.campaign.finishRank});
    expect(diag.stalls, JSON.stringify(diag.lastStall)).toBe(0);
    expect(diag.errors).toBe(0);
    expect(diag.streamingPilot?.peakInstalledTiles).toBeLessThanOrEqual(2);
    expect(end.campaign.runId).toBe(runId);
    expect(end.campaign.rivals.map(rival => rival.id)).toEqual(rivals);
    expect(end.campaign.rivals.some(rival => rival.history.length > 0 && rival.vehicle.distanceM > 0)).toBe(true);
    expect(end.campaign.stats.retries).toBe(0);
    expect(result.maxProgressM).toBeGreaterThanOrEqual(targetM - .5);
    const crossed = index.tiles.filter(tile => tile.startChainage <= result.last.chainageM);
    expect(diag.streamingPilot?.currentTileId).toBe(crossed.at(-1)?.id);
    expect(crossed.every(tile => requests.has('/' + tile.path))).toBe(true);
    if (end.campaign.validatedProgressM >= nextCheckpointM) await expect.poll(observeCheckpoint).toBe(true);
    expect(observedCheckpoints).toEqual(Array.from({length: Math.floor(targetM / CHECKPOINT_INTERVAL_M)},
      (_, index) => (index + 1) * CHECKPOINT_INTERVAL_M));
    expect(failures).toEqual([]);
    expect([...external]).toEqual([]);
    if (!fullDrive) {
      expect(result.outcome).toBe('target-reached');
      expect(end.campaign.status).toBe('racing');
      return;
    }

    expect(end.campaign.status).toBe('finished');
    expect(end.campaign.finishRank).toBeGreaterThanOrEqual(1);
    expect(end.campaign.finishRank).toBeLessThanOrEqual(16);
    expect(end.campaign.finishTimeS).toBeGreaterThan(0);
    expect(result.last.chainageM).toBeGreaterThanOrEqual(HOPE_SCORING_CHAINAGE_M + 20);
    expect(result.last.chainageM).toBeLessThanOrEqual(HOPE_SCORING_CHAINAGE_M + 72);
    expect(result.last.groundedWheels).toBe(4);
    expect(Math.hypot(end.vehicle.speedMps, end.vehicle.lateralSpeedMps, end.vehicle.verticalSpeedMps ?? 0)).toBeLessThan(.15);
    await expect(page.getByRole('heading', {name: 'Welcome to Hope.'})).toBeVisible();
    await expect.poll(async () => (await saved()).campaign.status).toBe('finished');
    const finish = await saved();
    expect(finish.campaign).toMatchObject({runId, finishTimeS: end.campaign.finishTimeS, finishRank: end.campaign.finishRank});
    expect(finish.recovery?.campaign).toMatchObject({runId, checkpointM: 150_000});
    await page.reload();
    await page.getByRole('button', {name: /Continue journey/}).click();
    await expect(page.getByRole('heading', {name: 'Welcome to Hope.'})).toBeVisible();
    expect((await snapshot()).campaign).toMatchObject({runId, status: 'finished',
      finishTimeS: finish.campaign.finishTimeS, finishRank: finish.campaign.finishRank});
    await page.getByRole('button', {name: 'Restore checkpoint', exact: true}).click();
    await expect.poll(async () => (await diagnostics()).readyToDrive).toBe(true);
    const restored = await snapshot();
    expect(restored.campaign).toMatchObject({runId, status: 'racing', checkpointM: 150_000, nextCheckpointM: 175_000, stats: {retries: 1}});
    const mark = await page.evaluate(() => (performance.getEntriesByName('tcr-restore:before-resume').at(-1) as PerformanceMark | undefined)?.detail as {
      position: {x: number; y: number; z: number}; runId: string; elapsedS: number; clockPaused: boolean;
    } | undefined);
    expect(mark).toMatchObject({runId, elapsedS: finish.recovery!.campaign.elapsedS, clockPaused: true});
    const {x, y, z} = finish.recovery!.vehicle.position;
    const driftM = Math.hypot(mark!.position.x - x, mark!.position.y - y, mark!.position.z - z);
    expect(driftM).toBeLessThan(.02);
    record('finish-recovery', {runId, finishTimeS: finish.campaign.finishTimeS, finishRank: finish.campaign.finishRank,
      recoveryM: restored.campaign.checkpointM, driftM});
  } catch (error) {
    const failureSnapshot = await snapshot().catch(() => null);
    if (failureSnapshot) {
      await info.attach('hope-live-race-failure-save', {body: JSON.stringify(failureSnapshot), contentType: 'application/json'});
    }
    throw error;
  } finally {
    const last = await page.evaluate(() => ({
      diagnostics: window.__tcr?.diagnostics(), telemetry: window.__tcr?.driveTelemetry(),
      pauseText: document.querySelector('[role="dialog"]')?.textContent,
      tiles: performance.getEntriesByType('mark').filter(mark => mark.name.startsWith('tcr-pilot-startup:tile:')).slice(-80)
        .map(({name, startTime}) => ({name, startTime})),
    })).catch(() => null);
    record('final', {last, failures, external: [...external], requests: Object.fromEntries(requests)});
    await info.attach('hope-live-race', {path: evidence, contentType: 'application/x-ndjson'});
  }
});
