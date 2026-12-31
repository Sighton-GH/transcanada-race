import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { partitionStreamedSurface, partitionSurface, type RenderPartition } from '../src/render/mesh-geometry';
import type { SurfaceMesh } from '../src/render/world';
import { createVehicleState, getVehicleDefinition, IDLE_INPUT } from '../src/vehicles';
import { DECK_DEPTH_M, gradeCorridor, type GradedSurface } from '../src/world/corridor-grading';
import { geodesicDistance, LocalFrame } from '../src/world/geodesy';
import { loadWorld } from '../src/world/load-world';
import { WorldRoute, type RouteCoordinate } from '../src/world/route';
import { SurfaceSampler } from '../src/world/surface-sampler';

/** Rendered triangles of a surface by the way Babylon draws them (front face: Cross(c - a, b - a)),
 * with the vertex normal the shader lights them by. */
function renderedFaces(parts: RenderPartition[]) {
  const faces: Array<{ centre: [number, number, number]; front: [number, number, number]; shaded: [number, number, number] }> = [];
  for (const part of parts) {
    const p = part.positions, n = part.normals;
    for (let t = 0; t < part.indices.length; t += 3) {
      const [a, b, c] = [part.indices[t]! * 3, part.indices[t + 1]! * 3, part.indices[t + 2]! * 3];
      const u = [p[c]! - p[a]!, p[c + 1]! - p[a + 1]!, p[c + 2]! - p[a + 2]!], v = [p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!];
      const f = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!], length = Math.hypot(f[0]!, f[1]!, f[2]!);
      if (length < 1e-9) continue;
      faces.push({
        centre: [(p[a]! + p[b]! + p[c]!) / 3, (p[a + 1]! + p[b + 1]! + p[c + 1]!) / 3, (p[a + 2]! + p[b + 2]! + p[c + 2]!) / 3],
        front: [f[0]! / length, f[1]! / length, f[2]! / length],
        shaded: [(n[a]! + n[b]! + n[c]!) / 3, (n[a + 1]! + n[b + 1]! + n[c + 1]!) / 3, (n[a + 2]! + n[b + 2]! + n[c + 2]!) / 3],
      });
    }
  }
  return faces;
}
const facingDown = (f: ReturnType<typeof renderedFaces>[number]) => f.front[1] < -.9 && f.shaded[1] < -.9;
const facingSideways = (f: ReturnType<typeof renderedFaces>[number]) => Math.abs(f.front[1]) < .1 && Math.abs(f.shaded[1]) < .2;

