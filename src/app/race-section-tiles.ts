/**
 * Streaming the joined race route (src/world/race-world.ts): every section's package tiles in
 * one coordinator, at joined chainage.
 *
 * Each tile is read and prepared exactly as its own package would prepare it, in its package's
 * own frame and with its package's route (grading, medians, interchanges, trees and scenery all
 * keep their per-package rules), then moved into the shared frame of the joined route: rigidly up to
 * Banff, point by point beyond (src/world/drive-frame.ts).
 * Where a package runs on past the start of the next section (the Horseshoe Bay to Hope run-out
 * on Water Avenue), the overlapping pavement and ground are cut away at the join.
 */
import type { SurfaceMesh } from '../render/world';
import { RIGID_LIMIT_LON, type PointMap } from '../world/drive-frame';
import type { LocalFrame, Vec3 } from '../world/geodesy';
import { parseNationalManifest, readNationalPackage, type NationalManifest, type NationalTileData, type NationalTileDescriptor } from '../world/national-data';
import type { OsmRoadside } from '../world/osm-roadside';
import { sectionJoinBend } from '../world/section-join-bend';
import { oppositeAt } from '../world/medians';
import type { WorldRoute } from '../world/route';
import type { SolidTrunk } from './tree-colliders';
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
  grading?: { waterLevelLocal?: number };
}
/** Where a tile of the joined manifest comes from; `index` is its section's place in road order. */
export interface SectionTile { index: number; section: PilotSection; descriptor: Readonly<NationalTileDescriptor>; manifest: Readonly<NationalManifest> }
/**
 * Where the installer finds the packages of a joined route: all in memory (`loadedSections`), or one by one as the
 * drive comes near them (RaceSectionStore, race-section-store.ts).
 */
export interface SectionSource {
  /** Every tile of the joined route, at joined chainage. */
  readonly manifest: Readonly<NationalManifest>;
  /** Each section's place on the joined route. */
  readonly places: ReadonlyArray<Pick<PilotSection, 'startM' | 'endM' | 'offsetM'>>;
  /** Resolves once everything the tile is made from is here: its section, and the neighbour a join tile meets. */
  ready(tileId: string): Promise<void>;
  /** A section's package; loads it when it is not here. */
  section(index: number): Promise<PilotSection>;
  tile(tileId: string): Promise<SectionTile>;
  /** How a section's start is bent onto the end of the one before it; undefined for the first. */
  joinBend(index: number): JoinBend | undefined;
  /** The section's mapped land use and buildings, or null. */
  roadside(index: number): Promise<OsmRoadside | null>;
  /** Keeps a tile's sections in memory until the returned call. */
  hold(tileId: string): () => void;
  /** Sections that come and go: loads what the car reaches soon, and lets go of what it has left behind unless `keep`. */
  near?(progressM: number, speedMps: number, keep?: boolean): void;
  trim?(progressM: number): void;
  /** Whether something of a section arrived just now. */
  readonly arriving?: boolean;
}
/** Which tiles of a manifest in road order need the section before or after their own. */
export function neighboursOf(tile: { startChainage: number; endChainage: number }, index: number, places: SectionSource['places']): number[] {
  const own = places[index]!, out = [index];
  if (index > 0 && tile.startChainage <= own.startM + 1e-6) out.push(index - 1);
  if (index < places.length - 1 && tile.endChainage >= own.endM - 1e-6) out.push(index + 1);
  return out;
}
/** Sections whose packages are all in memory: tests, tools and the reference the race index is checked against. */
export function loadedSections(sections: readonly PilotSection[], manifests: readonly Readonly<NationalManifest>[], lengthM: number, roadsideOf: (section: PilotSection) => Promise<OsmRoadside | null>): SectionSource {
  const { manifest, tiles } = joinedManifest(sections, manifests, lengthM), roadsides = new Map<number, Promise<OsmRoadside | null>>();
  return {
    manifest, places: sections, ready: () => Promise.resolve(), section: index => Promise.resolve(sections[index]!), hold: () => () => undefined,
    tile: id => { const found = tiles.get(id); return found ? Promise.resolve(found) : Promise.reject(new Error(`Unknown race route tile ${id}`)); },
    joinBend: index => { const before = sections[index - 1], own = sections[index]!; return before && sectionJoinBend(before.route, own.startM - before.offsetM, own.route, own.startM - own.offsetM); },
    roadside: index => { let found = roadsides.get(index); if (!found) roadsides.set(index, found = roadsideOf(sections[index]!)); return found; },
  };
}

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
      origin.set(tile.id, { index: i, section, descriptor: tile, manifest: local });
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

