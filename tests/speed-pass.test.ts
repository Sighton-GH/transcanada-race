/** Work that is done less often or found faster than before (docs/STATUS.md, speed pass) has to come to the same answers. */
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { shortened } from '../src/race/replay';
import { checkReadyNowAndThen } from '../src/render/ready-check';
import { createVehicleState, IDLE_INPUT } from '../src/vehicles';
import { carriagewayLayout } from '../src/world/carriageway';
import { loadRaceWorld } from '../src/world/race-world';
import { raceWorldFetch } from './support/race-world-fetch';

const engines: NullEngine[] = [], worlds: PhysicsWorld[] = [];
afterEach(() => { for (const engine of engines.splice(0)) engine.dispose(); for (const world of worlds.splice(0)) world.dispose(); });
const flat = { positions: new Float32Array([-200, 0, -200, 200, 0, -200, 200, 0, 900, -200, 0, 900]), indices: new Uint32Array([0, 2, 1, 0, 3, 2]) };

describe('finding a place on the road', () => {
  it('gives the station pair that a search through the whole route gives, at every station and between', { timeout: 60_000 }, async () => {
    const { route } = await loadRaceWorld(raceWorldFetch()), points = route.points, length = route.length;
    const check = (chainage: number) => {
      const s = Math.max(points[0]!.chainage, Math.min(chainage, length)); let low = 0, high = points.length - 1;
      while (high - low > 1) { const mid = (low + high) >>> 1; if (points[mid]!.chainage <= s) low = mid; else high = mid; }
      const a = points[low]!, b = points[high]!, t = (s - a.chainage) / (b.chainage - a.chainage), got = route.sample(chainage);
      if (got.x !== a.x + (b.x - a.x) * t || got.y !== a.y + (b.y - a.y) * t || got.width !== a.width + (b.width - a.width) * t || got.heading !== Math.atan2(b.x - a.x, b.z - a.z)) throw new Error(`Another place at ${chainage}`);
    };
    for (const point of points) { check(point.chainage); check(point.chainage + .001); check(point.chainage - .001); }
    for (let i = 0; i < 50_000; i++) check(i * length / 50_000 + .37);
    for (const chainage of [-5, 0, length, length + 5]) check(chainage);
  });
  it('lays a carriageway of one width out once, and nobody can change it for the others', () => {
    const one = carriagewayLayout(12.8); expect(carriagewayLayout(12.8)).toBe(one); expect(one.lanes).toBe(3);
    expect(() => { (one.dividersM as number[]).push(1); }).toThrow(); expect(() => { (one as { lanes: number }).lanes = 9; }).toThrow();
    for (let i = 0; i < 3000; i++) carriagewayLayout(7 + i / 500); expect(carriagewayLayout(12.8)).toEqual(one);
  });
});

it('copies a replay frame as writing and reading its JSON did, and counts the same bytes', () => {
  const whole = new Set(['timeS', 'worldUtcMs', 'skyUtcMs', 'progressM']), encoder = new TextEncoder();
  const old = (frame: unknown) => { const text = JSON.stringify(frame, (key, value: unknown) => typeof value !== 'number' || whole.has(key) ? value : Math.round(value * 1e4) / 1e4); return { copy: JSON.parse(text) as unknown, bytes: encoder.encode(text).byteLength }; };
  let seed = 3; const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
  const numbers = [0, -0, 1, -1, .5, 1e-7, -1e-7, .00005, 9.99995, 99999.99996, 123456.7891, -943_900.25, NaN, Infinity];
  for (let i = 0; i < 4000; i++) {
    const n = () => random() < .2 ? numbers[Math.floor(random() * numbers.length)]! : (random() - .5) * 10 ** (random() * 9 - 2);
    const frame = { timeS: i / 10 + random() * 1e-9, progressM: n(), none: undefined, off: null, on: random() < .5, name: ['police "7"', 'plain', 'École\n', ''][i % 4], list: Array.from({ length: i % 4 }, n), empty: {}, vehicles: [{ id: 'a', x: n(), sound: { rpm: n() }, gone: undefined }, { id: 'b', x: n() }] };
    const size = { bytes: 0 }, copy = shortened(frame, '', size), was = old(frame);
    expect(copy).toEqual(was.copy); expect(size.bytes).toBe(was.bytes);
  }
});

