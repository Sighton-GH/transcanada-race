// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { appendFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { pickLane } from '../src/ai/police-driving';
import { decodeReplayFile, encodeReplayFile } from '../src/race/replay-file';
import { createPursuit } from '../src/ai/pursuit';
import { createTraffic } from '../src/ai/traffic';
import { createWorldActors } from '../src/ai/world-actors';
import { crossSection, twoWayLaneCentres, undividedSection } from '../src/world/carriageway';
import { getVehicleDefinition } from '../src/vehicles';
import { drive, driver, placeAt, realGame, rendererStub } from './support/real-game';

/**
 * G09/G11/G12: chases in every weather, at every difficulty and with many units, in the whole game on streamed road.
 * The player here is a driver who wants to get away: it holds a speed, looks for an open lane and brakes for what is ahead.
 *
 * Every run tries the cases below. A measurement takes cases of its own and writes a line for each:
 *   CHASE_MATRIX=/tmp/out.jsonl CHASE_PLAN='[{"at":30000,"kmh":180,"level":"balanced","weather":"snow","units":12,"seconds":90}]' npx vitest run tests/chase-matrix.test.ts
 */
interface Case { at: number; kmh: number; level: 'relaxed' | 'balanced' | 'relentless'; weather?: 'clear' | 'rain' | 'snow' | 'fog'; seed?: number;
  /** A patrol to pass: driving, or parked at a check with nothing or a wall in its view. */ patrol?: 'moving' | 'parked' | 'hidden';
  /** So many units are called at the start. */ units?: number; traffic?: number; seconds?: number }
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

const WEATHER = { clear: { intensity: 0, wetness: 0, fog: .03 }, rain: { intensity: .8, wetness: .8, fog: .03 }, snow: { intensity: .8, wetness: 0, fog: .36 }, fog: { intensity: .8, wetness: 0, fog: .8 } };
const roadAt = (m: number) => { const width = game.route.sample(m).width; return game.route.twoWayAt(m) ? { lanes: twoWayLaneCentres(width).ours, edge: undividedSection(width).pavedRightM } : { lanes: crossSection(width).laneCentresM, edge: crossSection(width).pavedRightM }; };

