// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest';
import { createVehicleState, getVehicleDefinition } from '../src/vehicles';
import { drive, placeAt, realGame, rendererStub } from './support/real-game';

// Drives through the real game class (tests/support/real-game.ts); nothing here is drawn or heard.
const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; setPlaybackHold() {} update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} async dispose() {} } }));
beforeEach(() => {
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

it('holds a car at 400 km/h, on its wheels or in the air, at the edge of the map with ground under it', async () => {
  const { game, errors, toasts } = await realGame(), route = game.route;
  game.ui.startOptions(game.vehicle); document.querySelector<HTMLSelectElement>('#start-mode')!.value = 'free-drive';
  await game.action('begin');
  // The woods out here stop a car before it gets to the edge; this is about the edge itself.
  vi.spyOn(game.physics.land, 'update').mockImplementation(() => undefined);
  // Behind the start, beside the freeway, and where the loaded ground ends soonest on either side.
  for (const [at, turn] of [[5, Math.PI], [45_000, Math.PI / 2], [45_000, -Math.PI / 2], [394_450, Math.PI / 2], [721_100, -Math.PI / 2]] as const) for (const up of [.5, 40]) {
    game.vehicle = createVehicleState(getVehicleDefinition(game.vehicle.definitionId), { ...game.vehicle.position });
    await placeAt(game, at, { speed: 0, rivalGapM: 9000 });
    const v = game.vehicle, p = route.sample(at), h = p.heading + turn, off = game.mapEdge.edgeM(at) - 60, x = p.x + Math.sin(h) * off, z = p.z + Math.cos(h) * off;
    const ground = game.physics.groundAt(x - game.physics.origin.x, z - game.physics.origin.z);
    expect(ground, `ground at ${at}`).toBeDefined();
    v.position = { x, y: ground + game.physics.origin.y + up + getVehicleDefinition(v.definitionId).cogHeightM, z }; v.heading = h; v.rotation = { x: 0, y: Math.sin(h / 2), z: 0, w: Math.cos(h / 2) }; v.speedMps = 111;
    game.physics.setVehicle(v); toasts.length = 0; game.input.sample = () => ({ throttle: 1, brake: 0, steer: 0, nitro: false });
    let over = -Infinity, bare = 0, warned = false;
    await drive(game, 120 * 6, () => {
      const near = route.project(game.vehicle.position.x, game.vehicle.position.z), b = game.physics.body.translation();
      over = Math.max(over, near.distance - game.mapEdge.edgeM(near.chainage)); warned ||= game.nearEdge; if (game.physics.groundAt(b.x, b.z) === undefined) bare++;
    });
    expect(over, `${at} m, ${up} m up`).toBeLessThan(.5); expect(warned).toBe(true); expect(bare).toBe(0);
    expect(toasts.filter(t => t.includes('No terrain'))).toEqual([]);
  }
  expect(errors).toEqual([]);
  await game.dispose();
}, 240_000);
