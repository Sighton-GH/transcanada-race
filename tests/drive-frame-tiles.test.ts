/** Road tiles brought into the race's one frame (src/world/drive-frame.ts): unchanged up to Banff, and whole beyond it. */
import RAPIER from '@dimforge/rapier3d-compat';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { eastmostLon, type PilotSection } from '../src/app/race-section-tiles';
import { partitionStreamedSurface } from '../src/render/mesh-geometry';
import type { SurfaceMesh } from '../src/render/world';
import { createVehicleState, getVehicleDefinition } from '../src/vehicles';
import { RIGID_LIMIT_LON, raceDriveFrame, type FrameLike } from '../src/world/drive-frame';
import type { Vec3 } from '../src/world/geodesy';
import { localVerticalAt } from '../src/world/race-vertical';
import { ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import type { WorldRoute } from '../src/world/route';
import { SurfaceSampler } from '../src/world/surface-sampler';
import { driveSections, prepareTiles, type PreparedSurface, type PreparedTile } from './support/drive-tiles';

type Descriptors = Parameters<Parameters<typeof prepareTiles>[2]>[0];
const frame = raceDriveFrame();
const byId = (...ids: string[]) => (tiles: Descriptors) => ids.map(id => tiles.find(t => t.id === id)!);
/** The tiles on both sides of the join between the two sections of a run: the last `before` and the first `after`. */
const acrossJoin = (sections: readonly PilotSection[], before: number, after: number) => (tiles: Descriptors) => {
  const first = tiles.findIndex(t => t.startChainage >= sections[1]!.startM - 1e-6);
  return tiles.slice(first - before, first + after);
};
const distance = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const vertex = (s: PreparedSurface, i: number): Vec3 => ({ x: s.mesh.positions[i * 3]! + s.anchor.x, y: s.mesh.positions[i * 3 + 1]! + s.anchor.y, z: s.mesh.positions[i * 3 + 2]! + s.anchor.z });
const surfaceOf = (tile: PreparedTile, kind: string) => tile.surfaces.find(s => s.kind === kind)!;

const sha = (...parts: ArrayBufferView[]) => { const h = createHash('sha256'); for (const p of parts) h.update(new Uint8Array(p.buffer, p.byteOffset, p.byteLength)); return h.digest('hex').slice(0, 24); };
const numbers = (list: readonly number[]) => sha(Float64Array.from(list));
/** Everything a tile puts into the world, to the last bit: surfaces, their anchors, facades and paint, trees and trunk colliders. */
function digest(tile: PreparedTile): string {
  const lines = tile.surfaces.map(({ kind, mesh, uvs, anchor, solid }) => {
    const paint = (mesh.overlays?.paint ?? []).flatMap(line => line.rows.flatMap(row => [...row.left, ...row.right]));
    return [kind, solid, anchor.x, anchor.y, anchor.z, sha(mesh.positions), sha(mesh.indices), numbers(uvs), mesh.facades ? sha(...mesh.facades.flatMap(f => [f.positions, f.normals])) : '',
      paint.length ? numbers(paint) : '', mesh.overlays?.paintSurface ? sha(mesh.overlays.paintSurface.positions) : '', mesh.trees ? numbers(mesh.trees.flatMap(t => [t.x, t.y, t.z])) : ''].join(' ');
  });
  return createHash('sha256').update([...lines, numbers(tile.trunks.flatMap(t => [t.x, t.y, t.z, t.radiusM, t.heightM]))].join('\n')).digest('hex').slice(0, 24);
}

describe('tiles up to Banff', () => {
  // Digests taken from the code before the drive frame existed. The whole of the first seven sections (432 tiles) was
  // compared the same way when it was introduced; these few keep it so.
  it.each([
    ['hope', 'hope', ['horseshoe-pilot-27', 'horseshoe-pilot-28'], ['4366cd6fbc32cfb34fab9389']],
    ['hope-cache-creek', 'cache-creek-kamloops', ['hwy1-hope-cache-creek-086', 'hwy1-hope-cache-creek-087', 'hwy1-cache-creek-kamloops-000', 'hwy1-cache-creek-kamloops-001'], ['c47a2ee2f5528ee30ee489d2', '14b29af6e9dea4b3fac19964', '2c7d32161713a3febecd7b16']],
    ['golden-banff', 'golden-banff', ['hwy1-golden-banff-060', 'hwy1-golden-banff-061', 'hwy1-golden-banff-062'], ['57c32807173e0b8a7c3cb9e2', 'ebad4ee38feb198ed58e3fc6']],
  ])('are to the last bit what they were: %s to %s', { timeout: 120_000 }, async (first, last, ids, expected) => {
    const tiles = await prepareTiles(await driveSections(first, last), frame, byId(...ids));
    // The first tile only stands beside the others: its own ground was joined to a tile before it.
    expect(tiles.slice(-expected.length).map(digest)).toEqual(expected);
  });

  it('change at Banff only in the ground of the last tile, which now ends where the next section starts', { timeout: 120_000 }, async () => {
    const pick = byId('hwy1-golden-banff-060', 'hwy1-golden-banff-061', 'hwy1-golden-banff-062');
    const before = await prepareTiles(await driveSections('golden-banff'), frame, pick), now = await prepareTiles(await driveSections('golden-banff', 'banff-kananaskis'), frame, pick);
    expect(now.slice(0, 2).map(digest)).toEqual(before.slice(0, 2).map(digest));
    const besidesGround = (tile: PreparedTile) => digest({ ...tile, surfaces: tile.surfaces.filter(s => s.kind !== 'terrain') });
    expect(besidesGround(now[2]!)).toBe(besidesGround(before[2]!));
    const ground = (tile: PreparedTile) => surfaceOf(tile, 'terrain').mesh.indices.length;
    expect(ground(now[2]!)).toBeLessThan(ground(before[2]!)); expect(ground(now[2]!)).toBeGreaterThan(ground(before[2]!) * .9);
  });
});

/** Where the new sections are looked at: the eastern side of Banff's join, the steepest lean, and across the country. */
const PLACES: Array<{ name: string; first: string; last: string; pick: (sections: readonly PilotSection[]) => (tiles: Descriptors) => Descriptors }> = [
  { name: 'Banff, over the line where the frame stops being rigid', first: 'golden-banff', last: 'banff-kananaskis', pick: s => acrossJoin(s, 1, 5) },
  { name: 'the foothills, where the frame leans most', first: 'kananaskis-strathmore', last: 'kananaskis-strathmore', pick: () => tiles => tiles.slice(20, 22) },
  { name: 'the prairie, Alberta to Saskatchewan', first: 'brooks-saskatchewan', last: 'saskatchewan-swift-current', pick: s => acrossJoin(s, 1, 2) },
  { name: 'the Shield, Ignace', first: 'dryden-ignace', last: 'ignace-upsala', pick: s => acrossJoin(s, 1, 2) },
  { name: 'Quebec, Drummondville', first: 'montreal-drummondville', last: 'drummondville-levis', pick: s => acrossJoin(s, 1, 2) },
  { name: 'New Brunswick, the Confederation Bridge and Prince Edward Island', first: 'aulac-borden-carleton', last: 'aulac-borden-carleton', pick: () => tiles => [...tiles.slice(0, 2), ...tiles.slice(-4)] },
];
/** Vertices of two neighbouring tiles that belong together at their seam: the nearest ones, within half a metre in the package. */
function seamPairs(a: PreparedSurface, b: PreparedSurface): Array<readonly [number, number, number]> {
  const cells = new Map<string, number[]>(), at = (v: number) => Math.floor(v / .5), pairs: Array<readonly [number, number, number]> = [];
  for (let j = 0; j < b.mesh.positions.length / 3; j++) { const p = vertex(b, j), k = `${at(p.x)},${at(p.z)}`, list = cells.get(k); if (list) list.push(j); else cells.set(k, [j]); }
  for (let i = 0; i < a.mesh.positions.length / 3; i++) {
    const p = vertex(a, i); let best = .5, found = -1;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const j of cells.get(`${at(p.x) + dx},${at(p.z) + dz}`) ?? []) { const d = distance(p, vertex(b, j)); if (d < best) { best = d; found = j; } }
    if (found >= 0) pairs.push([i, found, best]);
  }
  return pairs;
}
/** The surface as the renderer draws it, against the tile's anchor. */
const drawnParts = (s: PreparedSurface) => partitionStreamedSurface(s.kind, s.mesh.positions, s.mesh.indices, s.uvs);
/** Slope of a surface between two points of the road, against the vertical there. */
const slope = (of: FrameLike, a: Vec3, b: Vec3) => {
  const up = localVerticalAt(of, a).up, d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z }, rise = d.x * up.x + d.y * up.y + d.z * up.z;
  return rise / Math.sqrt(d.x * d.x + d.y * d.y + d.z * d.z - rise * rise);
};

