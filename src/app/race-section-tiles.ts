/**
 * Streaming the joined race route (src/world/race-world.ts): every section's package tiles in
 * one coordinator, at joined chainage.
 *
 * Each tile is read and prepared exactly as its own package would prepare it, in its package's
 * own frame and with its package's route (grading, medians, interchanges, trees and scenery all
 * keep their per-package rules), then moved rigidly into the shared frame of the joined route.
 * Where a package runs on past the start of the next section (the Horseshoe Bay to Hope run-out
 * on Water Avenue), the overlapping pavement and ground are cut away at the join.
 */
import { ANIMAL_STRIDE } from '../world/wildlife';
import type { SurfaceMesh } from '../render/world';
import type { RigidFrameTransform, Vec3 } from '../world/geodesy';
import { parseNationalManifest, readNationalPackage, type NationalManifest, type NationalTileData, type NationalTileDescriptor } from '../world/national-data';
import type { WorldRoute } from '../world/route';
import type { SolidTrunk } from './tree-colliders';
import { FILL_STRIDE } from '../render/look/forest-fill';
import { moveThings } from '../world/solid-land';
import { SurfaceSampler } from '../world/surface-sampler';
import { ROAD_SURFACE_RISE_M } from '../world/road-surface';
import { JOIN_BLEND_M, joinOffset, type JoinBend } from '../world/route-sections';

/** One section of the joined route, as the streaming pilot reads its package. */
export interface PilotSection {
  /** The section package's own route, in its own frame. */
  route: WorldRoute;
  /** Joined chainage where the section starts and ends, and of its chainage zero. */
  startM: number; endM: number; offsetM: number;
  routeSha256: string; terrainSha256: string;
  /** Reads `/world/...` from the section's folder. */
  fetch: typeof fetch;
  /** The folder the section is served from: `/world/` or `/world/legs/<id>/`. */
  servedAt: string;
  /** Runtime grading inputs in the section's own frame (its package terrain's water level). */
  grading?: { waterLevelLocal?: number; ground?:(x:number,z:number)=>number|undefined };
  /** Fetches the section's bootstrap terrain, for a section whose package came without it (src/world/race-world.ts). */
  terrainReady?: () => Promise<unknown>;
}
/** Where a tile of the joined manifest comes from. */
export interface SectionTile { section: PilotSection; descriptor: Readonly<NationalTileDescriptor>; manifest: Readonly<NationalManifest> }

/**
 * One manifest over every section's tiles, at joined chainage. A tile is kept while it covers
 * part of its section; one that runs past the section's end is listed only up to it.
 */
export function joinedManifest(sections: readonly PilotSection[], manifests: readonly Readonly<NationalManifest>[], lengthM: number): { manifest: Readonly<NationalManifest>; tiles: Map<string, SectionTile> } {
  const tiles: NationalTileDescriptor[] = [], origin = new Map<string, SectionTile>();
  let bytes = 0, spacing = 0;
  sections.forEach((section, i) => {
    const local = manifests[i]!, last = i === sections.length - 1;
    if (local.kind !== 'development-national-world-manifest' || local.chapter) throw new Error('A race route section must be a development package');
    spacing = Math.max(spacing, local.maximumGeometrySpacingMetres);
    const fromLocal = section.startM - section.offsetM, toLocal = section.endM - section.offsetM;
    for (const tile of local.tiles) {
      if (tile.endChainage <= fromLocal + 1e-6 || (!last && tile.startChainage >= toLocal - 1e-6)) continue;
      if (!tile.path.startsWith('world/')) throw new Error('Unexpected section tile path');
      const start = Math.max(section.startM, section.offsetM + tile.startChainage);
      const end = last ? section.offsetM + tile.endChainage : Math.min(section.endM, section.offsetM + tile.endChainage);
      tiles.push({ ...tile, startChainage: start, endChainage: end, path: section.servedAt.slice(1) + tile.path.slice('world/'.length) });
      origin.set(tile.id, { section, descriptor: tile, manifest: local });
      bytes += tile.bytes;
    }
  });
  if (Math.abs(tiles.at(-1)!.endChainage - lengthM) > 1e-4) throw new Error('The race sections do not cover the joined route');
  const manifest = parseNationalManifest({
    schemaVersion: 1, kind: 'development-national-world-manifest', pilotMeshSchema: 2, fullRouteComplete: false, productionReady: false, publicRuntimeManifest: false,
    canonicalLengthMetres: tiles.at(-1)!.endChainage, candidateContentSha256: manifests[0]!.candidateContentSha256,
    maximumGeometrySpacingMetres: spacing, tileCount: tiles.length, totalPackageBytes: bytes, tiles,
  });
  return { manifest, tiles: origin };
}

