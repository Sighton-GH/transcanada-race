// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { beforeEach, expect, it, vi } from 'vitest';
import { Coaster, needsPhysics } from '../src/ai/far-traffic';
import { createVehicleState } from '../src/vehicles';
import { LocalFrame, geodesicDistance } from '../src/world/geodesy';
import { WorldRoute, type RouteCoordinate } from '../src/world/route';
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
async function started(seed?: number) {
  const made = await realGame(), { game } = made, drawn = seed === undefined ? null : vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation((into: any) => into.fill(seed));
  game.ui.startOptions(game.vehicle); await game.action('begin'); drawn?.mockRestore(); if (seed !== undefined) expect(game.campaign.seed).toBe(seed); game.settings.cornerAssist = false;
  return made;
}

const turned = (a: any, b: any) => 2 * Math.acos(Math.min(1, Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w)));
/** Kept the same so that the counts below hold: any other seed drives as smoothly, with a few more or fewer changes. */
const SEED = 3;
const seen = { on: 0, off: 0, jumpM: 0, turnRad: 0, coastJumpM: 0, coastTurnRad: 0, settleMps: 0, share: 0, ticks: 0 };
/** Every tick: how far each vehicle is from where its speed took it, and how much it tilts, when it changes over and on its way without a body; then how its body settles. */
async function watch(game: any, ticks: number) {
  const last = new Map<string, any>(), woke = new Map<string, any>();
  let clock = -1;
  await drive(game, ticks, () => {
    // Nothing moves in a step that waits for the road ahead to load.
    if (game.campaign.elapsedS === clock) return; clock = game.campaign.elapsedS;
    const agents = game.physicalAgents, coasters = agents.coasters as Map<string, unknown>; let all = 0;
    for (const actor of game.campaign.worldActors.ground) {
      const s = agents.states.get(actor.id); if (actor.kind !== 'civilian' || !s) { last.delete(actor.id); continue; } all++;
      const now = { x: s.position.x, y: s.position.y, z: s.position.z, q: { ...s.rotation }, v: s.speedMps, on: coasters.has(actor.id) }, was = last.get(actor.id); last.set(actor.id, now);
      if (was && (now.on || was.on)) {
        const jumpM = Math.abs(Math.hypot(now.x - was.x, now.y - was.y, now.z - was.z) - was.v / 120), turnRad = turned(now.q, was.q);
        if (now.on !== was.on) { seen[now.on ? 'on' : 'off']++; if (!now.on) woke.set(actor.id, { left: 90, y: s.verticalSpeedMps }); seen.jumpM = Math.max(seen.jumpM, jumpM); seen.turnRad = Math.max(seen.turnRad, turnRad); }
        else { seen.coastJumpM = Math.max(seen.coastJumpM, jumpM); seen.coastTurnRad = Math.max(seen.coastTurnRad, turnRad); }
      }
      const w = woke.get(actor.id); if (w) { seen.settleMps = Math.max(seen.settleMps, Math.abs(s.verticalSpeedMps)); if (--w.left < 0) woke.delete(actor.id); }
    }
    seen.share += coasters.size / Math.max(1, all); seen.ticks++;
  });
}
it('moves traffic with nobody near along its lane, and gives it its body back without a jump', async () => {
  const { game } = await started(SEED);
  for (const [km, speed] of [[45, 60], [172, 30], [498, 45]] as const) { await placeAt(game, km * 1000, { speed, rivalGapM: 9000 }); driver(game, speed, () => 1.8, undefined, true); await watch(game, 120 * 25); }
  await game.dispose();
  expect(seen.on).toBeGreaterThan(15); expect(seen.off).toBeGreaterThan(15); expect(seen.share / seen.ticks).toBeGreaterThan(.6);
  // Centimetres and hundredths of a degree, 80 m away or more; then a wheel's travel to settle on the real surface.
  expect(seen.jumpM).toBeLessThan(.06); expect(seen.turnRad).toBeLessThan(.002); expect(seen.settleMps).toBeLessThan(.7);
  // And never a jump on the way: the road's direction changes in steps at its surveyed points, theirs may not.
  expect(seen.coastJumpM).toBeLessThan(.06); expect(seen.coastTurnRad).toBeLessThan(.002);
}, 240_000);
it('goes round the corners of a surveyed road without a step, at its own speed, on either side of the road', () => {
  // A point every 25 m, where the road turns 1.4 degrees and changes its slope by 1%: sharper than most of the real one.
  const origin = { lat: 49.3, lon: -123.1, height: 0 }, frame = new LocalFrame(origin), points: RouteCoordinate[] = []; let chainage = 0, x = 0, y = 0, z = 0, heading = 0;
  for (let i = 0; i <= 60; i++) {
    if (i) { heading += i < 20 ? .024 : i < 40 ? -.024 : 0; x += Math.sin(heading) * 25; z += Math.cos(heading) * 25; y += i % 2 ? .25 : 0; }
    const at = frame.toGlobal({ x, y, z }); if (i) chainage += geodesicDistance(points.at(-1)!, at); points.push({ ...at, chainage, width: 9, sourceId: 'synthetic-corner-fixture' });
  }
  const route = new WorldRoute({ schemaVersion: 1, id: 'synthetic-corners', title: 'Synthetic corner fixture', fullRouteComplete: false, elevationStatus: 'test fixture', sourceIds: ['synthetic-corner-fixture'], origin, points, undivided: true });
  const level = (h: number) => ({ x: 0, y: Math.sin(h / 2), z: 0, w: Math.cos(h / 2) });
  for (const [direction, offsetM, speedMps, laneM] of [[1, 2, 28, 2], [-1, -2, 25, -2], [-1, -13, 25, -13], [-1, -26, 28, -26], [1, 2, 28, 5.6], [1, 2, 3, 5.6]] as const) {
    const fromM = direction > 0 ? 101.3 : route.length - 101.3, at = route.sample(fromM), state = createVehicleState('traffic-sedan', { x: at.x + Math.cos(at.heading) * offsetM, y: at.y + .5, z: at.z - Math.sin(at.heading) * offsetM });
    state.heading = at.heading + (direction > 0 ? 0 : Math.PI); state.rotation = level(state.heading); state.speedMps = speedMps;
    const coaster = new Coaster(state, route, fromM, direction, 0, level); let was = structuredClone(state), aside = 0, jumpM = 0, turnRad = 0;
    for (let i = 0; i < 120 * Math.min(40, 1200 / speedMps); i++) {
      coaster.move(state, laneM, 1 / 120); aside = Math.max(aside, Math.abs(coaster.offsetM - offsetM));
      jumpM = Math.max(jumpM, Math.abs(Math.hypot(state.position.x - was.position.x, state.position.y - was.position.y, state.position.z - was.position.z) - speedMps / 120)); turnRad = Math.max(turnRad, turned(state.rotation, was.rotation)); was = structuredClone(state);
    }
    const what = `${direction} ${offsetM} at ${speedMps} m/s to ${laneM}`;
    expect(jumpM, what).toBeLessThan(.02); expect(turnRad, what).toBeLessThan(.002); expect(aside, what).toBeLessThan(Math.abs(laneM - offsetM) + .3); expect(Math.abs(coaster.offsetM - laneM), what).toBeLessThan(.1);
  }
});
it('keeps oncoming traffic on its own carriageway where a two-way road is divided for a while', async () => {
  const { game } = await started(); let beyond = 0, crossed = 0, met = 0; const wrong = new Set<string>(), hurt = new Set<string>(), ghosts = new Set<string>(), sideOf = new Map<string, number>();
  // The divided stretches west and east of Kamloops, and Golden: into one, and out of one. At km 584.6 the median is narrow: its inner lane lies 7.5 m out.
  for (const [km, speed] of [[432.89, 25], [540.5, 25], [801.9, 25], [584.5, 25]] as const) {
    await placeAt(game, km * 1000, { speed, rivalGapM: 9000, seed: 7 }); game.promoteGrid(); driver(game, speed, () => 1.8, undefined, true); sideOf.clear();
    await drive(game, 120 * 30, i => {
      if (i % 12) return;
      for (const actor of game.campaign.worldActors.ground) {
        const { direction, progressM, vehicle } = actor; if (direction > 0 || !game.physicalAgents.states.has(actor.id)) continue;
        const share = game.route.dividedShare(progressM), at = game.route.project(vehicle.position.x, vehicle.position.z, progressM, 60).lateral;
        // The player can touch it on its way across too: there is one pavement between the two roads.
        if (share > 0 && share < 1 && Math.abs(progressM - game.campaign.progressM) < 50 && game.physicalAgents.coasters.has(actor.id)) ghosts.add(`${km} ${actor.id} at ${progressM.toFixed(0)}`); if (share > 0 && share < 1 && Math.abs(progressM - game.campaign.progressM) < 50) met++;
        if (vehicle.damage.structure > .01) hurt.add(`${km} ${actor.id} at ${progressM.toFixed(0)}`);
        if (share === 1 && progressM > 0) { if (at > (km === 584.5 ? -6 : -9)) wrong.add(`${km} ${actor.id} ${at.toFixed(1)} at ${progressM.toFixed(0)}`); else beyond++; } else if (share === 0 && at < -4 && game.route.dividedShare(progressM + 60) === 0) wrong.add(`${km} ${actor.id} ${at.toFixed(1)} at ${progressM.toFixed(0)}`);
        const was = sideOf.get(actor.id); if (was !== undefined && (share === 0 || share === 1) && was !== share) crossed++; if (share === 0 || share === 1) sideOf.set(actor.id, share);
      }
    });
  }
  await game.dispose();
  expect(beyond).toBeGreaterThan(500); expect(crossed).toBeGreaterThan(4); expect([...wrong]).toEqual([]); expect([...hurt]).toEqual([]); expect(met).toBeGreaterThan(5); expect([...ghosts]).toEqual([]);
}, 240_000);
it('gives a vehicle its full physics near the player, on the way to it, and near racers and police', () => {
  const player = { progressM: 1000, lateralM: 2, speedMps: 30 }, car = (at: number, o: object = {}) => ({ progressM: at, lateralM: 2, alongMps: 25, across: false, separationM: Math.abs(at - 1000), ...o });
  expect(needsPhysics(car(1150), player, [], true)).toBe(true); expect(needsPhysics(car(1300), player, [], true)).toBe(false);
  // At 400 km/h it meets this one within two seconds; one coming the other way sooner still.
  expect(needsPhysics(car(1165 + 80), { ...player, speedMps: 111 }, [], true)).toBe(false); expect(needsPhysics(car(1205), { ...player, speedMps: 130 }, [], true)).toBe(true);
  expect(needsPhysics(car(1260, { alongMps: -25, lateralM: -2 }), { ...player, speedMps: 111 }, [], true)).toBe(true);
  // Beyond a median nobody can reach it, but it is looked at closely when it goes by.
  expect(needsPhysics(car(1150, { across: true, lateralM: -26, alongMps: -25 }), player, [], true)).toBe(false); expect(needsPhysics(car(1070, { across: true, lateralM: -26, alongMps: -25 }), player, [], true)).toBe(true);
  // A racer bearing down on it out there.
  const racer = { progressM: 1500, lateralM: 1, speedMps: 90 };
  expect(needsPhysics(car(1600), player, [racer], true)).toBe(true); expect(needsPhysics(car(1700), player, [racer], true)).toBe(false);
  // It keeps its body a little longer than it waits to get it back.
  expect(needsPhysics(car(1220), player, [], false)).toBe(true); expect(needsPhysics(car(1220), player, [], true)).toBe(false);
});