async function chase(c: Case) {
  const start = structuredClone(initial), weather = c.weather ?? 'clear', lanes = roadAt(c.at).lanes, lane = lanes.at(-1)!, wanted = c.kmh / 3.6;
  start.campaign.traffic = Object.assign(createTraffic(c.seed ?? 77), { density: c.traffic ?? 0 }); start.campaign.police = true; if (weather === 'snow') start.campaign.season = 'winter';
  Object.assign(start.campaign.weather, { kind: weather, target: weather, ...WEATHER[weather], nextChangeS: 1e9 });
  const snap = vi.spyOn(game, 'snapshot').mockImplementationOnce(() => start); await placeAt(game, c.at, { speed: wanted, lane }); snap.mockRestore();
  const g = game.campaign, def = getVehicleDefinition(game.vehicle.definitionId), divided = !game.route.twoWayAt(c.at);
  g.pursuit = createPursuit(c.level); g.weather.nextChangeS = 1e9;
  const state = g.worldActors ??= createWorldActors(c.seed ?? 77, g.elapsedS); state.patrolDueM = c.at + 1e6; if (c.seed) state.rng = c.seed * 7919 >>> 0;
  if (c.units) g.pursuit.wanted.offences = g.pursuit.wanted.total = { relaxed: 4, balanced: 3, relentless: 2 }[c.level] + (c.units - 1) * (c.level === 'relaxed' ? 3 : 2);
  let patrol: any; const wall: any[] = [];
  if (c.patrol) {
    const metadata = game.routeMetadata, road = metadata.trafficLanes.find((l: any) => l.direction === 1), ahead = c.at + 260, parked = c.patrol !== 'moving', offset = parked ? roadAt(ahead).edge - 1.35 : undefined;
    patrol = game.worldActors.createGround(state, 'police-sedan', 'police-1', road, ahead, metadata, parked ? 0 : 22, undefined, offset); expect(patrol).toBeTruthy(); state.serial = 1; if (parked) delete patrol.boardingS;
    // A wall along its near side, from where the car comes into view until it is well past.
    if (c.patrol === 'hidden') for (let d = -42; d <= 8; d++) { const q = game.route.sample(ahead + d), x = offset! - 1.6; wall.push(game.physics.addBoxObstacle({ x: q.x + Math.cos(q.heading) * x, y: q.y + 1.5, z: q.z - Math.sin(q.heading) * x }, { x: .52, y: 2, z: .52 })); }
  }
  // Someone who wants to get away: the lane that is open, never one across the centre line.
  let goal = lane, looked = 0;
  driver(game, wanted, m => {
    if (g.elapsedS >= looked) { looked = g.elapsedS + .1; const me = game.physicalAgents.obstacles.find((o: any) => o.id === 'player'), road = roadAt(m);
      if (me) goal = pickLane({ id: 'player', progressM: me.progressM, lateralM: me.laneOffsetM, speedMps: me.speedMps, widthM: def.widthM, lengthM: def.lengthM, goalM: goal, lanesM: road.lanes, shoulderM: road.edge - def.widthM / 2 - .3, horizonM: 260, topMps: wanted }, game.physicalAgents.obstacles.map((o: any) => ({ ...o, id: o.id === 'player' ? o.id : 'x' + o.id }))); }
    return goal;
  }, undefined, true);
  const began = g.elapsedS, seen = new Set<string>(), hitUnits = new Set<string>(), recover = vi.spyOn(game, 'recoverToRoad'), messages = made.toasts.length, impacts = game.physics.impactCount, seconds = c.seconds ?? 60, from = g.progressM, cost: number[] = [];
  let noticed = 0, passed = 0, most = 0, held = 0, longestHeld = 0, shut = 0, longestShut = 0, slowest = 1e9, caughtWhile = 0, end = '', t = 0, called = false, ownCrashes = 0, before = performance.now();
  await drive(game, 120 * seconds, () => {
    t = g.elapsedS - began; const now = performance.now(); cost.push(now - before); before = now;
    if (patrol && !passed && g.progressM > patrol.progressM) passed = t;
    if (patrol && !noticed && patrol.chase) noticed = t;
    let on = 0; for (const a of state.ground) if (a.kind === 'police') { if (a.status === 'responding' && !a.quarryId) { on++; seen.add(a.id); called = true; } if (a.damageRecorded > .015) hitUnits.add(a.id); }
    most = Math.max(most, on);
    held = on && game.vehicle.speedMps < Math.min(12, wanted * .4) ? held + 1 / 120 : 0; longestHeld = Math.max(longestHeld, held); caughtWhile = Math.max(caughtWhile, g.pursuit.captureS);
    // Every lane covered by units within a car's length or two of each other, in front of a player on the move: no way through.
    const front = state.ground.filter((a: any) => a.kind === 'police' && a.progressM > g.progressM + 5 && a.progressM < g.progressM + 120), lanes = [...roadAt(g.progressM).lanes, ...(game.route.twoWayAt(g.progressM) ? [twoWayLaneCentres(game.route.sample(g.progressM).width).theirs.at(-1)!] : [])];
    const wall = game.vehicle.speedMps > 6 && front.some((u: any) => lanes.every((lane: number) => front.some((o: any) => Math.abs(o.progressM - u.progressM) < 9 && Math.abs(o.laneOffsetM - lane) < 1.9)));
    shut = wall ? shut + 1 / 120 : 0; longestShut = Math.max(longestShut, shut); if (on) slowest = Math.min(slowest, game.vehicle.speedMps * 3.6);
    if (g.pursuit.stage === 'caught') end = 'caught'; else if (game.vehicle.destroyed) end = 'wreck'; else if (called && !on && !g.pursuit.requestedGroundUnits) end = 'escaped';
    return !!end;
  });
  for (const a of state.ground) if (a.kind === 'police' && hitUnits.has(a.id)) ownCrashes++;
  cost.sort((a, b) => a - b);
  const row = { ...c, want: c.units, noticed, passed, end: end || game.mode, reason: game.mode === 'paused' ? game.pauseReason : undefined, t, units: seen.size, most, longestHeld, longestShut, slowest, caughtWhile, meanKmh: (g.progressM - from) / Math.max(.01, t) * 3.6, impacts: game.physics.impactCount - impacts, resets: recover.mock.calls.length, damagedUnits: ownCrashes, bodies: game.physicalAgents.states.size, stepMs: cost[cost.length >> 1], step95Ms: cost[Math.floor(cost.length * .95)], divided, messages: made.toasts.slice(messages).filter(m => !m.startsWith('Loading')) };
  recover.mockRestore(); for (const part of wall) game.physics.removeObstacle(part); return row;
}
const plan: Case[] | undefined = process.env.CHASE_PLAN ? JSON.parse(process.env.CHASE_PLAN) : undefined, out = process.env.CHASE_MATRIX;
it.skipIf(!plan || !out)('measures the asked cases', async () => { for (const c of plan!) appendFileSync(out!, JSON.stringify(await chase(c)) + '\n'); }, 7_200_000);

