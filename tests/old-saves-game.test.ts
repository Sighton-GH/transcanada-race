// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { beforeEach, expect, it, vi } from 'vitest';
import { withRecovery } from '../src/app/game';
import { encodeReplayFile } from '../src/race/replay-file';
import { encodeSave } from '../src/storage';
import { getVehicleDefinition } from '../src/vehicles';
import { drive, driver, placeAt, realGame, rendererStub } from './support/real-game';

/**
 * G16: a player's drive is never lost to a new version, and can be saved wherever the road goes.
 *
 * tests/fixtures/old-saves holds files that versions which have been live exported themselves; they are never made
 * again or edited, because players still have such files. Every one has to open through Import save and drive on, and
 * every replay has to play. Before a version that changes saves, the road or the modes goes live, add its files:
 *
 *   TCR_WRITE_OLD_SAVES=<commit> npx vitest run tests/old-saves-game.test.ts -t writes
 */
const FOLDER = 'tests/fixtures/old-saves', write = process.env.TCR_WRITE_OLD_SAVES;
const files = readdirSync(FOLDER), saves = files.filter(f => f.endsWith('.json.gz')), replays = files.filter(f => f.endsWith('.tcrreplay'));
const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} async dispose() {} } }));
let made: Awaited<ReturnType<typeof realGame>>, game: any;
beforeEach(async () => {
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route));
  // The drive's own number, which the game draws at random: the same traffic and weather every time.
  vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation((into: any) => into.fill(20261226));
  if (!game) { localStorage.clear(); made = await realGame(); game = made.game; }
}, 60_000);
/** Picks a file in one of the page's own file fields. */
async function choose(id: 'import-save' | 'import-replay', content: Uint8Array | string, name: string) {
  const input = document.querySelector<HTMLInputElement>(`#${id}`)!; Object.defineProperty(input, 'files', { value: [new File([content as BlobPart], name)] }); await game.change({ target: input });
}
const place = () => game.route.project(game.vehicle.position.x, game.vehicle.position.z, game.campaign.progressM, 100);
const wheels = () => Object.values(game.vehicle.wheels).filter((wheel: any) => wheel.grounded).length;
/** Drives on for a few seconds, held to the lane the car is in. */
async function driveOn(seconds = 4) {
  const lane = place().lateral, from = game.campaign.progressM; driver(game, 18, () => lane, undefined, true); await drive(game, 120 * seconds);
  expect(game.mode, game.pauseReason).toBe('driving'); expect(wheels()).toBeGreaterThanOrEqual(3); return game.campaign.progressM - from;
}

it.each(saves.filter(name => name.includes('chase')))('takes up the chase in %s where it was, and drives it on for most of a minute', async name => {
  const text = gunzipSync(readFileSync(`${FOLDER}/${name}`)).toString(), old = JSON.parse(text).snapshot.campaign;
  if (game.mode === 'driving') await game.action('pause'); if (game.mode !== 'menu') await game.action('home');
  document.querySelector<HTMLElement>('[data-action="saves"]')!.click(); await choose('import-save', text, 'save.json'); expect(game.mode, game.pauseReason).toBe('driving');
  const { campaign: c } = game, called = () => c.pursuit.requestedGroundUnits as number, police = () => c.worldActors.ground.filter((a: any) => a.kind === 'police');
  expect(c.pursuit).toEqual(old.pursuit); expect(called()).toBeGreaterThan(0); expect(police().map((a: any) => a.id)).toEqual(old.worldActors.ground.filter((a: any) => a.kind === 'police').map((a: any) => a.id));
  // As the page does, with the road ahead loaded as far as it is drawn: the units need it as much as the player.
  game.renderer.viewDistanceM = 3000; const from = c.progressM; let most = 0, near = Infinity, first = Infinity; const lane = place().lateral; driver(game, 30, () => lane, undefined, true);
  await drive(game, 120 * 45, () => { for (const a of police()) if (a.status === 'responding') { near = Math.min(near, Math.abs(a.progressM - c.progressM)); } if (first === Infinity) first = near; most = Math.max(most, police().length); });
  expect(game.mode, game.pauseReason).toBe('driving'); expect(c.progressM - from).toBeGreaterThan(600); expect(most).toBeGreaterThan(0); expect(near).toBeLessThan(Math.max(200, first - 250));
  // No police car the player could see was taken off the road again (ordinary traffic left behind is).
  expect(game.physicalAgents.events.filter((e: any) => e.kind === 'demoted' && e.id.startsWith('police-') && e.separationM < 690)).toEqual([]); expect(made.errors).toEqual([]); delete game.renderer.viewDistanceM;
}, 90_000);