/** Reads a joined tile from its section's package (checked against that package's own manifest). */
export function sectionTileReader(sections: Pick<SectionSource, 'tile'>, locals: WeakMap<object, { tile: Readonly<NationalTileData>; source: SectionTile }>) {
  return async (descriptor: Readonly<NationalTileDescriptor>, _manifest: unknown, _url: string, options: { signal: AbortSignal; maximumCompressedBytes?: number; maximumContentBytes?: number }) => {
    const source = await sections.tile(descriptor.id);
    const fetcher: typeof fetch = (url, init) => source.section.fetch(url, { ...init, redirect: 'error', mode: 'same-origin' });
    const local = await readNationalPackage(source.descriptor, source.manifest, '/' + source.descriptor.path, { ...options, fetcher });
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
    const { positions, indices } = lease.mesh, a = lease.anchor, kept: number[] = [];
    const bounded = (lease.groundCoordinates ?? 0) / 3;
    for (let t = 0; t + 2 < indices.length; t += 3) {
      if (indices[t]! < bounded) { kept.push(indices[t]!, indices[t + 1]!, indices[t + 2]!); continue; }
      let x = 0, z = 0;
      for (let k = 0; k < 3; k++) { const v = indices[t + k]! * 3; x += positions[v]!; z += positions[v + 2]!; }
      const p = route.project(x / 3 + a.x, z / 3 + a.z, hintM, 1500);
      if (p.chainage < (bounded ? endM - 8 : endM)) kept.push(indices[t]!, indices[t + 1]!, indices[t + 2]!);
    }
    if (kept.length === indices.length) return [lease];
    if (!kept.length && lease.kind !== 'road' && lease.kind !== 'terrain' && lease.kind !== 'shoulder') return [];
    lease.mesh = { ...lease.mesh, indices: Uint32Array.from(kept) };
    return [lease];
  });
}

const SNAP_M = 256;
/** Longitude of the surfaces' easternmost vertex: a tile that ends west of the drive frame's line moves rigidly (DriveFrame.mapFrom). */
export function eastmostLon(leases: readonly Lease[], pkg: LocalFrame): number {
  // Eastward of the line's meridian is one linear sum of the package's coordinates, so only the winning vertex needs its longitude.
  const lon = RIGID_LIMIT_LON * Math.PI / 180, o = pkg.directionFromEcef({ x: -Math.sin(lon), y: Math.cos(lon), z: 0 });
  let most = -Infinity, at: Vec3 | undefined;
  for (const { mesh, anchor: a } of leases) for (const positions of [mesh.positions, ...(mesh.facades ?? []).map(part => part.positions)]) {
    let far = -Infinity, vertex = -1;
    for (let i = 0; i + 2 < positions.length; i += 3) { const d = o.x * positions[i]! + o.y * positions[i + 1]! + o.z * positions[i + 2]!; if (d > far) { far = d; vertex = i; } }
    const d = far + o.x * a.x + o.y * a.y + o.z * a.z;
    if (vertex >= 0 && d > most) { most = d; at = { x: positions[vertex]! + a.x, y: positions[vertex + 1]! + a.y, z: positions[vertex + 2]! + a.z }; }
  }
  return at ? pkg.toGlobal(at).lon : -Infinity;
}
/**
 * Moves prepared surfaces, their trees and trunk colliders from a package frame into the joined frame.
 * A rigid map keeps the arithmetic every tile up to Banff has had; any other moves each point in double
 * precision before it is stored against the tile's new anchor, and turns normals by one rotation per tile
 * (the frame's axes turn by less than 0.05 degrees across a tile).
 */
