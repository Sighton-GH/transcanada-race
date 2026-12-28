import { footprintShape } from './building-kinds';
import { layout } from './generated/route-sites';
import { LANES, SITES } from './land-sites';
import type { WorldRoute } from './route';

export const stripHalfWidth = (id: number): number => (layout.halfWidths as Record<number, number>)[id] ?? 2.5;

/** The service lanes are missing from some planting masks. Clear only their
 * mapped widths plus the half diagonal of a 4.8 x 1.8 m parked car. The
 * same clearance applies to parked cars, lamp posts, trees and scatter. */
export function servicePavement(route: WorldRoute, bounds: Readonly<{ x0: number; x1: number; z0: number; z1: number }>, clearanceM = 2.6) {
  const strips: ((x: number, z: number) => boolean)[] = [];
  for(const site of SITES){
    const ring=site.ring.map(([lat,lon,height])=>route.frame.toLocal({lat,lon,height}));
    const {cx,cz,ux,uz,halfLengthM,halfWidthM}=footprintShape(ring);
    const margin=(site.kind==='scale'?8:3),r=Math.hypot(halfLengthM+margin,halfWidthM+margin);
    if(cx+r<bounds.x0||cx-r>bounds.x1||cz+r<bounds.z0||cz-r>bounds.z1)continue;
    strips.push((x,z)=>Math.abs((x-cx)*ux+(z-cz)*uz)<halfLengthM+margin&&
      Math.abs((z-cz)*ux-(x-cx)*uz)<halfWidthM+margin);
  }
  for (const [id, points] of Object.entries(LANES)) {
    const local = points.map(([lat, lon, height]) => route.frame.toLocal({ lat: lat!, lon: lon!, height: height! }));

    const half = stripHalfWidth(Number(id)) + clearanceM;
    const xs = local.map((p) => p.x),
      zs = local.map((p) => p.z);
    const west = Math.min(...xs) - half,
      east = Math.max(...xs) + half,
      south = Math.min(...zs) - half,
      north = Math.max(...zs) + half;
    if(east<bounds.x0||west>bounds.x1||north<bounds.z0||south>bounds.z1)continue;
    const segments: ((x: number, z: number) => boolean)[] = [];
    strips.push((x, z) => x >= west && x <= east && z >= south && z <= north && segments.some((hit) => hit(x, z)));
    for (let i = 1; i < local.length; i++) {
      const p = local[i - 1]!,
        q = local[i]!,
        dx = q.x - p.x,
        dz = q.z - p.z,
        len2 = dx * dx + dz * dz;
      if (!len2) continue;
      segments.push((x, z) => {
        const t = Math.max(0, Math.min(1, ((x - p.x) * dx + (z - p.z) * dz) / len2));
        return (x - p.x - t * dx) ** 2 + (z - p.z - t * dz) ** 2 < half * half;
      });
    }
  }
  return strips.length ? (x: number, z: number) => strips.some((hit) => hit(x, z)) : undefined;
}