describe('G03/G06/G15 bridge concrete is a solid you can see from below and beside', () => {
  // Synthetic straight divided road (no geographic evidence): a 100 m bridge over a 14 m deep valley.
  const origin = { lat: 49.2, lon: -122.5, height: 0 }, frame = new LocalFrame(origin), points: RouteCoordinate[] = [];
  let chainage = 0;
  for (let z = 0; z <= 400; z += 10) {
    const geo = frame.toGlobal({ x: 0, y: 0, z });
    if (points.length) chainage += geodesicDistance(points.at(-1)!, geo);
    points.push({ ...geo, chainage, width: 7.2, sourceId: 'synthetic-fixture', structure: z >= 150 && z <= 250 ? 'bridge' : 'road' });
  }
  const route = new WorldRoute({ schemaVersion: 1, id: 'synthetic-bridge-fixture', title: 'Synthetic bridge', fullRouteComplete: false,
    elevationStatus: 'flat test fixture', sourceIds: ['synthetic-fixture'], origin, points });
  const shoulder: number[] = [], shoulderIndices: number[] = [];
  for (let i = 0, c = 0; c <= route.length; c += 5, i++) {
    const s = route.sample(c), rx = Math.cos(s.heading), rz = -Math.sin(s.heading);
    shoulder.push(s.x - rx * 5.6, s.y, s.z - rz * 5.6, s.x + rx * 5.6, s.y, s.z + rz * 5.6);
    if (i) shoulderIndices.push(2 * i - 2, 2 * i, 2 * i - 1, 2 * i - 1, 2 * i, 2 * i + 1);
  }
  const xs = [-300, 300], zs = [-200, 120, 160, 240, 280, 600], depth = (z: number) => z >= 160 && z <= 240 ? -14 : -.6;
  const terrain: GradedSurface = {
    positions: Float32Array.from(zs.flatMap(z => xs.flatMap(x => [x, depth(z), z]))),
    indices: Uint32Array.from(zs.slice(1).flatMap((_, r) => [2 * r, 2 * r + 2, 2 * r + 1, 2 * r + 1, 2 * r + 2, 2 * r + 3])),
    uvs: zs.flatMap(z => xs.flatMap(x => [x / 10, z / 10])),
  };
  const graded = gradeCorridor({ route, anchor: { x: 0, y: 0, z: 0 }, interval: [0, route.length], terrain, opposite: () => true,
    shoulder: { positions: new Float32Array(shoulder), indices: new Uint32Array(shoulderIndices), uvs: shoulder.filter((_, k) => k % 3 !== 1).map(v => v / 10) } });
  const at = (p: ArrayLike<number>, k: number) => route.project(p[k]!, p[k + 2]!);

  it('builds a deck with an underside and fascias, piers and an abutment at each end', () => {
    expect(graded.stats.piers).toBeGreaterThan(0);
    expect(graded.stats.abutments).toBe(2);
    const faces = renderedFaces(partitionStreamedSurface('structure', graded.structure.positions, graded.structure.indices, graded.structure.uvs));
    const onBridge = (f: (typeof faces)[number]) => { const p = route.project(f.centre[0], f.centre[2]); return p.chainage > 152 && p.chainage < 248; };
    // The soffit, a deck depth under the pavement, faces down; so does nothing above it.
    const down = faces.filter(f => onBridge(f) && facingDown(f));
    // (A deck depth under its edges, which sit a little below the crown.)
    expect(down.filter(f => f.centre[1] < -DECK_DEPTH_M + .05 && f.centre[1] > -DECK_DEPTH_M - .3).length).toBeGreaterThan(20);
    for (const f of down) expect(f.centre[1], 'pier caps hang below the soffit').toBeLessThan(-DECK_DEPTH_M + .05);
    // Fascias and pier sides face out, and are lit as walls (not as ground).
    expect(faces.filter(f => onBridge(f) && facingSideways(f) && f.centre[1] > -DECK_DEPTH_M && f.centre[1] < 0).length).toBeGreaterThan(40);
    expect(faces.filter(f => onBridge(f) && facingSideways(f) && f.centre[1] < -6).length).toBeGreaterThan(0);
    // Abutment walls stand under each deck end (the first and last bridge rows), down into the valley floor.
    for (const end of [150, 255]) {
      const wall = faces.filter(f => { const p = route.project(f.centre[0], f.centre[2]); return Math.abs(p.chainage - end) < 6 && facingSideways(f) && f.centre[1] < -3; });
      expect(wall.length, `abutment at ${end}`).toBeGreaterThan(0);
    }
    // The old heightfield partition turned every one of those faces up: nothing was left to see from below.
    const heightfield = renderedFaces(partitionSurface(graded.structure.positions, graded.structure.indices, graded.structure.uvs, []));
    expect(heightfield.filter(f => f.front[1] < -.1).length).toBe(0);
  });

  it('runs a parapet along both outer edges of the bridge and closes every barrier end', () => {
    const barrier = graded.barrier.positions, opposite = graded.opposite.positions;
    const lateralsNear = (p: Float32Array, c: number) => { const out: number[] = []; for (let k = 0; k < p.length; k += 3) { const q = at(p, k); if (Math.abs(q.chainage - c) < 3) out.push(q.lateral); } return out; };
    // The other carriageway's outer edge, across the median.
    const oppositeEdge = lateralsNear(opposite, 200).reduce((m, l) => Math.abs(l) > Math.abs(m) ? l : m, 0);
    expect(Math.abs(oppositeEdge)).toBeGreaterThan(10);
    const onDeck = lateralsNear(barrier, 200);
    // A parapet on the far edge of the other carriageway's deck as well as on ours.
    expect(onDeck.some(l => Math.sign(l) === Math.sign(oppositeEdge) && Math.abs(l) >= Math.abs(oppositeEdge) - .05)).toBe(true);
    expect(onDeck.some(l => Math.sign(l) === -Math.sign(oppositeEdge) && Math.abs(l) > 5)).toBe(true);
    // Off the bridge, on low ground, no outside parapet.
    expect(lateralsNear(barrier, 60).every(l => Math.abs(l) < Math.abs(oppositeEdge) - 1)).toBe(true);
    // Every run of barrier ends in a cap that faces along the road.
    expect(graded.stats.barrierEnds).toBeGreaterThanOrEqual(4);
    const faces = renderedFaces(partitionStreamedSurface('barrier', graded.barrier.positions, graded.barrier.indices, graded.barrier.uvs));
    const along = (f: (typeof faces)[number]) => { const s = route.sample(route.project(f.centre[0], f.centre[2]).chainage); return Math.abs(f.front[0] * Math.sin(s.heading) + f.front[2] * Math.cos(s.heading)); };
    for (const end of [150, 255]) expect(faces.some(f => Math.abs(route.project(f.centre[0], f.centre[2]).chainage - end) < 12 && along(f) > .95), `parapet cap at ${end}`).toBe(true);
  });
});

