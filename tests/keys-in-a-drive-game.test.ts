// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_BINDINGS, type Action } from '../src/app/settings';
import { createVehicleState, getVehicleDefinition, restoreDamage } from '../src/vehicles';
import { drive, driver, placeAt, realGame, rendererStub } from './support/real-game';

// G08: every key, pressed on the page as a player does, does its work in the real drive: the key, the input, the game
// and the car together (tests/support/real-game.ts). `controls-input.test.ts` looks at the keys alone.
const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; setPlaybackHold() {} update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} async dispose() {} } }));
let made: Awaited<ReturnType<typeof realGame>>, game: any;
beforeEach(async () => {
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route));
  // The drive's own number, which the game draws at random: the same traffic and weather every time.
  vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation((into: any) => into.fill(20261226));
  if (!game) {
    localStorage.clear(); made = await realGame(); game = made.game;
    game.ui.startOptions(game.vehicle); document.querySelector<HTMLSelectElement>('#start-mode')!.value = 'free-drive'; await game.action('begin'); game.settings.cornerAssist = false;
  }
}, 60_000);
const key = (type: 'keydown' | 'keyup', action: Action) => window.dispatchEvent(new KeyboardEvent(type, { code: game.settings.bindings[action], bubbles: true, cancelable: true }));
/** Holds a key for so many steps. */
async function hold(action: Action, ticks: number) { key('keydown', action); await drive(game, ticks); key('keyup', action); }
async function tap(action: Action) { key('keydown', action); key('keyup', action); await drive(game, 2); }
const car = () => game.vehicle, place = () => game.route.project(car().position.x, car().position.z, game.campaign.progressM, 100);
/** Alone on a straight, level stretch of divided highway. */
async function alone(speed: number, lane = 5.4) { await placeAt(game, 100_000, { speed, lane }); game.campaign.traffic.nextSpawnS = 1e9; car().service = createVehicleState(car().definitionId).service; }

/** What each key must do. A new action without a line here fails the last check. */
const TRIED: Partial<Record<Action, () => Promise<void>>> = {
  throttle: async () => { await alone(0); await hold('throttle', 240); expect(car().speedMps).toBeGreaterThan(5); },
  brake: async () => { await alone(25); await hold('brake', 180); expect(car().speedMps).toBeLessThan(15); },
  brakeOnly: async () => { await alone(25); await hold('brakeOnly', 600); expect(Math.abs(car().speedMps)).toBeLessThan(.2); },
  handbrake: async () => { await alone(20); await drive(game, 120); const rolling = 20 - car().speedMps; await alone(20); await hold('handbrake', 120); expect(20 - car().speedMps).toBeGreaterThan(rolling + 1.5); },
  left: async () => { await alone(20); const from = place().lateral; await hold('left', 150); expect(place().lateral).toBeLessThan(from - .3); },
  right: async () => { await alone(20, 1.8); const from = place().lateral; await hold('right', 150); expect(place().lateral).toBeGreaterThan(from + .3); },
  nitro: async () => {
    await alone(20); await hold('throttle', 120); const plain = car().speedMps; expect(car().nitroActive).toBe(false);
    await alone(20); key('keydown', 'throttle'); key('keydown', 'nitro'); await drive(game, 120); expect(car().nitroActive).toBe(true); expect(car().speedMps).toBeGreaterThan(plain + .5); key('keyup', 'nitro'); key('keyup', 'throttle');
  },
  performance: async () => { const was = game.performanceMode; await tap('performance'); expect(game.performanceMode).toBe(!was); await tap('performance'); expect(game.performanceMode).toBe(was); },
  cruise: async () => { await alone(25); await tap('cruise'); expect(car().cruiseActive).toBe(true); await drive(game, 600); expect(car().speedMps).toBeGreaterThan(24); await tap('cruise'); expect(car().cruiseActive).toBe(false); },
  limiter: async () => {
    await alone(10); if (!car().limiterEnabled) await tap('limiter'); car().limiterTargetMps = 15; await hold('throttle', 600); expect(car().speedMps).toBeGreaterThan(13); expect(car().speedMps).toBeLessThan(15.6);
    await tap('limiter'); expect(car().limiterEnabled).toBe(false); await hold('throttle', 240); expect(car().speedMps).toBeGreaterThan(17);
  },
  targetUp: async () => { await alone(10); const was = car().limiterTargetMps = 20; await tap('targetUp'); expect(car().limiterTargetMps).toBeCloseTo(was + 10 / 3.6, 5); },
  targetDown: async () => { await alone(10); const was = car().limiterTargetMps = 20; await tap('targetDown'); expect(car().limiterTargetMps).toBeCloseTo(was - 10 / 3.6, 5); },
  gearUp: async () => { game.settings.automatic = false; game.syncAssists(); await alone(12); await drive(game, 30); const was = car().gear; await tap('gearUp'); await drive(game, 90); expect(car().gear).toBe(was + 1); },
  gearDown: async () => { await alone(16); await drive(game, 30); car().gear = 4; await tap('gearDown'); await drive(game, 90); expect(car().gear).toBe(3); game.settings.automatic = true; game.syncAssists(); },
  camera: async () => { const was = game.drivingCamera; await tap('camera'); expect(game.drivingCamera).not.toBe(was); await vi.waitFor(() => expect(game.campaign.paused).toBe(false)); await tap('camera'); expect(game.drivingCamera).toBe(was); },
  reset: async () => {
    // In the ditch, turned half round.
    await alone(0); const p = place(), out = p.sample.width / 2 + 6; car().position.x += Math.cos(p.sample.heading) * (out - p.lateral); car().position.z -= Math.sin(p.sample.heading) * (out - p.lateral); car().heading += 2; car().rotation = undefined; game.physics.setVehicle(car());
    await drive(game, 30); expect(Math.abs(place().lateral)).toBeGreaterThan(place().sample.width / 2 + 3);
    await tap('reset'); const back = place(); expect(Math.abs(back.lateral)).toBeLessThan(back.sample.width / 2); expect(Math.cos(car().heading - back.sample.heading)).toBeGreaterThan(.99); expect(made.toasts.at(-1)).toMatch(/Back on the road/);
  },
  repair: async () => {
    await alone(0); car().damage.powertrain = car().damage.body = .3; game.campaign.wallet.credits = 5000; await tap('repair'); await drive(game, 240);
    expect(car().damage.powertrain + car().damage.body).toBeLessThan(.6); expect(game.campaign.wallet.credits).toBeLessThan(5000); await tap('repair'); const left = game.campaign.wallet.credits; await drive(game, 120); expect(game.campaign.wallet.credits).toBeGreaterThanOrEqual(left);
  },
  service: async () => { await alone(20); car().fuelL = 10; await tap('service'); expect(car().service.phase).not.toBe('idle'); expect(made.toasts.at(-1)).toMatch(/truck called/); await tap('service'); expect(made.toasts.at(-1)).toMatch(/cancelled/); },
  photo: async () => { await alone(20); key('keydown', 'photo'); await vi.waitFor(() => expect(game.mode).toBe('photo')); key('keyup', 'photo'); await game.action('photo-exit'); await game.action('resume'); expect(game.mode).toBe('driving'); },
  pause: async () => { await alone(20); key('keydown', 'pause'); await vi.waitFor(() => expect(game.mode).toBe('paused')); key('keyup', 'pause'); const at = car().distanceM; key('keydown', 'pause'); await vi.waitFor(() => expect(game.mode).toBe('driving')); key('keyup', 'pause'); await drive(game, 60); expect(car().distanceM).toBeGreaterThan(at + 3); },
};
it.each(Object.keys(TRIED) as Action[])('%s', async action => { await TRIED[action]!(); expect(made.errors).toEqual([]); }, 60_000);