/** A section tile at joined chainage: its samples and source sections shifted, and cut at the descriptor's ends. */
export function shiftedTile(local: Readonly<NationalTileData>, descriptor: Readonly<NationalTileDescriptor>, offsetM: number): Readonly<NationalTileData> {
  const from = descriptor.startChainage - offsetM - 1e-6, to = descriptor.endChainage - offsetM + 1e-6;
  const samples = local.samples.filter(sample => sample[2] >= from && sample[2] <= to).map(sample => [sample[0], sample[1], sample[2] + offsetM, sample[3], sample[4], sample[5]] as typeof sample);
  const sourceSections = local.sourceSections.filter(s => s.endChainage > from && s.startChainage < to)
    .map(s => ({ ...s, startChainage: Math.max(descriptor.startChainage, s.startChainage + offsetM), endChainage: Math.min(descriptor.endChainage, s.endChainage + offsetM) }));
  return { ...local, startChainage: descriptor.startChainage, endChainage: descriptor.endChainage, samples, sourceSections };
}

/** Only tiles at a section boundary blend ground from an adjacent package. */
export function sectionTileJoins(tile: Pick<NationalTileDescriptor, 'startChainage' | 'endChainage'>, section: PilotSection, previous?: PilotSection, next?: PilotSection) {
  return { before: !!previous && tile.startChainage <= section.startM + 1e-6, after: !!next && tile.endChainage >= section.endM - 1e-6 };
}

/** Detach an obsolete tile from shared terrain without cancelling another tile's download. */
function waitForSectionTerrain(sections: readonly (PilotSection | undefined)[], signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = () => signal.removeEventListener('abort', cancel);
    const cancel = () => { cleanup(); reject(new DOMException('National package load cancelled', 'AbortError')); };
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) { cancel(); return; }
    try {
      void Promise.all(sections.map(section => section?.terrainReady?.())).then(() => { cleanup(); resolve(); }, error => { cleanup(); reject(error); });
    } catch (error) { cleanup(); reject(error); }
  });
}

/** Reads a joined tile from its section's package (checked against that package's own manifest). */
export function sectionTileReader(tiles: ReadonlyMap<string, SectionTile>, locals: WeakMap<object, { tile: Readonly<NationalTileData>; source: SectionTile }>, sections: readonly PilotSection[] = []) {
  return async (descriptor: Readonly<NationalTileDescriptor>, _manifest: unknown, _url: string, options: { signal: AbortSignal; maximumCompressedBytes?: number; maximumContentBytes?: number }) => {
    const source = tiles.get(descriptor.id);
    if (!source) throw new Error(`Unknown race route tile ${descriptor.id}`);
    // A section's terrain grades its own tiles; only a real boundary tile blends ground with a neighbour
    // (src/world/section-meeting.ts). Do not make unrelated terrain outages block interior collision.
    const at = sections.indexOf(source.section), previous = at >= 0 ? sections[at - 1] : undefined, next = at >= 0 ? sections[at + 1] : undefined;
    const joins = sectionTileJoins(descriptor, source.section, previous, next);
    await waitForSectionTerrain([joins.before ? previous : undefined, source.section, joins.after ? next : undefined], options.signal);
    options.signal.throwIfAborted();
    const fetcher: typeof fetch = (url, init) => source.section.fetch(url, { ...init, redirect: 'error', mode: 'same-origin' });
    const local = await readNationalPackage(source.descriptor, source.manifest, '/' + source.descriptor.path, { ...options, fetcher, cacheRoad: typeof caches !== 'undefined' });
    const joined = shiftedTile(local, descriptor, source.section.offsetM);
    locals.set(joined, { tile: local, source });
    return joined;
  };
}