describe('G03/G06/G15/G22 bridges of the streamed Hope route draw solid and stop a car at a pier', () => {
  const folder = 'assets/geodata/hope-drive/world';
  interface Captured { tileId: string; kind: string; mesh: SurfaceMesh; anchor: { x: number; y: number; z: number } }
  const captured: Captured[] = [];
  let route: WorldRoute, physics: PhysicsWorld, pilot: WorldStreamingPilot, addSurface: { mock: { calls: unknown[][]; results: Array<{ value: unknown }> } };
  const world = (c: Captured, i: number) => [c.mesh.positions[i]! + c.anchor.x, c.mesh.positions[i + 1]! + c.anchor.y, c.mesh.positions[i + 2]! + c.anchor.z] as const;
  const cover = async (chainage: number) => { pilot.resetCoverage(); expect((await pilot.prepareCoverage({ chainage, velocityMps: 0, latencySeconds: 0, brakingDecelerationMps2: 6 })).ready).toBe(true); };
  /** Surfaces of a kind in a tile, once each (a tile installed again keeps its meshes). */
  const surfaces = (kind: string, tile: string) => captured.filter(c => c.kind === kind && c.tileId === tile).filter((c, i, all) => all.findIndex(o => o.mesh === c.mesh) === i);
  /** The collider made last for a mesh (a tile installed again collides its meshes again). */
  const colliderOf = (mesh: SurfaceMesh) => {
    for (let i = addSurface.mock.calls.length - 1; i >= 0; i--) if (addSurface.mock.calls[i]![0] === mesh) return addSurface.mock.results[i]!.value as ReturnType<PhysicsWorld['addSurface']>;
    return undefined;
  };

  beforeAll(async () => {
    const fetcher: typeof fetch = async input => {
      const path = String(input);
      if (!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error('Unexpected world URL');
      return new Response(Uint8Array.from(readFileSync(join(folder, path.slice('/world/'.length)))));
    };
    vi.stubGlobal('fetch', fetcher);
    const loaded = await loadWorld(fetcher, 'hope-preview');
    route = loaded.route;
    const start = route.sample(0), vehicle = createVehicleState(getVehicleDefinition('atlas-v16'), { x: start.x, y: start.y + 1, z: start.z });
    physics = await PhysicsWorld.create(null, null, vehicle);
    addSurface = vi.spyOn(physics, 'addSurface');
    pilot = await WorldStreamingPilot.install(route, loaded.manifest.route.sha256, loaded.manifest.terrain!.sha256, physics, {
      useStreamedSurfaces() {},
      installStreamedSurface(tileId, kind, mesh, _uvs, anchor) { captured.push({ tileId, kind, mesh, anchor: { x: anchor?.x ?? 0, y: anchor?.y ?? 0, z: anchor?.z ?? 0 } }); return () => {}; },
    }, new AbortController().signal, undefined, 'handoff', loaded.chapterIndex, { waterLevelLocal: -1e6 });
  }, 120_000);
  afterAll(() => { pilot?.dispose(); physics?.dispose(); vi.unstubAllGlobals(); });

  it('collides with the deck, piers and abutments it draws, and draws their undersides', async () => {
    await cover(14300);
    const structures = surfaces('structure', pilot.tileIdAt(14300));
    expect(structures.length).toBeGreaterThan(0);
    for (const s of structures) expect(colliderOf(s.mesh), `${s.tileId} structure collider`).toBeDefined();
    for (const s of structures) {
      const faces = renderedFaces(partitionStreamedSurface('structure', s.mesh.positions, s.mesh.indices, []));
      const under = faces.filter(f => { const p = route.project(f.centre[0] + s.anchor.x, f.centre[2] + s.anchor.z, 14300, 3000); return facingDown(f) && p.sample.structure === 'bridge' && f.centre[1] + s.anchor.y < p.sample.y - 1; });
      expect(under.length).toBeGreaterThan(20);
      expect(faces.filter(facingSideways).length).toBeGreaterThan(50);
    }
  }, 120_000);

  it('stops a car driven at a pier column under the deck, where before it drove straight through', async () => {
    await cover(14300);
    const tile = pilot.tileIdAt(14300), structures = surfaces('structure', tile), terrain = surfaces('terrain', tile);
    // The land and the real road that runs through under the bridge.
    const placed = (t: typeof terrain[number]) => Float32Array.from(t.mesh.positions, (v, i) => v + [t.anchor.x, t.anchor.y, t.anchor.z][i % 3]!);
    const below = surfaces('road', tile).map(t => {
      const positions = placed(t), low = Array.from({ length: positions.length / 3 }, (_, i) => positions[i * 3 + 1]! < route.project(positions[i * 3]!, positions[i * 3 + 2]!, 14300, 3000).sample.y - 3), indices: number[] = [];
      for (let i = 0; i + 2 < t.mesh.indices.length; i += 3) { const face = [0, 1, 2].map(k => t.mesh.indices[i + k]!); if (face.every(v => low[v])) indices.push(...face); }
      return { positions, indices };
    }).filter(t => t.indices.length);
    const ground = new SurfaceSampler([...terrain.map(t => ({ positions: placed(t), indices: t.mesh.indices })), ...below]);
    // Water slows a car down: the lane beside the highway has piers of its own in the river.
    const rivers = captured.filter(c => c.tileId === tile && /^water/.test(c.kind)).map(t => ({ positions: placed(t), indices: t.mesh.indices })), river = rivers.length ? new SurfaceSampler(rivers) : null;
    // Pier columns: structure far below the deck, clear of the bridge's ends (abutments).
    const clusters: Array<{ points: Array<readonly [number, number, number]>; chainage: number }> = [];
    for (const s of structures) for (let i = 0; i < s.mesh.positions.length; i += 3) {
      const q = world(s, i), p = route.project(q[0], q[2], 14300, 3000);
      if (q[1] > p.sample.y - 6 || route.sample(p.chainage - 25).structure !== 'bridge' || route.sample(p.chainage + 25).structure !== 'bridge') continue;
      const near = clusters.find(c => Math.hypot(c.points[0]![0] - q[0], c.points[0]![2] - q[2]) < 7);
      if (near) near.points.push(q); else clusters.push({ points: [q], chainage: p.chainage });
    }
    expect(clusters.length).toBeGreaterThan(0);
    // Approach along the road under the deck, over the flattest ground.
    let best: { x: number; z: number; tx: number; tz: number; half: number; rise: number } | null = null;
    for (const c of clusters) {
      const x = c.points.reduce((sum, q) => sum + q[0], 0) / c.points.length, z = c.points.reduce((sum, q) => sum + q[2], 0) / c.points.length;
      const heading = route.sample(c.chainage).heading;
      for (const dir of [1, -1]) {
        const tx = dir * Math.sin(heading), tz = dir * Math.cos(heading), half = Math.max(...c.points.map(q => Math.abs((q[0] - x) * tx + (q[2] - z) * tz)));
        // Walls and parapets of the roads below are thinner than a column.
        if (half <= .4) continue;
        const profile: number[] = [];
        for (let d = half + .5; d <= half + 14; d++) profile.push(ground.sampleHeight(x - tx * d, z - tz * d) ?? NaN);
        if (!profile.every(Number.isFinite) || profile.some((y, k) => (river?.sampleHeight(x - tx * (half + .5 + k), z - tz * (half + .5 + k)) ?? -Infinity) > y)) continue;
        // Nothing else to run into on the way: the walls of the road below, another column.
        const blocked = structures.some(s => { for (let i = 0; i < s.mesh.positions.length; i += 3) { const q = world(s, i), along = (x - q[0]) * tx + (z - q[2]) * tz, beside = Math.abs((q[0] - x) * tz - (q[2] - z) * tx); if (along > half + 1 && along < half + 16 && beside < 2.2 && q[1] < profile[0]! + 4) return true; } return false; });
        if (blocked) continue;
        const rise = Math.max(...profile) - Math.min(...profile);
        if (!best || rise < best.rise) best = { x, z, tx, tz, half, rise };
      }
    }
    expect(best).not.toBeNull();
    const { x, z, tx, tz, half } = best!;
    expect(half).toBeGreaterThan(.4);
    const drive = () => {
      const def = getVehicleDefinition('atlas-v16'), sx = x - tx * (half + 12), sz = z - tz * (half + 12);
      const car = createVehicleState(def, { x: sx, y: ground.sampleHeight(sx, sz)! + def.cogHeightM + .3, z: sz });
      car.heading = Math.atan2(tx, tz); car.speedMps = 50 / 3.6;
      physics.setVehicle(car);
      const before = physics.impactCount, target = 50 / 3.6;
      let reach = -Infinity;
      for (let n = 0; n < 480; n++) {
        const state = physics.state, hit = physics.impactCount > before;
        physics.step(hit ? IDLE_INPUT : { throttle: Math.min(1, Math.max(0, .4 * (target - state.speedMps))), brake: 0, steer: 0 });
        reach = Math.max(reach, (physics.state.position.x - x) * tx + (physics.state.position.z - z) * tz);
        // Well past the column: whatever the car meets further on is not this pier.
        if (reach > half + 5) break;
      }
      return { impacts: physics.impactCount - before, reach, side: physics.lastImpact?.side, deltaV: physics.peakImpactDeltaVMps, speed: physics.state.speedMps };
    };
    const hit = drive();
    expect(hit.impacts).toBeGreaterThan(0);
    expect(hit.side).toBe('front');
    expect(hit.deltaV).toBeGreaterThan(8);
    expect(hit.reach, 'car centre stays short of the column face').toBeLessThan(-half);
    expect(Math.abs(hit.speed)).toBeLessThan(2);
    // The same run without the structure's collider (as the corridor's piers were before) goes through it.
    const colliders = structures.map(s => colliderOf(s.mesh)!);
    for (const c of colliders) physics.removeSurface(c);
    const through = drive();
    expect(through.impacts).toBe(0);
    expect(through.reach).toBeGreaterThan(half + 5);
  }, 120_000);

  it('draws the underside of an interchange overpass and collides with it', async () => {
    await cover(65315);
    const structures = surfaces('structure', pilot.tileIdAt(65315));
    expect(structures.length).toBeGreaterThan(0);
    for (const s of structures) {
      expect(colliderOf(s.mesh)).toBeDefined();
      const faces = renderedFaces(partitionStreamedSurface('structure', s.mesh.positions, s.mesh.indices, []));
      // The crossroad deck's bottom, over the main line.
      expect(faces.filter(f => facingDown(f) && f.centre[1] + s.anchor.y > route.sample(65315).y + 3).length).toBeGreaterThan(0);
    }
  }, 120_000);
});
