import type { RouteSample, WorldRoute } from './route';

export const ROAD_SURFACE_RISE_M = .12;
export interface RoadMeshSample extends RouteSample { miterScale?: number }
export interface RoadGeometry {
  samples: RoadMeshSample[];
  positions: number[];
  indices: number[];
  uvs: number[];
}

const rowCache = new WeakMap<WorldRoute, { frame: WorldRoute['frame']; rows: readonly RoadMeshSample[] }>();
/**
 * The cross-section rows of a whole route, the one source of every road edge: streamed pavement
 * and gravel shoulders (corridorStrips), paint (render/road-markings.ts) and, through the
 * shoulder strip's vertex pairs, the earthworks beside the road (corridor-grading.ts). A row
 * stands square to the bisector of its two neighbours, with `miterScale` for lateral offsets.
 */
export function roadRows(route: WorldRoute): readonly RoadMeshSample[] {
  let entry = rowCache.get(route);
  if (!entry || entry.frame !== route.frame) rowCache.set(route, entry = { frame: route.frame, rows: roadMeshSamples(route) });
  return entry.rows;
}
/**
 * The rows of `roadRows` from `fromM` to `toM`, with at least `margin` more on each side, made for this stretch only
 * (a joined route is 5,845 km long). A row depends on nothing beyond its two neighbours, so these are the same rows.
 */
export function roadRowsBetween(route: WorldRoute, fromM: number, toM: number, margin = 2): readonly RoadMeshSample[] {
  if (!route.sections.length || route.data.meshVertexJoinsFromM !== 0) return roadRows(route);
  const last = route.pointCount - 1, first = Math.max(0, route.firstPointFrom(fromM) - margin - 2), end = Math.min(last, route.firstPointFrom(toM) + margin + 2);
  const samples = first === 0 ? approachRows(route) : [], joined = samples.length;
  for (let i = first; i < end; i++) pushLeg(samples, route, i);
  joinRows(samples, joined);
  // The outermost rows only turned their neighbours; at the ends of the road they are the road's own.
  if (end === last) samples.push(route.sample(route.length)); else samples.pop();
  return first === 0 ? samples : samples.slice(1);
}
/** The point of a row at a lateral offset (positive right of travel): the road edge function. */
export function rowPoint(row: RoadMeshSample, lateral: number, height: number): [number, number, number] {
  const d = lateral * (row.miterScale ?? 1);
  return [row.x + Math.cos(row.heading) * d, height, row.z - Math.sin(row.heading) * d];
}

/** Exact road strip shared by visual construction and headless collision audits.
 * Width/elevation confidence remains that of the source route package.
 */
export function buildRoadGeometry(route: WorldRoute, rows: readonly RoadMeshSample[] = roadRows(route)): RoadGeometry {
  const samples = [...rows], strip = buildRoadStrip(samples);
  if (route.data.meshVertexJoinsFromM !== undefined) assertJoinedStripWinding(strip, samples, 'road');
  return { samples, ...strip };
}
/** Canonical chainage starts at zero. The source approach is only starting-grid support. */
function approachRows(route: WorldRoute): RoadMeshSample[] {
  const samples: RoadMeshSample[] = [], approach = route.data.startApproach?.map(point => ({ ...point, ...route.frame.toLocal(point) })) ?? [];
  for (let i = 0; i < approach.length - 1; i++) {
    const point = approach[i]!, next = approach[i + 1]!;
    const dx = next.x - point.x, dz = next.z - point.z;
    samples.push({ ...point, heading: Math.atan2(dx, dz), grade: (next.y - point.y) / Math.max(.001, Math.hypot(dx, dz)) });
  }
  return samples;
}
/** The rows of the leg from station `i` to the next one, without that one. */
function pushLeg(samples: RoadMeshSample[], route: WorldRoute, i: number): void {
  const start = route.pointAt(i).chainage, end = route.pointAt(i + 1).chainage, legs = Math.ceil((end - start) / (route.data.meshStationSpacingM ?? 8));
  for (let j = 0; j < legs; j++) samples.push(route.sample(start + (end - start) * j / legs));
}
/** Offsets the corner along the bisector so both pavement edges meet at the source bend. */
function joinRows(samples: RoadMeshSample[], first: number): void {
  for (let i = first; i < samples.length; i++) {
    const row = samples[i]!, a = samples[i - 1], b = samples[i + 1];
    row.miterScale = 1;
    if (!a) continue;
    const incoming = Math.atan2(row.x - a.x, row.z - a.z);
    const outgoing = b ? Math.atan2(b.x - row.x, b.z - row.z) : row.heading;
    const halfTurn = Math.atan2(Math.sin(outgoing - incoming), Math.cos(outgoing - incoming)) / 2;
    const scale = 1 / Math.cos(halfTurn);
    if (!(scale <= 2)) throw new Error(`Road corner is too sharp at ${row.chainage} m (${row.sourceId})`);
    row.heading = incoming + halfTurn;
    row.miterScale = scale;
  }
}
function roadMeshSamples(route: WorldRoute): RoadMeshSample[] {
  const samples = approachRows(route), from = route.data.meshVertexJoinsFromM;
  for (let s = from === undefined ? 0 : route.pointAt(0).chainage; s < (from ?? route.length); s += 8) {
    samples.push(route.sample(s));
  }
  const firstJoined = samples.length;
  if (from !== undefined) {
    for (let i = route.firstPointFrom(from); i < route.pointCount - 1; i++) pushLeg(samples, route, i);
    joinRows(samples, firstJoined);
  }
  samples.push(route.sample(route.length));
  return samples;
}

