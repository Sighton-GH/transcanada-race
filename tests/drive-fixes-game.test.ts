// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { beforeEach, expect, it, vi } from 'vitest';
import { carriagewayLayout } from '../src/world/carriageway';
import { raceFinish } from '../src/race/legs';
import { drive, driver, placeAt, realGame, rendererStub } from './support/real-game';

// Whole drives through the real game class (tests/support/real-game.ts); nothing here is drawn or heard.
const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; setPlaybackHold() {} update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} async dispose() {} } }));
beforeEach(() => {
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
/** `seed`: the drive's own number, which the game otherwise draws at random, so that the same traffic comes every time. */
async function started(store?: any, seed?: number, mode = 'campaign') {
  const made = await realGame(store), { game } = made, drawn = seed === undefined ? null : vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation((into: any) => into.fill(seed));
  game.ui.startOptions(game.vehicle); document.querySelector<HTMLSelectElement>('#start-mode')!.value = mode; await game.action('begin'); drawn?.mockRestore(); if (seed !== undefined) expect(game.campaign.seed).toBe(seed); game.settings.cornerAssist = false;
  return made;
}

it('finishes the race at Banff at a walking pace and at 216 km/h', async () => {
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
}, 240_000);

it('keeps race progress through a bend on the shoulder, and continues a save it cannot place from its checkpoint', async () => {
  const { game, store, toasts } = await started();
  await placeAt(game, 172_600, { speed: 22 });
  const at = driver(game, 22, m => m > 172_700 && m < 172_800 ? game.route.sample(m).width / 2 + 1 : 1.8);
  await drive(game, 120 * 16);
  expect(at.at).toBeGreaterThan(172_900); expect(Math.abs(at.at - game.campaign.progressM)).toBeLessThan(1);
  // A save from before the fix: its progress stood still while the car drove on.
  game.checkpoint = game.snapshot(); game.pause(); await game.action('save'); expect(toasts.at(-1)).toBe('Drive saved to this browser.');
  const saved = structuredClone(game.saved); saved.campaign.progressM = saved.campaign.validatedProgressM -= 120; await store.save(saved);
  await game.dispose();
  const again = await realGame(store); await again.game.action('continue');
  expect(again.errors).toEqual([]); expect(again.game.mode).toBe('driving');
  expect(Math.abs(again.game.campaign.progressM - at.at)).toBeLessThan(5);
  await again.game.dispose();
}, 240_000);

it('has road under the car for a whole replay, and gives the drive its own road back', async () => {
  const { game } = await started(undefined, 6);
  await placeAt(game, 60_000, { speed: 50, rivalGapM: 9000 });
  // At twice the traffic's speed it moves over for slower cars or brakes, as a driver does: a crash is not what this looks at.
  // It keeps to lanes that go on ahead.
  let lane = 1.8, at = lane; driver(game, 55, m => {
    const free = (x: number) => game.physicalAgents.obstacles.every((o: any) => o.id === 'player' || o.direction < 0 || Math.abs(o.laneOffsetM - x) > 2.6 || o.progressM < m - 12 || o.progressM > m + 170), lanes = carriagewayLayout(Math.min(...[0, 100, 200, 300].map(d => game.route.sample(m + d).width))).laneCentresM;
    if (!free(lane) || !lanes.some(x => Math.abs(x - lane) < .8)) lane = [...lanes].sort((a, b) => Math.abs(a - lane) - Math.abs(b - lane)).find(free) ?? lane;
    return at += Math.max(-.025, Math.min(.025, lane - at));
  }, undefined, true);
  await drive(game, 120 * 75); const live = game.campaign.progressM; expect(game.mode).toBe('driving'); game.pause();
  const has = (m: number) => game.streamingPilot.diagnostics(m).ids.includes(game.streamingPilot.tileIdAt(m));
  await game.action('replay'); const frames = game.replay.frames; expect(frames[0].progressM).toBeLessThan(live - 3500);
  for (let i = 0; i < frames.length; i += 10) {
    game.replayTime = frames[i].timeS; game.renderReplay(1); await game.replayRoad?.promise;
    expect(has(frames[i].progressM), `road at ${frames[i].progressM}`).toBe(true);
  }
  game.replayTime = frames[0].timeS; game.renderReplay(0); await game.replayRoad?.promise;
  await game.action('replay-exit'); expect(game.mode).toBe('paused'); expect(has(live)).toBe(true);
  await game.action('resume'); expect(game.mode, game.pauseReason).toBe('driving');
  // Eight seconds: behind slower cars it covers 95 to 200 m in four.
  await drive(game, 960);
  expect(game.campaign.progressM).toBeGreaterThan(live + 100); expect(Object.values(game.vehicle.wheels).every((w: any) => w.grounded)).toBe(true);
  await game.dispose();
}, 240_000);

it('lets the player stop a repair that the autopilot has ordered', async () => {
  // Keep traffic repeatable while checking the bill. Driving earns credits even with repairs stopped.
  const { game, toasts } = await started(undefined, 6, 'free-drive');
  await placeAt(game, 30_000, { speed: 20, rivalGapM: 9000 }); game.campaign.wallet.credits = 90_000; game.vehicle.damage.loss = game.vehicle.damage.structure = game.vehicle.damage.body = .3;
  await game.setAutopilot(true); await drive(game, 60, () => !!game.repairing); expect(game.repairing).toBe(game.vehicle);
  await game.action('repair'); const paid = game.campaign.wallet.credits, spent = game.campaign.wallet.spent; await drive(game, 240);
  expect(game.campaign.wallet.spent).toBe(spent);
  expect(game.repairing).toBeNull(); expect(game.campaign.wallet.credits).toBeGreaterThanOrEqual(paid); expect(toasts.filter((text: string) => text.startsWith('Autopilot: Repairing')).length).toBe(1);
  // The Repair key starts it again.
  await game.action('repair'); await drive(game, 60); expect(game.repairing).toBe(game.vehicle); expect(game.campaign.wallet.credits).toBeLessThan(paid);
  expect(game.campaign.wallet.spent).toBeGreaterThan(spent);
  await game.dispose();
}, 120_000);

it('opens a drive that stopped in the Cassiar Tunnel inside it, and puts a car back on the road there, not on the land over its roof', async () => {
  const { game } = await started(), over = () => game.vehicle.position.y - game.route.sample(game.campaign.progressM).y;
  for (const lane of [1.8, -18]) {
    await placeAt(game, 25_300, { lane, rivalGapM: 9000 });
    // The wheels hang free for a moment, as they do when a car is set down.
    const saved = game.snapshot(); saved.vehicle.position.y += .4; saved.globalPosition = game.route.frame.toGlobal(saved.vehicle.position);
    await game.restore(saved); await drive(game, 60); expect(over(), `${lane}`).toBeLessThan(2);
  }
  // From the grass over the tunnel, too.
  const up = game.snapshot(); up.vehicle.position.y += 8; up.globalPosition = game.route.frame.toGlobal(up.vehicle.position); await game.restore(up); await drive(game, 30); expect(over()).toBeGreaterThan(6);
  game.resetRequested = true; await drive(game, 60); expect(over()).toBeLessThan(2);
  await game.dispose();
}, 240_000);
