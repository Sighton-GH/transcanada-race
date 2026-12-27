import { onStationGround, stationsForRoute, STATION_FORECOURT_HALF_LENGTH_M } from './fuel-stations';
import { servicePavement } from './land-stops';
import type { WorldRoute } from './route';

/** How far from a stop's place on the highway its yard can reach, metres. */
const NEAR_STATION_M = STATION_FORECOURT_HALF_LENGTH_M + 60;

/**
 * Pavement that is part of a tile's ground instead of its road: the service lanes of rest stops and the yards of fuel
 * stations. The ground's grip and bumps must not apply there. In the route's own frame; asked only by a wheel on the ground.
 */
export function pavedGround(route: WorldRoute): (x: number, z: number) => boolean {
  const everywhere = { x0: -Infinity, x1: Infinity, z0: -Infinity, z1: Infinity };
  const lanes = servicePavement(route, everywhere, .3);
  const stations = stationsForRoute(route.id).map(({ chainageM }) => { const p = route.sample(chainageM); return { chainageM, x: p.x, z: p.z }; });
  return (x, z) => {
    if (lanes?.(x, z)) return true;
    const near = stations.find(s => Math.abs(s.x - x) < NEAR_STATION_M && Math.abs(s.z - z) < NEAR_STATION_M);
    if (!near) return false;
    const at = route.project(x, z, near.chainageM, 200);
    return onStationGround(route, at.chainage, at.lateral);
  };
}