interface Lease { groundCoordinates?: number; kind: string; mesh: SurfaceMesh; anchor: Vec3; uvs: readonly number[] }

/**
 * Removes the triangles of a tile's surfaces that lie beyond `endM` of `route` (own chainage):
 * the run-out of a package past the start of the next section, which draws and collides there.
 * Ground made only up to the join (`groundCoordinates` of its vertices) is left as it is.
 */
export function cutPast<T extends Lease>(leases: T[], route: WorldRoute, endM: number, hintM: number): T[] {
  return leases.flatMap(lease => {
    const { positions, indices, solid } = lease.mesh, a = lease.anchor;
    const bounded = (lease.groundCoordinates ?? 0) / 3;
    const trim = (faces: Uint32Array): Uint32Array => {
      const kept: number[] = [];
      for (let t = 0; t + 2 < faces.length; t += 3) {
        if (faces[t]! < bounded) { kept.push(faces[t]!, faces[t + 1]!, faces[t + 2]!); continue; }
        let x = 0, z = 0;
        for (let k = 0; k < 3; k++) { const v = faces[t + k]! * 3; x += positions[v]!; z += positions[v + 2]!; }
        const p = route.project(x / 3 + a.x, z / 3 + a.z, hintM, 1500);
        if (p.chainage < (bounded ? endM - 8 : endM)) kept.push(faces[t]!, faces[t + 1]!, faces[t + 2]!);
      }
      return kept.length === faces.length ? faces : Uint32Array.from(kept);
    };
    const kept = trim(indices);
    // Rail and structure collision triangles may have their own index list.
    // Keep it cut to the same package boundary even when the visible list
    // didn't need trimming; an empty solid list is intentionally non-solid.
    const keptSolid = solid === indices ? kept : solid && trim(solid);
    if (kept === indices && keptSolid === solid) return [lease];
    if (!kept.length && lease.kind !== 'road' && lease.kind !== 'terrain' && lease.kind !== 'shoulder') return [];
    lease.mesh = { ...lease.mesh, indices: kept, ...(solid ? { solid: keptSolid! } : {}) };
    return [lease];
  });
}

/** The drawn-only forest of a tile (forest-fill.ts) or its grass points (verge-strips.ts), each place put through `to`. */
function movePlaces(list: Float32Array, stride: number, to: (x: number, y: number, z: number) => Vec3): Float32Array {
  const out = list.slice();
  for (let i = 0; i < out.length; i += stride) { if (Number.isNaN(out[i]!)) continue; const p = to(out[i]!, out[i + 1]!, out[i + 2]!); out[i] = p.x; out[i + 1] = p.y; out[i + 2] = p.z; }
  return out;
}

