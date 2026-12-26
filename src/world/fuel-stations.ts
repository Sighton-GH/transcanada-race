/**
 * Fuel and charging stops along a route. The source of truth is a JSON file under
 * tools/fuel/; scripts/fuel-stations.mjs validates it against its packaged route and writes
 * the matching module under src/world/generated/. Edit the JSON, never the generated module.
 */
import { HOPE_HIGHWAY_1_STATIONS } from './generated/hope-highway-1-stations';
import { HWY1_HOPE_CACHE_CREEK_STATIONS } from './generated/hwy1-hope-cache-creek-stations';
import { HWY1_CACHE_CREEK_KAMLOOPS_STATIONS } from './generated/hwy1-cache-creek-kamloops-stations';
import { HWY1_KAMLOOPS_SALMON_ARM_STATIONS } from './generated/hwy1-kamloops-salmon-arm-stations';
import { HWY1_SALMON_ARM_REVELSTOKE_STATIONS } from './generated/hwy1-salmon-arm-revelstoke-stations';
import { HWY1_REVELSTOKE_GOLDEN_STATIONS } from './generated/hwy1-revelstoke-golden-stations';
import { HWY1_GOLDEN_BANFF_STATIONS } from './generated/hwy1-golden-banff-stations';
import { HWY1_EAST_STATIONS } from './generated/hwy1-east-stations';
import { crossSection, undividedSection, type CrossSection } from './carriageway';
import type { RouteSample } from './route';
import { joinedSections } from './route-sections';

export type StationService = 'fuel' | 'electric';
export interface FuelStation {
  id: string;
  /** Route chainage of the modelled stop beside the shoulder (centre of the pumps). */
  chainageM: number;
  /** Highway exit number; empty for an at-grade stop in a community. */
  exit: string; place: string; services: readonly StationService[];
  status: 'modelled' | 'checked'; evidence: string;
}
export interface FuelStationSpec {
  routeId: string; checked: string; maxGapM: number; note: string;
  licences: readonly string[]; stations: readonly FuelStation[];
}

/** The stops of one section beyond Banff as its generated module holds them: section id, maxGapM, and per
 * stop its id, chainage in the section, place, services ('f' fuel, 'e' electric) and exit where it has one. */
export type CompactStations = readonly [section: string, maxGapM: number, stops: ReadonlyArray<readonly [id: string, chainageM: number, place: string, services: string, exit?: string]>];
/** Written out like the older sections' stops. All are modelled; what each rests on is in its JSON file. */
const eastStations = ([section, maxGapM, stops]: CompactStations): FuelStationSpec => {
  const file = `tools/fuel/hwy1-${section}-stations.json`;
  return { routeId: `hwy1-${section}-dev-v1`, checked: '2026-12', maxGapM, note: `Modelled stops; see ${file}`, licences: [`See ${file}`],
    stations: stops.map(([id, chainageM, place, services, exit = '']) => ({ id, chainageM, exit, place, services: Array.from(services, s => s === 'e' ? 'electric' as const : 'fuel' as const), status: 'modelled' as const, evidence: file })) };
};

const SPECS: readonly FuelStationSpec[] = [HOPE_HIGHWAY_1_STATIONS, HWY1_HOPE_CACHE_CREEK_STATIONS,
  HWY1_CACHE_CREEK_KAMLOOPS_STATIONS, HWY1_KAMLOOPS_SALMON_ARM_STATIONS, HWY1_SALMON_ARM_REVELSTOKE_STATIONS, HWY1_REVELSTOKE_GOLDEN_STATIONS, HWY1_GOLDEN_BANFF_STATIONS,
  ...HWY1_EAST_STATIONS.map(eastStations)];

/** Cross-section the stop stands beside: a divided carriageway, or a two-way undivided road. */
export type SectionOf = (widthM: number) => CrossSection;
export function stationSection(undivided: boolean): SectionOf { return undivided ? undividedSection : crossSection; }
/** Short name of where a stop is: its exit, or the community for an at-grade stop. */
export function stationLabel(station: Pick<FuelStation, 'exit' | 'place'>): string { return station.exit ? `Exit ${station.exit}` : station.place; }

