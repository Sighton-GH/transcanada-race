import { MeshBuilder, type TileSurface } from './interchanges';
import { LAND } from './land-classes';
import type { LandUse } from './land-use';
import type { P3 } from './road-links';
import { Beams } from './road-link-meshes';
import type { WorldRoute } from './route';
import { servicePavement } from './service-pavement';

/** A piece of rail on a high bank beside a side road: the edge of the pavement, the way out from it, and the rail's cross-section at both ends. */
export interface BankRail { from: P3; to: P3; out: readonly [number, number]; a: P3[]; b: P3[] }
/** So far past both ends of a rail nothing may cross it either: a car turns in there, metres. */
const TURN_M = 2;

/** The rails of a road piece that stand in nobody's way: a service lane, a street or a parking lot that begins beside the road keeps its entrance. */
export function bankRails(route: WorldRoute, rails: readonly BankRail[], anchor: Readonly<{ x: number; y: number; z: number }>, use?: LandUse | null): TileSurface | undefined {
  if (!rails.length) return undefined;
  const xs = rails.flatMap(r => [r.from[0], r.to[0]]), zs = rails.flatMap(r => [r.from[2], r.to[2]]);
  const service = servicePavement(route, { x0: Math.min(...xs) - 5, x1: Math.max(...xs) + 5, z0: Math.min(...zs) - 5, z1: Math.max(...zs) + 5 }, .5);
  const crossed = ({ from, to, out }: BankRail) => {
    const dx = to[0] - from[0], dz = to[2] - from[2], long = Math.hypot(dx, dz) || 1, n = Math.ceil(long + 2 * TURN_M);
    for (let k = 0; k <= n; k++) for (const d of [.3, 1.2, 2.5]) {
      const t = (k / n * (long + 2 * TURN_M) - TURN_M) / long, x = from[0] + dx * t + out[0] * d, z = from[2] + dz * t + out[1] * d;
      if (service?.(x, z)) return true;
      const kind = d > 1 ? use?.at(x, z) : undefined;
      if (kind === LAND.street || kind === LAND.parking) return true;
    }
    return false;
  };
  const made = new MeshBuilder(anchor), beams = new Beams(made);
  rails.forEach(rail => { if (!crossed(rail)) beams.add('rail', rail.a, rail.b, { bottom: true }); });
  beams.done();
  const surface = made.surface();
  return surface.indices.length ? surface : undefined;
}