/** Mesh a validated centreline window. Positive crossfall raises the right edge. */
export function buildRoadStrip(samples: readonly RoadMeshSample[], surfaceRiseM = ROAD_SURFACE_RISE_M,
  crossfall?: readonly number[]): Omit<RoadGeometry, 'samples'> {
  if (samples.length < 2 || !Number.isFinite(surfaceRiseM) || (crossfall && crossfall.length !== samples.length)) {
    throw new Error('Invalid road strip window');
  }
  const positions: number[] = [], indices: number[] = [], uvs: number[] = [];
  for (let i = 0; i < samples.length; i++) {
    const p = samples[i]!, nx = Math.cos(p.heading), nz = -Math.sin(p.heading);
    if (!Number.isFinite(p.chainage) || (i > 0 && p.chainage <= samples[i - 1]!.chainage)) throw new Error('Road strip stations must increase');
    const slope = crossfall?.[i] ?? 0;
    if (!Number.isFinite(slope)) throw new Error('Invalid road strip crossfall');
    for (const side of [-1, 1]) {
      const offset = p.width / 2 * side;
      positions.push(p.x + nx * offset * (p.miterScale ?? 1), p.y + surfaceRiseM + slope * offset, p.z + nz * offset * (p.miterScale ?? 1));
      uvs.push(side === -1 ? 0 : p.width / 3, p.chainage / 3);
    }
    if (i > 0) {
      const a = (i - 1) * 2, b = a + 1, c = i * 2, d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  return { positions, indices, uvs };
}

export function assertJoinedStripWinding({ positions: p, indices }: Pick<RoadGeometry, 'positions' | 'indices'>,
  samples: readonly RoadMeshSample[], layer: 'road' | 'shoulder'): void {
  const first = samples.findIndex(sample => sample.miterScale !== undefined);
  if (first < 0) return;
  for (let j = Math.max(0, first - 1) * 6; j < indices.length; j += 3) {
    const a = indices[j]! * 3, b = indices[j + 1]! * 3, c = indices[j + 2]! * 3;
    const up = (p[b + 2]! - p[a + 2]!) * (p[c]! - p[a]!) - (p[b]! - p[a]!) * (p[c + 2]! - p[a + 2]!);
    if (!(up > 0)) {
      const at = samples[Math.floor(j / 6)]!;
      throw new Error(`Folded ${layer} strip at ${at.chainage} m (${at.sourceId})`);
    }
  }
}

export function buildRoadSurface(route: WorldRoute): { positions: Float32Array; indices: Uint32Array } {
  const geometry = buildRoadGeometry(route);
  return { positions: new Float32Array(geometry.positions), indices: new Uint32Array(geometry.indices) };
}