describe.each(PLACES)('tiles beyond Banff: $name', ({ first, last, pick }) => {
  it('stand in the race\'s frame without cracks, with unit normals, the same ground to drive on as to see, and the road\'s own grade', { timeout: 180_000 }, async () => {
    const sections = await driveSections(first, last), own = sections[0]!.route.packageFrame;
    const tiles = await prepareTiles(sections, frame, pick(sections)), packaged = await prepareTiles(sections, own, pick(sections));
    expect(tiles.map(t => t.id)).toEqual(packaged.map(t => t.id));

    // Up to the line a tile moves as one piece, beyond it point by point; at Banff the two meet. The road of the third and
    // fourth tiles ends west of the line, but the ground of the mountain sections reaches up to 5 km further.
    const pieces = packaged.map(t => eastmostLon(t.surfaces, own) <= RIGID_LIMIT_LON);
    expect(pieces).toEqual(first === 'golden-banff' ? [true, true, false, false, false, false] : tiles.map(() => false));

    let worst = 0, worstFar = 0, worstApron = 0, vertices = 0;
    tiles.forEach((tile, t) => {
      expect(tile.surfaces.map(s => s.kind)).toEqual(packaged[t]!.surfaces.map(s => s.kind));
      const joined = sections.slice(1).find(s => Math.abs(tile.startM - s.startM) < 1e-3);
      // The apron, and a strip of as many vertices under each carriageway (joinStrips).
      const laid = joined ? APRON_VERTICES * (joined.route.hasOppositeCarriageway(joined.startM - joined.offsetM) ? 3 : 2) : 0;
      tile.surfaces.forEach((s, k) => {
        const o = packaged[t]!.surfaces[k]!;
        expect(s.mesh.positions.length).toBe(o.mesh.positions.length); expect(sha(s.mesh.indices)).toBe(sha(o.mesh.indices)); expect(s.solid).toBe(o.solid);
        // What lies under the pavement at a join is laid out in the frame itself; it is the last rings of the road.
        const apron = s.kind === 'road' && joined ? s.mesh.positions.length / 3 - laid : Infinity;
        for (let i = 0; i < s.mesh.positions.length / 3; i++) {
          const off = distance(vertex(s, i), frame.toLocal(own.toGlobal(vertex(o, i))));
          // Mountain ground more than 4,096 m from its tile's anchor is stored in steps of half a millimetre on each axis, before the move and after it.
          const far = Math.max(...[0, 1, 2].flatMap(a => [Math.abs(s.mesh.positions[i * 3 + a]!), Math.abs(o.mesh.positions[i * 3 + a]!)])) >= 4096;
          if (i >= apron) worstApron = Math.max(worstApron, off); else if (far && s.kind === 'terrain') worstFar = Math.max(worstFar, off); else worst = Math.max(worst, off);
          vertices++;
        }
        for (const [f, part] of (s.mesh.facades ?? []).entries()) {
          const before = o.mesh.facades![f]!;
          for (let i = 0; i < part.normals.length; i += 4) expect(Math.abs(Math.hypot(part.normals[i]!, part.normals[i + 1]!, part.normals[i + 2]!) / 127 - 1)).toBeLessThan(.02);
          // A wall's normal still stands on its wall, as well as it did in the package (they are kept in 8 bits).
          for (let i = 0; i + 2 < part.indices.length; i += 3 * 7) expect(Math.abs(lean(part, i) - lean(before, i))).toBeLessThan(.03);
        }
      });
      expect(tile.trunks.length).toBe(packaged[t]!.trunks.length);
      tile.trunks.forEach((trunk, i) => { worst = Math.max(worst, distance(trunk, frame.toLocal(own.toGlobal(packaged[t]!.trunks[i]!)))); });
    });
    expect(vertices).toBeGreaterThan(5000);
    expect(worst).toBeLessThan(.0003); expect(worstFar).toBeLessThan(.0009); expect(worstApron).toBeLessThan(.01);

    let seams = 0, opened = 0;
    for (let t = 0; t + 1 < tiles.length; t++) {
      if (Math.abs(tiles[t]!.endM - tiles[t + 1]!.startM) > .01) continue;
      for (const kind of ['road', 'shoulder', 'terrain']) {
        const [a, b, c, d] = [surfaceOf(packaged[t]!, kind), surfaceOf(packaged[t + 1]!, kind), surfaceOf(tiles[t]!, kind), surfaceOf(tiles[t + 1]!, kind)];
        if (!a || !b) continue;
        const pairs = seamPairs(a, b);
        // (At Banff the two sections overlap by 1.5 m along the road, and only one of the road's edges lies that near.)
        if (kind !== 'shoulder') expect(pairs.length, kind).toBeGreaterThan(0);
        for (const [i, j, gap] of pairs) { opened = Math.max(opened, distance(vertex(c, i), vertex(d, j)) - gap); seams++; }
      }
    }
    expect(seams).toBeGreaterThan(20); expect(opened).toBeLessThan(.001);

    // The car's side of it: the colliders as physics holds them, with the origin beside the car as in the game.
    for (const tile of tiles.slice(1)) {
      const section = [...sections].reverse().find(s => tile.startM >= s.startM - 1e-3)!, route = section.route, fromM = tile.startM - section.offsetM, toM = tile.endM - section.offsetM;
      await drivenGround(tile, packaged[tiles.indexOf(tile)]!, route, own, fromM + (toM - fromM) * .3);
    }
  });
});
/** Vertices joinApron adds to the road of a section's first tile. */
const APRON_VERTICES = 4;
/** How far a wall triangle's stored normal is off the triangle. */
function lean(part: { positions: Float32Array; normals: Int8Array; indices: ArrayLike<number> }, i: number): number {
  const [a, b, c] = [0, 1, 2].map(k => { const v = part.indices[i + k]! * 3; return [part.positions[v]!, part.positions[v + 1]!, part.positions[v + 2]!] as const; }) as [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]];
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const, w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const, n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]] as const, size = Math.hypot(...n);
  if (size < 1e-3) return 0;
  const v = part.indices[i]! * 4;
  return Math.abs(n[0] * part.normals[v]! + n[1] * part.normals[v + 1]! + n[2] * part.normals[v + 2]!) / size / 127;
}

