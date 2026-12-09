import { expect, test } from '@playwright/test';
import { attachStartupOnFailure, driveAlongProductionRoad, ready } from './drive-fixture';
import type { TransCanadaGame } from '../../src/app/game';

test.afterEach(async ({page}, info) => {
  await attachStartupOnFailure(page, info);
  if (info.status === info.expectedStatus || page.isClosed()) return;
  const last = await page.evaluate(() => ({
    marks: performance.getEntriesByType('mark').filter(mark => mark.name.startsWith('tcr-pilot-startup:'))
      .map(({name, startTime}) => ({name, startTime})),
    diagnostics: window.__tcr?.diagnostics(), telemetry: window.__tcr?.driveTelemetry(),
  })).catch(() => null);
  if (last) await info.attach('cypress-failure', {body: JSON.stringify(last), contentType: 'application/json'});
});

const fixture = process.env.TCR_CYPRESS_FIXTURE;
const opening = fixture === 'opening';
const secondEast = fixture === 'second-bridge-east-cap';
const second = fixture === 'second-bridge' || secondEast;

test(opening ? 'G03/G12/G22 departs and reloads in the Horseshoe Bay opening' : 'G03/G12/G22 drives and reloads across the reconstructed Cypress seam', async ({page, browserName, baseURL}, info) => {
  test.skip(browserName !== 'chromium' || (fixture !== '1' && fixture !== 'east' && fixture !== 'bridge' && fixture !== 'approach' && fixture !== 'join' && fixture !== 'opening' && !second), 'Isolated Cypress preview build.');
  const scenario = opening
    ? {length: 10960, seam: 10240, offset: 0, dataset: 'horseshoe-cypress-native-opening-v1', brakeAfterM: 56, minimumProgressM: 48}
    : secondEast
    ? {length: 11375.146027063533 - 10924, seam: 36, offset: 10924, dataset: 'cypress-second-bridge-10924-east-cap-fixture-v1', brakeAfterM: 405, minimumProgressM: 392}
    : second
    ? {length: 376, seam: 36, offset: 10924, dataset: 'cypress-second-bridge-10924-fixture-v1', brakeAfterM: 324, minimumProgressM: 318}
    : fixture === 'join'
    ? {length: 832, seam: 112, offset: 10128, dataset: 'cypress-terrain-join-10128-fixture-v1', brakeAfterM: 224, minimumProgressM: 216}
    : fixture === 'approach'
    ? {length: 760, seam: 120, offset: 10200, dataset: 'cypress-lidar-bridge-approach-10200-fixture-v1', brakeAfterM: 152, minimumProgressM: 144}
    : fixture === 'bridge'
      ? {length: 168, seam: 72, offset: 10248, dataset: 'cypress-lidar-bridge-fixture-v1', brakeAfterM: 104, minimumProgressM: 96}
      : {length: 160, seam: 48, offset: fixture === 'east' ? 8336 : 8224,
        dataset: fixture === 'east' ? 'cypress-east-join-fixture-v1' : 'cypress-reconstruction-fixture-v1',
        brakeAfterM: 68, minimumProgressM: 60};
  const errors: string[] = [], external: string[] = [];
  const origin = new URL(baseURL!).origin;
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    const url = new URL(request.url());
    if (['http:', 'https:'].includes(url.protocol) && url.origin !== origin) external.push(request.url());
  });
  const diagnostics = () => page.evaluate(() => window.__tcr.diagnostics() as ReturnType<TransCanadaGame['diagnostics']>);
  const telemetry = () => page.evaluate(() => window.__tcr.driveTelemetry());
  const snapshot = () => page.evaluate(() => window.__tcr.snapshot());
  await ready(page, 'Minimum', process.env.VITE_TCR_ENABLE_WORLD_PILOT === 'opening' ? '/?diagnostics' : '/?diagnostics&stream-pilot');
  const pre = await diagnostics();
  const seam = pre.streamingPilot!.seamM;
  expect(pre.routeMetres).toBe(scenario.length);
  expect(seam).toBe(scenario.seam);
  expect(pre.streamingPilot!.meshOrigins).toHaveLength(2);
  expect(pre.fullRoute).toBe(false);
  expect(pre.streamingPilot!.originShifts).toBe(0);
  expect(await page.evaluate(() => performance.getEntriesByName('tcr-pilot-startup:warmup:fence-ready').length)).toBe(1);
  const expectedTile = pre.streamingPilot!.ids[opening ? 0 : 1];
  await page.getByRole('button', { name: /Start driving/ }).click();
  await page.locator('#start-mode').selectOption('campaign');
  await page.getByRole('button', { name: /Begin the drive/ }).click();
  await expect.poll(async () => (await diagnostics()).readyToDrive).toBe(true);
  const initial = await snapshot();
  expect(initial.datasetId).toBe(scenario.dataset);
  expect(initial.campaign.rivals).toHaveLength(15);
  const trace = await driveAlongProductionRoad(page, {
    brakeAfterM: scenario.brakeAfterM, ...(opening ? {driveTimeoutMs: 20_000} : secondEast ? {driveTimeoutMs: 75_000} : second ? {driveTimeoutMs: 62_000} : fixture === 'join' ? {driveTimeoutMs: 42_000} : fixture === 'approach' ? {driveTimeoutMs: 30_000} : {}),
  });
  const driven = await snapshot(), after = await diagnostics(), wheels = await telemetry();
  if (opening) expect(after.streamingPilot!.collisionOrigin).toEqual(pre.streamingPilot!.collisionOrigin); else expect(after.streamingPilot!.collisionOrigin).not.toEqual(pre.streamingPilot!.collisionOrigin);
  expect(driven.campaign.runId).toBe(initial.campaign.runId);
  expect(driven.campaign.elapsedS).toBeGreaterThan(initial.campaign.elapsedS + 3);
  expect(driven.campaign.rivals.map(rival => rival.id)).toEqual(initial.campaign.rivals.map(rival => rival.id));
  await info.attach('cypress-crossing', {
    body: JSON.stringify({canonicalOffsetM: scenario.offset, trace, after, wheels}),
    contentType: 'application/json',
  });
  expect(after.streamingPilot!.currentTileId).toBe(expectedTile);
  expect(after.streamingPilot!.originShifts).toBe(opening ? 0 : 1);
  expect(after.stalls).toBe(0);
  if (!opening) {
    expect(driven.campaign.validatedProgressM).toBeGreaterThan(seam + 12);
    expect(driven.vehicle.distanceM).toBeGreaterThan(seam + 12);
  } else expect(driven.vehicle.distanceM).toBeGreaterThan(scenario.minimumProgressM);
  expect(driven.campaign.validatedProgressM).toBeGreaterThan(scenario.minimumProgressM);
  expect(wheels.groundedWheels).toBeGreaterThanOrEqual(3);
  expect(Math.abs(wheels.speedMps)).toBeLessThan(.5);
  expect(wheels.paused).toBe(false);
  await page.screenshot({path: info.outputPath(opening ? 'opening-after-drive.jpg' : 'cypress-after-seam.jpg'), type: 'jpeg', quality: 85});
  await page.getByRole('button', { name: /Pause/ }).click();
  await page.getByRole('button', { name: 'Save drive', exact: true }).click();
  await expect(page.getByRole('status')).toContainText(/saved/i);
  const saved = await snapshot();
  await page.reload();
  await page.getByRole('button', { name: /Continue journey/ }).click();
  await expect.poll(async () => (await diagnostics()).readyToDrive).toBe(true);
  const {loaded, restored, impactCount, lastImpact} = await page.evaluate(() => {
    const mark = performance.getEntriesByName('tcr-restore:before-resume', 'mark').at(-1) as PerformanceMark | undefined;
    const restored = mark?.detail as {
      position: {x: number; y: number; z: number}; runId: string; elapsedS: number; distanceM: number; clockPaused: boolean;
    } | undefined;
    const {impactCount, lastImpact} = window.__tcr.diagnostics() as ReturnType<TransCanadaGame['diagnostics']>;
    return {loaded: window.__tcr.snapshot(), restored, impactCount, lastImpact};
  });
  const a = saved.vehicle.position, b = loaded.vehicle.position;
  const liveDriftM = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const resumedDistanceM = loaded.vehicle.distanceM - saved.vehicle.distanceM;
  const restoreDriftM = restored ? Math.hypot(a.x - restored.position.x, a.y - restored.position.y, a.z - restored.position.z) : null;
  await info.attach('cypress-restore-boundary', {body: JSON.stringify({
    restored, restoreDriftM, liveDriftM, resumedDistanceM,
    resumedElapsedS: loaded.campaign.elapsedS - saved.campaign.elapsedS,
    beforeDamage: saved.vehicle.damage.structure, afterDamage: loaded.vehicle.damage.structure,
    impactCount, lastImpact,
  }), contentType: 'application/json'});
  expect(restored).toBeDefined();
  expect(restored!.clockPaused).toBe(true);
  expect(restored!.runId).toBe(saved.campaign.runId);
  expect(restored!.elapsedS).toBe(saved.campaign.elapsedS);
  expect(restored!.distanceM).toBe(saved.vehicle.distanceM);
  expect(restoreDriftM).toBeLessThan(2);
  expect(resumedDistanceM).toBeGreaterThanOrEqual(0);
  expect(liveDriftM).toBeLessThan(resumedDistanceM + 2);
  expect(loaded.datasetId).toBe(saved.datasetId);
  expect(loaded.routeHash).toBe(saved.routeHash);
  expect(loaded.campaign.checkpointM).toBe(saved.campaign.checkpointM);
  expect(loaded.campaign.nextCheckpointM).toBe(saved.campaign.nextCheckpointM);
  expect(loaded.campaign.rivals.map(rival => rival.id)).toEqual(saved.campaign.rivals.map(rival => rival.id));
  for (const [i, rival] of loaded.campaign.rivals.entries()) {
    const previous = saved.campaign.rivals[i]!;
    expect(rival.history.slice(0, previous.history.length)).toEqual(previous.history);
    expect(rival.vehicle.distanceM).toBeGreaterThanOrEqual(previous.vehicle.distanceM);
  }
  expect(loaded.campaign.runId).toBe(saved.campaign.runId);
  expect(loaded.campaign.validatedProgressM).toBeGreaterThanOrEqual(saved.campaign.validatedProgressM);
  expect((await diagnostics()).streamingPilot!.currentTileId).toBe(expectedTile);
  await expect.poll(async () => (await telemetry()).elapsedS).toBeGreaterThan(saved.campaign.elapsedS + .5);
  expect((await telemetry()).groundedWheels).toBeGreaterThanOrEqual(3);
  expect((await diagnostics()).stalls).toBe(0);
  await info.attach('cypress-reloaded', {body: JSON.stringify({diagnostics: await diagnostics(), telemetry: await telemetry()}), contentType: 'application/json'});
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});
