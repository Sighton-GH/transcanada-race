/**
 * Fuel and charging stops along a route. The source of truth is a JSON file under
 * tools/fuel/; scripts/fuel-stations.mjs validates it against its packaged route and writes
 * the matching module under src/world/generated/. Edit the JSON, never the generated module.
 */
import { HOPE_HIGHWAY_1_STATIONS } from './generated/hope-highway-1-stations';
import { crossSection } from './carriageway';
import type { RouteSample } from './route';

export type StationService = 'fuel' | 'electric';
export interface FuelStation {
  id: string;
  /** Route chainage of the modelled stop beside the shoulder (centre of the pumps). */
  chainageM: number;
  exit: string; place: string; services: readonly StationService[];
  status: 'modelled' | 'checked'; evidence: string;
}
export interface FuelStationSpec {
  routeId: string; checked: string; maxGapM: number; note: string;
  licences: readonly string[]; stations: readonly FuelStation[];
}

const SPECS: readonly FuelStationSpec[] = [HOPE_HIGHWAY_1_STATIONS];

/** Stations for a route id, in chainage order; empty when the route has no station file. */
export function stationsForRoute(routeId: string): readonly FuelStation[] {
  return SPECS.find(spec => spec.routeId === routeId)?.stations ?? [];
}

/** Half the length of the stop along the road; a car stopped within it is at the pumps. */
export const STATION_HALF_LENGTH_M = 25;
/** Paved apron beyond the outside verge that the forecourt stands on. */
export const STATION_APRON_DEPTH_M = 14;

/** True when a lateral offset (positive right of travel) is on the shoulder or apron beside a stop. */
export function besideStation(sample: Pick<RouteSample, 'width'>, lateralM: number): boolean {
  const c = crossSection(sample.width);
  return lateralM >= c.rightEdgeM - 1.2 && lateralM <= c.vergeRightM + STATION_APRON_DEPTH_M;
}

/** The next station at or ahead of a chainage, or null past the last one. */
export function nextStation(stations: readonly FuelStation[], chainageM: number, service?: StationService): FuelStation | null {
  return stations.find(station => station.chainageM >= chainageM - STATION_HALF_LENGTH_M && (!service || station.services.includes(service))) ?? null;
}

/** The station whose stop (shoulder beside the pumps) contains this road position, if any. */
export function stationAt(stations: readonly FuelStation[], chainageM: number, sample: Pick<RouteSample, 'width'>, lateralM: number, service?: StationService): FuelStation | null {
  if (!besideStation(sample, lateralM)) return null;
  return stations.find(station => Math.abs(station.chainageM - chainageM) <= STATION_HALF_LENGTH_M && (!service || station.services.includes(service))) ?? null;
}

/** Lateral offset (positive right) of the stopping place on the outside shoulder beside the pumps. */
export function stationStopOffsetM(sample: Pick<RouteSample, 'width'>, vehicleWidthM: number): number {
  const c = crossSection(sample.width);
  return c.pavedRightM - vehicleWidthM / 2 - .35;
}

/** Short HUD text about the next stop that sells this resource, e.g. "FUEL 12.4 KM · EXIT 58". */
export function stationHint(stations: readonly FuelStation[], chainageM: number, service: StationService): string | null {
  const next = nextStation(stations, chainageM, service);
  if (!next) return null;
  const label = service === 'electric' ? 'CHARGER' : 'FUEL';
  const km = Math.max(0, next.chainageM - chainageM) / 1000;
  return `${label} ${km < .05 ? 'HERE' : `${km.toFixed(km < 10 ? 1 : 0)} KM`} · EXIT ${next.exit}`;
}
