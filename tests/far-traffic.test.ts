// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { beforeEach, expect, it, vi } from 'vitest';
import { needsPhysics } from '../src/ai/far-traffic';
import { drive, driver, placeAt, realGame, rendererStub } from './support/real-game';

// Whole drives through the real game class (tests/support/real-game.ts); nothing here is drawn or heard.
const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} async dispose() {} } }));
beforeEach(() => {
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
async function started(store?: any) {
  const made = await realGame(store), { game } = made;
  game.ui.startOptions(game.vehicle); await game.action('begin'); game.settings.cornerAssist = false;
  return made;
}


const seen = { on: 0, off: 0, jumpM: 0, turnRad: 0, settleMps: 0, share: 0, ticks: 0 };
/** Every tick: how far each vehicle is from where its speed took it, and how much it tilts, when it changes over; then how its body settles. */
async function watch(game: any, ticks: number) {
  const last = new Map<string, any>(), woke = new Map<string, any>();
  await drive(game, ticks, () => {
    const agents = game.physicalAgents, coasters = agents.coasters as Map<string, unknown>; let all = 0;
    for (const actor of game.campaign.worldActors.ground) {
      const s = agents.states.get(actor.id); if (actor.kind !== 'civilian' || !s) { last.delete(actor.id); continue; } all++;
      const now = { x: s.position.x, y: s.position.y, z: s.position.z, q: { ...s.rotation }, v: s.speedMps, on: coasters.has(actor.id) }, was = last.get(actor.id); last.set(actor.id, now);
      if (was && was.on !== now.on) {
        seen[now.on ? 'on' : 'off']++; if (!now.on) woke.set(actor.id, { left: 90, y: s.verticalSpeedMps });
        seen.jumpM = Math.max(seen.jumpM, Math.abs(Math.hypot(now.x - was.x, now.y - was.y, now.z - was.z) - was.v / 120));
        seen.turnRad = Math.max(seen.turnRad, 2 * Math.acos(Math.min(1, Math.abs(now.q.x * was.q.x + now.q.y * was.q.y + now.q.z * was.q.z + now.q.w * was.q.w))));
      }
      const w = woke.get(actor.id); if (w) { seen.settleMps = Math.max(seen.settleMps, Math.abs(s.verticalSpeedMps)); if (--w.left < 0) woke.delete(actor.id); }
    }
    seen.share += coasters.size / Math.max(1, all); seen.ticks++;
  });
}
it('moves traffic with nobody near along its lane, and gives it its body back without a jump', async () => {
  const { game } = await started();
  for (const [km, speed] of [[45, 60], [172, 30], [498, 45]] as const) { await placeAt(game, km * 1000, { speed, rivalGapM: 9000 }); driver(game, speed, () => 1.8, undefined, true); await watch(game, 120 * 25); }
  await game.dispose();
  expect(seen.on).toBeGreaterThan(15); expect(seen.off).toBeGreaterThan(15); expect(seen.share / seen.ticks).toBeGreaterThan(.6);
  // Centimetres and hundredths of a degree, 80 m away or more; then a wheel's travel to settle on the real surface.
  expect(seen.jumpM).toBeLessThan(.06); expect(seen.turnRad).toBeLessThan(.002); expect(seen.settleMps).toBeLessThan(.7);
}, 90_000);
it('keeps oncoming traffic on its own carriageway where a two-way road is divided for a while', async () => {
  const { game } = await started(); let beyond = 0, crossed = 0; const wrong = new Set<string>(), hurt = new Set<string>(), sideOf = new Map<string, number>();
  // The divided stretches west and east of Kamloops, and Golden: into one, and out of one.
  for (const [km, speed] of [[436, 25], [488.8, 25], [801.9, 25]] as const) {
    await placeAt(game, km * 1000, { speed, rivalGapM: 9000, seed: 7 }); game.promoteGrid(); driver(game, speed, () => 1.8, undefined, true); sideOf.clear();
    await drive(game, 120 * 30, i => {
      if (i % 12) return;
      for (const actor of game.campaign.worldActors.ground) {
        const { direction, progressM, vehicle } = actor; if (direction > 0 || !game.physicalAgents.states.has(actor.id)) continue;
        const share = game.route.dividedShare(progressM), at = game.route.project(vehicle.position.x, vehicle.position.z, progressM, 60).lateral;
        if (vehicle.damage.structure > .01) hurt.add(`${km} ${actor.id} at ${progressM.toFixed(0)}`);
        if (share === 1 && progressM > 0) { if (at > -9) wrong.add(`${km} ${actor.id} ${at.toFixed(1)} at ${progressM.toFixed(0)}`); else beyond++; } else if (share === 0 && at < -4 && game.route.dividedShare(progressM + 60) === 0) wrong.add(`${km} ${actor.id} ${at.toFixed(1)} at ${progressM.toFixed(0)}`);
        const was = sideOf.get(actor.id); if (was !== undefined && (share === 0 || share === 1) && was !== share) crossed++; if (share === 0 || share === 1) sideOf.set(actor.id, share);
      }
    });
  }
  await game.dispose();
  expect(beyond).toBeGreaterThan(500); expect(crossed).toBeGreaterThan(4); expect([...wrong]).toEqual([]); expect([...hurt]).toEqual([]);
}, 90_000);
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
