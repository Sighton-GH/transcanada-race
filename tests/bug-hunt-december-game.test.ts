// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { raceFinish, RACE_SECTIONS } from '../src/race/legs';
import { drive, driver, MemoryStore, placeAt, realGame, rendererStub } from './support/real-game';

// Regressions found by the bug hunt of 25 December 2026, through the real game class (tests/support/real-game.ts).
const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} dispose = async () => undefined; } }));
let made: Awaited<ReturnType<typeof realGame>>, game: any;
beforeEach(async () => {
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  if (!game) { localStorage.clear(); made = await realGame(); game = made.game; }
}, 120_000);
afterEach(() => { expect(made.errors).toEqual([]); vi.restoreAllMocks(); });
async function begin(mode = 'campaign') { if (game.mode !== 'menu') await game.returnHome(); game.ui.startOptions(game.vehicle); document.querySelector<HTMLSelectElement>('#start-mode')!.value = mode; await game.action('begin'); game.settings.cornerAssist = false; }
/** The road cannot be downloaded until `back()`. */
function offline() { const pilot = game.streamingPilot, spy = vi.spyOn(pilot, 'prepareCoverage').mockRejectedValue(new TypeError('Failed to fetch')); return { back: () => spy.mockRestore() }; }
const change = (data: Record<string, string>, value: string) => { const input = document.createElement('input'); Object.assign(input.dataset, data); input.value = value; return game.change({ target: input }); };

it('G27.06 keeps each car\'s paint and tuning while another is looked at, and after a reload', async () => {
  const first = game.vehicle.definitionId; await game.action('garage');
  await change({ cosmetic: 'paint' }, '#123456'); await change({ tune: 'power' }, '1.1');
  expect(document.querySelector('#garage-power')!.textContent).toMatch(/stock 1176.*1294/);
  await game.action('select-car', 'aurora-e'); expect(game.vehicle.cosmetics.paint).not.toBe('#123456');
  await game.action('select-car', first); expect(game.vehicle.cosmetics.paint).toBe('#123456'); expect(game.vehicle.tuning.power).toBe(1.1);
  const { GarageSetups } = await import('../src/app/garage-setups'), { createVehicleState } = await import('../src/vehicles');
  const fresh = createVehicleState(first); new GarageSetups().apply(fresh); expect(fresh.cosmetics.paint).toBe('#123456'); expect(fresh.tuning.power).toBe(1.1);
  await game.action('close');
}, 60_000);

it('G16/G22 waits, paused, when the road of a new or restored drive cannot be downloaded, and goes on when it can', async () => {
  let net = offline(); await begin();
  expect(game.mode).toBe('paused'); expect(game.ready).toBe(true); expect(game.pauseReason).toMatch(/could not be downloaded/); expect(made.store.saves).toBe(0);
  await game.action('resume'); expect(game.mode).toBe('paused');
  net.back(); await game.action('resume'); expect(game.mode).toBe('driving'); expect(made.store.saves).toBe(1); expect(game.recoveryAvailable()).toBe(true);
  await placeAt(game, 30_000, { speed: 20, rivalGapM: 9000 }); game.checkpoint = game.snapshot();
  await drive(game, 60); net = offline(); await game.action('restart');
  expect(game.mode).toBe('paused'); expect(game.campaign.progressM).toBeGreaterThan(29_900);
  net.back(); await game.action('resume'); expect(game.mode, game.pauseReason).toBe('driving'); await drive(game, 240); expect(game.mode).toBe('driving');
  // A car chosen without a connection is still chosen, and beginning asks for its road again.
  await game.returnHome(); net = offline(); await game.action('select-car', 'northstar-rs'); expect(game.ready).toBe(true); expect(game.vehicle.definitionId).toBe('northstar-rs'); net.back();
}, 120_000);

