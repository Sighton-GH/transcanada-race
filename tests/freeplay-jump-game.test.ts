// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { drive, driver, realGame, rendererStub } from './support/real-game';

// Freeplay's map through the real game class: streamed road, Rapier, traffic and saves (tests/support/real-game.ts).
const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; setPlaybackHold() {} update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} dispose = async () => undefined; } }));
let made: Awaited<ReturnType<typeof realGame>>, game: any;
beforeEach(async () => {
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  if (!game) { localStorage.clear(); made = await realGame(); game = made.game; }
}, 120_000);
afterEach(() => { expect(made.errors).toEqual([]); vi.restoreAllMocks(); });
async function begin(mode: string, rivals = 'off') {
  if (game.mode !== 'menu') await game.returnHome(); game.ui.startOptions(game.vehicle);
  const pick = (id: string, value: string) => { const select = document.querySelector<HTMLSelectElement>(id)!; select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); };
  pick('#start-mode', mode); if (mode === 'free-drive') pick('#start-rivals', rivals);
  await game.action('begin'); game.settings.cornerAssist = false; expect(game.mode).toBe('driving');
}
const jump = async (atM: number) => { game.pause(); await game.action('map'); expect(game.ui.modal).toBe('map'); await game.action('jump', String(atM)); };

it('goes on from a place on the map: on its wheels, on the road, saved there, and driving on', async () => {
  await begin('free-drive'); driver(game, 20, () => 1.8); await drive(game, 600);
  await jump(400_000); expect(game.mode, game.pauseReason).toBe('driving');
  const at = game.campaign.progressM; expect(at).toBeGreaterThan(399_000); expect(at).toBeLessThan(402_000); expect(game.vehicle.speedMps).toBeLessThan(1);
  expect(game.checkpoint.campaign.progressM).toBeCloseTo(at, 0); expect(game.campaign.jumps).toBe(1); expect(game.campaign.rivals).toHaveLength(0);
  driver(game, 20, () => 1.8); await drive(game, 120 * 15); expect(game.mode).toBe('driving'); expect(game.campaign.progressM).toBeGreaterThan(at + 100); expect(game.vehicle.damage?.total ?? 0).toBeLessThan(.05);
  game.pause(); await game.action('home'); await game.action('continue'); expect(game.mode).toBe('driving'); expect(game.campaign.progressM).toBeGreaterThan(at + 100);
}, 120_000);

it('lands among the traffic of that place, both ways: many cars in the city, a few in the mountains, none on top of the player', async () => {
  // The same traffic every time: in the mountains there are so few cars that some draws have them all on one side.
  vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation((into: any) => into.fill(7930));
  await begin('free-drive');
  for (const [atM, fewest] of [[30_000, 15], [400_000, 3]] as const) {
    await jump(atM); const cars: any[] = game.campaign.traffic.agents, at = game.campaign.progressM; expect(cars.length, String(atM)).toBeGreaterThanOrEqual(fewest); expect(new Set(cars.map(car => car.direction)).size).toBe(2);
    for (const car of cars) { expect(Math.abs(car.progressM - at)).toBeLessThan(3000); if (car.direction > 0) expect(Math.abs(car.progressM - at)).toBeGreaterThan(5); }
  }
}, 120_000);

it('puts the drive back where it was when the road there cannot be downloaded', async () => {
  await begin('free-drive'); driver(game, 20, () => 1.8); await drive(game, 900); const at = game.campaign.progressM;
  const pilot = game.streamingPilot, real = pilot.prepareCoverage.bind(pilot); let calls = 0;
  vi.spyOn(pilot, 'prepareCoverage').mockImplementation(async (...args: unknown[]) => { if (calls++ === 0) throw new TypeError('Failed to fetch'); return real(...args); });
  await jump(700_000); expect(game.mode).toBe('paused'); expect(game.pauseReason).toMatch(/could not be loaded, so you are back/); expect(game.campaign.progressM).toBeCloseTo(at, 0); expect(game.campaign.jumps).toBeUndefined();
  await game.action('resume'); expect(game.mode).toBe('driving'); await drive(game, 120); expect(game.mode).toBe('driving');
}, 120_000);

it('lines the field up there when Freeplay has rivals, and a race has no map', async () => {
  await begin('free-drive', 'on'); expect(game.campaign.rivals).toHaveLength(15); await jump(250_000); expect(game.mode, game.pauseReason).toBe('driving');
  expect(game.campaign.rivals.every((r: any) => Math.abs(r.progressM - game.campaign.progressM) < 250)).toBe(true); expect(game.campaign.elapsedS).toBeLessThan(1);
  const slots = new Map<string, number>(game.campaign.rivals.map((r: any) => [r.id, r.progressM])); driver(game, 25, () => 1.8); await drive(game, 120 * 20); expect(game.mode).toBe('driving'); expect(game.campaign.rivals.every((r: any) => r.progressM > slots.get(r.id)! + 100)).toBe(true);
  await begin('campaign'); game.pause(); await game.action('map'); expect(game.ui.modal).toBe('pause'); const at = game.campaign.progressM; await game.action('jump', '300000'); expect(game.campaign.progressM).toBeCloseTo(at, 0);
  await game.dispose();
}, 120_000);
