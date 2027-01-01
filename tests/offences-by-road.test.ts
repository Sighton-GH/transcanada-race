// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPursuit, PURSUIT_PRESETS, pursuitStatusLabel, SPEEDING_GRACE_S } from '../src/ai/pursuit';
import { createTraffic, trySpawnTraffic } from '../src/ai/traffic';
import { createWorldActors } from '../src/ai/world-actors';
import { crossSection, twoWayLaneCentres } from '../src/world/carriageway';
import { roadScenes } from '../src/world/road-scenes';
import { drive, driver, placeAt, realGame, rendererStub } from './support/real-game';

/** G08/G11: whole drives through every offence: what the screen says, once and in time, whose fault a crash is, and how the record clears. */
const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; setPlaybackHold() {} update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} dispose = async () => undefined; } }));
let made: Awaited<ReturnType<typeof realGame>>, game: any, initial: any;
beforeEach(async () => {
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  if (game) return;
  localStorage.clear(); made = await realGame(); game = made.game;
  const random = vi.spyOn(crypto, 'getRandomValues').mockImplementation((a: any) => { a.fill(77); return a; });
  game.ui.startOptions(game.vehicle);
  for (const [id, value] of [['#start-mode', 'free-drive'], ['#start-rivals', 'off']] as const) { const select = document.querySelector<HTMLSelectElement>(id)!; select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); }
  await game.action('begin'); game.settings.cornerAssist = false; random.mockRestore(); expect(game.mode).toBe('driving'); initial = game.snapshot();
}, 240_000);
afterEach(() => { expect(made.errors).toEqual([]); vi.restoreAllMocks(); });

const FREEWAY = 30_000, KMH = 1 / 3.6;
/** Lane centres of the player's direction, slow lane first. */
const lanesAt = (m: number): number[] => game.route.twoWayAt(m) ? [twoWayLaneCentres(game.route.sample(m).width).ours[0]!] : crossSection(game.route.sample(m).width).laneCentresM;
const pursuit = () => game.campaign.pursuit, wanted = () => pursuit().wanted;
/** The player at `at` with an empty road, police on and a clean record. */
async function begin(at: number, kmh: number, lane: number, scenes = false) {
  const start = structuredClone(initial); start.campaign.traffic = Object.assign(createTraffic(77), { density: 0 }); start.campaign.police = true;
  Object.assign(start.campaign.weather, { kind: 'clear', target: 'clear', intensity: 0, wetness: 0, fog: .03, nextChangeS: 1e9 });
  const snap = vi.spyOn(game, 'snapshot').mockImplementationOnce(() => start); await placeAt(game, at, { speed: kmh * KMH, lane, scenes }); snap.mockRestore();
  game.campaign.pursuit = createPursuit('balanced'); (game.campaign.worldActors ??= createWorldActors(77, game.campaign.elapsedS)).patrolDueM = at + 1e6; made.toasts.length = 0;
}
/** Another road user `gapM` ahead (or behind), as the game's own traffic makes one. */
function car(gapM: number, kmh: number, laneIndex = 0, direction: 1 | -1 = 1): any {
  const g = game.campaign, metadata = game.routeMetadata, lane = metadata.trafficLanes.filter((l: any) => l.direction === direction)[laneIndex], m = g.progressM + gapM;
  const agent = trySpawnTraffic(g.traffic, lane, m, { playerProgressM: g.progressM, routeLengthM: game.route.length, availableLengthM: game.route.length, lanes: metadata.trafficLanes })!;
  agent.speedMps = agent.desiredSpeedMps = kmh * KMH; agent.lane = lane.id;
  const actor = game.worldActors.createGround(g.worldActors, 'sedan', agent.id, lane, m, metadata, agent.speedMps, agent); expect(actor).toBeTruthy(); actor.initialTargetSpeedMps = actor.targetSpeedMps = kmh * KMH; return actor;
}
const said = () => made.toasts.filter(t => !t.startsWith('Loading'));
const run = (seconds: number, each?: () => boolean | void) => drive(game, 120 * seconds, each);
/** Drives on and lists each message with the second it came. */
async function told(seconds: number, each?: () => boolean | void) {
  const began = game.campaign.elapsedS, list: { s: number; text: string }[] = []; let count = said().length;
  await run(seconds, () => { const now = said(); for (; count < now.length; count++) list.push({ s: game.campaign.elapsedS - began, text: now[count]! }); return each?.(); });
  return list;
}

