import type { Vec3 } from './geodesy';
import type { TileSurface } from './interchanges';
import { grainAlong, grainAt } from './road-link-meshes';
import { linkPavementAt, linkPlans } from './road-links';
import type { WorldRoute } from './route';

// OSM way 42115380 v4, surface=asphalt. Guard against a future compiler
// assigning r15 to another feature: the retained rounded way endpoints
// and direction must agree. Gravel outside this mapped lane is unchanged.
type SurfaceTriangles = Pick<TileSurface, 'positions' | 'indices'>;
export function mappedLaneMaterial(route: WorldRoute, anchor: Vec3, interval: readonly [number, number], shoulder: SurfaceTriangles): { asphalt: TileSurface; gravel: SurfaceTriangles } | undefined {
  // Only the pinned Cache Creek–Kamloops source contains this asphalt way.
  // Avoid planning links for all other streamed legs.
  if (route.id !== 'hwy1-cache-creek-kamloops-dev-v1') return;
  const link = linkPlans(route, interval[0], interval[1]).find(g => g.spec.id === '367-77557')?.links.find(l => {
    const a = l.spec.points[0], b = l.spec.points.at(-1);
    return l.spec.id === 'r15' && l.spec.kind === 'ramp' && l.spec.oneway && a?.[0] === 50.653659 && a[1] === -120.369848 && b?.[0] === 50.653086 && b[1] === -120.373608;
  });
  if (!link) return;
  const { positions, indices } = shoulder, along = grainAlong(link);
  const minX = Math.min(...link.rows.map(r => r.x)) - 10, maxX = Math.max(...link.rows.map(r => r.x)) + 10;
  const minZ = Math.min(...link.rows.map(r => r.z)) - 10, maxZ = Math.max(...link.rows.map(r => r.z)) + 10;
  const sample = (x: number, y: number, z: number) => {
    x += anchor.x; y += anchor.y; z += anchor.z;
    if (x < minX || x > maxX || z < minZ || z > maxZ) return;
    const chainage = (interval[0] + interval[1]) / 2;
    const valid = (h: ReturnType<typeof linkPavementAt>[number]) => h.plan === link && h.lane && Math.abs(h.y - y) <= .15;
    // The row index has hairline gaps at cross-section joins. A 3 cm
    // query only recovers points safely within a lane, never near its edge.
    const hit = linkPavementAt(route, x, z, chainage).find(valid) ?? linkPavementAt(route, x, z, chainage, .03).find(h => valid(h) && h.o > h.row.laneLeft + .10 && h.o < h.row.laneRight - .10);
    if (!hit) return;
    const a = hit.row, b = link.rows[link.rows.indexOf(a) + 1] ?? a;
    const da = (x - a.x) * -a.nz + (z - a.z) * a.nx, db = (x - b.x) * -b.nz + (z - b.z) * b.nx;
    const t = Math.max(0, Math.min(1, da / Math.max(1e-6, da - db)));
    const row = { ...a, laneLeft: a.laneLeft + (b.laneLeft - a.laneLeft) * t, u: a.u + (b.u - a.u) * t };
    return [grainAt(row, hit.o), along(row)];
  };
  const asphaltPositions: number[] = [], asphaltIndices: number[] = [], asphaltUvs: number[] = [], gravelIndices: number[] = [];
  const moved = new Map<number, number>();
  const lookup = new Map<number, ReturnType<typeof sample>>();
  const uv = (i: number) => {
    if (!lookup.has(i)) lookup.set(i, sample(positions[3 * i]!, positions[3 * i + 1]!, positions[3 * i + 2]!));
    return lookup.get(i);
  };
  for (let i = 0; i < indices.length; i += 3) {
    const tri = [indices[i]!, indices[i + 1]!, indices[i + 2]!];
    const at = tri.map(uv);
    // Reclassify only entire existing triangles. Never add a second surface,
    // change the grade, or colour a triangle extending onto the gravel verge.
    const inside = (a: number, b: number, c: number) => sample(...[0, 1, 2].map(k => a * positions[3 * tri[0]! + k]! + b * positions[3 * tri[1]! + k]! + c * positions[3 * tri[2]! + k]!) as [number, number, number]);
    if (at.some(v => !v) || !inside(.5, .5, 0) || !inside(.5, 0, .5) || !inside(0, .5, .5) || !inside(1 / 3, 1 / 3, 1 / 3)) { gravelIndices.push(...tri); continue; }
    tri.forEach((id, j) => {
      let n = moved.get(id);
      if (n === undefined) {
        n = asphaltPositions.length / 3; moved.set(id, n);
        asphaltPositions.push(positions[3 * id]!, positions[3 * id + 1]!, positions[3 * id + 2]!);
        asphaltUvs.push(...at[j]!);
      }
      asphaltIndices.push(n);
    });
  }
  if (asphaltIndices.length) return { asphalt: { positions: Float32Array.from(asphaltPositions), indices: Uint32Array.from(asphaltIndices), uvs: asphaltUvs }, gravel: { ...shoulder, indices: Uint32Array.from(gravelIndices) } };
}
