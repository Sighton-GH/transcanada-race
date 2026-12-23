import type { RoadLinkData } from './road-links';

const DATA = new Map<string, RoadLinkData>();
/** Registers the links of a route (the generated modules do; tests may add their own). */
export function registerRoadLinks(data: RoadLinkData): void { DATA.set(data.routeId, data); }
export function roadLinkData(routeId: string): RoadLinkData | undefined { return DATA.get(routeId); }
