import { expect, test } from '@playwright/test';
import type { TransCanadaGame } from '../../src/app/game';
import { attachStartupOnFailure, driveAlongProductionRoad, ready } from './drive-fixture';

test.afterEach(async ({page}, info) => {
  await attachStartupOnFailure(page, info);
  if (info.status === info.expectedStatus || page.isClosed()) return;
  const last = await page.evaluate(() => ({
    marks: performance.getEntriesByType('mark').filter(mark => mark.name.startsWith('tcr-pilot-startup:'))
      .map(({name, startTime}) => ({name, startTime})),
    diagnostics: window.__tcr?.diagnostics(), telemetry: window.__tcr?.driveTelemetry(),
  })).catch(() => null);
  if (last) await info.attach('continuous-opening-last-state', {body: JSON.stringify(last), contentType: 'application/json'});
  const snapshot = await page.evaluate(() => window.__tcr?.snapshot()).catch(() => null);
  if (snapshot) await info.attach('continuous-opening-last-snapshot', {body: JSON.stringify(snapshot), contentType: 'application/json'});
});

test('G01/G03/G12/G16/G22 drives the Horseshoe Bay opening without seeding or reloading on the way', async ({page, browser, browserName, baseURL}, info) => {
  test.skip(browserName !== 'chromium' || process.env.TCR_CYPRESS_FIXTURE !== 'opening'
    || process.env.TCR_CYPRESS_CONTINUOUS !== '1', 'Opt-in long drive on the full opening package.');
  const maxDriveMs = 25 * 60_000;
  test.setTimeout(maxDriveMs + 3 * 60_000);
  const errors: string[] = [], external: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    const url = new URL(request.url());
    if (['http:', 'https:'].includes(url.protocol) && url.origin !== new URL(baseURL!).origin) external.push(request.url());
  });
  const cdp = await browser.newBrowserCDPSession();
  try {
    const {gpu} = await cdp.send('SystemInfo.getInfo');
    const renderer = String(gpu.auxAttributes?.glRenderer ?? '');
    await info.attach('continuous-opening-environment', {body: JSON.stringify({chromium: browser.version(), renderer}), contentType: 'application/json'});
    if (process.env.TCR_CHROMIUM_GPU === '1') {
      expect(renderer).not.toBe('');
      expect(renderer).not.toMatch(/swiftshader|llvmpipe|softpipe|software/i);
    } else expect(renderer).toMatch(/swiftshader/i);
  } finally { await cdp.detach(); }

  const diagnostics = () => page.evaluate(() => window.__tcr.diagnostics() as ReturnType<TransCanadaGame['diagnostics']>);
  const snapshot = () => page.evaluate(() => window.__tcr.snapshot());
  const telemetry = () => page.evaluate(() => window.__tcr.driveTelemetry());
  const seedText = process.env.TCR_CYPRESS_CONTINUOUS_SEED;
  const seed = seedText === undefined ? undefined : Number(seedText);
  if (seed !== undefined) {
    expect(seedText).toMatch(/^\d+$/);
    expect(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff).toBe(true);
    // Repeat a traffic seed without injecting a save or changing the start position.
    await page.addInitScript(value => {
      const original = crypto.getRandomValues.bind(crypto);
      crypto.getRandomValues = array => {
        if (array instanceof Uint32Array && array.length === 1) {
          array[0] = value;
          return array;
        }
        return original(array);
      };
    }, seed);
  }
  await ready(page, 'Minimum', '/?diagnostics&stream-pilot');
  const initial = await diagnostics();
  expect(initial.routeMetres).toBe(10960);
  expect(initial.fullRoute).toBe(false);
  expect(initial.streamingPilot?.seamM).toBe(10240);
  expect(initial.streamingPilot?.ids).toHaveLength(2);
  expect(await page.evaluate(() => performance.getEntriesByName('tcr-pilot-startup:warmup:fence-ready').length)).toBe(1);
  await page.getByRole('button', {name: /Start driving/}).click();
  await page.locator('#start-mode').selectOption('free-drive');
  await page.getByRole('button', {name: /Begin the drive/}).click();
  await expect.poll(async () => (await diagnostics()).readyToDrive).toBe(true);
  const departure = await snapshot();
  expect(departure.datasetId).toBe('horseshoe-cypress-native-opening-v1');
  if (seed !== undefined) expect(departure.campaign.seed).toBe(seed);
  expect(departure.campaign.validatedProgressM).toBeLessThan(5);

  const trace: Awaited<ReturnType<typeof driveAlongProductionRoad>> = [];
  try {
    await driveAlongProductionRoad(page, {brakeAfterM: 10935, driveTimeoutMs: maxDriveMs, limiterKph: 40, followRightLane: true, trace});
  } finally {
    await info.attach('continuous-opening-keyboard-trace', {body: JSON.stringify(trace), contentType: 'application/json'});
  }
  const driven = await snapshot(), after = await diagnostics(), wheels = await telemetry();
  await info.attach('continuous-opening-stop', {body: JSON.stringify({after, wheels}), contentType: 'application/json'});
  expect(driven.campaign.runId).toBe(departure.campaign.runId);
  expect(driven.campaign.validatedProgressM).toBeGreaterThanOrEqual(10933);
  expect(driven.vehicle.distanceM).toBeGreaterThan(10900);
  expect(after.streamingPilot?.currentTileId).toBe(initial.streamingPilot!.ids[1]);
  expect(after.streamingPilot?.originShifts).toBe(1);
  expect(after.stalls).toBe(0);
  expect(wheels.groundedWheels).toBeGreaterThanOrEqual(3);
  expect(Math.abs(wheels.speedMps)).toBeLessThan(.5);
  for (const [lo, hi] of [[7912, 7916], [8264, 8272], [10238, 10242], [10302, 10339]] as const) {
    const crossing = trace.filter(p => lo <= p.chainageM && p.chainageM <= hi);
    expect(crossing.length, `No wheel measurements at ${lo}-${hi} m`).toBeGreaterThan(0);
    expect(Math.min(...crossing.map(p => p.groundedWheels)), `Lost wheel contact at ${lo}-${hi} m`).toBeGreaterThanOrEqual(3);
  }
  await page.screenshot({path: info.outputPath('continuous-opening-stop.jpg'), type: 'jpeg', quality: 85});

  await page.getByRole('button', {name: /Pause/}).click();
  await page.getByRole('button', {name: 'Save drive', exact: true}).click();
  await expect(page.getByRole('status')).toContainText(/saved/i);
  const saved = await snapshot();
  await page.reload();
  await page.getByRole('button', {name: /Continue journey/}).click();
  await expect.poll(async () => (await diagnostics()).readyToDrive).toBe(true);
  const restore = await page.evaluate(() => (performance.getEntriesByName('tcr-restore:before-resume').at(-1) as PerformanceMark | undefined)?.detail as {
    position: {x: number; y: number; z: number}; runId: string; elapsedS: number; distanceM: number; clockPaused: boolean;
  } | undefined);
  const p = saved.vehicle.position;
  expect(restore).toMatchObject({runId: saved.campaign.runId, elapsedS: saved.campaign.elapsedS, distanceM: saved.vehicle.distanceM, clockPaused: true});
  expect(Math.hypot(restore!.position.x - p.x, restore!.position.y - p.y, restore!.position.z - p.z)).toBeLessThan(.02);
  expect((await snapshot()).routeHash).toBe(initial.worldHash);
  expect((await diagnostics()).streamingPilot?.currentTileId).toBe(initial.streamingPilot!.ids[1]);
  await expect.poll(async () => (await telemetry()).elapsedS).toBeGreaterThan(saved.campaign.elapsedS + .5);
  expect((await diagnostics()).stalls).toBe(0);
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});
