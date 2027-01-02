// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { beforeEach, expect, it, vi } from 'vitest';
import { SaveError } from '../src/storage';
import type { ReplayData } from '../src/race/replay';
import { drive, driver, placeAt, realGame, rendererStub } from './support/real-game';

// G07/G11/G16: how a drive goes wrong and what the player gets back, through the real game (tests/support/real-game.ts):
// a wrecked car, a stop by the police, and a browser that cannot save.
const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; setPlaybackHold() {} update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} async dispose() {} } }));
let made: Awaited<ReturnType<typeof realGame>>, game: any;
beforeEach(async () => {
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route));
  // The drive's own number, which the game draws at random: the same traffic and weather every time.
  vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation((into: any) => into.fill(20261226));
  if (!game) { localStorage.clear(); made = await realGame(); game = made.game; await begin(); }
}, 60_000);
async function begin(mode = 'campaign') { game.ui.startOptions(game.vehicle); document.querySelector<HTMLSelectElement>('#start-mode')!.value = mode; await game.action('begin'); game.settings.cornerAssist = false; }
/** On the road at `at`, with a checkpoint taken there that holds this money. */
async function withCheckpoint(at: number, credits: number, speed = 25) {
  await placeAt(game, at, { speed, rivalGapM: 9000, lane: 5.4 }); game.campaign.wallet.credits = credits; game.checkpoint = game.snapshot(); await game.persist(game.checkpoint);
}
/** A block of concrete across the road, `aheadM` in front of the car. */
function wall(aheadM: number) { const s = game.route.sample(game.campaign.progressM + aheadM); return game.physics.addFixture({ x: s.x, y: s.y + 1, z: s.z }, { x: 20, y: 3, z: 1 }, s.heading); }

it('wrecks the car in a crash, plays it out, and puts the player back at the last checkpoint with car and money as they were', async () => {
  await withCheckpoint(100_000, 1234); const runId = game.campaign.runId, retries = game.campaign.stats.retries;
  const v = game.vehicle; v.speedMps = 95; game.physics.setVehicle(v); wall(260); driver(game, 95, () => 5.4);
  await drive(game, 1200, () => game.crash.totalledActive);
  expect(game.crash.totalledActive, `at ${game.campaign.progressM} m, ${v.speedMps} m/s`).toBe(true); expect(game.vehicle.destroyed).toBe(true); expect(game.crash.view(1 / 60).message).toMatch(/^TOTALLED\./);
  const crashReplay=game.recorder.snapshot() as ReplayData;
  expect(crashReplay.frames.at(-1)!.timeS).toBe(game.campaign.elapsedS);
  expect(crashReplay.frames.at(-1)!.vehicles.find(v=>v.id==='player')?.destroyed).toBe(true);
  expect(crashReplay.frames.at(-1)!.impacts?.some(hit=>hit.timeS===game.campaign.elapsedS&&hit.deltaVMps>=1.5)).toBe(true);
  expect(game.canSave()).toBe(false);
  // The wreck moves in slow motion and then stands still; the race clock does not run. The road at the checkpoint is laid
  // while the wreck plays, so the car can be back before the 1,200 steps are over: look at the clock then.
  const clock = game.campaign.elapsedS; await drive(game, 1200, () => !game.vehicle.destroyed); await vi.waitFor(() => expect(game.vehicle.destroyed).toBe(false)); await vi.waitFor(() => expect(game.mode).toBe('driving'), { timeout: 15_000 });
  expect(clock).toBeGreaterThan(game.campaign.elapsedS);
  expect(game.campaign.runId).toBe(runId); expect(game.campaign.stats.retries).toBe(retries + 1); expect(Math.abs(game.campaign.progressM - 100_000)).toBeLessThan(2);
  expect(game.campaign.wallet.credits).toBeCloseTo(1234, 0); expect(Math.max(...Object.values(game.vehicle.damage).filter((x): x is number => typeof x === 'number'))).toBe(0);
  await vi.waitFor(() => expect(made.toasts.at(-1)).toMatch(/Totalled\. You are back/), { timeout: 15_000 });
  // It stands there until the player drives off. And the drive goes on, saved.
  expect(Math.abs(game.vehicle.speedMps)).toBeLessThan(.5);
  driver(game, 20, () => 5.4); await drive(game, 480); expect(game.campaign.progressM).toBeGreaterThan(100_040); expect((await made.store.load())!.snapshot.vehicle.destroyed).toBe(false);
  expect(made.errors).toEqual([]);
}, 120_000);

