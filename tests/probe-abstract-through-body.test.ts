// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';
import { createTraffic } from '../src/ai/traffic';
import type { WorldGroundActor } from '../src/ai/world-actors';
import { getVehicleDefinition } from '../src/vehicles';
import { drive, driver, placeAt, realGame, rendererStub } from './support/real-game';

const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} dispose = async () => undefined; } }));

/**
 * Probe: does traffic with no body drive through a car that has one? The abstract layer brakes only for the player, which the
 * campaign passes in as its one obstacle, so a rival, a police unit or a promoted civilian standing in a lane is invisible to the
 * abstract cars in that lane. This counts the pairs that overlap for longer than one sample, which is a pass-through rather than a
 * single frame of contact.
 */
async function boot(seed: number, at: number, offset: number) {
  mocks.create.mockImplementation(async (_canvas: HTMLCanvasElement, route: Parameters<typeof rendererStub>[0]) => rendererStub(route)); vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const { game, errors } = await realGame();
  game.ui.startOptions(game.vehicle);
  for (const [id, value] of [['#start-mode', 'free-drive'], ['#start-rivals', 'on']] as const) { const s = document.querySelector<HTMLSelectElement>(id)!; s.value = value; s.dispatchEvent(new Event('change', { bubbles: true })); }
  await game.action('begin');
  const start = game.snapshot(); start.campaign.traffic = Object.assign(createTraffic(seed), { density: .5 }); delete start.campaign.police;
  vi.spyOn(game, 'snapshot').mockImplementationOnce(() => start);
  await placeAt(game, at, { speed: 0, lane: offset }); driver(game, 0, () => offset, undefined, true);
  return { game, errors };
}

it('probe: abstract traffic through a car with a body', async () => {
  const { game, errors } = await boot(41, 45_000, 1.8);
  const seen = new Map<string, number>(); let overlaps = 0, worst = 0, samples = 0;
  const pairs: string[] = [];
  await drive(game, 1500, i => {
    if (i % 6) return false;
    samples++;
    // A promoted car keeps its abstract id, so the bodies' ids are the managed set.
    const actors = game.campaign.worldActors.ground, managed = new Set(actors.map((actor: WorldGroundActor) => actor.id));
    for (const agent of game.campaign.traffic.agents) {
      if (managed.has(agent.id)) continue;
      for (const actor of actors) {
        if (actor.lane !== agent.lane || actor.direction !== agent.direction) continue;
        const half = (agent.lengthM + getVehicleDefinition(actor.vehicle.definitionId).lengthM) / 2;
        const gap = Math.abs(actor.progressM - agent.progressM);
        if (gap > half - .5) continue;
        const key = `${actor.id}/${agent.id}`;
        seen.set(key, (seen.get(key) ?? 0) + 1);
        // One sample is a touch; two in a row is a car that kept going through.
        if (seen.get(key)! === 2) { overlaps++; if (pairs.length < 6) pairs.push(key); }
        worst = Math.max(worst, half - gap);
      }
    }
    return false;
  });
  const summary = JSON.stringify({ probe: 'abstract through a body', samples, overlaps, worst: +worst.toFixed(2), pairs, errors });
  console.log(summary);
  expect(errors).toEqual([]);
  expect(overlaps, summary).toBe(0);
}, 240_000);