it('asks Babylon now and then which shader a mesh needs while nothing changes, and at once when something does', () => {
  const engine = new NullEngine(); engines.push(engine); const scene = new Scene(engine), box = MeshBuilder.CreateBox('box', { size: 1 }, scene), camera = new FreeCamera('eye', new Vector3(0, 0, -10), scene), material = new StandardMaterial('paint', scene);
  // The full look, as Babylon notes its outcome; the engine without a screen never finishes a shader.
  box.isVisible = false; let looks = 0, ready = true; const babylon = StandardMaterial.prototype.isReadyForSubMesh;
  StandardMaterial.prototype.isReadyForSubMesh = function (_mesh, _part, instances = false) { looks++; defines.isDirty = false; wrapper._wasPreviouslyReady = ready; wrapper._wasPreviouslyUsingInstances = instances; return ready; };
  const defines: { isDirty: boolean; lookAt?: number; DEPTHPREPASS?: boolean } = { isDirty: true }, wrapper: Record<string, unknown> = { effect: {} }, part = { materialDefines: defines, _drawWrapper: wrapper } as unknown as SubMesh;
  try {
    checkReadyNowAndThen(); checkReadyNowAndThen();
    const frame = (instances = false) => { camera.update(); scene.render(false); return material.isReadyForSubMesh(box, part, instances); };
    for (let i = 0; i < 64; i++) expect(frame()).toBe(true);
    expect(looks).toBeGreaterThanOrEqual(4); expect(looks).toBeLessThanOrEqual(8);
    const more = (change: () => void, instances = false) => { frame(instances); const before = looks; change(); frame(instances); return looks - before; };
    expect(more(() => { defines.isDirty = true; })).toBe(1); expect(more(() => { wrapper.effect = null; })).toBe(1); wrapper.effect = {};
    const before = looks; frame(true); expect(looks).toBe(before + 1);
    // Not ready yet: asked at every frame until it is.
    ready = false; defines.isDirty = true; for (let i = 0; i < 5; i++) expect(frame()).toBe(false); expect(looks).toBeGreaterThanOrEqual(before + 6); ready = true; expect(frame()).toBe(true);
  } finally { StandardMaterial.prototype.isReadyForSubMesh = babylon; }
});

describe('the ground under the other drivers', () => {
  it('holds them as it holds the player, whose wheels look for it at every step', async () => {
    const at = (x: number) => createVehicleState('atlas-v16', { x, y: .7, z: 0 });
    const world = await PhysicsWorld.create(flat, null, at(-20)); worlds.push(world);
    const revision = world.bodyRevision, agent = world.addAgent('other', at(20)); expect(world.bodyRevision).toBe(revision + 1);
    const input = { ...IDLE_INPUT, throttle: .6 };
    for (let i = 0; i < 480; i++) { world.setAgentInput('other', input); world.step(input); }
    expect(agent.state.speedMps).toBeGreaterThan(15); expect(agent.state.speedMps).toBeCloseTo(world.state.speedMps, 1);
    expect(agent.state.position.y).toBeCloseTo(world.state.position.y, 2); expect(agent.state.position.z).toBeCloseTo(world.state.position.z, 0);
    // Taken off, the ground is gone for it at once, not a step later along the remembered plane.
    world.removeAgent('other'); expect(world.bodyRevision).toBe(revision + 2);
  });
  it('knows the lowest thing that stands still, whatever comes and goes', async () => {
    const world = await PhysicsWorld.create(flat, null, createVehicleState('atlas-v16', { x: 0, y: .7, z: 0 })); worlds.push(world);
    expect(world.lowestStaticCollisionY).toBeCloseTo(0); const pit = world.addSurface({ positions: flat.positions.map((v, i) => i % 3 === 1 ? -30 : v), indices: flat.indices });
    expect(world.lowestStaticCollisionY).toBeCloseTo(-30); const hole = world.addBoxObstacle({ x: 0, y: -50, z: 0 }, { x: 1, y: 1, z: 1 }); expect(world.lowestStaticCollisionY).toBeCloseTo(-51);
    world.removeObstacle(hole); expect(world.lowestStaticCollisionY).toBeCloseTo(-30); world.removeSurface(pit); expect(world.lowestStaticCollisionY).toBeCloseTo(0);
  });
});