/** One pass by a patrol on the freeway, past the current modelled 90 km/h sign, at 150 km/h. */
const pass = (patrol: Case['patrol'], weather: Case['weather'], seconds: number) => chase({ at: 30_000, kmh: 150, level: 'balanced', patrol, weather, seconds });
it.each(['clear', 'rain', 'snow', 'fog'] as const)('a roadside check in %s weather catches a car as it passes, and one behind a wall does not', async weather => {
  const open = await pass('parked', weather, 9); expect(open.passed).toBeGreaterThan(0); expect(Math.abs(open.noticed - open.passed)).toBeLessThan(.1); expect(open.messages.join()).toMatch(/Speeding · 1\d\d km\/h · Limit 90/);
  const hidden = await pass('hidden', weather, 7); expect(hidden.passed).toBeGreaterThan(0); expect(hidden.noticed).toBe(0); expect(hidden.messages).toEqual([]);
}, 120_000);
it('a patrol on the road sees a speeding car later in snow and later still in fog, and its own driving copes with both', async () => {
  const clear = await pass('moving', 'clear', 12), rain = await pass('moving', 'rain', 12), snow = await pass('moving', 'snow', 14), fog = await pass('moving', 'fog', 18);
  expect(clear.noticed).toBeGreaterThan(0); expect(Math.abs(rain.noticed - clear.noticed)).toBeLessThan(1); expect(snow.noticed).toBeGreaterThan(clear.noticed + 1); expect(fog.noticed).toBeGreaterThan(snow.noticed + 1);
  for (const run of [clear, rain, snow, fog]) { expect(run.impacts).toBe(0); expect(run.damagedUnits).toBe(0); }
}, 180_000);
// Before the rolling block (police-tactics.ts) this asked that no unit slowed the car at all. Now they do slow it, and what must hold is
// that the road is never shut from side to side in front of it, that nobody is hit, and that only a driver who never crosses the centre
// line of a two-way road can be brought to a stop here.
it.each([['on the freeway', 30_000, 160, 'clear', 'driving'], ['in the mountains, in snow', 800_000, 110, 'snow', 'caught']] as const)('ten units and more slow the car down and leave a way past %s', async (_where, at, kmh, weather, end) => {
  const run = await chase({ at, kmh, level: 'relentless', weather, units: 12, seconds: 60 });
  // What was driven plays back whole: every unit, through the file a player saves.
  const replay = game.recorder.snapshot(), back = await decodeReplayFile(await encodeReplayFile(replay), replay.datasetId, replay.routeHash), police = (frames: any[]) => Math.max(...frames.map(f => f.vehicles.filter((v: any) => v.actorKind === 'police').length));
  expect(back.frames.length).toBe(replay.frames.length); expect(police(back.frames)).toBeGreaterThanOrEqual(8); expect(back.frames).toEqual(replay.frames);
  expect(run.most).toBeGreaterThanOrEqual(10); expect(run.end, run.reason).toBe(end); expect(run.slowest).toBeLessThan(kmh * .95); expect(run.longestShut).toBeLessThan(1); expect(run.impacts).toBe(0); expect(run.damagedUnits).toBe(0);
}, 180_000);
it('the same record brings more units sooner at each harder setting', async () => {
  const [relaxed, balanced, relentless] = [await chase({ at: 100_000, kmh: 170, level: 'relaxed', units: 6, seconds: 32 }), await chase({ at: 100_000, kmh: 170, level: 'balanced', units: 6, seconds: 32 }), await chase({ at: 100_000, kmh: 170, level: 'relentless', units: 6, seconds: 32 })];
  expect(balanced!.most).toBeGreaterThan(relaxed!.most); expect(relentless!.most).toBeGreaterThan(balanced!.most); for (const run of [relaxed, balanced, relentless]) expect(run!.impacts).toBe(0);
}, 180_000);
