// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { beforeEach, expect, it, vi } from 'vitest';
import { setScenery, setTimeOfDay } from '../src/race/drive-look';
import { VEHICLES } from '../src/vehicles';
import { drawnGame } from './support/drawn-game';
import { driver, placeAt } from './support/real-game';

// G15/G16/G22/G24: the real picture code in whole drives (tests/support/drawn-game.ts), on every graphics level. The other
// game tests leave drawing out, and the browser tests on GitHub drive at Minimum only.
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; setPlaybackHold() {} update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} async dispose() {} } }));
const LEVELS = ['Minimum', 'Low', 'Medium', 'High', 'Ultra', 'Extreme'] as const;
let made: Awaited<ReturnType<typeof drawnGame>>, game: any; const files: string[] = [];
beforeEach(async () => {
  vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation((into: any) => into.fill(20261226));
  if (!game) {
    localStorage.clear(); made = await drawnGame({ quality: 'Low' }); game = made.game;
    URL.createObjectURL = () => 'blob:file'; URL.revokeObjectURL = () => undefined; HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) { files.push(this.download); };
  }
}, 90_000);
async function begin(mode = 'free-drive', car?: string) {
  if (game.mode === 'driving') await game.action('pause'); if (game.mode !== 'menu') await game.action('home'); if (car) await game.action('select-car', car);
  await game.action('new'); document.querySelector<HTMLSelectElement>('#start-mode')!.value = mode; await game.action('begin'); game.settings.cornerAssist = false;
}
async function at(m: number, speed = 25, lane = 1.8) { await placeAt(game, m, { speed, lane, rivalGapM: 9000 }); driver(game, speed, () => lane, undefined, true); }
function level(quality: string) { game.settings.quality = quality; game.applySettings(); }
/** The frame just drawn is a picture of the drive: no error, no file the site lacks, no number that is none, and the car before the camera. */
function sound(what: string) {
  const { books, errors } = made, { camera } = game.renderer, o = game.physics.origin, v = game.vehicle.position, eye = camera.globalPosition;
  expect(errors, what).toEqual([]); expect(books.missing, what).toEqual([]); expect(books.notANumber, what).toEqual([]);
  // A thing placed at no number is left out of the picture without a word, so it never gets as far as the card.
  expect(game.renderer.scene.meshes.filter((mesh: any) => mesh.isEnabled() && mesh.getWorldMatrix().m.some((n: number) => !Number.isFinite(n))).map((mesh: any) => mesh.name), what).toEqual([]);
  if (game.mode === 'driving') { const away = Math.hypot(eye.x - (v.x - o.x), eye.y - (v.y - o.y), eye.z - (v.z - o.z)); expect(away, `${what}: camera ${away.toFixed(1)} m from the car`).toBeLessThan(20); }
}
/** Drawing calls and triangles a frame. */
async function cost(frames = 4) { const { books } = made, calls = books.draws, triangles = books.triangles; await made.draw(frames); return { calls: (books.draws - calls) / frames, triangles: (books.triangles - triangles) / frames }; }

it('draws a drive on every graphics level, a richer one with more in it', async () => {
  // Trees and grass right up to the highway: beside km 100 a side street takes the verge, and there is less for a level to add.
  await begin(); await at(150_000); let last = 0;
  for (const quality of LEVELS) { level(quality); await made.draw(12); sound(quality); const { triangles, calls } = await cost(); expect(calls, quality).toBeGreaterThan(20); expect(triangles, `${quality} after ${last}`).toBeGreaterThan(last * 1.05); last = triangles; }
}, 60_000);

const LOOKS = [['spring', 'rain', 'day'], ['summer', 'clear', 'night'], ['summer', 'fog', 'day'], ['autumn', 'rain', 'night'], ['winter', 'snow', 'day'], ['christmas', 'clear', 'night'], ['winter', 'snow', 'night'], ['spring', 'clear', 'day']] as const;
it.each([['Minimum'], ['Medium'], ['Extreme']])('draws every season, weather and time of day at %s, on the road and in a tunnel', async quality => {
  if (game.mode !== 'driving') await begin(); level(quality);
  for (const [i, [season, kind, time]] of LOOKS.entries()) {
    if (i % 4 === 0) await at([100_000, 25_450][i / 4]!, 20);
    const c = game.campaign; c.season = season === 'christmas' ? 'winter' : season; setScenery(c, season === 'christmas' ? 'christmas' : 'season'); setTimeOfDay(c, time); Object.assign(c.weather, { kind, target: kind, intensity: kind === 'clear' ? 0 : 1, wetness: kind === 'rain' ? 1 : 0, fog: kind === 'fog' ? 1 : 0, nextChangeS: 1e9 }); delete c.weatherModel;
    await made.draw(7); sound(`${quality}, ${season}, ${kind}, ${time}`); expect((await cost(1)).calls).toBeGreaterThan(15);
  }
  setScenery(game.campaign, 'season');
}, 90_000);