it('offers the checkpoint when the game is paused in the middle of a crash, and none when the drive has none', async () => {
  await withCheckpoint(120_000, 50); game.vehicle.speedMps = 95; game.physics.setVehicle(game.vehicle); wall(260); driver(game, 95, () => 5.4);
  await drive(game, 1200, () => game.crash.totalledActive); expect(game.crash.totalledActive).toBe(true);
  await game.action('pause'); expect(game.mode).toBe('paused'); expect(game.pauseReason).toMatch(/totalled/i);
  await game.action('resume'); expect(game.mode).toBe('paused');
  const button = document.querySelector<HTMLButtonElement>('.dialog [data-action="restart"]')!; expect(button.disabled).toBe(false); await game.action('restart'); expect(game.mode).toBe('driving'); expect(game.vehicle.destroyed).toBe(false);
  game.checkpoint = null; game.vehicle.destroyed = true; game.crash.startTotalled('violent-crash'); game.campaign.status = 'restart-required'; await drive(game, 1200);
  expect(game.mode).toBe('paused'); expect(game.pauseReason).toMatch(/no recovery checkpoint/); expect(document.querySelector<HTMLButtonElement>('.dialog [data-action="home"]')!.disabled).toBe(false);
  await game.action('home'); expect(game.mode).toBe('menu'); expect(made.errors).toEqual([]);
}, 120_000);

it('is stopped by real police cars, says so, and goes on from the checkpoint without the record', async () => {
  await begin(); await withCheckpoint(100_000, 700, 0); const police = game.campaign.pursuit;
  // Enough on record for a chase, and the driver pulls over.
  police.wanted.offences = police.wanted.total = 12; game.input.sample = () => ({ throttle: 0, brake: 1, steer: 0, nitro: false, brakeOnly: true });
  const units = () => [...game.worldActors.scene.ground.values()].filter((actor: any) => actor.kind === 'police').length; let most = 0;
  await drive(game, 120 * 240, i => { if (i % 120 === 0) most = Math.max(most, units()); });
  expect(most).toBeGreaterThan(0); expect(game.campaign.pursuit.stage, `${most} units, ${game.campaign.elapsedS} s`).toBe('caught'); expect(game.mode).toBe('paused'); expect(game.pauseReason).toMatch(/stopped your run/);
  await game.action('resume'); expect(game.mode).toBe('paused');
  await game.action('restart'); expect(game.mode).toBe('driving'); expect(game.campaign.pursuit.stage).toBe('calm'); expect(game.campaign.pursuit.wanted.offences).toBe(0); expect(game.campaign.wallet.credits).toBeCloseTo(700, 0);
  driver(game, 20, () => 5.4); await drive(game, 600); expect(game.mode).toBe('driving'); expect(game.campaign.pursuit.stage).toBe('calm'); expect(made.errors).toEqual([]);
}, 120_000);

it('drives on and says so when the browser cannot save, at a checkpoint and by hand, and still offers the checkpoint', async () => {
  if (game.mode === 'driving') await game.action('pause'); if (game.mode !== 'menu') await game.action('home'); await begin(); await withCheckpoint(139_950, 10, 30); driver(game, 30, () => 5.4); const store = made.store as any, before = store.current;
  const save = vi.spyOn(store, 'save').mockRejectedValue(new SaveError('quota', 'Browser storage is full. Export your save before clearing other data.'));
  await drive(game, 600, () => game.campaign.checkpointM === 140_000 && !game.checkpointDue); await vi.waitFor(() => expect(made.toasts.at(-1)).toMatch(/Not saved\. Browser storage is full/));
  expect(game.mode).toBe('driving'); expect(game.checkpoint.campaign.checkpointM).toBe(140_000); await drive(game, 60); await game.action('pause');
  await game.action('save'); expect(made.toasts.at(-1)).toMatch(/not written.*previous save is preserved/i); expect(store.current).toBe(before);
  await game.action('restart'); expect(game.mode).toBe('driving'); expect(game.campaign.checkpointM).toBe(140_000); expect(made.toasts.some(line => /in memory/.test(line))).toBe(true);
  save.mockRestore(); await game.action('pause'); await game.action('save'); expect(made.toasts.at(-1)).toMatch(/Drive saved/); expect(store.current).not.toBe(before); expect(made.errors).toEqual([]);
  await game.dispose();
}, 60_000);