const SNAP_M = 256;
/** Moves prepared surfaces, their trees and trunk colliders rigidly from a package frame into the joined frame. */
export function moveIntoFrame<T extends Lease>(leases: readonly T[], trunks: SolidTrunk[], transform: RigidFrameTransform, snap: (value: number) => number = v => Math.round(v / SNAP_M) * SNAP_M): SolidTrunk[] {
  const m = transform.matrix, anchors = new Map<Vec3, { anchor: Vec3; d: Vec3 }>(), moved = new Set<object>();
  const place = (from: Vec3) => {
    let found = anchors.get(from);
    if (!found) {
      const at = transform.point(from), anchor = { x: snap(at.x), y: snap(at.y), z: snap(at.z) };
      found = { anchor, d: { x: at.x - anchor.x, y: at.y - anchor.y, z: at.z - anchor.z } };
      anchors.set(from, found);
    }
    return found;
  };
  const movePositions = (positions: Float32Array, d: Vec3) => {
    if (moved.has(positions)) return;
    moved.add(positions);
    for (let i = 0; i < positions.length; i += 3) {
      const x = positions[i]!, y = positions[i + 1]!, z = positions[i + 2]!;
      positions[i] = m[0] * x + m[1] * y + m[2] * z + d.x;
      positions[i + 1] = m[3] * x + m[4] * y + m[5] * z + d.y;
      positions[i + 2] = m[6] * x + m[7] * y + m[8] * z + d.z;
    }
  };
  const moveLamps = (lamps: Float32Array, d: Vec3) => { for (let i = 0; i < lamps.length; i += 4) { const x = lamps[i]!, y = lamps[i + 1]!, z = lamps[i + 2]!; lamps[i] = m[0] * x + m[1] * y + m[2] * z + d.x; lamps[i + 1] = m[3] * x + m[4] * y + m[5] * z + d.y; lamps[i + 2] = m[6] * x + m[7] * y + m[8] * z + d.z; } };
  const moveAnimals = (animals: Float32Array, d: Vec3) => { for (let i = 0; i < animals.length; i += ANIMAL_STRIDE) movePositions(animals.subarray(i + 2, i + ANIMAL_STRIDE), d); };
  const turnNormals = (normals: Int8Array) => {
    for (let i = 0; i < normals.length; i += 4) {
      const x = normals[i]!, y = normals[i + 1]!, z = normals[i + 2]!;
      normals[i] = Math.round(m[0] * x + m[1] * y + m[2] * z); normals[i + 1] = Math.round(m[3] * x + m[4] * y + m[5] * z); normals[i + 2] = Math.round(m[6] * x + m[7] * y + m[8] * z);
    }
  };
  const movedTrees = new Map<object, SurfaceMesh['trees']>();
  for (const lease of leases) {
    const { anchor, d } = place(lease.anchor);
    movePositions(lease.mesh.positions, d);
    if (lease.mesh.inland) {
      const { positions, flow } = lease.mesh.inland;
      movePositions(positions, d);
      for (let i = 0; i < flow.length; i += 2) {
        const x = flow[i]!, z = flow[i + 1]!;
        flow[i] = m[0] * x + m[2] * z;
        flow[i + 1] = m[6] * x + m[8] * z;
      }
    }
    for (const part of lease.mesh.cards ?? []) movePositions(part.positions, d);
    for (const part of lease.mesh.things?.parts ?? []) { movePositions(part.positions, d); turnNormals(part.normals); }
    for (const line of lease.mesh.things?.rails ?? []) movePositions(line.points, d);
    if (lease.mesh.things?.walks) movePositions(lease.mesh.things.walks,d);
    if (lease.mesh.things) { moveLamps(lease.mesh.things.lamps, d); moveAnimals(lease.mesh.things.animals, d); }
    for (const part of lease.mesh.facades ?? []) {
      if(!moved.has(part.positions)){movePositions(part.positions,d);turnNormals(part.normals);}
    }
    const overlays = lease.mesh.overlays;
    if (overlays?.paintSurface) movePositions(overlays.paintSurface.positions, d);
    if (overlays?.paint) for (const line of overlays.paint) for (const row of line.rows) for (const v of [row.left, row.right]) {
      const x = v[0], y = v[1], z = v[2];
      v[0] = m[0] * x + m[1] * y + m[2] * z + d.x; v[1] = m[3] * x + m[4] * y + m[5] * z + d.y; v[2] = m[6] * x + m[7] * y + m[8] * z + d.z;
    }
    if (lease.mesh.trees) {
      let trees = movedTrees.get(lease.mesh.trees);
      if (!trees) { trees = lease.mesh.trees.map(tree => ({ ...tree, ...transform.point(tree) })); movedTrees.set(lease.mesh.trees, trees); }
      lease.mesh = { ...lease.mesh, trees };
    }
    { const to = (x: number, y: number, z: number) => transform.point({ x, y, z }), { forest, verge, solids } = lease.mesh;
      if (solids) lease.mesh = { ...lease.mesh, solids: { close: movePlaces(solids.close, FILL_STRIDE, to), things: moveThings(solids.things, to), up: { x: m[1], y: m[4], z: m[7] } } };
      if (forest) lease.mesh = { ...lease.mesh, forest: movePlaces(forest, FILL_STRIDE, to) }; if (verge) lease.mesh = { ...lease.mesh, verge: movePlaces(verge, 3, to) }; }
    lease.anchor = anchor;
  }
  return trunks.map(trunk => ({ ...trunk, ...transform.point(trunk) }));
}

