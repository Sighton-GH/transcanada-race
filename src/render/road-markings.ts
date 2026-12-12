import { carriagewayLayout } from '../world/carriageway';
export { carriagewayLayout, type CarriagewayLayout } from '../world/carriageway';
import { ROAD_SURFACE_RISE_M } from '../world/road-surface';
import type { RoadMeshSample } from '../world/road-surface';

export interface Strip {
  positions: number[];
  indices: number[];
  uvs: number[];
}

export interface RoadMarkings {
  /** Solid yellow line on the median side. */
  center: Strip;
  /** Solid white outside line followed by the dashed white lane lines. */
  edges: Strip;
}

const MARKING_HALF_WIDTH_M = .075;
/** Paint sits this far above the pavement surface. */
export const MARKING_LIFT_M = .015;

type MarkingOffset = (row: RoadMeshSample) => number;

function buildStripClass(samples: readonly RoadMeshSample[], offsets: readonly MarkingOffset[]): Strip {
  const positions: number[] = [], indices: number[] = [], uvs: number[] = [];
  const verticesPerRow = offsets.length * 2;
  for (let rowIndex = 0; rowIndex < samples.length; rowIndex++) {
    const row = samples[rowIndex]!, nx = Math.cos(row.heading), nz = -Math.sin(row.heading);
    for (const offset of offsets) {
      for (const side of [-1, 1] as const) {
        const lateral = offset(row) + side * MARKING_HALF_WIDTH_M;
        positions.push(row.x + nx * lateral * (row.miterScale ?? 1), row.y + ROAD_SURFACE_RISE_M + MARKING_LIFT_M, row.z + nz * lateral * (row.miterScale ?? 1));
        uvs.push(side === -1 ? 0 : 1, row.chainage);
      }
    }
    if (rowIndex > 0) {
      for (let stripIndex = 0; stripIndex < offsets.length; stripIndex++) {
        const a = (rowIndex - 1) * verticesPerRow + stripIndex * 2, c = rowIndex * verticesPerRow + stripIndex * 2;
        indices.push(a, c, a + 1, a + 1, c, c + 1);
      }
    }
  }
  return { positions, indices, uvs };
}

/** Highway 1 from Horseshoe Bay to Hope is a divided freeway. The National Road
 * Network digitizes each carriageway separately, and the route follows the one
 * carrying traffic toward Hope, so every source lane runs in the driving
 * direction. Paint it as one carriageway: a solid yellow line on the median
 * (left) side, a solid white line on the outside, and dashed white lines
 * between lanes. Widths of 9.2 m and 12.8 m become two and three lanes. */
export const LANE_DASH_M = 3;
export const LANE_DASH_PERIOD_M = 12;

function lerpRow(a: RoadMeshSample, b: RoadMeshSample, t: number): RoadMeshSample {
  const mix = (x: number, y: number) => x + (y - x) * t;
  const turn = Math.atan2(Math.sin(b.heading - a.heading), Math.cos(b.heading - a.heading));
  return { ...a, chainage: mix(a.chainage, b.chainage), x: mix(a.x, b.x), y: mix(a.y, b.y), z: mix(a.z, b.z),
    width: mix(a.width, b.width), heading: a.heading + turn * t, miterScale: mix(a.miterScale ?? 1, b.miterScale ?? 1) };
}

/** Separate quads for each dash, cut at fixed chainages so tiles join seamlessly. */
function buildDashes(samples: readonly RoadMeshSample[], offsets: readonly MarkingOffset[]): Strip {
  const positions: number[] = [], indices: number[] = [], uvs: number[] = [];
  const vertex = (row: RoadMeshSample, lateral: number) => {
    const nx = Math.cos(row.heading), nz = -Math.sin(row.heading), scale = row.miterScale ?? 1;
    positions.push(row.x + nx * lateral * scale, row.y + ROAD_SURFACE_RISE_M + MARKING_LIFT_M, row.z + nz * lateral * scale);
  };
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1]!, b = samples[i]!, span = b.chainage - a.chainage;
    if (!(span > 0)) continue;
    for (let k = Math.floor(a.chainage / LANE_DASH_PERIOD_M); k * LANE_DASH_PERIOD_M < b.chainage; k++) {
      const from = Math.max(a.chainage, k * LANE_DASH_PERIOD_M), to = Math.min(b.chainage, k * LANE_DASH_PERIOD_M + LANE_DASH_M);
      if (to - from < .05) continue;
      const start = lerpRow(a, b, (from - a.chainage) / span), end = lerpRow(a, b, (to - a.chainage) / span);
      for (const offset of offsets) {
        const base = positions.length / 3;
        for (const row of [start, end]) for (const side of [-1, 1] as const) {
          vertex(row, offset(row) + side * MARKING_HALF_WIDTH_M);
          uvs.push(side === -1 ? 0 : 1, row.chainage);
        }
        indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      }
    }
  }
  return { positions, indices, uvs };
}

/**
 * `mirror`, when given, paints the other direction's carriageway: every line is reflected
 * across the lateral offset it returns (the median barrier), so the yellow line lands on
 * that carriageway's median side and its lanes keep the same widths.
 */
export function buildRoadMarkings(samples: readonly RoadMeshSample[], mirror?: (row: RoadMeshSample) => number): RoadMarkings {
  const at = (offset: MarkingOffset): MarkingOffset => mirror ? row => 2 * mirror(row) - offset(row) : offset;
  const widest = samples.reduce((n, row) => Math.max(n, carriagewayLayout(row.width).dividersM.length), 0);
  const dividers: MarkingOffset[] = Array.from({ length: widest }, (_, i) => at(row => {
    const layout = carriagewayLayout(row.width);
    // A lane that ends merges its divider into the outside edge line.
    return layout.dividersM[i] ?? layout.rightEdgeM - MARKING_HALF_WIDTH_M * 2;
  }));
  const solid = buildStripClass(samples, [at(row => carriagewayLayout(row.width).rightEdgeM)]);
  const dashes = buildDashes(samples, dividers);
  const base = solid.positions.length / 3;
  return {
    center: buildStripClass(samples, [at(row => carriagewayLayout(row.width).leftEdgeM)]),
    edges: { positions: [...solid.positions, ...dashes.positions], uvs: [...solid.uvs, ...dashes.uvs],
      indices: [...solid.indices, ...dashes.indices.map(index => index + base)] },
  };
}

/** Retain the shared seam row (including the original mitre) on both sides.
 * Subtract the same tile anchor as the streamed road before Float32 upload. */
export function tileMarkingSamples(samples: readonly RoadMeshSample[], [start, end]: readonly [number, number],
  anchor: Readonly<{ x: number; y: number; z: number }>): RoadMeshSample[] {
  const first = samples.findIndex(s => s.chainage === start);
  const last = samples.findIndex(s => s.chainage === end);
  if (first < 0 || last <= first) throw new Error('Streamed markings require exact pavement stations');
  return samples.slice(start === 0 ? 0 : first, last + 1).map(p => ({
    ...p, x: p.x - anchor.x, y: p.y - anchor.y, z: p.z - anchor.z,
  }));
}