it('speeding counts after its grace time and again after the repeat time, only while somebody sees it', async () => {
  const lane = lanesAt(FREEWAY)[1]!;
  await begin(FREEWAY, 170, lane); driver(game, 170 * KMH, () => lane);
  expect(await told(12)).toEqual([]); expect(wanted().offences).toBe(0);
  await begin(100_000, 170, lane); driver(game, 170 * KMH, () => lane); car(60, 168); car(260, 164);
  const list = await told(56);
  expect(list.map(m => m.text)).toEqual(['Speeding: offence 1 of 3 before police respond.', 'Speeding: offence 2 of 3 before police respond.']);
  expect(Math.abs(list[0]!.s - SPEEDING_GRACE_S)).toBeLessThan(.2); expect(Math.abs(list[1]!.s - list[0]!.s - PURSUIT_PRESETS.balanced.repeatS)).toBeLessThan(.2);
  expect(pursuitStatusLabel(pursuit())).toBe('PURSUIT · CALM · 2/3 OFFENCES');
}, 120_000);
it('tailgating is told once, not again within twelve seconds, stays on record through a save, and clears by clean driving', async () => {
  const lane = lanesAt(FREEWAY)[0]!; 
  await begin(FREEWAY, 110, lane); car(17, 110); driver(game, 110 * KMH, () => lane); let list = await told(11);
  expect(list.map(m => m.text)).toEqual(['Tailgating: offence 1 of 3 before police respond.']);
  list = await told(8); expect(list).toHaveLength(1); expect(list[0]!.text).toMatch(/^Tailgating: offence 2/);
  // The drive saved here and opened again says nothing twice and forgets nothing.
  await game.restore(game.snapshot()); made.toasts.length = 0; driver(game, 70 * KMH, () => lane);
  list = await told(1); expect(list).toEqual([]); expect(wanted().offences).toBe(2);
  list = await told(2 * PURSUIT_PRESETS.balanced.fadeS + 5); expect(list.map(m => m.text)).toEqual(['Offence record cleared.']); expect(wanted()).toMatchObject({ offences: 0, total: 2 });
}, 180_000);
it('cutting in tells of it once, and so does passing on the shoulder', async () => {
  // At km30 the current sign inventory says 90. Keep a 40 km/h closing speed
  // but isolate these offences from the separate 1.5x speeding threshold.
  const [slow, fast] = lanesAt(FREEWAY) as [number, number]; let goal = fast;
  await begin(FREEWAY, 130, fast); const other = car(40, 90); driver(game, 130 * KMH, () => goal);
  expect((await told(15, () => { if (other.progressM < game.campaign.progressM - 6) goal = slow; })).map(m => m.text)).toEqual(['Cutting off a driver: offence 1 of 3 before police respond.']);
  const shoulder = crossSection(game.route.sample(FREEWAY).width).pavedRightM - 1.2;
  await begin(FREEWAY, 130, slow); car(40, 90); driver(game, 130 * KMH, () => shoulder);
  expect((await told(10)).map(m => m.text)).toEqual(['Dangerous passing: offence 1 of 3 before police respond.']);
  // The same pass in the passing lane is no offence.
  await begin(FREEWAY, 130, fast); car(40, 90); driver(game, 130 * KMH, () => fast); expect(await told(10)).toEqual([]);
}, 120_000);
it('ramming a car and driving on is two offences and brings the police; stopping there is one', async () => {
  const [slow, fast] = lanesAt(FREEWAY) as [number, number];
  for (const stays of [false, true]) {
    await begin(FREEWAY, 250, slow); car(60, 60); let hit = false;
    driver(game, 250 * KMH, () => hit && !stays ? fast : slow); const sample = game.input.sample;
    game.input.sample = () => hit && stays ? { throttle: 0, brake: game.vehicle.speedMps > .3 ? 1 : 0, steer: 0, nitro: false } : sample();
    const list = (await told(16, () => { hit ||= game.physics.impactCount > 0 && !!game.physics.lastImpact?.otherActorId; })).filter(m => !m.text.startsWith('[Sound]'));
      expect(list[0]!.text).toMatch(/^Ramming a vehicle: /); expect(list.some(m => m.text.startsWith('Hit and run: '))).toBe(!stays);
  }
}, 120_000);
it('a crash the other driver causes is not the player\'s offence', async () => {
  const lane = lanesAt(FREEWAY)[0]!; await begin(FREEWAY, 60, lane); car(-8, 130); driver(game, 60 * KMH, () => lane); let hits = 0, fault = false;
  const list = await told(6, () => { if (game.physics.lastImpact?.otherActorId) { hits++; fault ||= game.physics.lastImpact.atFault; } });
  expect(hits).toBeGreaterThan(0); expect(fault).toBe(false); expect(list.filter(m => !m.text.startsWith('[Sound]'))).toEqual([]); expect(wanted().offences).toBe(0); expect(pursuit().heat).toBe(0);
}, 60_000);
it.each([[25, 2.8], [60, 3]])('a head-on crash on the wrong side of the road is the player\'s, also when the other car is the faster (at %i km/h)', async (kmh, lead) => {
  let at = 700_000; while (Array.from({ length: 31 }, (_, i) => at + (i - 15) * 200).some(m => !game.route.twoWayAt(m) || game.route.dividedShare(m))) at += 500;
  const own = lanesAt(at)[0]!; await begin(at, kmh, own); const other = car(420, 90, 0, -1); let before: number[] = [], speeds = before, first: any;
  driver(game, kmh * KMH, () => other.progressM - game.campaign.progressM < (kmh + 90) * KMH * lead ? -own : own);
  const list = await told(16, () => { const hit = game.physics.lastImpact; if (!first && hit?.otherActorId) { first = { ...hit }; speeds = before; } before = [game.vehicle.speedMps, other.vehicle.speedMps]; });
  expect(first).toBeTruthy(); if (kmh === 25) expect(speeds[1]!).toBeGreaterThan(speeds[0]! + 2); expect(first.atFault).toBe(true); expect(list.some(m => /^(Ramming a vehicle|Dangerous driving): /.test(m.text))).toBe(true);
}, 60_000);
it('driving into the closed lane of roadworks is told once, however long the drive there', async () => {
  const plan = initial.campaign.roadScenes, scene = roadScenes(game.route, plan).find(s => s.lanesClosed > 0 && !s.shared && s.side === 'right' && s.closedToM - s.closedFromM > 200 && !game.route.twoWayAt(s.taperFromM))!, at = scene.taperFromM - 520, lanes = lanesAt(at);
  await begin(at, 80, lanes[1]!, true); expect(game.laneClosures.scenes.length).toBeGreaterThan(0); const other = car(-45, 80, 1);
  // Along the cones first, then into the lane they shut, on the line where nothing heavy stands.
  driver(game, 80 * KMH, m => m > scene.closedFromM - 40 ? scene.lineM + .9 : scene.openLaneM);
  const list = await told(60, () => game.campaign.progressM > scene.closedToM - 40);
  expect(other.vehicle.destroyed).toBe(false); expect(game.campaign.progressM).toBeGreaterThan(scene.closedFromM + 50);
  expect(list.filter(m => m.text.startsWith('Driving in a closed lane: '))).toHaveLength(1); expect(wanted().offences).toBe(1);
}, 60_000);
