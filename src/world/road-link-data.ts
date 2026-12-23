import { LINKS as HOPE } from './generated/road-links/hope-drive';
import { LINKS as CANYON } from './generated/road-links/hope-cache-creek';
import { LINKS as THOMPSON } from './generated/road-links/cache-creek-kamloops';
import { LINKS as SHUSWAP } from './generated/road-links/kamloops-salmon-arm';
import { LINKS as MONASHEES } from './generated/road-links/salmon-arm-revelstoke';
import { LINKS as SELKIRKS } from './generated/road-links/revelstoke-golden';
import { LINKS as ROCKIES } from './generated/road-links/golden-banff';
import type { RoadLinkData } from './road-links';

const DATA = new Map<string, RoadLinkData>(), PACKED = new Map([HOPE, CANYON, THOMPSON, SHUSWAP, MONASHEES, SELKIRKS, ROCKIES].map(part => [part.routeId, part.json]));
const BRIDGES = new Map<string, ReadonlyArray<readonly [number, number]>>([HOPE, CANYON, THOMPSON, SHUSWAP, MONASHEES, SELKIRKS, ROCKIES].map(part => [part.routeId, part.bridges]));
/** Stretches of a route that stand on a bridge over a mapped road, where the route's own data has none. */
export const addedBridges = (routeId: string): ReadonlyArray<readonly [number, number]> => BRIDGES.get(routeId) ?? [];
/** Puts other links in place of a route's own (tests do; null for none at all). */
export function registerRoadLinks(data: RoadLinkData | { routeId: string; groups: null }): void {
  PACKED.delete(data.routeId);
  if (data.groups) DATA.set(data.routeId, data); else DATA.delete(data.routeId);
}
/** The mapped ramps and crossroads of a route (scripts/road-links.mjs), unpacked when first asked for. */
export function roadLinkData(routeId: string): RoadLinkData | undefined {
  const packed = PACKED.get(routeId);
  if (packed) { PACKED.delete(routeId); DATA.set(routeId, JSON.parse(packed) as RoadLinkData); }
  return DATA.get(routeId);
}
