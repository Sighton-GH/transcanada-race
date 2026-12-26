/**
 * How far from the road the player's car may go. The ground reaches 820 m from the road (further in the mountains)
 * where every tile is loaded, but only the tiles beside the car are, so what is really under a car driving away from
 * the road ends sooner: measured every 50 m of the whole route with the tiles a drive always has, on both sides, at
 * 302 m or more, except at two places (NARROW). The limit is the distance to the nearest part of the road, wherever
 * on the route that is, so another bend of the road never lies beyond it. It holds round both ends of the route too.
 */
import { interchangePlans, rampPoint, rampRow } from '../world/interchanges';
import { linkReach } from '../world/road-places';
import type { WorldRoute } from '../world/route';

/** Nothing passes this distance from the centre line of the road, metres. */
export const MAP_EDGE_M = 290;
/** The warning and the resistance start this far inside it. */
export const MAP_EDGE_BAND_M = 50;
/** Ends of crossroads and ramps are at least this far inside the edge, so they are clear of the band. */
const BUILT_MARGIN_M = 64;
/** Joined chainages beside which the loaded ground ends sooner (245 m at km 394.5, 205 m at km 721.1). */
// Leave 20 m of loaded ground for a car sliding past the boundary. The old
// 30 m allowance pulled the braking band onto cross streets in narrow cuts.
const GROUND_RESERVE_M = 20;
const NARROW: ReadonlyArray<{ fromM: number; toM: number; edgeM: number }> = [
  { fromM: 393_900, toM: 395_600, edgeM: 245 - GROUND_RESERVE_M }, { fromM: 720_700, toM: 722_300, edgeM: 205 - GROUND_RESERVE_M },
];
/** How fast the edge comes in or goes out along the road beside such a place. */
const TAPER = .5;

export interface MapEdgeAt {
  /** Metres left to the edge; negative beyond it. */
  roomM: number;
  /** Horizontal unit direction to the nearest part of the road. */
  toward: { x: number; z: number };
}
interface Section { world: { route: WorldRoute }; offsetM: number }

export class MapEdge {
  private readonly wide: Array<{ atM: number; edgeM: number }> = [];
  private readonly narrow: typeof NARROW;
  /** `sections`: the packages a joined route is made of, which carry the interchanges. */
  constructor(private readonly route: WorldRoute, sections?: readonly Section[]) {
    this.narrow = sections ? NARROW : [];
    for (const { world, offsetM } of sections ?? [{ world: { route }, offsetM: 0 }]) for (const plan of interchangePlans(world.route)) {
      const x = plan.crossroad, points: Array<readonly [number, number]> = [];
      for (let r = x.endLeft; r < x.endRight + 20; r += 20) { const at = Math.min(r, x.endRight); points.push([x.ox + x.nx * at, x.oz + x.nz * at]); }
      for (const ramp of plan.ramps) for (let q = ramp.qStart; q < ramp.qLast; q += 40) { const row = rampRow(world.route, ramp, q, q < ramp.qNose), p = rampPoint(row, row.outside); points.push([p[0], p[2]]); }
      for (const [px, pz] of points) {
        const near = world.route.project(px, pz);
        if (near.distance + BUILT_MARGIN_M > MAP_EDGE_M) this.wide.push({ atM: near.chainage + offsetM, edgeM: near.distance + BUILT_MARGIN_M });
      }
    }
    // The mapped ramps and roads, some of which run farther out than any drawn from a plan.
    for (const { world, offsetM } of sections ?? [{ world: { route }, offsetM: 0 }]) for (const [atM, reachM] of linkReach(world.route.id)) if (reachM + BUILT_MARGIN_M > MAP_EDGE_M) this.wide.push({ atM: atM + offsetM, edgeM: reachM + BUILT_MARGIN_M });
  }
  /** Distance of the edge from the road at a chainage. */
  edgeM(chainage: number): number {
    let edge = MAP_EDGE_M;
    for (const zone of this.wide) edge = Math.max(edge, zone.edgeM - Math.max(0, Math.abs(chainage - zone.atM) - 120) * TAPER);
    for (const zone of this.narrow) edge = Math.min(edge, zone.edgeM + Math.max(0, zone.fromM - chainage, chainage - zone.toM) * TAPER);
    return edge;
  }
  /** Where a car near the edge stands, or null well inside it. `distanceM`: its distance to the stretch of road it is on, an upper bound. */
  at(position: Readonly<{ x: number; z: number }>, distanceM: number): MapEdgeAt | null {
    if (distanceM < 120) return null;
    const near = this.route.project(position.x, position.z), roomM = this.edgeM(near.chainage) - near.distance;
    if (roomM > MAP_EDGE_BAND_M || near.distance < 1) return null;
    return { roomM, toward: { x: (near.sample.x - position.x) / near.distance, z: (near.sample.z - position.z) / near.distance } };
  }
}

/** Slower than this braking is not felt as a wall; a car that would stop inside the edge anyway is left alone. */
const GENTLE_MPS2 = 3;
/**
 * The speed away from the road that a car this far from the edge may have after `dt`: slowed as evenly as it takes to
 * stand still at the edge, whatever its speed, and eased back to it from beyond.
 */
export function outwardSpeedAtEdge(outwardMps: number, roomM: number, dt: number): number {
  if (roomM <= 0) return Math.min(outwardMps, Math.max(-4, roomM * .8));
  if (outwardMps <= 0) return outwardMps;
  const needed = outwardMps ** 2 / (2 * roomM);
  // A little more than needed, so an engine at full throttle is held as well. Never more than half the way to the edge in one step.
  return Math.min(needed > GENTLE_MPS2 ? Math.max(0, outwardMps - 1.3 * needed * dt) : outwardMps, roomM / (2 * dt));
}
