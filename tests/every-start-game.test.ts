// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { beforeEach, expect, it, vi } from 'vitest';
import { VEHICLES, getVehicleDefinition } from '../src/vehicles';
import { hasPolice } from '../src/race/game-mode';
import { decodeSave } from '../src/storage';
import { drive, driver, realGame, rendererStub } from './support/real-game';

// G05/G08/G12/G13: every car, and every answer that New drive offers, begun from the menu as a player does and driven
// on the real road. The answers are read from the dialog, so one that is added later is tried too.
const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; setPlaybackHold() {} update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} async dispose() {} } }));
let made: Awaited<ReturnType<typeof realGame>>, game: any;
beforeEach(async () => {
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route));
  // The drive's own number, which the game draws at random: the same traffic and weather every time.
  vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation((into: any) => into.fill(20261226));
  if (!game) { localStorage.clear(); made = await realGame(); game = made.game; }
}, 60_000);
const choices = () => [...document.querySelectorAll<HTMLSelectElement | HTMLInputElement>('.dialog select, .dialog input')];
/** What a player can answer: every line of a list, and a few numbers where one is typed. */
const answersOf = (field: HTMLSelectElement | HTMLInputElement) => field instanceof HTMLSelectElement ? [...field.options].filter(o => !o.disabled).map(o => o.value) : ['', '80', '200'];
async function begin(answers: Record<string, string>, carId?: string) {
  if (game.mode === 'driving') await game.action('pause'); if (game.mode !== 'menu') await game.action('home');
  if (carId) await game.action('select-car', carId); await game.action('new');
  for (const [id, value] of Object.entries(answers)) { const field = document.querySelector<HTMLSelectElement>(`#${id}`)!; field.value = value; field.dispatchEvent(new Event('change', { bubbles: true })); expect(field.value, id).toBe(value); }
  await game.action('begin'); game.settings.cornerAssist = false; expect(game.mode, game.pauseReason).toBe('driving');
}
const held = { throttle: 0, brake: 0, steer: 0, nitro: false };

it.each(VEHICLES.map(v => v.id))('%s pulls away, keeps to a straight road, and stops', async id => {
  await begin({ 'start-mode': 'free-drive', 'start-weather': 'clear', 'start-speed': '' }, id); const def = getVehicleDefinition(id);
  // Alone, held to its lane by the wheel; the gas and the brake are the test's.
  game.campaign.traffic.agents = []; game.campaign.traffic.nextSpawnS = 1e9; game.physicalAgents.clear(game.campaign.rivals); expect(game.vehicle.definitionId).toBe(id); driver(game, 100, () => 1.8);
  const steering = game.input.sample; let now: typeof held = { ...held, throttle: 1 }; game.input.sample = () => ({ ...now, steer: steering().steer }); const v = game.vehicle, from = v.distanceM, energy = v.fuelL + v.batteryKwh;
  await drive(game, 120 * 6); expect(v.speedMps, `${def.name} after 6 s`).toBeGreaterThan(18); if (def.gearRatios.length > 1) expect(v.gear).toBeGreaterThan(1); expect(v.fuelL + v.batteryKwh).toBeLessThan(energy);
  now = { ...held, brake: 1 }; const at = v.distanceM, speed = v.speedMps; await drive(game, 120 * 12, () => v.speedMps < .3); expect(v.speedMps).toBeLessThan(.3);
  // Between .6 and 1.6 g: no road car stops shorter or, on a dry road, longer.
  const g = speed ** 2 / 2 / (v.distanceM - at) / 9.81; expect(g).toBeGreaterThan(.6); expect(g).toBeLessThan(1.8); expect(at - from).toBeGreaterThan(45);
  const p = game.route.project(v.position.x, v.position.z, game.campaign.progressM, 100); expect(Math.abs(p.lateral)).toBeLessThan(p.sample.width / 2 + 2); expect(v.damage.body).toBe(0);
  expect(made.errors).toEqual([]);
}, 60_000);

it('begins in traffic that is already on the road, in a race and in Freeplay alike', async () => {
  for (const mode of ['campaign', 'free-drive']) { await game.action('pause'); await game.action('home'); await begin({ 'start-mode': mode }); expect(game.campaign.elapsedS, mode).toBeLessThan(.1); expect(game.campaign.traffic.agents.length, mode).toBeGreaterThan(5); }
}, 60_000);

it('begins a drive with every answer to every question, as asked, and can save it', async () => {
  await game.action('pause'); await game.action('home'); await game.action('new'); const asked = choices().map(field => [field.id, answersOf(field)] as const); await game.action('close');
  expect(asked.map(([id]) => id)).toEqual(expect.arrayContaining(['start-mode', 'start-season', 'start-difficulty', 'start-weather', 'start-scenery', 'start-time', 'start-speed']));
  const told: Record<string, () => unknown> = { 'start-mode': () => game.campaign.mode, 'start-season': () => game.campaign.season, 'start-difficulty': () => hasPolice(game.campaign) ? game.campaign.pursuit.difficulty : 'off', 'start-weather': () => game.campaign.weather.kind, 'start-scenery': () => game.campaign.scenery ?? 'season', 'start-time': () => game.campaign.timeOfDay?.mode ?? 'clock',
    'start-rivals': () => game.campaign.rivals.length ? 'on' : 'off',
    'start-speed': () => game.vehicle.limiterEnabled ? String(Math.round(game.vehicle.limiterTargetMps * 3.6)) : '' };
  // A question added to this screen needs a line above: what the game does with its answer.
  expect(asked.map(([id]) => id).filter(id => !told[id])).toEqual([]);
  // One drive after another, each with the next answer to every question, until every answer has been given.
  const most = Math.max(...asked.map(([, values]) => values.length));
  for (let i = 0; i < most; i++) {
    const answers = Object.fromEntries(asked.map(([id, values]) => [id, values[i % values.length]!]));
    // Christmas is always winter, and its rain falls as snow.
    const christmas = answers['start-scenery'] === 'christmas'; if (christmas) delete answers['start-season'];
    // A race always has rivals and police.
    if (answers['start-mode'] === 'campaign') { delete answers['start-rivals']; if (answers['start-difficulty'] === 'off') delete answers['start-difficulty']; }
    await begin(answers); const seen = Object.fromEntries(Object.keys(answers).map(id => [id, told[id]!()]));
    const want: Record<string, string> = { ...answers }; if (christmas && want['start-weather'] === 'rain') want['start-weather'] = 'snow'; expect(seen).toEqual(want);
    game.input.sample = () => ({ ...held, throttle: 1 }); await drive(game, 120 * 6); expect(game.mode, game.pauseReason).toBe('driving');
    const saved = await decodeSave<any>(made.store.current!); expect(saved.campaign.mode).toBe(game.campaign.mode); expect(saved.campaign.season).toBe(game.campaign.season); expect(made.errors, JSON.stringify(answers)).toEqual([]);
  }
  await game.dispose();
}, 120_000);