export function moveIntoFrame<T extends Lease>(leases: readonly T[], trunks: SolidTrunk[], map: PointMap, snap: (value: number) => number = v => Math.round(v / SNAP_M) * SNAP_M): SolidTrunk[] {
  const m = map.rigid?.matrix ?? map.rotationAt(leases[0]?.anchor ?? { x: 0, y: 0, z: 0 }), bent = !map.rigid, anchors = new Map<Vec3, { from: Vec3; anchor: Vec3; d: Vec3 }>(), moved = new Set<object>();
  const place = (from: Vec3) => {
    let found = anchors.get(from);
    if (!found) {
      const at = map.point(from), anchor = { x: snap(at.x), y: snap(at.y), z: snap(at.z) };
      found = { from, anchor, d: { x: at.x - anchor.x, y: at.y - anchor.y, z: at.z - anchor.z } };
      anchors.set(from, found);
    }
    return found;
  };
  type Place = ReturnType<typeof place>;
  /** A vertex kept against its old anchor, against its new one. */
  const moveAt = (positions: Float32Array | [number, number, number], i: number, { from, anchor, d }: Place) => {
    const x = positions[i]!, y = positions[i + 1]!, z = positions[i + 2]!;
    if (bent) {
      const p = map.point({ x: x + from.x, y: y + from.y, z: z + from.z });
      positions[i] = p.x - anchor.x; positions[i + 1] = p.y - anchor.y; positions[i + 2] = p.z - anchor.z;
      return;
    }
    positions[i] = m[0] * x + m[1] * y + m[2] * z + d.x;
    positions[i + 1] = m[3] * x + m[4] * y + m[5] * z + d.y;
    positions[i + 2] = m[6] * x + m[7] * y + m[8] * z + d.z;
  };
  const movePositions = (positions: Float32Array, at: Place) => {
    if (moved.has(positions)) return;
    moved.add(positions);
    for (let i = 0; i < positions.length; i += 3) moveAt(positions, i, at);
  };
  const turnNormals = (normals: Int8Array) => {
    for (let i = 0; i < normals.length; i += 4) {
      const x = normals[i]!, y = normals[i + 1]!, z = normals[i + 2]!, l = bent ? 127 / (Math.hypot(x, y, z) || 127) : 1;
      normals[i] = Math.round(l * (m[0] * x + m[1] * y + m[2] * z)); normals[i + 1] = Math.round(l * (m[3] * x + m[4] * y + m[5] * z)); normals[i + 2] = Math.round(l * (m[6] * x + m[7] * y + m[8] * z));
    }
  };
  const movedTrees = new Map<object, SurfaceMesh['trees']>();
  for (const lease of leases) {
    const at = place(lease.anchor);
    movePositions(lease.mesh.positions, at);
    for (const part of lease.mesh.facades ?? []) if (!moved.has(part.positions)) { movePositions(part.positions, at); turnNormals(part.normals); }
    const overlays = lease.mesh.overlays;
    if (overlays?.paintSurface) movePositions(overlays.paintSurface.positions, at);
    if (overlays?.paint) for (const line of overlays.paint) for (const row of line.rows) for (const v of [row.left, row.right]) moveAt(v, 0, at);
    if (lease.mesh.trees) {
      let trees = movedTrees.get(lease.mesh.trees);
      if (!trees) { trees = lease.mesh.trees.map(tree => ({ ...tree, ...map.point(tree) })); movedTrees.set(lease.mesh.trees, trees); }
      lease.mesh = { ...lease.mesh, trees };
    }
    lease.anchor = at.anchor;
  }
  return trunks.map(trunk => ({ ...trunk, ...map.point(trunk) }));
}

/**
 * Where two sections meet end to end, each package's road ends square to its own last bearing
 * and width (Cache Creek: 9 m at 76 degrees meets 16.2 m at 90 degrees), which leaves a wedge
 * open at one edge. An apron a few centimetres under both ends fills it, so a wheel crossing
 * the join stays on pavement. Returned in the incoming tile's anchored coordinates.
 */
