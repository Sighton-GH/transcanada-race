/** The ground under and round the yards of the fuel stops, level with them: cut where the hillside stood in a yard, filled where one hung in the air. */
import { forecourtShare, STATION_FORECOURT_DEPTH_M, STATION_FORECOURT_HALF_LENGTH_M, stationSection, stationsForRoute } from './fuel-stations';
import { linkPavementAt } from './road-links';
import { onInterchangePavement } from './interchanges';
import type { Vec3 } from './geodesy';
import { levelAcross } from './race-vertical';
import { ROAD_SURFACE_RISE_M } from './road-surface';
import type { WorldRoute } from './route';

/** The yard's surface above the road's. */
export const FORECOURT_RISE_M = .03;
/** The ground lies this far under the yard: enough not to flicker through it far off. */
const UNDER_M = .06;
/** Level ground kept round the yard, and how steeply its banks run out into the hillside. */
const EDGE_M = 9, BANK = .5, REACH_M = 24;

/** Levels the ground of one tile where a yard is. `interval` is the tile's stretch of the route. Returns how many points were moved. */
export function levelStationGround(route: WorldRoute, terrain: { mesh: { positions: Float32Array | Float64Array | number[] }; anchor: Vec3 }, interval: readonly [number, number]): number {
  const reachM = STATION_FORECOURT_HALF_LENGTH_M + EDGE_M + REACH_M, { mesh: { positions }, anchor } = terrain; let moved = 0;
  for (const station of stationsForRoute(route.id)) {
    if (station.chainageM + reachM < interval[0] || station.chainageM - reachM > interval[1]) continue;
    const middle = route.sample(station.chainageM), section = stationSection(route.twoWayAt(station.chainageM)), far = (reachM + 40) ** 2;
    for (let i = 0; i < positions.length; i += 3) {
      const x = positions[i]! + anchor.x, z = positions[i + 2]! + anchor.z; if ((x - middle.x) ** 2 + (z - middle.z) ** 2 > far) continue;
      const { chainage, lateral, sample } = route.project(x, z, station.chainageM, reachM + 40), c = section(sample.width), along = chainage - station.chainageM; if (lateral <= c.pavedRightM + .05) continue;
      const over = Math.abs(along) - STATION_FORECOURT_HALF_LENGTH_M, outer = c.pavedRightM + (c.vergeRightM + STATION_FORECOURT_DEPTH_M - c.pavedRightM) * forecourtShare(along);
      // Past the ends of the yard the verge and what lies on it fall as they do along the whole road.
      const away = Math.max(0, Math.hypot(Math.max(0, over), Math.max(0, lateral - outer)) - EDGE_M); if (away > REACH_M || over > 0 && lateral < c.vergeRightM + 1 || onInterchangePavement(route, chainage, lateral)) continue;
      const level = sample.y + ROAD_SURFACE_RISE_M + FORECOURT_RISE_M - UNDER_M + levelAcross(route, station.chainageM) * lateral - anchor.y, y = positions[i + 1]!, now = Math.min(level + away * BANK, Math.max(level - away * BANK, y));
      // A corner of a 4 m ground cell outside the road can lift the
      // opposite half of the cell through the lane. Keep its graded height.
      if (now > y && linkPavementAt(route, x, z, chainage, 2).some(h => h.y - anchor.y < now && h.y - anchor.y > y - 1)) continue;
      if (now !== y) { positions[i + 1] = now; moved++; }
    }
  }
  return moved;
}