/**
 * Where two sections meet end to end, each package's road ends square to its own last bearing
 * and width (Cache Creek: 9 m at 76 degrees meets 16.2 m at 90 degrees), which leaves a wedge
 * open at one edge. An apron a few centimetres under both ends fills it, so a wheel crossing
 * the join stays on pavement. Returned in the incoming tile's anchored coordinates.
 */
export function joinApron(before: { route: WorldRoute; atM: number; toFrame: RigidFrameTransform }, after: { route: WorldRoute; atM: number; toFrame: RigidFrameTransform; bend?: JoinBend },
  anchor: Vec3, road: SurfaceMesh, marginM = 1): { positions: Float32Array; indices: Uint32Array; uvs: number[] } {
  const sampler = new SurfaceSampler([road], 32);
  // The incoming section's start is bent onto the end of the one before it by `bend` (its own frame; blendIntoJoin).
  const toLocal = (toFrame: RigidFrameTransform, p: Vec3) => { const at = toFrame.point(p); return { x: at.x - anchor.x, y: at.y - anchor.y, z: at.z - anchor.z }; };
  const ends = [{ ...before, bend: undefined }, after].map(({ route, atM, toFrame, bend }) => {
    const p = route.sample(atM);
    const at = (offset: number) => {
      const q = { x: p.x + Math.cos(p.heading) * offset, y: p.y, z: p.z - Math.sin(p.heading) * offset }, d = bend ? joinOffset(bend, q, 0) : { x: 0, y: 0, z: 0 };
      return toLocal(toFrame, { x: q.x + d.x, y: q.y + d.y, z: q.z + d.z });
    };
    return { half: p.width / 2, at };
  });
  // Each corner just under the pavement at its own end, not one flat level: the pavement has
  // crossfall, and far from the frame origin the frame's horizontal leans a degree or two from
  // the road's, which over a 10 m apron is a step of several centimetres. The crossfall is read
  // from the incoming tile's road edges and given to both ends.
  const after_ = ends[1]!, slope = [-1, 1].map(side => {
    const reach = after_.half * .9, edge = after_.at(side * reach), height = sampler.sampleHeight(edge.x, edge.z);
    return height === undefined ? 0 : (height - (edge.y + ROAD_SURFACE_RISE_M)) / reach;
  });
  const [al, ar, bl, br] = ends.flatMap(end => [-1, 1].map((side, k) => {
    const half = end.half + marginM, c = end.at(side * half);
    return { x: c.x, y: Math.min(c.y + ROAD_SURFACE_RISE_M + slope[k]! * half, sampler.sampleHeight(c.x, c.z) ?? Infinity) - .04, z: c.z };
  })) as [Vec3, Vec3, Vec3, Vec3];
  const positions = Float32Array.from([al, ar, br, bl].flatMap(c => [c.x, c.y, c.z]));
  return { positions, indices: Uint32Array.from([0, 1, 2, 0, 2, 3]), uvs: [al, ar, br, bl].flatMap(c => [c.x / 3, c.z / 3]) };
}

/**
 * Bends the start of a section's prepared surfaces, trees and trunk colliders by `join` (in the
 * section's own frame: moved, and turned onto the last bearing), fading out along the section's chainage over JOIN_BLEND_M, so its start
 * meets the end of the section before it. Call in the section frame, before moveIntoFrame.
 */
