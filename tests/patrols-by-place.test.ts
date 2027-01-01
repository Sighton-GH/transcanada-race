// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { trafficPerKm } from '../src/ai/traffic-density';
import { createWorldActors } from '../src/ai/world-actors';
import { realGame, rendererStub } from './support/real-game';

// G11/G17: how many patrols and roadside checks a drive meets, place by place, over the whole route: the game's own dispatcher
// with its real road, lanes and rules on where a car may stand, asked every 50 m. Only driving there is left out.
const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; setPlaybackHold() {} update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} dispose = async () => undefined; } }));
let made: Awaited<ReturnType<typeof realGame>>, game: any;
beforeEach(async () => { mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route)); if (!game) { localStorage.clear(); made = await realGame(); game = made.game; } }, 60_000);
afterEach(() => { expect(made.errors).toEqual([]); vi.restoreAllMocks(); });
const KINDS = ['city', 'valley', 'town', 'country'] as const;
/** What a place is like, by its traffic. */
const kindAt = (m: number): typeof KINDS[number] => { const cars = trafficPerKm(m); return cars >= 30 ? 'city' : cars >= 18 ? 'valley' : cars >= 6 ? 'town' : 'country'; };

it('meets more patrols in the city and the towns than on open road, and finds room for checks, over all 944 km', async () => {
  await game.action('new'); await game.action('begin'); const { route, campaign: c, worldActors } = game, body = game.physics.state, home = { ...body.position };
  const km = Object.fromEntries(KINDS.map(k => [k, 0])), met = Object.fromEntries(KINDS.map(k => [k, 0])), parked = Object.fromEntries(KINDS.map(k => [k, 0])); let longest = 0, oncoming = 0;
  for (const seed of [1, 2, 3]) {
    const state = createWorldActors(seed); state.nextDispatchS = 0; let last = 0; c.worldActors = state;
    for (let m = 1500; m < route.length - 1500; m += 50) {
      const p = route.sample(m); Object.assign(body.position, { x: p.x, y: p.y + 1, z: p.z }); body.speedMps = 40; c.progressM = m; state.elapsedS += 50 / 40; game.updateRouteMetadata?.();
      const from = state.serial; km[kindAt(m)]! += .05; worldActors.spawnPolice(c, state, { playerProgressM: m, elapsedS: state.elapsedS, routeMetadata: game.raceRouteMetadata(m), environment: { grip: 1 } });
      if (state.serial > from) { const unit = state.ground.at(-1)!, kind = kindAt(unit.progressM); met[kind]!++; if (unit.parked) parked[kind]!++; if (unit.direction < 0) oncoming++; longest = Math.max(longest, m - last); last = m; }
      while (state.ground.length) { const actor = state.ground.pop()!; worldActors.registered.delete(actor.id); worldActors.coordinator.unregisterActor(actor.id); }
    }
  }
  Object.assign(body.position, home); const per100 = (kind: string, of = met) => of[kind]! / km[kind]! * 100, table = Object.fromEntries(KINDS.map(k => [k, { km: Math.round(km[k]! / 3), per100km: +per100(k).toFixed(1), checksPer100km: +per100(k, parked).toFixed(1) }]));
  if (process.env.PATROL_TABLE) console.info(JSON.stringify({ table, longestKm: longest / 1000, oncoming }));
  expect(per100('city'), JSON.stringify(table)).toBeGreaterThan(per100('valley') * 1.8); expect(per100('town')).toBeGreaterThan(per100('country') * 2.5); expect(per100('valley')).toBeGreaterThan(per100('country') * 2);
  // Nowhere is without any: open road still has one every 32 km or so, and never a gap of more than 75 km.
  expect(per100('country')).toBeGreaterThan(2); expect(longest).toBeLessThan(75_000); for (const kind of KINDS) expect(parked[kind], kind).toBeGreaterThan(0);
  c.worldActors = undefined; await game.dispose();
}, 240_000);
