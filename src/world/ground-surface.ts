import { assertJoinedStripWinding } from './road-surface';
import type { RoadMeshSample } from './road-surface';
import type { TerrainGrid } from './terrain';
import { buildTerrainGeometry } from './terrain-surface';
import { mergeSurfaces } from './surface-sampler';

/** The visible gravel reconstruction is also a real collision surface. */
export function buildShoulderGeometry(terrain: TerrainGrid, roadSamples: readonly RoadMeshSample[]): { positions: number[]; indices: number[]; uvs: number[] } {
  const positions: number[] = [], indices: number[] = [], uvs: number[] = [];
  for (let i = 0; i < roadSamples.length; i++) {
    const p = roadSamples[i]!;
    for (const side of [-1, 1]) {
      const offset = (p.width / 2 + 8) * side * (p.miterScale ?? 1);
      const x = p.x + Math.cos(p.heading) * offset;
      const z = p.z - Math.sin(p.heading) * offset;
      const y = p.structure === 'bridge' ? p.y - 3 : Math.min(p.y, terrain.sampleHeight(x, z) ?? p.y);
      positions.push(x, y - .12, z); uvs.push(side === -1 ? 0 : 1, p.chainage / 4);
    }
    if (i > 0) { const a = (i - 1) * 2, b = a + 1, c = i * 2, d = c + 1; indices.push(a, c, b, b, c, d); }
  }
  assertJoinedStripWinding({ positions, indices }, roadSamples, 'shoulder');
  return { positions, indices, uvs };
}

export function buildGroundGeometry(terrainGrid: TerrainGrid, roadSamples: readonly RoadMeshSample[], includeShoulder = true) {
  const terrain = buildTerrainGeometry(terrainGrid, roadSamples);
  const shoulder = includeShoulder ? buildShoulderGeometry(terrainGrid, roadSamples) : { positions: [], indices: [], uvs: [] };
  const surface = mergeSurfaces([terrain, shoulder]);
  return { terrain, shoulder, surface };
}