/** Stations for a route id, in chainage order; empty when the route has no station file. */
export function stationsForRoute(routeId: string): readonly FuelStation[] {
  const sections = joinedSections(routeId);
  if (!sections) return SPECS.find(spec => spec.routeId === routeId)?.stations ?? [];
  // A joined race route: every section's stops at their joined chainage, each inside its section.
  let joined = JOINED_STATIONS.get(routeId);
  if (!joined || joined.sections !== sections) {
    const stations = sections.flatMap(section => (SPECS.find(spec => spec.routeId === section.routeId)?.stations ?? [])
      .map(station => ({ ...station, chainageM: station.chainageM + section.offsetM }))
      .filter(station => station.chainageM >= section.startM && station.chainageM < section.endM));
    joined = { sections, stations: Object.freeze(stations) };
    JOINED_STATIONS.set(routeId, joined);
  }
  return joined.stations;
}
const JOINED_STATIONS = new Map<string, { sections: ReturnType<typeof joinedSections>; stations: readonly FuelStation[] }>();

/** Half the length of the stop along the road; a car stopped within it is at the pumps. */
export const STATION_HALF_LENGTH_M = 25;
/** Paved apron beyond the outside verge that the forecourt stands on. */
export const STATION_APRON_DEPTH_M = 14;
/** Forecourt depth beyond the outside verge (pumps, canopy and shop), and its half length along the road. */
export const STATION_FORECOURT_DEPTH_M = STATION_APRON_DEPTH_M + 12;
export const STATION_FORECOURT_HALF_LENGTH_M = STATION_HALF_LENGTH_M + 12;
/** The blue services sign stands this far before the stop, on the outside verge. */
export const STATION_SIGN_BEFORE_M = 120;

/**
 * True when a road position (route chainage, lateral offset positive right) is on a station's forecourt, its
 * embankment or at its sign, widened by marginM: roadside trees and buildings keep out of it.
 */
export function onStationGround(route: { id: string; undivided?: boolean; sample(chainage: number): Pick<RouteSample, 'width'> }, chainageM: number, lateralM: number, marginM = 0): boolean {
  if (lateralM <= 0) return false;
  for (const station of stationsForRoute(route.id)) {
    const along = chainageM - station.chainageM;
    if (along < -STATION_SIGN_BEFORE_M - 6 - marginM || along > STATION_FORECOURT_HALF_LENGTH_M + 5 + marginM) continue;
    const c = stationSection(!!route.undivided)(route.sample(chainageM).width);
    if (Math.abs(along + STATION_SIGN_BEFORE_M) <= 4 + marginM && lateralM <= c.vergeRightM + 4 + marginM) return true;
    if (along >= -STATION_FORECOURT_HALF_LENGTH_M - 5 - marginM && lateralM <= c.vergeRightM + STATION_FORECOURT_DEPTH_M + 5 + marginM) return true;
  }
  return false;
}

/** True when a lateral offset (positive right of travel) is on the shoulder or apron beside a stop. */
export function besideStation(sample: Pick<RouteSample, 'width'>, lateralM: number, section: SectionOf = crossSection): boolean {
  const c = section(sample.width);
  return lateralM >= c.rightEdgeM - 1.2 && lateralM <= c.vergeRightM + STATION_APRON_DEPTH_M;
}

/** The next station at or ahead of a chainage, or null past the last one. */
export function nextStation(stations: readonly FuelStation[], chainageM: number, service?: StationService): FuelStation | null {
  return stations.find(station => station.chainageM >= chainageM - STATION_HALF_LENGTH_M && (!service || station.services.includes(service))) ?? null;
}

/** The station whose stop (shoulder beside the pumps) contains this road position, if any. */
export function stationAt(stations: readonly FuelStation[], chainageM: number, sample: Pick<RouteSample, 'width'>, lateralM: number, service?: StationService, section: SectionOf = crossSection): FuelStation | null {
  if (!besideStation(sample, lateralM, section)) return null;
  return stations.find(station => Math.abs(station.chainageM - chainageM) <= STATION_HALF_LENGTH_M && (!service || station.services.includes(service))) ?? null;
}

/** Lateral offset (positive right) of the stopping place on the outside shoulder beside the pumps. */
export function stationStopOffsetM(sample: Pick<RouteSample, 'width'>, vehicleWidthM: number, section: SectionOf = crossSection): number {
  const c = section(sample.width);
  return c.pavedRightM - vehicleWidthM / 2 - .35;
}

/** Short HUD text about the next stop that sells this resource, e.g. "FUEL 12.4 KM · EXIT 58". */
export function stationHint(stations: readonly FuelStation[], chainageM: number, service: StationService): string | null {
  const next = nextStation(stations, chainageM, service);
  if (!next) return null;
  const label = service === 'electric' ? 'CHARGER' : 'FUEL';
  const km = Math.max(0, next.chainageM - chainageM) / 1000;
  return `${label} ${km < .05 ? 'HERE' : `${km.toFixed(km < 10 ? 1 : 0)} KM`} · ${stationLabel(next).toUpperCase()}`;
}