export function joinApron(before: { route: WorldRoute; atM: number; toFrame: Pick<PointMap, 'point'> }, after: { route: WorldRoute; atM: number; toFrame: Pick<PointMap, 'point'>; bend?: JoinBend },
  anchor: Vec3, road: SurfaceMesh, marginM = 1): { positions: Float32Array; indices: Uint32Array; uvs: number[] } {
  const sampler = new SurfaceSampler([road], 32);
  // The incoming section's start is bent onto the end of the one before it by `bend` (its own frame; blendIntoJoin).
  const toLocal = (toFrame: Pick<PointMap, 'point'>, p: Vec3) => { const at = toFrame.point(p); return { x: at.x - anchor.x, y: at.y - anchor.y, z: at.z - anchor.z }; };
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

/** How far a strip of `joinStrips` runs under the pavement on each side of the join. */
const JOIN_STRIP_M = .5;
/**
 * Beyond Banff the pavement of both sides meets at a join to a millimetre or two (section-join-bend.ts), which leaves
 * no wedge for the apron above to fill. A strip under each carriageway keeps the grass half a metre down from being
 * seen through what is left. In the incoming tile's anchored coordinates, as the apron is.
 */
export function joinStrips({ route, atM, toFrame, bend }: { route: WorldRoute; atM: number; toFrame: Pick<PointMap, 'point'>; bend: JoinBend }, anchor: Vec3, road: SurfaceMesh): Array<ReturnType<typeof joinApron>> {
  const sampler = new SurfaceSampler([road], 32), p = route.sample(atM), cos = Math.cos(p.heading), sin = Math.sin(p.heading);
  /** A place on the pavement, `down` under it, along the package's own vertical: the frame's leans from it. */
  const at = (lateral: number, ahead: number, down: number): Vec3 | undefined => {
    const q = { x: p.x + cos * lateral + sin * ahead, y: p.y, z: p.z - sin * lateral + cos * ahead }, d = joinOffset(bend, q, ahead, lateral, p.heading), foot = { x: q.x + d.x, y: q.y + d.y, z: q.z + d.z };
    const f = toFrame.point(foot), top = toFrame.point({ ...foot, y: foot.y + 1 }), up = { x: top.x - f.x, y: top.y - f.y, z: top.z - f.z };
    let rise = 0;
    for (let k = 0; k < 2; k++) { const y = sampler.sampleHeight(f.x + up.x * rise - anchor.x, f.z + up.z * rise - anchor.z); if (y === undefined) return undefined; rise = (y + anchor.y - f.y) / up.y; }
    rise -= down;
    return { x: f.x + up.x * rise - anchor.x, y: f.y + up.y * rise - anchor.y, z: f.z + up.z * rise - anchor.z };
  };
  const strip = (from: number, to: number): Array<ReturnType<typeof joinApron>> => {
    const corners: Vec3[] = [], back = (JOIN_STRIP_M + .05) / (JOIN_STRIP_M - .05);
    for (const lateral of [from + .05, to - .05]) {
      const near = at(lateral, .05, .04), far = at(lateral, JOIN_STRIP_M, .04);
      if (!near || !far) return [];
      // Straight on back under the end of the section before.
      corners.push({ x: near.x + (near.x - far.x) * back, y: near.y + (near.y - far.y) * back, z: near.z + (near.z - far.z) * back }, far);
    }
    const [backLeft, left, backRight, right] = corners as [Vec3, Vec3, Vec3, Vec3], ring = [backLeft, backRight, right, left];
    return [{ positions: Float32Array.from(ring.flatMap(c => [c.x, c.y, c.z])), indices: Uint32Array.from([0, 1, 2, 0, 2, 3]), uvs: ring.flatMap(c => [c.x / 3, c.z / 3]) }];
  };
  const own = strip(-p.width / 2, p.width / 2);
  if (!route.hasOppositeCarriageway(atM)) return own;
  const { pavedOuterM, pavedInnerM } = oppositeAt(route, atM, p.width);
  return [...own, ...strip(pavedOuterM, pavedInnerM)];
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
  const bend = (positions: Float32Array | number[], anchor: Vec3) => {
    if (done.has(positions)) return;
    done.add(positions);
    for (let i = 0; i + 2 < positions.length; i += 3) {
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
  }
  return trunks.map(trunk => { const d = offsetAt(trunk.x, trunk.z); return d ? { ...trunk, x: trunk.x + d.x, y: trunk.y + d.y, z: trunk.z + d.z } : trunk; });
}