it.each(saves)('opens %s and drives on with everything in it', async name => {
  const text = gunzipSync(readFileSync(`${FOLDER}/${name}`)).toString(), old = JSON.parse(text).snapshot;
  if (game.mode === 'driving') await game.action('pause'); if (game.mode !== 'menu') await game.action('home');
  document.querySelector<HTMLElement>('[data-action="saves"]')!.click(); await choose('import-save', text, 'save.json');
  expect(game.mode, game.pauseReason).toBe('driving'); expect(made.toasts.at(-1)).toBe('Imported saved drive.');
  const { campaign: c, vehicle: v } = game;
  expect({ run: c.runId, mode: c.mode, car: v.definitionId, season: c.season, rivals: c.rivals.length, money: c.wallet?.credits, fuel: v.fuelL, charge: v.batteryKwh, damage: v.damage, paint: v.cosmetics.paint })
    .toEqual({ run: old.campaign.runId, mode: old.campaign.mode, car: old.vehicle.definitionId, season: old.campaign.season, rivals: old.campaign.rivals.length, money: old.campaign.wallet?.credits, fuel: old.vehicle.fuelL, charge: old.vehicle.batteryKwh, damage: old.vehicle.damage, paint: old.vehicle.cosmetics.paint });
  expect(Math.abs(c.progressM - old.campaign.progressM)).toBeLessThan(3); expect(c.elapsedS).toBeCloseTo(old.campaign.elapsedS, 1);
  // On the grid the count comes first.
  if (old.campaign.elapsedS === 0) await drive(game, 120 * 10, () => game.raceStart.started); expect(await driveOn()).toBeGreaterThan(old.campaign.elapsedS === 0 ? 0 : 25);
  await game.action('pause'); await game.action('save'); expect(made.toasts.at(-1)).toMatch(/Drive saved/);
  if (game.recoveryAvailable()) { await game.action('restart'); expect(game.mode).toBe('driving'); await drive(game, 60); }
  expect(made.errors).toEqual([]);
}, 60_000);

it.each(replays)('plays %s from beginning to end', async name => {
  if (game.mode === 'driving') await game.action('pause'); const mine = JSON.stringify(game.campaign);
  await choose('import-replay', readFileSync(`${FOLDER}/${name}`), 'old.tcrreplay'); expect(game.mode).toBe('replay'); const { frames } = game.replay, stub = game.renderer; expect(frames.length).toBeGreaterThan(20);
  // As the page's own frames play it: the picture gets a car on the road in every one.
  await game.action('replay-play'); expect(game.replayPlaying).toBe(true); stub.update.mockClear(); game.running = true; const raf = vi.spyOn(globalThis, 'requestAnimationFrame').mockReturnValue(0); let now = 1000, pictures = 0;
  while (game.replayPlaying && pictures < 2000) { game.tick(now += 50); pictures++; if (pictures % 20 === 0) await new Promise(r => setTimeout(r, 0)); }
  game.running = false; raf.mockRestore(); expect(game.replayPlaying).toBe(false); expect(game.replayTime).toBeCloseTo(frames.at(-1).timeS, 3); expect(pictures).toBeGreaterThan((frames.at(-1).timeS - frames[0].timeS) * 15);
  for (const [vehicle] of stub.update.mock.calls) { const p = game.route.project(vehicle.position.x, vehicle.position.z, frames[0].progressM, 2000); expect(Math.abs(vehicle.position.y - p.sample.y)).toBeLessThan(2.5); expect(Math.abs(p.lateral)).toBeLessThan(p.sample.width / 2 + 3); }
  await game.action('replay-exit'); expect(game.mode).toBe('paused'); expect(JSON.stringify(game.campaign)).toBe(mine); expect(made.errors).toEqual([]);
}, 60_000);

