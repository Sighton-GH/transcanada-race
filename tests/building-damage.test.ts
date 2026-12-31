import { afterEach, describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { createVehicleState, IDLE_INPUT } from '../src/vehicles';
import { CLAD, OPENING } from '../src/world/facade-layers';
import type { FacadeMesh } from '../src/world/facade-mesh';
import { FACE, ThingBuilder } from '../src/world/land-things';
import { bindWall, canCutAgain, facing, hole, roadsidePosts, strikeWall, wallDepth, type Surface } from '../src/world/roadside-damage';
import { cutWall, shell } from '../src/world/wall-cut';

const zero = { x: 0, y: 0, z: 0 }, flat = { positions: new Float32Array([-900, 0, -900, 900, 0, -900, -900, 0, 900, 900, 0, 900]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
const owned: PhysicsWorld[] = []; afterEach(() => { for (const w of owned.splice(0)) w.dispose(); });
const CLADDING: Record<Surface, [number, number]> = { wood: [CLAD.siding, 0], stucco: [CLAD.stucco, 0], brick: [CLAD.brick, 0], concrete: [CLAD.concrete, 0], metal: [CLAD.metal, 0], glass: [CLAD.stucco, OPENING.shop], shed: [CLAD.metal, OPENING.barnDoor] };

/** A house 16 m wide, 6 m high and 10 m deep whose front stands at `z`, facing the car. */
function house(material: Surface, z: number): FacadeMesh {
  const p: number[] = [], n: number[] = [], faces: number[] = [], codes: number[] = [], [x, h, d] = [8, 6, 10];
  for (const [a, b, nx, nz] of [[[x, z], [-x, z], 0, -1], [[-x, z], [-x, z + d], -1, 0], [[-x, z + d], [x, z + d], 0, 1], [[x, z + d], [x, z], 1, 0]] as const) {
    const k = p.length / 3; p.push(a[0], 0, a[1], b[0], 0, b[1], b[0], h, b[1], a[0], h, a[1]); faces.push(k, k + 1, k + 2, k, k + 2, k + 3);
    for (let i = 0; i < 4; i++) { n.push(nx * 127, 0, nz * 127, 0); codes.push(...CLADDING[material], 0, 0); }
  }
  return { key: 'h', detail: false, positions: Float32Array.from(p), normals: Int8Array.from(n), coords: new Float32Array(p.length / 3 * 4), codes: Uint8Array.from(codes), tints: new Uint8Array(p.length / 3 * 4).fill(200), indices: Uint32Array.from(faces) };
}
export async function crashInto(material: Surface, kmh: number, angleDeg = 90, seconds = 2) {
  const a = angleDeg * Math.PI / 180, state = createVehicleState('atlas-v16', { x: -Math.cos(a) * 12, y: .55, z: 17 - Math.sin(a) * kmh / 30 }); state.heading = Math.PI / 2 - a; state.speedMps = kmh / 3.6;
  const world = await PhysicsWorld.create(flat, flat, state), part = house(material, 20), wall = world.addSurface(part); owned.push(world); world.registerBuilding(wall, part, zero, [part]);
  let deepest = -Infinity; for (let i = 0; i < seconds * 120; i++) { world.step(IDLE_INPUT); deepest = Math.max(deepest, world.state.position.z); }
  return { world, wall, deepest, faces: wall.indices()!.length / 3 };
}

describe('buildings are damaged by what they are made of (G06/G08)', () => {
  it('takes the material from the cladding, a shop window and a barn door before the wall', () => {
    for (const [material, [clad, opening]] of Object.entries(CLADDING)) expect(facing(clad, opening)).toBe(material);
  });
  it('gives way more the softer it is and the harder the blow', () => {
    const order: Surface[] = ['concrete', 'brick', 'stucco', 'metal', 'wood', 'shed', 'glass'];
    for (const dv of [5, 10, 16]) for (let i = 1; i < order.length; i++) expect(wallDepth(order[i]!, dv)).toBeGreaterThanOrEqual(wallDepth(order[i - 1]!, dv));
    expect(wallDepth('concrete', 60)).toBeLessThan(.25); expect(wallDepth('glass', 100)).toBe(1); expect(wallDepth('wood', 1)).toBe(0);
    expect(hole(.2, 'wood').open).toBe(false); expect(hole(.3, 'wood').open).toBe(true);
  });
  it.each(Object.keys(CLADDING) as Surface[])('stops a car at a wall of %s, which shows it', async material => {
    const slow = await crashInto(material, 4), fast = await crashInto(material, 90);
    expect(slow.faces).toBe(8); expect(fast.faces).toBeGreaterThan(8);
    // The nose may stand in the hole, but the car never goes through into the house.
    for (const { world, deepest } of [slow, fast]) { expect(deepest).toBeLessThan(20); expect(Math.hypot(world.state.speedMps, world.state.lateralSpeedMps)).toBeLessThan(4); }
    // A soft wall takes the blow over the depth of its hole, a hard one gives it back at once.
    expect(fast.world.state.damage.structure).toBeGreaterThan(.18); expect(fast.deepest - slow.deepest).toBeGreaterThan(material === 'concrete' ? -.3 : .4); expect(slow.deepest).toBeGreaterThan(17.4); expect(slow.world.state.damage.structure).toBeLessThan(.02);
  });
  it('never lets a car through, however fast or slanting, and lets it drive out again', async () => {
    for (const [kmh, angle] of [[330, 90], [200, 45], [330, 30]] as const) { const { deepest, world } = await crashInto('glass', kmh, angle, 1); expect(deepest).toBeLessThan(20.5); expect(world.state.position.y).toBeGreaterThan(0); }
    const { world } = await crashInto('wood', 40), inside = world.state.position.z; for (let i = 0; i < 360; i++) world.step({ ...IDLE_INPUT, reverse: true, throttle: .6 }); expect(world.state.position.z).toBeLessThan(inside - 3);
  });
  it('keeps the corner post when a car hits the end of a wall, and cuts no slot down its edge', async () => {
    // The front runs from x -8 to 8. The middle of the car comes in 30 cm short of its end, and just past it.
    for (const x of [7.7, 7.2, -7.7]) {
      const state = createVehicleState('atlas-v16', { x, y: .55, z: 17 - 90 / 30 }); state.heading = 0; state.speedMps = 25;
      const world = await PhysicsWorld.create(flat, flat, state), part = house('wood', 20), wall = world.addSurface(part); owned.push(world); world.registerBuilding(wall, part, zero, [part]);
      for (let i = 0; i < 180; i++) world.step(IDLE_INPUT);
      const p = wall.vertices(), f = wall.indices()!, side = Math.sign(x); expect(f.length / 3).toBeGreaterThan(8);
      // Every height of the front is still there right at the corner, and the opening is as wide as a car.
      const front = (u: number, y: number) => { for (let i = 0; i < f.length; i += 3) { const [a, b, c] = [0, 1, 2].map(k => [p[f[i + k]! * 3]!, p[f[i + k]! * 3 + 1]!, p[f[i + k]! * 3 + 2]!]) as [number[], number[], number[]]; if ([a, b, c].some(v => Math.abs(v[2]! - 20) > .01)) continue; const s = [[a, b], [b, c], [c, a]].map(([m, n]) => (n![0]! - m![0]!) * (y - m![1]!) - (n![1]! - m![1]!) * (u - m![0]!)); if (s.every(v => v >= -1e-6) || s.every(v => v <= 1e-6)) return true; } return false; };
      for (let y = .1; y < 6; y += .2) expect(front(side * 7.95, y), `corner at ${y.toFixed(1)} m`).toBe(true);
      let open = 0; for (let u = -7.95; u < 8; u += .05) if (!front(u, .6)) open += .05; expect(open).toBeGreaterThan(1.8);
    }
  });
  it('is the same for a building that was loaded again', async () => {
    const { world, wall } = await crashInto('wood', 80), part = house('wood', 20), again = world.addSurface(part); world.registerBuilding(again, part, zero, [part]);
    expect(Array.from(again.indices()!)).toEqual(Array.from(wall.indices()!));
    world.mendSurroundings(); for (const c of [wall, again]) expect(c.indices()!.length / 3).toBe(8);
  });
  it('lets a second hit punch through a dent, but no hole twice', () => {
    expect(canCutAgain({ open: false }, true)).toBe(true); expect(canCutAgain({ open: true }, true)).toBe(false); expect(canCutAgain({ open: false }, false)).toBe(false);
    const dent = { ...zero, width: .3, height: .3, depth: .06, nx: 0, nz: 1 }, first = cutWall([-2, -2, 0, 2, -2, 0, 2, 2, 0, -2, 2, 0], [0, 1, 2, 0, 2, 3], zero, dent)!;
    const next = cutWall(first.points, first.faces, zero, { ...dent, width: 1, height: 1, depth: 0 })!;
    for (const j of next.faces) expect(Math.max(Math.abs(next.points[3 * j]!), Math.abs(next.points[3 * j + 1]!))).toBeGreaterThanOrEqual(.999);
  });
  it('closes the hole at its back, for the eye and for cars', () => {
    const p = [-3, -3, 0, 3, -3, 0, 3, 3, 0, -3, 3, 0], faces = [0, 1, 2, 0, 2, 3], cut = { ...zero, nx: 0, nz: 1, width: 1, height: 1, depth: .8 };
    const solid = cutWall(p, faces, zero, cut)!, seen = cutWall(p, faces, zero, cut, [new Float32Array(16)])!;
    expect(Array.from(seen.points)).toEqual(Array.from(solid.points)); expect(Array.from(seen.faces)).toEqual(Array.from(solid.faces));
    // As much back as opening: 2 m by 2 m at 0.8 m.
    let back = 0; for (let i = 0; i < solid.faces.length; i += 3) { const [a, b, c] = [0, 1, 2].map(k => solid.faces[i + k]! * 3) as [number, number, number], q = solid.points; if ([a, b, c].every(k => Math.abs(q[k + 2]! + .8) < 1e-6)) back += Math.abs((q[b]! - q[a]!) * (q[c + 1]! - q[a + 1]!) - (q[c]! - q[a]!) * (q[b + 1]! - q[a + 1]!)) / 2; }
    expect(back).toBeCloseTo(4);
    expect(cutWall(p, faces, zero, { ...cut, z: 10 })).toBeUndefined();
  });
  it('cuts the front of a shed and keeps its other walls, and leaves posts alone', () => {
    const s = shell(3, 2, 2), c = cutWall(s.points, s.faces, zero, { x: 0, y: 0, z: 2, nx: 0, nz: 1, width: 1.3, height: 1.5, depth: 0 })!;
    for (const [axis, at] of [[0, -3], [0, 3], [1, 2], [2, -2]] as const) expect(Array.from({ length: c.faces.length / 3 }, (_, i) => [0, 1, 2].every(k => Math.abs(c.points[c.faces[3 * i + k]! * 3 + axis]! - at) < 1e-6)).filter(Boolean).length).toBeGreaterThanOrEqual(2);
    const tri = [-.5, 0, 0, .5, 0, 0, 0, .5, 0], cut = cutWall([...tri, ...tri], [0, 1, 2, 3, 4, 5], zero, { ...zero, nx: 0, nz: 1, width: 1, height: 1, depth: 0 }, [], i => i < 3)!; expect(Array.from(cut.faces)).toEqual([0, 1, 2]);
  });
  it('marks farther houses too, whether they are drawn or not', async () => {
    const b = new ThingBuilder(), grey = [180, 180, 180] as const; b.begin(0, 0, false, true);
    for (const skin of ['brick', 'wood'] as const) { b.wall(skin); b.box(0, 0, 0, 6, 4, 3, 0, grey, grey, FACE.house, .1, 1); }
    const parts = b.finish(), walls = parts[0]!.walls!;
    expect(walls.map(w => w.material)).toEqual([...Array(4).fill('brick'), ...Array(4).fill('wood')]); expect(walls[1]!.start - walls[0]!.start).toBe(21);
    roadsidePosts({ parts, solids: new Float32Array(), lamps: new Float32Array(), rails: [], animals: new Float32Array() }, zero);
    const { positions: p, normals: n } = parts[0]!, at = walls[0]!.start, nx = n[at / 3 * 4]! / 127, nz = n[at / 3 * 4 + 2]! / 127;
    const middle = { x: (p[at]! + p[at + 3]! + p[at + 6]! + p[at + 9]!) / 4, y: 1, z: (p[at + 2]! + p[at + 5]! + p[at + 8]! + p[at + 11]!) / 4 };
    strikeWall(middle, { x: nx, y: 0, z: nz }, 18);
    // Drawn only later, it shows what happened before.
    const seen: number[] = [], end = bindWall(parts[0]!, blow => { if (blow) seen.push(blow.depth); }); end(); expect(seen).toEqual([wallDepth('brick', 18)]);
  });
});
