// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { beforeEach, expect, it, vi } from 'vitest';
import { raceFinish } from '../src/race/legs';
import { drive, driver, placeAt, realGame, rendererStub } from './support/real-game';

// Whole drives through the real game class (tests/support/real-game.ts); nothing here is drawn or heard.
const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} async dispose() {} } }));
beforeEach(() => {
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
async function started(store?: any) {
  const made = await realGame(store), { game } = made;
  game.ui.startOptions(game.vehicle); await game.action('begin'); game.settings.cornerAssist = false;
  return made;
}

it('finishes the race at its line at a walking pace and at 216 km/h', async () => {
  const { game } = await started(), line = raceFinish().chainageM;
  for (const [speed, from] of [[18, 120], [60, 700]] as const) {
    await placeAt(game, line - from, { speed, rivalGapM: 9000 }); driver(game, speed, () => 1.8);
    await drive(game, 120 * 50);
    expect(game.campaign.status, `${speed * 3.6} km/h: ${game.pauseReason}`).toBe('finished');
    expect(game.campaign.finishRank).toBe(1);
    // At rest beside the origin nothing is left of the false fall that kept the car from ever settling.
    expect(Math.abs(game.vehicle.verticalSpeedMps)).toBeLessThan(.05);
  }
  await game.dispose();
}, 90_000);

it('comes through the finish in watch mode at racing speed', async () => {
  const { game } = await started(), line = raceFinish().chainageM; let atLineKmh = 0, offM = -Infinity;
  await placeAt(game, line - 3000, { speed: 50, rivalGapM: 9000 }); await game.action('autopilot');
  await drive(game, 120 * 80, () => {
    const v = game.vehicle, m = game.campaign.progressM; if (m >= line && !atLineKmh) atLineKmh = v.speedMps * 3.6;
    if (m > line - 50) { const p = game.route.project(v.position.x, v.position.z, m, 100); offM = Math.max(offM, p.distance - p.sample.width / 2); }
  });
  expect(game.campaign.status, game.pauseReason).toBe('finished');
  expect(atLineKmh).toBeGreaterThan(300); expect(offM).toBeLessThan(0);
  await game.dispose();
}, 120_000);

it('keeps race progress through a bend on the shoulder, and continues a save it cannot place from its checkpoint', async () => {
  const { game, store } = await started();
  await placeAt(game, 172_600, { speed: 22 });
  const at = driver(game, 22, m => m > 172_700 && m < 172_800 ? game.route.sample(m).width / 2 + 1 : 1.8);
  await drive(game, 120 * 16);
  expect(at.at).toBeGreaterThan(172_900); expect(Math.abs(at.at - game.campaign.progressM)).toBeLessThan(1);
  // A save from before the fix: its progress stood still while the car drove on.
  game.checkpoint = game.snapshot(); game.pause(); await game.action('save');
  const saved = structuredClone(game.saved); saved.campaign.progressM = saved.campaign.validatedProgressM -= 120; await store.save(saved);
  await game.dispose();
  const again = await realGame(store); await again.game.action('continue');
  expect(again.errors).toEqual([]); expect(again.game.mode).toBe('driving');
  expect(Math.abs(again.game.campaign.progressM - at.at)).toBeLessThan(5);
  await again.game.dispose();
}, 90_000);

it('has road under the car for a whole replay, and gives the drive its own road back', async () => {
  const { game } = await started();
  // No traffic: a slow car ahead, wherever chance puts one, would hold this drive up.
  await placeAt(game, 60_000, { speed: 50, rivalGapM: 9000 }); game.campaign.traffic.density = 0; driver(game, 55, () => 1.8);
  await drive(game, 120 * 75); const live = game.campaign.progressM; expect(game.mode).toBe('driving'); game.pause();
  const has = (m: number) => game.streamingPilot.diagnostics(m).ids.includes(game.streamingPilot.tileIdAt(m));
  await game.action('replay'); const frames = game.replay.frames; expect(frames[0].progressM).toBeLessThan(live - 3500);
  for (let i = 0; i < frames.length; i += 10) {
    game.replayTime = frames[i].timeS; game.renderReplay(1); await game.replayRoad?.promise;
    expect(has(frames[i].progressM), `road at ${frames[i].progressM}`).toBe(true);
  }
  game.replayTime = frames[0].timeS; game.renderReplay(0); await game.replayRoad?.promise;
  await game.action('replay-exit'); expect(game.mode).toBe('paused'); expect(has(live)).toBe(true);
  await game.action('resume'); expect(game.mode, game.pauseReason).toBe('driving'); await drive(game, 480);
  expect(game.campaign.progressM).toBeGreaterThan(live + 100); expect(Object.values(game.vehicle.wheels).every((w: any) => w.grounded)).toBe(true);
  await game.dispose();
}, 90_000);

it('waits for a new drive whose road cannot be downloaded, and starts it once the connection is back', async () => {
  // Km 12: the section is still in memory, the tiles at the start line are not.
  const { game, errors, toasts } = await started();
  await placeAt(game, 12_000, { speed: 0, rivalGapM: 9000 }); await drive(game, 60); await game.action('home');
  const online = globalThis.fetch; vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch'); });
  game.ui.startOptions(game.vehicle); toasts.length = 0;
  let done = false; const begin = game.action('begin').then(() => { done = true; });
  await vi.waitFor(() => { expect(toasts.join(' ')).toContain('could not be downloaded'); }, { timeout: 20_000, interval: 100 });
  expect(done).toBe(false); expect(game.fatal).toBe(false);
  vi.stubGlobal('fetch', online); await begin;
  expect(errors).toEqual([]); expect(game.mode).toBe('driving'); expect(game.campaign.progressM).toBeLessThan(500);
  await game.dispose();
}, 90_000);