/** Where the road does something that a saved height or side could get wrong. */
const PLACES: ReadonlyArray<readonly [string, number]> = [
  ['the Second Narrows Bridge', 22_800], ['the Cassiar Tunnel', 25_500], ['the Port Mann Bridge', 46_900], ['the join at Hope', 170_700], ['a canyon tunnel', 0], ['the Rogers Pass sheds', 0], ['the last kilometre', 942_900],
];
it('saves and comes back to the same spot, lane and height all along the road', async () => {
  const tunnels: number[] = []; for (let m = 171_000; m < 940_000; m += 40) if (game.route.sample(m).structure === 'tunnel') tunnels.push(m);
  expect(tunnels.length).toBeGreaterThan(5);
  for (const [name, at] of PLACES) {
    const m = at || (name.includes('canyon') ? tunnels[0]! : tunnels.find(t => t > 650_000)!); await placeAt(game, m, { speed: 18, rivalGapM: 9000 }); game.campaign.traffic.nextSpawnS = 1e9; await driveOn(1);
    await game.action('pause'); expect(game.canSave(), name).toBe(true); await game.action('save'); const was = { ...place(), height: game.vehicle.position.y, runId: game.campaign.runId };
    await game.action('home'); expect(game.mode).toBe('menu'); await game.action('continue'); expect(game.mode, `${name}: ${game.pauseReason}`).toBe('driving');
    const is = place(); expect(Math.abs(is.chainage - was.chainage), name).toBeLessThan(.5); expect(Math.abs(is.lateral - was.lateral), name).toBeLessThan(.05); expect(Math.abs(game.vehicle.position.y - was.height), name).toBeLessThan(.05); expect(game.campaign.runId).toBe(was.runId);
    // It stands on that road, neither falling nor thrown up.
    await drive(game, 60); const p = place(); expect(Math.abs(game.vehicle.position.y - getVehicleDefinition(game.vehicle.definitionId).cogHeightM - p.sample.y), name).toBeLessThan(1); expect(wheels(), name).toBe(4); expect(game.vehicle.damage.body, name).toBe(0); expect(made.errors, name).toEqual([]);
  }
  if (!write) await game.dispose();
  // Seven places, each one a save, a trip to the menu and a reload of the road: 120.7 s on a GitHub runner on 30 December
  // 2026, past the 120 s it had, while the same test passed the next day. The room is for the reload, not for a slower game.
}, 240_000);

it.skipIf(!write)('writes the files of this version', async () => {
  const begin = async (answers: Record<string, string>, car: string) => {
    if (game.mode === 'driving') await game.action('pause'); if (game.mode !== 'menu') await game.action('home'); await game.action('select-car', car); await game.action('new');
    for (const [id, value] of Object.entries(answers)) { const field = document.querySelector<HTMLSelectElement>(`#${id}`)!; field.value = value; field.dispatchEvent(new Event('change', { bubbles: true })); } await game.action('begin'); game.settings.cornerAssist = false;
  };
  const put = async (what: string) => { mkdirSync(FOLDER, { recursive: true }); writeFileSync(`${FOLDER}/${write}-${what}.json.gz`, gzipSync(await encodeSave(withRecovery(game.snapshot(), game.checkpoint)), { level: 9 })); };
  await begin({ 'start-mode': 'campaign' }, 'atlas-v16'); await put('grid');
  // A chase on the freeway in the rain, with money, damage, worn tyres and the truck filling the car.
  await begin({ 'start-mode': 'campaign', 'start-season': 'autumn', 'start-weather': 'rain', 'start-difficulty': 'relentless' }, 'northstar-rs'); await placeAt(game, 98_000, { speed: 25, lane: 5.4, rivalGapM: 300, seed: 7, scenes: true });
  game.campaign.wallet.credits = 4321; game.checkpoint = game.snapshot(); driver(game, 24, () => 5.4, undefined, true); game.vehicle.fuelL = 25; game.vehicle.damage.body = .2; game.vehicle.wear.tyres = .4; game.campaign.pursuit.wanted.offences = game.campaign.pursuit.wanted.total = 14;
  await game.action('service'); await drive(game, 120 * 45, () => game.vehicle.service.phase === 'transferring'); await drive(game, 240); await put('chase');
  const replay = game.recorder.snapshot(); writeFileSync(`${FOLDER}/${write}-chase.tcrreplay`, await encodeReplayFile({ ...replay, frames: replay.frames.slice(-30) }));
  // An electric car in the canyon at Christmas, alone.
  await begin({ 'start-mode': 'free-drive', 'start-scenery': 'christmas', 'start-time': 'night' }, 'aurora-e'); await placeAt(game, 205_000, { speed: 20 }); driver(game, 20, () => 1.8, undefined, true); game.checkpoint = game.snapshot(); await drive(game, 600); await put('canyon');
}, 200_000);