async function drivenGround(tile: PreparedTile, packaged: PreparedTile, route: WorldRoute, own: FrameLike, atM: number): Promise<void> {
  const place = (chainage: number, lateral: number) => { const s = route.sample(chainage); return route.packageFrame.toGlobal({ x: s.x + Math.cos(s.heading) * lateral, y: s.y + ROAD_SURFACE_RISE_M, z: s.z - Math.sin(s.heading) * lateral }); };
  // On the right-hand lane.
  const lane = route.sample(atM).width / 4, ground = frame.toLocal(place(atM, lane)), heading = Math.atan2(...((a: Vec3, b: Vec3): [number, number] => [b.x - a.x, b.z - a.z])(ground, frame.toLocal(place(atM + 5, lane))));
  const def = getVehicleDefinition('atlas-v16'), up = localVerticalAt(frame, ground).up, state = createVehicleState('atlas-v16', { x: ground.x, y: ground.y + def.cogHeightM + .1, z: ground.z });
  state.heading = heading;
  const physics = await PhysicsWorld.create(null, null, state);
  try {
    physics.releaseVehicle();
    physics.rebase({ x: Math.round(ground.x / 256) * 256, y: Math.round(ground.y / 256) * 256, z: Math.round(ground.z / 256) * 256 });
    const o = physics.origin, colliders = new Map<string, ReturnType<PhysicsWorld['addSurface']>>();
    for (const s of tile.surfaces) if (s.solid) colliders.set(s.kind, physics.addSurface(s.mesh as SurfaceMesh, s.anchor, s.kind === 'terrain'));
    physics.setGravityUp(up);
    for (const [kind, lateral] of [['road', lane], ['road', 0], ['road', -lane], ['terrain', route.sample(atM).width / 2 + 25], ['terrain', -route.sample(atM).width / 2 - 25]] as const) {
      const drawn = surfaceOf(tile, kind), collider = colliders.get(kind)!, parts = drawnParts(drawn), sampler = new SurfaceSampler(parts), before = new SurfaceSampler([surfaceOf(packaged, kind).mesh]), old = surfaceOf(packaged, kind).anchor;
      for (const part of parts) for (let i = 0; i < part.normals.length; i += 3) if (Math.abs(Math.hypot(part.normals[i]!, part.normals[i + 1]!, part.normals[i + 2]!) - 1) > 1e-3) throw new Error(`A ${kind} normal of ${tile.id} is not of unit length`);
      const heights: Vec3[] = [], was: Vec3[] = [];
      for (let m = 0; m <= 200; m += 20) {
        const g = place(atM + m, lateral), p = frame.toLocal(g), q = own.toLocal(g), seen = sampler.sampleHeight(p.x - drawn.anchor.x, p.z - drawn.anchor.z), packagedY = before.sampleHeight(q.x - old.x, q.z - old.z);
        if (seen === undefined || packagedY === undefined) { expect(kind).toBe('terrain'); continue; }
        // From just above the ground seen, so that a cliff or a deck over it does not come first.
        const from = seen + drawn.anchor.y - o.y + 1, hit = collider.castRay(new RAPIER.Ray({ x: p.x - o.x, y: from, z: p.z - o.z }, { x: 0, y: -1, z: 0 }), 2, true);
        expect(hit, `${kind} ${tile.id} ${m}`).toBeGreaterThan(0);
        expect(Math.abs(hit - 1)).toBeLessThan(.003);
        heights.push({ x: p.x, y: from - hit + o.y, z: p.z }); was.push({ x: q.x, y: packagedY + old.y, z: q.z });
      }
      if (kind !== 'road') continue;
      expect(heights.length).toBeGreaterThan(8);
      // The grade the tyres and gravity work against is the package's.
      for (let i = 1; i < heights.length; i++) expect(Math.abs(slope(frame, heights[i - 1]!, heights[i]!) - slope(own, was[i - 1]!, was[i]!))).toBeLessThan(.0005);
    }
    physics.setVehicle(state);
    for (let i = 0; i < 480; i++) physics.step({ throttle: 0, brake: 1, steer: 0 });
    // It stands where it was put, on its wheels, on the road.
    const p = physics.state.position;
    expect(Object.values(physics.state.wheels).every(wheel => wheel.grounded), tile.id).toBe(true);
    expect(Math.abs(physics.state.speedMps)).toBeLessThan(.03); expect(Math.hypot(p.x - ground.x, p.z - ground.z)).toBeLessThan(.4);
    expect(Math.abs((p.x - ground.x) * up.x + (p.y - ground.y) * up.y + (p.z - ground.z) * up.z - def.cogHeightM)).toBeLessThan(.12);
  } finally { physics.dispose(); }
}
