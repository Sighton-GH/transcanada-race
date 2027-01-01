// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';
import { createTraffic } from '../src/ai/traffic';
import { drive, driver, placeAt, realGame, rendererStub } from './support/real-game';

const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; setPlaybackHold() {} update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} dispose = async () => undefined; } }));

// An oncoming car's place could stay behind for good where it began to be led along the road: others then queued for a car that was long gone.
it('knows where every car on the other side is while they pass, and none of them crashes over it', async () => {
  mocks.create.mockImplementation(async (_canvas, route) => rendererStub(route)); vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const { game, errors } = await realGame();
  game.ui.startOptions(game.vehicle);
  for (const [id, value] of [['#start-mode', 'free-drive'], ['#start-rivals', 'off']] as const) { const s = document.querySelector<HTMLSelectElement>(id)!; s.value = value; s.dispatchEvent(new Event('change', { bubbles: true })); }
  await game.action('begin');
  const start = game.snapshot(); start.campaign.traffic = Object.assign(createTraffic(78), { density: .5 }); delete start.campaign.police;
  vi.spyOn(game, 'snapshot').mockImplementationOnce(() => start);
  await placeAt(game, 45_000, { speed: 0, lane: 5.3 }); driver(game, 0, () => 10.5, undefined, true);
  let seen = 0, off = 0;
  await drive(game, 120 * 34, i => {
    if (i % 60) return false;
    for (const a of game.campaign.worldActors.ground) if (a.kind === 'civilian' && a.direction < 0) {
      const { x, z } = a.vehicle.position; seen++;
      off = Math.max(off, Math.abs(game.route.project(x, z, a.progressM, 1500).chainage - a.progressM));
    }
    return false;
  });
  expect(errors).toEqual([]); expect(seen).toBeGreaterThan(300); expect(off).toBeLessThan(8);
}, 240_000);