// In halves: sixteen cars in one go is most of a minute's work on a slow machine.
it.each([['first half', 0], ['second half', 1]] as const)('draws every car in the garage, from outside and from the driver\'s seat: %s', async (_, part) => {
  if (game.mode === 'driving') await game.action('pause'); if (game.mode !== 'menu') await game.action('home'); level('High'); await game.action('garage');
  for (const { id } of VEHICLES.filter((_, i) => Math.floor(i * 2 / VEHICLES.length) === part)) {
    await game.action('select-car', id); await made.draw(2); sound(id); expect(game.vehicle.definitionId).toBe(id);
    for (const view of ['chase', 'cockpit', 'photo'] as const) { game.renderer.setCamera(view); await made.draw(2); sound(`${id}, ${view}`); }
    game.renderer.setCamera('cockpit'); await made.draw(1); const o = game.physics.origin, eye = game.renderer.camera.globalPosition, v = game.vehicle.position; expect(Math.hypot(eye.x - v.x + o.x, eye.z - v.z + o.z), `${id}: eyes inside the car`).toBeLessThan(2.5); game.renderer.setCamera('menu');
  }
}, 60_000);

it('draws a chase with police and helicopter, a wreck, the truck, the photo and the replay', async () => {
  await begin('campaign'); level('Ultra'); await at(100_000, 24, 5.4); const p = game.campaign.pursuit; p.wanted.offences = p.wanted.total = 40; p.heat = 95; game.vehicle.fuelL = 15; await game.action('service'); const seen = new Set<string>();
  // Half a minute, a picture every quarter of a second.
  await made.draw(90, 40, () => { for (const a of game.worldActors.scene.ground.values()) seen.add(a.kind); if (game.worldActors.scene.helicopter) seen.add('helicopter'); if (game.vehicle.service.truck) seen.add('truck'); });
  await made.draw(20); sound('chase'); expect([...seen]).toEqual(expect.arrayContaining(['civilian', 'police', 'helicopter', 'truck']));
  const s = game.route.sample(game.campaign.progressM + 160); game.physics.addFixture({ x: s.x, y: s.y + 1, z: s.z }, { x: 20, y: 3, z: 1 }, s.heading); game.checkpoint = game.snapshot(); game.vehicle.speedMps = 90; game.physics.setVehicle(game.vehicle); driver(game, 90, () => 5.4);
  let wreck = 0; for (let i = 0; i < 400 && (!wreck || game.crash.totalledActive); i++) await made.draw(1, 4, () => { if (game.crash.totalledActive) { wreck++; sound('wreck'); } }); expect(wreck).toBeGreaterThan(20);
  await made.draw(2); await vi.waitFor(() => { expect(game.vehicle.destroyed).toBe(false); expect(game.mode).toBe('driving'); expect(game.transitionBusy).toBe(false); }, { timeout: 15_000 }); driver(game, 0, () => 5.4);
  await made.draw(30); sound('back at the checkpoint'); await game.action('photo'); await made.draw(3); sound('photo'); await game.action('capture'); await made.draw(2); await vi.waitFor(() => expect(files.some(name => /\.png$/.test(name))).toBe(true)); await game.action('photo-exit');
  await game.action('replay'); await game.action('replay-play'); await made.draw(20); sound('replay'); for (const view of ['chase', 'cockpit', 'replay']) { game.renderer.setCamera(view); await made.draw(3); sound(`replay, ${view}`); } await game.action('replay-exit'); await game.action('resume'); await made.draw(5); sound('after the replay');
}, 120_000);

it('gives everything back when the game is closed', async () => {
  await game.dispose(); expect(Object.entries(made.books.live).filter(([, n]) => n > 0)).toEqual([]);
});
