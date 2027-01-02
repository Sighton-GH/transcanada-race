import { afterEach, describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { createVehicleState } from '../src/vehicles';
import { CLAD, OPENING } from '../src/world/facade-layers';
import type { FacadeMesh } from '../src/world/facade-mesh';
import type { Surface } from '../src/world/roadside-damage';

/**
 * A wall segment that has already been taken out of the world (broken earlier in the same step) has no collider to cast
 * against: Rapier traps with 'unreachable' on a freed handle, which killed the drive. The blow must find no wall there.
 */
const flat = { positions: new Float32Array([-900, 0, -900, 900, 0, -900, -900, 0, 900, 900, 0, 900]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
const CLADDING: Record<Surface, [number, number]> = { wood: [CLAD.siding, 0], stucco: [CLAD.stucco, 0], brick: [CLAD.brick, 0], concrete: [CLAD.concrete, 0], metal: [CLAD.metal, 0], glass: [CLAD.stucco, OPENING.shop], shed: [CLAD.metal, OPENING.barnDoor] };
function house(material: Surface, z: number): FacadeMesh {
  const p: number[] = [], n: number[] = [], faces: number[] = [], codes: number[] = [], [x, h, d] = [8, 6, 10];
  for (const [a, b, nx, nz] of [[[x, z], [-x, z], 0, -1], [[-x, z], [-x, z + d], -1, 0], [[-x, z + d], [x, z + d], 0, 1], [[x, z + d], [x, z], 1, 0]] as const) {
    const k = p.length / 3; p.push(a[0], 0, a[1], b[0], 0, b[1], b[0], h, b[1], a[0], h, a[1]); faces.push(k, k + 1, k + 2, k, k + 2, k + 3);
    for (let i = 0; i < 4; i++) { n.push(nx * 127, 0, nz * 127, 0); codes.push(...CLADDING[material], 0, 0); }
  }
  return { key: 'h', detail: false, positions: Float32Array.from(p), normals: Int8Array.from(n), coords: new Float32Array(p.length / 3 * 4), codes: Uint8Array.from(codes), tints: new Uint8Array(p.length / 3 * 4).fill(200), indices: Uint32Array.from(faces) };
}
const owned: PhysicsWorld[] = []; afterEach(() => { for (const w of owned.splice(0)) w.dispose(); });

describe('a blow on a wall segment already removed', () => {
  it('finds no wall instead of trapping in the ray cast', async () => {
    const world = await PhysicsWorld.create(flat, flat, createVehicleState('atlas-v16', { x: 0, y: .55, z: 0 })); owned.push(world);
    const part = house('wood', 20), wall = world.addSurface(part);
    world.removeSurface(wall);
    const at = (world as unknown as { withinWall(surface: unknown, point: { x: number; y: number; z: number }, way: { x: number; y: number; z: number }, dv: number, material: Surface): unknown }).withinWall;
    expect(at.call(world, wall, { x: 0, y: 1, z: 20 }, { x: 0, y: 0, z: -1 }, 40, 'wood')).toBeNull();
  });
});