it('G08/G16 takes a checkpoint once the car is back on its wheels, and knows a car high over the road is not on it', async () => {
  await begin(); await placeAt(game, 39_990, { speed: 30, rivalGapM: 9000 }); driver(game, 30, () => 1.8);
  const canSave = game.canSave.bind(game); let safe = false; game.canSave = () => safe && canSave(); const before = game.checkpoint;
  await drive(game, 480, () => game.campaign.checkpointM === 40_000); expect(game.campaign.checkpointM).toBe(40_000); expect(game.checkpoint).toBe(before); expect(game.checkpointDue).toBe(true);
  safe = true; await drive(game, 240, () => !game.checkpointDue); expect(game.checkpoint).not.toBe(before); expect(game.checkpoint.campaign.checkpointM).toBe(40_000); delete game.canSave;
  const p = game.route.project(game.vehicle.position.x, game.vehicle.position.z, game.campaign.progressM, 100); expect(game.onRoad(p)).toBe(true);
  const y = game.vehicle.position.y; game.vehicle.position.y = y + 12; expect(game.onRoad(p)).toBe(false); expect(game.canSave()).toBe(false); game.vehicle.position.y = y - 9; expect(game.onRoad(p)).toBe(false); game.vehicle.position.y = y;
}, 60_000);

it('G09 follows how busy the road is along a section, and drops traffic that a restored checkpoint\'s road has no lane for', async () => {
  await begin(); await placeAt(game, 60_000, { speed: 0 }); const metro = game.routeMetadata.trafficPerKm, lanes = game.routeMetadata.trafficLanes;
  game.campaign.progressM = 120_000; game.syncRouteMetadata(); expect(game.routeMetadata.trafficPerKm).toBeLessThan(metro); expect(game.routeMetadata.trafficLanes).toBe(lanes);
  const twoWay = RACE_SECTIONS.find(s => s.leg.road === 'two-way')!; await placeAt(game, twoWay.startM + 60, { speed: 0, seed: 5 }); await drive(game, 600);
  // Saved just past the change of road, with a car still on the freeway's third lane.
  const saved = game.snapshot(); for (const agent of saved.campaign.traffic.agents) agent.lane = 2; expect(saved.campaign.traffic.agents.length).toBeGreaterThan(0);
  await game.restore(saved); expect(game.campaign.traffic.agents.some((a: any) => a.lane === 2)).toBe(false); await drive(game, 60); expect(game.mode).toBe('driving');
  // 61.3 s on a GitHub runner on 30 December 2026, past the 60 s it had, while the same test passed the next day.
}, 120_000);

it('G14 keeps the arrival of a free drive at Banff', async () => {
  await begin('free-drive'); const line = raceFinish().chainageM; await placeAt(game, line - 100, { speed: 18 }); driver(game, 18, () => 1.8);
  const saves = made.store.saves; await drive(game, 120 * 50); expect(game.campaign.status).toBe('coverage-end'); await vi.waitFor(() => expect(made.store.saves).toBeGreaterThan(saves));
  await game.action('home'); expect(game.mode).toBe('menu'); await game.action('continue'); expect(game.mode).toBe('paused'); expect(document.querySelector('#dialog-title')!.textContent).toContain('Banff');
}, 120_000);

it('G16 takes up another tab\'s save at the menu, explains a refused import, and survives a failed export', async () => {
  await game.action('home'); const store = made.store as MemoryStore; game.ui.setContinue(false); game.saved = null;
  store.changedElsewhere = async () => true; game.ui.startOptions(game.vehicle); expect(document.querySelector<HTMLElement>('#replaces-save')!.hidden).toBe(true);
  window.dispatchEvent(new Event('focus')); await vi.waitFor(() => expect(document.querySelector<HTMLElement>('#replaces-save')!.hidden).toBe(false)); expect(game.saved).not.toBeNull();
  game.ui.saves(); const input = document.querySelector<HTMLInputElement>('#import-save')!; Object.defineProperty(input, 'files', { value: [new File([store.current!], 'save.json')] });
  await expect(game.change({ target: input })).rejects.toThrow(/import the file again/); expect(game.mode).toBe('menu'); expect(game.ui.modal).toBe('saves'); store.changedElsewhere = async () => false;
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => { throw new Error('no room'); }); await game.action('export'); expect(made.toasts.at(-1)).toMatch(/could not be exported. no room/);
}, 60_000);

it('G24 lets go of a key that was being changed, whatever is pressed next, and says a hit in words without sound', async () => {
  await game.action('controls'); await game.action('remap', 'camera'); expect(game.remapping).toBe('camera'); await game.action('settings'); expect(game.remapping).toBeNull();
  const own = game.settings.bindings.camera; window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyJ', bubbles: true })); expect(game.settings.bindings.camera).toBe(own); await game.action('close');
  game.nextAudioCaptionS = 0; game.impactSound({ deltaVMps: 9, side: 'left' }); expect(made.toasts.at(-1)).toMatch(/^\[Sound\]/);
  await game.dispose();
}, 60_000);
