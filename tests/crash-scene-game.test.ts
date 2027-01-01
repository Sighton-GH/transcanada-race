// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';
import { createPursuit } from '../src/ai/pursuit';
import { createTraffic } from '../src/ai/traffic';
import type { WorldGroundActor } from '../src/ai/world-actors';
import { crossSection } from '../src/world/carriageway';
import { drive, driver, placeAt, realGame, rendererStub } from './support/real-game';

const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; setPlaybackHold() {} update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} dispose = async () => undefined; } }));

// G06/G11: a wrecked car beside a busy freeway, with the player stopped on the shoulder behind it. Police, ambulance, fire
// engine and tow truck come through the traffic, work off the lanes, and take the wreck away; nobody is left standing behind them.
it('plays a crash scene to its end: help comes, the wreck is taken away and the road is free again', async () => {
  mocks.create.mockImplementation(async (_canvas, route) => rendererStub(route)); vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const { game, errors } = await realGame();
  game.ui.startOptions(game.vehicle);
  for (const [id, value] of [['#start-mode', 'free-drive'], ['#start-rivals', 'off']] as const) { const s = document.querySelector<HTMLSelectElement>(id)!; s.value = value; s.dispatchEvent(new Event('change', { bubbles: true })); }
  const random = vi.spyOn(crypto, 'getRandomValues').mockImplementation(into => { (into as Uint8Array).fill(31); return into; });
  await game.action('begin'); random.mockRestore();
  const start = game.snapshot(); start.campaign.traffic = Object.assign(createTraffic(78), { density: .5 }); start.campaign.police = true;
  Object.assign(start.campaign.weather, { kind: 'clear', target: 'clear', intensity: 0, wetness: 0, fog: .03, nextChangeS: 1e9 });
  vi.spyOn(game, 'snapshot').mockImplementationOnce(() => start);
  const edge = crossSection(game.route.sample(45_000).width).pavedRightM - 1.2;
  await placeAt(game, 45_000, { speed: 0, lane: edge }); driver(game, 0, () => edge, undefined, true);
  const g = game.campaign, state = () => g.worldActors.ground as WorldGroundActor[]; g.pursuit = createPursuit('balanced');
  let wreck: WorldGroundActor | undefined, at = 0, carriedS = 0, goneS = 0; const early: string[] = [], slots = new Set<number>(), still = new Map<string, number>(); let longest = 0, whose = '';
  const look = (i: number) => {
    if (i % 60) return false;
    if (!wreck) {
      wreck = state().find(a => a.kind === 'civilian' && a.model === 'sedan' && a.direction > 0 && a.progressM > 45_010 && a.progressM < 45_060 && game.physicalAgents.states.has(a.id));
      if (wreck) { wreck.vehicle.damage.structure = .5; at = g.elapsedS; }
      return false;
    }
    const t = g.elapsedS - at, truck = state().find(a => a.id === wreck!.vehicle.carriedBy);
    for (const a of state()) {
      if (a.crew && Math.abs(a.progressM - wreck.progressM) < 60) slots.add(a.crew.slot);
      // Nobody gets out in a queue on the way there.
      if (a.crew && a.vehicle.outside && Math.abs(a.progressM - wreck.progressM) > 90) early.push(`${a.crew.slot} at ${a.progressM.toFixed(0)}`);
      if (a.kind !== 'civilian' || a.crew || a.incident || a.direction < 0 || Math.abs(a.progressM - 45_100) > 400) continue;
      const stood = a.vehicle.speedMps < .5 ? (still.get(a.id) ?? 0) + .5 : 0; still.set(a.id, stood); if (stood > longest) { longest = stood; whose = `${a.id} ${a.model} at ${a.progressM.toFixed(0)} after ${t.toFixed(0)} s`; }
    }
    if (truck && !carriedS) carriedS = t;
    if (truck && truck.vehicle.loading === 1 && truck.vehicle.speedMps > 8) goneS = t;
    return goneS > 0;
  };
  // The drive waits for every piece of road that is on its way: what happens never depends on how fast this computer loads.
  const loading = () => (game as unknown as { handoffRequest: { inFlight: boolean } | null }).handoffRequest?.inFlight;
  for (let n = 0; n < 120 * 250 && !goneS; n += 60) { await drive(game, 60, i => look(n + i)); while (loading()) await new Promise(done => setTimeout(done, 2)); }
  expect(errors).toEqual([]); expect([...slots].sort()).toEqual([0, 1, 2, 3]); expect(early).toEqual([]);
  expect(carriedS).toBeGreaterThan(60); expect(goneS).toBeGreaterThan(carriedS + 13); expect(goneS).toBeLessThan(235);
  expect(longest, whose).toBeLessThan(60);
}, 900_000);
