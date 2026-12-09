import { ROAD_SURFACE_RISE_M } from '../world/road-surface';
import type { RoadMeshSample } from '../world/road-surface';

export interface Strip {
  positions: number[];
  indices: number[];
  uvs: number[];
}

export interface RoadMarkings {
  center: Strip;
  edges: Strip;
}

const MARKING_HALF_WIDTH_M = .075;
const CENTRELINE_OFFSET_M = .15;
const EDGE_LINE_INSET_M = .3;

type MarkingOffset = (row: RoadMeshSample) => number;

function buildStripClass(samples: readonly RoadMeshSample[], offsets: readonly MarkingOffset[]): Strip {
  const positions: number[] = [], indices: number[] = [], uvs: number[] = [];
  const verticesPerRow = offsets.length * 2;
  for (let rowIndex = 0; rowIndex < samples.length; rowIndex++) {
    const row = samples[rowIndex]!, nx = Math.cos(row.heading), nz = -Math.sin(row.heading);
    for (const offset of offsets) {
      for (const side of [-1, 1] as const) {
        const lateral = offset(row) + side * MARKING_HALF_WIDTH_M;
        positions.push(row.x + nx * lateral * (row.miterScale ?? 1), row.y + ROAD_SURFACE_RISE_M + .015, row.z + nz * lateral * (row.miterScale ?? 1));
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

/** Provisional two-way development markings: source lane counts are joined, but
 * every excerpt direction remains Unknown, so no third-lane direction or passing
 * side is invented here. */
export function buildRoadMarkings(samples: readonly RoadMeshSample[]): RoadMarkings {
  return {
    center: buildStripClass(samples, [() => -CENTRELINE_OFFSET_M, () => CENTRELINE_OFFSET_M]),
    edges: buildStripClass(samples, [row => -(row.width / 2 - EDGE_LINE_INSET_M), row => row.width / 2 - EDGE_LINE_INSET_M]),
  };
}