export function blendIntoJoin<T extends Lease>(leases: readonly T[], trunks: SolidTrunk[], route: WorldRoute, join: JoinBend): SolidTrunk[] {
  if (Math.hypot(join.delta.x, join.delta.y, join.delta.z) < 1e-3 && Math.abs(join.turnRad) < 1e-6) return trunks;
  const offsetAt = (x: number, z: number) => {
    const p = route.project(x, z, JOIN_BLEND_M / 2, JOIN_BLEND_M + 1500);
    return p.chainage < JOIN_BLEND_M ? joinOffset(join, { x, z }, p.chainage, p.lateral, p.sample.heading) : undefined;
  };
  const done = new Set<object>();
  const bend = (positions: Float32Array | number[], anchor: Vec3, stride = 3) => {
    if (done.has(positions)) return;
    done.add(positions);
    for (let i = 0; i + 2 < positions.length; i += stride) {
      const d = offsetAt(positions[i]! + anchor.x, positions[i + 2]! + anchor.z);
      if (!d) continue;
      positions[i] = positions[i]! + d.x; positions[i + 1] = positions[i + 1]! + d.y; positions[i + 2] = positions[i + 2]! + d.z;
    }
  };
  const bentTrees = new Map<object, SurfaceMesh['trees']>();
  for (const lease of leases) {
    const a = lease.anchor;
    bend(lease.mesh.positions, a);
    for (const part of lease.mesh.facades ?? []) bend(part.positions, a);
    if(lease.mesh.inland)bend(lease.mesh.inland.positions,a);
    const overlays = lease.mesh.overlays;
    if (overlays?.paintSurface) bend(overlays.paintSurface.positions, a);
    if (overlays?.paint) for (const line of overlays.paint) for (const row of line.rows) for (const v of [row.left, row.right]) bend(v, a);
    if (lease.mesh.trees) {
      let trees = bentTrees.get(lease.mesh.trees);
      if (!trees) {
        trees = lease.mesh.trees.map(tree => { const d = offsetAt(tree.x, tree.z); return d ? { ...tree, x: tree.x + d.x, y: tree.y + d.y, z: tree.z + d.z } : tree; });
        bentTrees.set(lease.mesh.trees, trees);
      }
      lease.mesh = { ...lease.mesh, trees };
    }
    // What stands on the ground goes with it, or it would stand in the bent road, in the air or in the earth.
    for (const part of lease.mesh.cards ?? []) bend(part.positions, a);
    const { things } = lease.mesh;
    if (things) {
      for (const part of things.parts) bend(part.positions, a);
      for (const line of things.rails) bend(line.points, a);
      bend(things.lamps, a, 4);
      if(things.walks) bend(things.walks,a);
      if (!done.has(things.animals)) { done.add(things.animals); for (let i = 0; i < things.animals.length; i += ANIMAL_STRIDE) bend(things.animals.subarray(i + 2, i + ANIMAL_STRIDE), a); }
    }
    { const to = (x: number, y: number, z: number) => { const d = offsetAt(x, z); return d ? { x: x + d.x, y: y + d.y, z: z + d.z } : { x, y, z }; }, { forest, verge, solids } = lease.mesh;
      if (solids) lease.mesh = { ...lease.mesh, solids: { ...solids, close: movePlaces(solids.close, FILL_STRIDE, to), things: moveThings(solids.things, to) } };
      if (forest) lease.mesh = { ...lease.mesh, forest: movePlaces(forest, FILL_STRIDE, to) }; if (verge) lease.mesh = { ...lease.mesh, verge: movePlaces(verge, 3, to) }; }
  }
  return trunks.map(trunk => { const d = offsetAt(trunk.x, trunk.z); return d ? { ...trunk, x: trunk.x + d.x, y: trunk.y + d.y, z: trunk.z + d.z } : trunk; });
}