it('has tried every key that a player can press', () => {
  // The autopilot has its own drives (autopilot*.test.ts, road-scenes-game.test.ts).
  expect((Object.keys(DEFAULT_BINDINGS) as Action[]).filter(action => !TRIED[action])).toEqual(['autopilot']);
});

it('sets the speed of the autopilot with the two speed keys, on the banner and in Pause, and leaves the limiter alone', async () => {
  await alone(30); restoreDamage(car()); car().fuelL = getVehicleDefinition(car().definitionId).fuelCapacityL; // nothing to stop or slow down for
  const limit = car().limiterTargetMps, shown = () => document.querySelector('#autopilot-speed')!.textContent;
  game.setAutopilotSpeed(0); await game.action('autopilot'); expect(game.autopilotOn).toBe(true); expect(shown()).toBe('Flat out');
  await tap('targetDown'); expect(game.settings.autopilotKmh).toBe(100); expect(shown()).toBe('100 km/h');
  await game.action('autopilot-slower'); expect(game.settings.autopilotKmh).toBe(90); await game.action('autopilot-faster'); await tap('targetUp'); expect(game.settings.autopilotKmh).toBe(110);
  await drive(game, 1200); expect(car().speedMps * 3.6).toBeGreaterThan(100); expect(car().speedMps * 3.6).toBeLessThan(114);
  await game.action('pause'); const field = document.querySelector<HTMLInputElement>('#pause-autopilot-speed')!; expect(field.value).toBe('110');
  field.value = ''; await game.change({ target: field }); expect(game.settings.autopilotKmh).toBe(0); expect(shown()).toBe('Flat out');
  await game.action('resume'); await game.action('autopilot'); expect(game.autopilotOn).toBe(false); expect(car().limiterTargetMps).toBe(limit);
}, 60_000);

it('refuels from the truck that the Support key calls, on the move, and takes the money', async () => {
  await alone(22); driver(game, 22, () => 5.4, undefined, true); car().fuelL = 12; game.campaign.wallet.credits = 5000;
  let had = 12, onTheMove = 0; await game.action('service');
  await drive(game, 120 * 150, () => { if (car().speedMps > 15) onTheMove += car().fuelL - had; had = car().fuelL; return ['complete', 'cancelled'].includes(car().service.phase); });
  expect(car().service.phase).toBe('complete'); expect(car().fuelL).toBeGreaterThan(40); expect(game.campaign.wallet.credits).toBeLessThan(5000); expect(onTheMove).toBeGreaterThan(20);
  expect(made.toasts.some(line => /^Full: \d+ litres for \$/.test(line))).toBe(true);
  expect(made.errors).toEqual([]); await game.dispose();
}, 120_000);
