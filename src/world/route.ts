import {hasRailOverpassGrades,railOverpassRise} from './rail-overpass-grade';
import {applyTankHillModel,tankHillExactStations,tankHillBlendEased} from './tank-hill';
import {LAKE_LOUISE_ALIGNMENT_FROM_M,LAKE_LOUISE_ROUTE_ID} from './generated/lake-louise-v9-westbound';
import { applyLaneSurvey, sourceLaneTransferStations } from './lane-survey';
import { alignments } from './generated/alignments';
import {ROGERS_ALIGNMENT_FROM_M,ROGERS_ROUTE_ID} from './generated/rogers-v3-westbound';
import {YOHO_ALIGNMENT_FROM_M,YOHO_ROUTE_ID} from './generated/yoho-v4-westbound';
import {GOLDEN_NORTH_ALIGNMENT_FROM_M,GOLDEN_NORTH_ROUTE_ID} from './generated/golden-north-v8-westbound';
import {GOLDEN_WEST_V7_ALIGNMENT} from './generated/golden-west-v7-alignment';
import {SAVONA_ALIGNMENT_FROM_M,SAVONA_ROUTE_ID} from './generated/savona-v6-westbound';
import {WEST_PASS_ALIGNMENT_FROM_M,WEST_PASS_ROUTE_ID} from './generated/west-pass-v5-westbound';
import { canyon } from './generated/canyon';
import { carriagewayWidthForLanes } from './carriageway';
import { addedBridges } from './road-link-data';
import { rivers } from './generated/river-structures';
import { deckBoundaryStations, mappedDeckSides } from './directional-bridges';
import { commonBridgeBoundaryStations,mappedCommonBridgeAt } from './common-bridge-overrides';
import { canyon as canyonInfrastructure, canyonRoute } from './generated/canyon-structures';
import { LocalFrame, assertGeodetic, geodesicDistance } from './geodesy';
import type { Geodetic, Vec3 } from './geodesy';
import { readBoundedBytes } from './bounded-bytes';
import { HOPE_ROUTE_ID, applyHopeLaneSections, hopeOppositeExcluded } from './highway-lanes';
import { smoothCentreline, taperWidths, type SmoothingReport } from './centreline-smoothing';
import { EASED_SCALE_TOLERANCE, easeCentreline, type EasingReport } from './centreline-easing';
import { JOIN_BLEND_M, JOIN_TURN_M, rogersShedCorridor } from './route-sections';
import { STATION, STATION_CHAINAGE, STATION_HEIGHT, STATION_LAT, STATION_LON, STATION_WIDTH, STATION_X, STATION_Y, STATION_Z, StationStore, madeOnDemand } from './station-store';
export interface RouteCoordinate extends Geodetic {
  chainage: number;
  width: number;
  sourceId: string;
  structure?: 'road' | 'bridge' | 'tunnel' | 'unknown';
}
export interface RoutePoint extends RouteCoordinate, Vec3 {}
export interface RouteSample extends RoutePoint { heading: number; grade: number }
export interface RoutePackage {
  schemaVersion: 1;
  id: string;
  title: string;
  fullRouteComplete: boolean;
  elevationStatus: string;
  sourceIds: string[];
  origin: Geodetic;
  points: RouteCoordinate[];
  /** For development excerpts, the canonical station at local route zero. */
  nationalChainageOffsetMetres?: number;
  /** Source station where the strip begins preserving every route vertex. */
  meshVertexJoinsFromM?: number;
  /** Preserve longer individual legs at tight turns when their mitres need the space. */
  meshStationSpacingM?: 12;
  /** Actual source approach behind the start grid; never contributes race distance. */
  startApproach?: RouteCoordinate[];
  productionReady?: boolean;
  collisionReady?: boolean;
  roadSurfaceVerified?: boolean;
  /** Authored chapter scoring line. Collision authority comes from the verified stream. */
  chapterFinish?: { kind: 'hope-water-avenue'; scoringChainageM: number };
  /** Two-way undivided highway on one centreline (Highway 1 legs beyond Hope): centre-line
   * paint, symmetric shoulders, no median barrier, lined tunnels. */
  undivided?: boolean;
  /** With `undivided`: sections, [from, to] in route chainage, where the highway is divided
   * after all. There the centreline is the eastbound carriageway, and the westbound one is
   * mirrored across a median barrier as on the Hope route (scripts/hwy1/build-leg.mjs). */
  dividedSpans?: Array<[number, number]>;
  /** A joined race route (src/world/race-world.ts): chainages where one section's road meets
   * the next. The two packages' centrelines can step a metre or two sideways there, so the
   * route scale check allows that one interval to differ from its chainage. */
  sectionJoins?: number[];
  /** The centreline was eased into continuous curves at load (src/world/centreline-easing.ts): chainage stays the
   * package's, so it may differ from the measured length of a tight bend by up to EASED_SCALE_TOLERANCE. */
  eased?: boolean;
  /** Stations were moved onto the mapped road (applyAlignments) and keep the package's chainage, with the same tolerance. */
  moved?: boolean;
  /** Source-constrained reconstructed Tank Hill; absent on all historical raw packages. */
  tankHillModel?: boolean;
  /** Where a divided package hands over to a two-way road: its median closes over the MEDIAN_OPENING_M before this chainage. */
  undividedFromM?: number;
}
export interface WorldAssetDescriptor { url: string; sha256: string; bytes: number }
export interface PackageDescriptor extends WorldAssetDescriptor { id: string; startChainage: number; endChainage: number }
export interface WorldManifest {
  schemaVersion: 1;
  id: string;
  title: string;
  fullRouteComplete: boolean;
  totalLength: number;
  coverage: string;
  route: PackageDescriptor;
  terrain?: WorldAssetDescriptor;
  chapterIndex?: WorldAssetDescriptor;
  attribution: string[];
  knownLimitations: string[];
}
export interface RouteProjection { chainage: number; lateral: number; distance: number; sample: RouteSample }
/** The value `t` of the way from one number of a table to another. Not a function made inside `sample`: that made a new object for each number it gave, thousands of times a frame. */
const mixed = (n: Float64Array, a: number, b: number, t: number) => n[a]! + (n[b]! - n[a]!) * t;
/** Road segments per block that an unhinted projection rules in or out together. */
const PROJECT_BLOCK = 64;
/** The same for a search near a known place that is `WIDE_SEARCH` segments or longer: kilometres of road, asked for every bit of ground where two map sections meet. */
const WIDE_BLOCK = 16, WIDE_SEARCH = 96;
export const MAX_WORLD_PACKAGE_BYTES = 25 * 1024 * 1024;
/** Largest sideways step allowed where two sections of a joined race route meet. */
export const MAX_SECTION_JOIN_STEP_M = 8;
/** Scale tolerance over the first JOIN_BLEND_M of a section, where its line bends a few metres sideways onto the section before it and turns onto its last bearing (at Cache Creek 14 degrees and 8 m on a bend, which changes its length by up to 6%). */
export const MAX_JOIN_BLEND_SCALE = .07;
/** Length over which a two-way road's edges and centre line open into a divided carriageway's. */
export const MEDIAN_OPENING_M = 100;
export const MAX_CHAPTER_INDEX_BYTES = 512 * 1024;
export const HOPE_SCORING_CHAINAGE_M = 171274.7337128037;
export const HOPE_COLLISION_CAP_M = HOPE_SCORING_CHAINAGE_M + 90;
const HOPE_WATER_AVENUE_APPROACH = 'NRN_BC_14_0_ROADSEG:4de9c5fe968311d99c9f000ea65e52d8:11089:0';
const HOPE_WATER_AVENUE_RUNOUT = 'NRN_BC_14_0_ROADSEG:ba12fc14968311d99c9f000ea65e52d8:2186:0';
const HOPE_DOUGLAS_KNOT = { lat: 49.38084916925842, lon: -121.44609833030665 };
const HORSESHOE_BAY_KNOT = { lat: 49.37332865898518, lon: -123.27204873213584 };
function validSha256(value: string): boolean { return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value); }
function validPackageBytes(bytes: number): boolean { return Number.isSafeInteger(bytes) && bytes > 0 && bytes <= MAX_WORLD_PACKAGE_BYTES; }
function validPackageDescriptor(descriptor: WorldAssetDescriptor): boolean {
  return !!descriptor && typeof descriptor.url === 'string' && /^\/world\/[a-zA-Z0-9_./-]+$/.test(descriptor.url) && !descriptor.url.includes('..') && validSha256(descriptor.sha256) && validPackageBytes(descriptor.bytes);
}
export type DevelopmentWorld = 'hope-preview';
export function validateWorldManifest(m: WorldManifest, development?: DevelopmentWorld): void {
  if (!m || typeof m !== 'object' || m.schemaVersion !== 1 || typeof m.id !== 'string' || !m.id || typeof m.title !== 'string' || !m.title || typeof m.fullRouteComplete !== 'boolean' || typeof m.coverage !== 'string' || !m.coverage || !Array.isArray(m.attribution) || !m.attribution.every(a => typeof a === 'string') || !Array.isArray(m.knownLimitations) || !m.knownLimitations.every(a => typeof a === 'string')) throw new Error('Invalid world manifest');
  if (!Number.isFinite(m.totalLength) || m.totalLength <= 0) throw new Error('Invalid world manifest totalLength');
  const route = m.route;
  if (!route || typeof route.id !== 'string' || !route.id || !validPackageDescriptor(route) || !Number.isFinite(route.startChainage) || !Number.isFinite(route.endChainage) || route.endChainage <= route.startChainage) throw new Error('Invalid world manifest route descriptor');
  if (m.terrain !== undefined && !validPackageDescriptor(m.terrain)) throw new Error('Invalid world manifest terrain descriptor');
  const index = m.chapterIndex;
  if (index === undefined && (route.id === 'nrn-bc-hope-offline-v1' || (!m.fullRouteComplete && route.startChainage === 0 && m.totalLength === HOPE_COLLISION_CAP_M))) {
    // The isolated handoff build can explicitly opt into this one pinned reconstruction.
    if (development !== 'hope-preview' || route.id !== 'nrn-bc-hope-offline-v1' || m.fullRouteComplete ||
        m.terrain?.sha256 !== '10f7919fe1cf1636ae37ef86b2999ee13b378ce93d1b1d3fa873f141310a4b0a' ||
        route.startChainage !== 0 || m.totalLength !== HOPE_COLLISION_CAP_M ||
        route.endChainage !== HOPE_COLLISION_CAP_M || route.sha256 !== 'b49a78331277f9873686c02c58909c1b4003cbf0984fda97c21cb06a84952f0f') {
      throw new Error('Hope coverage requires a streaming index');
    }
  }
  if (index !== undefined && (!validPackageDescriptor(index) || index.bytes > MAX_CHAPTER_INDEX_BYTES ||
      index.url !== `/world/packages/hope-index-${index.sha256}.json` || !m.terrain || m.fullRouteComplete ||
      route.startChainage !== 0 || route.endChainage !== HOPE_COLLISION_CAP_M || m.totalLength !== HOPE_COLLISION_CAP_M)) {
    throw new Error('Invalid Hope chapter index descriptor');
  }
}
export function validateRoute(data: RoutePackage): void {
  if (data.schemaVersion !== 1 || !Array.isArray(data.points) || data.points.length < 2) throw new Error('Unsupported or empty route');
  assertGeodetic(data.origin);
  const offsetM = data.nationalChainageOffsetMetres;
  if (offsetM !== undefined && (!Number.isFinite(offsetM) || offsetM < 0 ||
      offsetM > Number.MAX_SAFE_INTEGER - 25_000 - data.points.at(-1)!.chainage ||
      data.points[0]!.chainage !== 0 || (data.fullRouteComplete && offsetM !== 0))) {
    throw new Error('Invalid national chainage offset');
  }
  let previous: RouteCoordinate | undefined;
  for (const p of data.points) {
    assertGeodetic(p);
    if (!Number.isFinite(p.chainage) || p.chainage < 0 || !Number.isFinite(p.width) || p.width < 2 || p.width > 60 || !p.sourceId) throw new Error('Invalid route sample');
    if (previous) {
      const d = p.chainage - previous.chainage;
      const measured = geodesicDistance(previous, p);
      if (d <= 0 || measured <= 0) throw new Error('Non-monotonic route chainage');
      if (d > 500) throw new Error('Unvalidated road sample gap exceeds 500 metres');
      const join = data.sectionJoins?.includes(p.chainage), blending = data.sectionJoins?.some(at => p.chainage > at && p.chainage - at <= JOIN_BLEND_M + 15);
      if (join ? Math.abs(d - measured) > MAX_SECTION_JOIN_STEP_M : Math.abs(d - measured) / measured > (blending ? MAX_JOIN_BLEND_SCALE : data.eased || data.moved ? EASED_SCALE_TOLERANCE : 0.005)) throw new Error(`Route scale mismatch exceeds ${data.eased || data.moved ? EASED_SCALE_TOLERANCE * 100 : .5}%`);
    }
    previous = p;
  }
  if (data.dividedSpans !== undefined) {
    const end = data.points.at(-1)!.chainage;
    let last = -Infinity;
    for (const span of data.dividedSpans) {
      if (data.undivided !== true || !Array.isArray(span) || span.length !== 2 || !span.every(Number.isFinite) || span[0] < Math.max(0, last) || span[1] <= span[0] || span[1] > end + .001) throw new Error('Invalid divided spans');
      last = span[1];
    }
  }
  if (data.sectionJoins !== undefined && (!Array.isArray(data.sectionJoins) || data.sectionJoins.some((m, i) => !Number.isFinite(m) || m <= 0 ||
      (i > 0 && m <= data.sectionJoins![i - 1]!) || !data.points.some(point => point.chainage === m)))) throw new Error('Invalid section joins');
  if (data.chapterFinish !== undefined) {
    const finish = data.chapterFinish;
    const knotIndex = data.points.findIndex(point => point.chainage === HOPE_SCORING_CHAINAGE_M);
    if (!finish || finish.kind !== 'hope-water-avenue' || finish.scoringChainageM !== HOPE_SCORING_CHAINAGE_M ||
        data.fullRouteComplete || (offsetM ?? 0) !== 0 || data.points[0]!.chainage !== 0 ||
        geodesicDistance(data.points[0]!, HORSESHOE_BAY_KNOT) > .02 ||
        data.points.at(-1)!.chainage !== HOPE_COLLISION_CAP_M || knotIndex < 1 ||
        geodesicDistance(data.points[knotIndex]!, HOPE_DOUGLAS_KNOT) > .02 ||
        data.points[knotIndex - 1]!.sourceId !== HOPE_WATER_AVENUE_APPROACH ||
        data.points.slice(knotIndex).some(point => point.sourceId !== HOPE_WATER_AVENUE_RUNOUT || point.structure !== 'road')) {
      throw new Error('Invalid Hope chapter start, scoring line or paved runout');
    }
  }
  const joinsFrom = data.meshVertexJoinsFromM;
  if (data.meshStationSpacingM !== undefined && (data.meshStationSpacingM !== 12 || joinsFrom !== 0 ||
      data.points.slice(1).some((p, i) => p.chainage - data.points[i]!.chainage > 12))) {
    throw new Error('Invalid source mesh station spacing');
  }
  if (joinsFrom !== undefined && (!Number.isFinite(joinsFrom) ||
      !data.points.slice(0, -1).some(point => point.chainage === joinsFrom))) {
    throw new Error('Vertex-joined road must start on a source station before the route end');
  }
  if (data.startApproach !== undefined) {
    const approach = data.startApproach;
    if (!Array.isArray(approach) || approach.length < 2 || approach[0]!.chainage >= 0 || data.points[0]!.chainage !== 0) throw new Error('Invalid starting approach coverage');
    previous = undefined;
    for (const p of approach) {
      assertGeodetic(p);
      if (!Number.isFinite(p.chainage) || p.chainage > 0 || !Number.isFinite(p.width) || p.width < 2 || p.width > 60 || !p.sourceId) throw new Error('Invalid starting approach sample');
      if (previous) {
        const distance = p.chainage - previous.chainage, measured = geodesicDistance(previous, p);
        if (distance <= 0 || measured <= 0 || distance > 500 || Math.abs(distance - measured) / measured > .005) throw new Error('Invalid starting approach scale or ordering');
      }
      previous = p;
    }
    const endpoint = approach[approach.length - 1]!, start = data.points[0]!;
    if (endpoint.chainage !== 0 || geodesicDistance(endpoint, start) > .001 || Math.abs(endpoint.height - start.height) > .001 || Math.abs(endpoint.width - start.width) > .001) throw new Error('Starting approach does not meet canonical start');
  }
}
/** One section of a joined race route: a world package's own route, which stays in its own
 * package frame (only its chainage-based corridor rules are asked of it here). */
export interface WorldRouteSection {
  readonly route: WorldRoute;
  /** Joined chainage where the section starts and ends. */
  readonly startM: number;
  readonly endM: number;
  /** Joined chainage of the section route's own chainage zero. */
  readonly offsetM: number;
}
/** Canonical route remains geographic. Local coordinates may be rebuilt on rebasing. */
export class WorldRoute {
  /** The stations of the line, packed. */
  private readonly stations: StationStore;
  /** Stations put in from outside in place of the packed ones (`points`). */
  private given: readonly RoutePoint[] | null = null;
  private pointList: () => RoutePoint[];
  private coordinateList: () => RouteCoordinate[];
  frame: LocalFrame;
  readonly length: number;
  readonly id: string;
  readonly title: string;
  readonly fullRouteComplete: boolean;
  /** See RoutePackage.undivided. */
  readonly undivided: boolean;
  readonly elevationStatus: string;
  readonly endsAtHope: boolean;
  readonly data: RoutePackage;
  /**
   * The verified package exactly as published. Differs from this route only where
   * corridor corrections were applied (lanes, tapers, rounded curves); baked tile data
   * is checked against it, then fitted to this route.
   */
  readonly source: WorldRoute;
  /** Hash of the package actually verified by the loader, not an ID guessed by callers. */
  readonly verifiedPackageSha?: string;
  /**
   * A joined race route (src/world/race-world.ts): its sections in road order, each one world
   * package's own route in this route's frame. Empty for a single package. Corridor rules that
   * belong to one package (the other carriageway, divided spans) are asked of its section.
   */
  readonly sections: readonly WorldRouteSection[];
  /** Geometry-backed highway spans and separately inferred bridges over mapped local roads.
   * The compiler may reset only the latter; authored decks remain part of road semantics. */
  private readonly authoredBridges: ReadonlyArray<readonly [number, number]>;
  private linkBridges: ReadonlyArray<readonly [number, number]> = [];
  private effectiveBridges: ReadonlyArray<readonly [number, number]> = [];
  get addedBridges(): ReadonlyArray<readonly [number, number]> { return this.effectiveBridges; }
  set addedBridges(links: ReadonlyArray<readonly [number, number]>) {
    this.linkBridges = links;
    const sorted = [...this.authoredBridges, ...links].sort((a, b) => a[0] - b[0]);
    const merged: Array<[number, number]> = [];
    for (const [a,b] of sorted) {
      const last=merged.at(-1);
      if (last && a<=last[1]) last[1]=Math.max(last[1],b);
      else merged.push([a,b]);
    }
    this.effectiveBridges = merged;
  }
  constructor(data: RoutePackage, source?: WorldRoute, sections: readonly WorldRouteSection[] = [], verifiedPackageSha?:string) {
    validateRoute(data);
    this.sections = Object.freeze([...sections]);
    const { points, ...rest } = data, stations = this.stations = new StationStore(points);
    this.coordinateList = this.coordinates();
    this.data = Object.defineProperty(structuredClone(rest) as RoutePackage, 'points', { enumerable: true, get: () => this.coordinateList() });
    this.frame = new LocalFrame(data.origin);
    this.pointList = this.locate();
    const end = stations.coordinate(stations.count - 1);
    this.length = end.chainage;
    this.endsAtHope = end.sourceId === HOPE_WATER_AVENUE_RUNOUT && geodesicDistance(end, HOPE_DOUGLAS_KNOT) < 100;
    this.id = data.id; this.title = data.title; this.fullRouteComplete = data.fullRouteComplete; this.undivided = data.undivided === true; this.elevationStatus = data.elevationStatus;
    this.source = source ?? this;
    this.verifiedPackageSha=verifiedPackageSha;
    const joined = (select: (route: WorldRoute) => ReadonlyArray<readonly [number, number]>) =>
      this.sections.flatMap(q => select(q.route).map(([a,b]) => [Math.max(a+q.offsetM,q.startM),Math.min(b+q.offsetM,q.endM)] as const).filter(([a,b]) => a<b));
    this.authoredBridges = this.sections.length ? joined(q=>q.authoredBridges) :
      [...(rivers[data.id]??[]), ...(data.id===canyonRoute?canyonInfrastructure.decks:[])].map(d=>[d.from,d.to] as const);
    this.addedBridges = this.sections.length ? joined(q=>q.linkBridges) : addedBridges(data.id);
  }
  /**
   * Whether the other direction's carriageway is drawn beside this one (modelled, see
   * docs/DATA-PROVENANCE.md). Highway 1 is divided from Horseshoe Bay to Hope; the NRN
   * package carries one centreline, so the other side is mirrored across the median
   * barrier. Drawn through the Hope route's tunnels (twin bores); not on the Water Avenue run-out past the finish, or where
   * tools/corridor/hope-highway-1.json excludes it. On the undivided Highway 1 legs beyond
   * Hope, only in their dividedSpans, under the wildlife overpasses near Banff too.
   */
  hasOppositeCarriageway(chainage: number): boolean {
    if (this.sections.length) { const s = this.sectionAt(chainage); return s.route.hasOppositeCarriageway(chainage - s.offsetM); }
    if (this.undivided) return !this.undividedAt(chainage);
    // Divided Highway 1 keeps both directions through its tunnels: the Cassiar Tunnel is a twin
    // box with a bore for each (src/world/highway-structures.ts), and the short NRN 'tunnel'
    // near Langley is a railway bridge over both carriageways.
    return this.id === HOPE_ROUTE_ID && chainage <= HOPE_SCORING_CHAINAGE_M && !hopeOppositeExcluded(chainage);
  }
  /** The traffic layout here, including changes inside a single package. */
  twoWayAt(chainage: number): boolean { return this.undividedAt(chainage); }
  /** Whether both directions share the one roadway here (RoutePackage.undivided, except its dividedSpans). */
  undividedAt(chainage: number): boolean {
    if (this.sections.length) { const s = this.sectionAt(chainage); return s.route.undividedAt(chainage - s.offsetM); }
    return this.undivided && !this.dividedSpanAt(chainage);
  }
  /** The divided span at a chainage. A span that stops within a metre of the package's end includes the end row. */
  private dividedSpanAt(chainage: number): [number, number] | undefined {
    return this.data.dividedSpans?.find(([from, to]) => chainage >= from && (chainage <= to || to > this.length - 1));
  }
  /**
   * How far the road has opened from a two-way road (0) into a divided carriageway (1): eased over
   * MEDIAN_OPENING_M inside each end of a divided span, except where the span runs to the end of
   * its package (the next one carries on divided).
   */
  dividedShare(chainage: number): number {
    if (this.sections.length) { const s = this.sectionAt(chainage); return s.route.dividedShare(chainage - s.offsetM); }
    const eased = (m: number) => { const t = Math.max(0, Math.min(1, m / MEDIAN_OPENING_M)); return t * t * (3 - 2 * t); };
    if (!this.undivided) return this.data.undividedFromM === undefined ? 1 : eased(this.data.undividedFromM - chainage);
    const span = this.dividedSpanAt(chainage);
    if (!span) return 0;
    return eased(Math.min(span[0] < 1 ? MEDIAN_OPENING_M : chainage - span[0], span[1] > this.length - 1 ? MEDIAN_OPENING_M : span[1] - chainage));
  }
  /** The section holding a joined chainage (a section's end belongs to the next one). A single
   * package is its own only section. */
  sectionAt(chainage: number): WorldRouteSection {
    if (!this.sections.length) return { route: this, startM: 0, endM: this.length, offsetM: 0 };
    for (let i = this.sections.length - 1; i > 0; i--) if (chainage >= this.sections[i]!.startM) return this.sections[i]!;
    return this.sections[0]!;
  }
  private coordinates(): () => RouteCoordinate[] { const { stations } = this; return madeOnDemand(() => Array.from({ length: stations.count }, (_, i) => stations.coordinate(i))); }
  /** Puts the stations into the route's frame. */
  private locate(): () => RoutePoint[] {
    const { stations, frame } = this; stations.locate(p => frame.toLocal(p)); this.blockBounds = this.wideBounds = null; this.given = null;
    return madeOnDemand(() => Array.from({ length: stations.count }, (_, i) => stations.point(i)));
  }
  /** Every station as an object, made when asked for: loops over the road ask `stationCount`, `stationAt` and their kin instead. */
  get points(): RoutePoint[] { return this.given as RoutePoint[] ?? this.pointList(); }
  set points(points: RoutePoint[]) { this.given = points; this.blockBounds = this.wideBounds = null; }
  get stationCount(): number { return this.given ? this.given.length : this.stations.count; }
  /** Chainage of the i-th station, what its line comes from and what it stands on. */
  stationAt(i: number): number { return this.given ? this.given[i]!.chainage : this.stations.numbers[i * STATION + STATION_CHAINAGE]!; }
  stationSource(i: number): string { return this.given ? this.given[i]!.sourceId : this.stations.sourceId(i); }
  /** Keep the road's tunnel surface code, but distinguish snow protection
   * from the twin wildlife arches when assembling roadside structures. */
  stationStructure(i: number): RouteCoordinate['structure'] | 'snowshed' {
    const kind = this.given ? this.given[i]!.structure : this.stations.structure(i);
    return kind === 'tunnel' && rogersShedCorridor(this.id, this.stationAt(i)) ? 'snowshed' : kind;
  }
  private stationX(i: number): number { return this.given ? this.given[i]!.x : this.stations.numbers[i * STATION + STATION_X]!; }
  private stationZ(i: number): number { return this.given ? this.given[i]!.z : this.stations.numbers[i * STATION + STATION_Z]!; }
  /** The first station at or after a chainage. */
  stationFrom(chainage: number): number {
    if (!this.given) return this.stations.before(chainage, this.stations.count, false);
    let low = 0, high = this.stationCount;
    while (low < high) { const mid = (low + high) >>> 1; if (this.stationAt(mid) < chainage) low = mid + 1; else high = mid; }
    return low;
  }
  /** The first station past a chainage, or the last of all. */
  private stationAfter(chainage: number): number {
    if (!this.given) return this.stations.before(chainage, this.stations.count - 1, true);
    let low = 0, high = this.stationCount - 1;
    while (low < high) { const mid = (low + high) >>> 1; if (this.stationAt(mid) <= chainage) low = mid + 1; else high = mid; }
    return low;
  }
  /** The last station at or before a chainage that has another after it. */
  private stationBefore(chainage: number): number {
    if (!this.given) return Math.max(1, this.stations.before(chainage, this.stations.count - 1, true)) - 1;
    let low = 0, high = this.stationCount - 1;
    while (high - low > 1) { const mid = (low + high) >>> 1; if (this.stationAt(mid) <= chainage) low = mid; else high = mid; }
    return low;
  }
  /** Caller must atomically rebase every scene/physics entity using oldFrame->global->newFrame. */
  rebase(origin: Geodetic): { oldFrame: LocalFrame; newFrame: LocalFrame } {
    const oldFrame = this.frame;
    this.frame = new LocalFrame(origin); this.pointList = this.locate();
    if (this.source !== this) this.source.rebase(origin);
    return { oldFrame, newFrame: this.frame };
  }
  /** Changes the pavement's width from a chainage on, station by station, until `width` gives none (matchJoinWidths). */
  widen(fromM: number, width: (chainage: number, width: number) => number | undefined): void {
    const n = this.stations.numbers;
    for (let i = this.stationFrom(fromM); i < this.stations.count; i++) { const next = width(n[i * STATION + STATION_CHAINAGE]!, n[i * STATION + STATION_WIDTH]!); if (next === undefined) break; this.stations.setWidth(i, next); }
    this.pointList = this.locate(); this.coordinateList = this.coordinates();
  }
  sample(chainage: number): RouteSample {
    if (!Number.isFinite(chainage)) throw new Error('Invalid route chainage');
    const s = Math.max(this.stationAt(0), Math.min(chainage, this.length)), low = this.stationBefore(s);
    if (this.given) return this.between(this.given[low]!, this.given[low + 1]!, s);
    // The same sums as `between`, without an object for each end: this is asked thousands of times a frame.
    const { stations } = this, n = stations.numbers, a = low * STATION, b = a + STATION, t = (s - n[a + STATION_CHAINAGE]!) / (n[b + STATION_CHAINAGE]! - n[a + STATION_CHAINAGE]!);
    const dx = n[b + STATION_X]! - n[a + STATION_X]!, dz = n[b + STATION_Z]! - n[a + STATION_Z]!;
    return { x: mixed(n, a + STATION_X, b + STATION_X, t), y: mixed(n, a + STATION_Y, b + STATION_Y, t), z: mixed(n, a + STATION_Z, b + STATION_Z, t), lat: mixed(n, a + STATION_LAT, b + STATION_LAT, t), lon: mixed(n, a + STATION_LON, b + STATION_LON, t), height: mixed(n, a + STATION_HEIGHT, b + STATION_HEIGHT, t), chainage: s, width: mixed(n, a + STATION_WIDTH, b + STATION_WIDTH, t), sourceId: stations.sourceId(low), structure: this.structureAt(stations.structure(low), s), heading: Math.atan2(dx, dz), grade: (n[b + STATION_Y]! - n[a + STATION_Y]!) / Math.max(0.001, Math.hypot(dx, dz)) };
  }
  /** Exact mapped directional deck boundaries for expansion joints. */
  bridgeBoundaryStations(start:number,end:number,side:'east'|'west'='east'):number[]{return [...deckBoundaryStations(this,start,end,side),...commonBridgeBoundaryStations(this,start,end)].sort((a,b)=>a-b);}
  mappedBridgeAt(s:number):boolean{return !!mappedDeckSides(this,s)||mappedCommonBridgeAt(this,s)!==undefined;}
  private structureAt(own: RouteCoordinate['structure'], s: number): NonNullable<RouteCoordinate['structure']> {
    if (own === 'tunnel') return own;
    const mapped=mappedDeckSides(this,s);
    if(mapped) return mapped.east?'bridge':'road';
    const common=mappedCommonBridgeAt(this,s);if(common!==undefined)return common?'bridge':'road';
    if (own === 'bridge') return own;
    // Disjoint ordered spans: find the last one starting at or before s.
    const spans=this.effectiveBridges;
    let lo=0,hi=spans.length;
    while(lo<hi){const mid=(lo+hi)>>>1;if(spans[mid]![0]<=s)lo=mid+1;else hi=mid;}
    if(lo>0&&s<=spans[lo-1]![1])return 'bridge';
    return own ?? 'unknown';
  }
  private between(from: RoutePoint, to: RoutePoint, s: number): RouteSample {
    const t = (s - from.chainage) / (to.chainage - from.chainage), lerp = (x: number, y: number) => x + (y - x) * t, dx = to.x - from.x, dz = to.z - from.z;
    return { x: lerp(from.x, to.x), y: lerp(from.y, to.y), z: lerp(from.z, to.z), lat: lerp(from.lat, to.lat), lon: lerp(from.lon, to.lon), height: lerp(from.height, to.height), chainage: s, width: lerp(from.width, to.width), sourceId: from.sourceId, structure: this.structureAt(from.structure, s), heading: Math.atan2(dx, dz), grade: (to.y - from.y) / Math.max(0.001, Math.hypot(dx, dz)) };
  }
  /** Place and width at a chainage, exactly as `sample` has them, put into an object of the caller's: for loops that ask millions of times. */
  placeAt(chainage: number, out: { x: number; y: number; z: number; width: number }): void {
    if (!Number.isFinite(chainage)) throw new Error('Invalid route chainage');
    if (this.given) { const at = this.sample(chainage); out.x = at.x; out.y = at.y; out.z = at.z; out.width = at.width; return; }
    const s = Math.max(this.stationAt(0), Math.min(chainage, this.length)), n = this.stations.numbers, a = this.stationBefore(s) * STATION, b = a + STATION;
    const t = (s - n[a + STATION_CHAINAGE]!) / (n[b + STATION_CHAINAGE]! - n[a + STATION_CHAINAGE]!);
    out.x = mixed(n, a + STATION_X, b + STATION_X, t); out.y = mixed(n, a + STATION_Y, b + STATION_Y, t); out.z = mixed(n, a + STATION_Z, b + STATION_Z, t); out.width = mixed(n, a + STATION_WIDTH, b + STATION_WIDTH, t);
  }
  /** The direction at a chainage, exactly as `sample` has it. */
  headingAt(chainage: number): number {
    if (!Number.isFinite(chainage)) throw new Error('Invalid route chainage');
    if (this.given) return this.sample(chainage).heading;
    const n = this.stations.numbers, a = this.stationBefore(Math.max(this.stationAt(0), Math.min(chainage, this.length))) * STATION, b = a + STATION;
    return Math.atan2(n[b + STATION_X]! - n[a + STATION_X]!, n[b + STATION_Z]! - n[a + STATION_Z]!);
  }
  private blockBounds: Float64Array | null = null;
  private wideBounds: Float64Array | null = null;
  /** The box round every block of `size` segments: least and most x, least and most z. */
  private boxes(size: number): Float64Array {
    const stations = this.stationCount, count = Math.ceil((stations - 1) / size), bounds = new Float64Array(count * 4);
    for (let b = 0; b < count; b++) {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (let i = b * size, last = Math.min(stations - 1, i + size); i <= last; i++) {
        const px = this.stationX(i), pz = this.stationZ(i); minX = Math.min(minX, px); maxX = Math.max(maxX, px); minZ = Math.min(minZ, pz); maxZ = Math.max(maxZ, pz);
      }
      bounds.set([minX, maxX, minZ, maxZ], b * 4);
    }
    return bounds;
  }
  /** The square of how near the segments from `first` up to `end` can come to x, z at most: as far as the furthest corner of the best box that lies wholly among them. */
  private wideLimit(bounds: Float64Array, x: number, z: number, first: number, end: number): number {
    let limit = Infinity;
    for (let b = Math.ceil((first - 1) / WIDE_BLOCK), last = Math.floor((end - 1) / WIDE_BLOCK); b < last; b++) {
      const dx = Math.max(Math.abs(bounds[b * 4]! - x), Math.abs(x - bounds[b * 4 + 1]!)), dz = Math.max(Math.abs(bounds[b * 4 + 2]! - z), Math.abs(z - bounds[b * 4 + 3]!)), far = dx * dx + dz * dz;
      if (far < limit) limit = far;
    }
    // A millimetre over, so rounding never drops a tie.
    return (Math.sqrt(limit) + .001) ** 2;
  }
  /** In order, the blocks of PROJECT_BLOCK segments that can hold the road's nearest point to x, z. */
  private nearBlocks(x: number, z: number): number[] | null {
    const stations = this.stationCount, count = Math.ceil((stations - 1) / PROJECT_BLOCK);
    if (count < 3) return null;
    const bounds = this.blockBounds ??= this.boxes(PROJECT_BLOCK);
    // Squares of distances, worked out in place: this runs for every tree, post and footprint.
    let limit = Infinity;
    for (let b = 0; b < count; b++) {
      // The furthest that a point inside the box can be.
      const x0 = bounds[b * 4]! - x, x1 = x - bounds[b * 4 + 1]!, z0 = bounds[b * 4 + 2]! - z, z1 = z - bounds[b * 4 + 3]!, dx = Math.max(Math.abs(x0), Math.abs(x1)), dz = Math.max(Math.abs(z0), Math.abs(z1)), far = dx * dx + dz * dz;
      if (far < limit) limit = far;
    }
    // Some road is at least as near as the furthest corner of the best box; a millimetre over, so rounding never drops a tie.
    limit = (Math.sqrt(limit) + .001) ** 2;
    const near: number[] = [];
    for (let b = 0; b < count; b++) {
      const dx = Math.max(0, bounds[b * 4]! - x, x - bounds[b * 4 + 1]!), dz = Math.max(0, bounds[b * 4 + 2]! - z, z - bounds[b * 4 + 3]!);
      if (dx * dx + dz * dz <= limit) near.push(b);
    }
    return near;
  }
  /** Projection is not sufficient for race validation: caller must limit progress to traversed adjacent segments. */
  project(x: number, z: number, previousChainage?: number, searchRadius = 250): RouteProjection {
    if (![x, z].every(Number.isFinite)) throw new Error('Invalid local point');
    let firstSegment = 1, endSegment = this.stationCount;
    if (previousChainage !== undefined) {
      if (!Number.isFinite(previousChainage)) throw new Error('Invalid route projection chainage hint');
      if (!Number.isFinite(searchRadius) || searchRadius < 0) throw new Error('Invalid route projection search radius');
      firstSegment = Math.max(1, this.stationFrom(previousChainage - searchRadius));
      endSegment = this.stationAfter(previousChainage + searchRadius) + 1;
    }
    // With no hint, only the blocks of road that can hold the nearest point are searched.
    const blocks = previousChainage === undefined ? this.nearBlocks(x, z) : null;
    const { given } = this, n = this.stations.numbers;
    let nearest = Infinity, segment = 0, along = 0, block = 0;
    if (!given && !blocks) {
      // The search near a known place, asked for every vehicle and every step.
      const boxes = endSegment - firstSegment >= WIDE_SEARCH ? this.wideBounds ??= this.boxes(WIDE_BLOCK) : null, limit = boxes ? this.wideLimit(boxes, x, z, firstSegment, endSegment) : 0;
      let ax = n[(firstSegment - 1) * STATION + STATION_X]!, az = n[(firstSegment - 1) * STATION + STATION_Z]!;
      for (let i = firstSegment, k = firstSegment * STATION; i < endSegment; i++, k += STATION) {
        if (boxes && (i === firstSegment || (i - 1) % WIDE_BLOCK === 0)) {
          // Leap over the blocks that lie further away than the road can be.
          const from = i;
          for (; i < endSegment; i = (Math.floor((i - 1) / WIDE_BLOCK) + 1) * WIDE_BLOCK + 1) {
            const b = Math.floor((i - 1) / WIDE_BLOCK) * 4, bx = Math.max(0, boxes[b]! - x, x - boxes[b + 1]!), bz = Math.max(0, boxes[b + 2]! - z, z - boxes[b + 3]!);
            if (bx * bx + bz * bz <= limit) break;
          }
          if (i >= endSegment) break;
          if (i !== from) { k = i * STATION; ax = n[k - STATION + STATION_X]!; az = n[k - STATION + STATION_Z]!; }
        }
        const bx = n[k + STATION_X]!, bz = n[k + STATION_Z]!, dx = bx - ax, dz = bz - az, share = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), t = share > 0 ? share < 1 ? share : 1 : 0;
        const ox = x - (ax + dx * t), oz = z - (az + dz * t), squared = ox * ox + oz * oz;
        if (squared < nearest) { nearest = squared; segment = i; along = t; }
        ax = bx; az = bz;
      }
    } else for (let i = firstSegment; i < endSegment; i++) {
      if (blocks) {
        // Segment i belongs to block (i - 1) / PROJECT_BLOCK: leap to the start of the next one worth searching.
        while (block < blocks.length && blocks[block]! < Math.floor((i - 1) / PROJECT_BLOCK)) block++;
        if (block === blocks.length) break;
        i = Math.max(i, blocks[block]! * PROJECT_BLOCK + 1);
      }
      let ax, az, dx, dz;
      if (given) { const a = given[i - 1]!, b = given[i]!; ax = a.x; az = a.z; dx = b.x - ax; dz = b.z - az; }
      else { const k = i * STATION; ax = n[k - STATION + STATION_X]!; az = n[k - STATION + STATION_Z]!; dx = n[k + STATION_X]! - ax; dz = n[k + STATION_Z]! - az; }
      const share = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), t = share > 0 ? share < 1 ? share : 1 : 0;
      const ox = x - (ax + dx * t), oz = z - (az + dz * t), squared = ox * ox + oz * oz;
      if (squared < nearest) { nearest = squared; segment = i; along = t; }
    }
    if (!Number.isFinite(nearest)) throw new Error('No nearby canonical route segment');
    const ax = this.stationX(segment - 1), az = this.stationZ(segment - 1), dx = this.stationX(segment) - ax, dz = this.stationZ(segment) - az, qx = ax + dx * along, qz = az + dz * along;
    const from = this.stationAt(segment - 1), best = from + (this.stationAt(segment) - from) * along, distance = Math.hypot(x - qx, z - qz);
    const lateral = ((x - qx) * dz - (z - qz) * dx) / Math.sqrt(dx * dx + dz * dz);
    return { chainage: best, lateral, distance, sample: this.sample(best) };
  }
}
export async function sha256(data: ArrayBuffer): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), b => b.toString(16).padStart(2, '0')).join('');
}
export async function fetchVerifiedJson<T>(descriptor: WorldAssetDescriptor, fetcher: typeof fetch = fetch): Promise<T> {
  if (!validPackageDescriptor(descriptor)) throw new Error('Invalid world package descriptor');
  const { url, sha256: expectedHash, bytes } = descriptor;
  const response = await fetcher(url);
  if (!response.ok) throw new Error(`World data unavailable (${response.status}): ${url}`);
  if (!response.body) throw new Error(`World package response body unavailable: ${url}`);
  const data = await readBoundedBytes(response.body, bytes);
  if (await sha256(data.buffer) !== expectedHash) throw new Error(`World package checksum mismatch: ${url}`);
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data)) as T; } catch { throw new Error('World package is not JSON'); }
}
export async function loadWorldManifest(fetcher: typeof fetch = fetch, development?: DevelopmentWorld): Promise<WorldManifest> {
  const r = await fetcher('/world/route-manifest.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error(`World manifest unavailable (${r.status})`);
  const m = await r.json() as WorldManifest;
  validateWorldManifest(m, development);
  return m;
}
/**
 * Corridor corrections for the Hope drive, applied to the verified package before use:
 * the checked lane counts (the NRN width under-counts lanes in Metro Vancouver), tapered
 * width changes instead of steps, and rounded curves instead of the source polyline's
 * corners (plus one repaired sideways jog in the NRN line). Only the ends and the scoring
 * knot keep their exact source positions; bridges and cuts follow the rounded line because
 * their decks, grading and markings are all built from it.
 */
export function prepareHopeCorridor(data: RoutePackage, aligned = true): SmoothingReport {
  applyHopeLaneSections(data.points);
  // Taper through the starting approach too, so it still meets the canonical start exactly.
  const approach = data.startApproach ?? [];
  taperWidths([...approach.slice(0, -1), ...data.points]);
  if (approach.length) approach[approach.length - 1]!.width = data.points[0]!.width;
  const report = smoothCentreline(data.points, data.origin, {
    pinned: point => point.chainage === HOPE_SCORING_CHAINAGE_M,
  });
  // From Vancouver to Hope the package follows the westbound carriageway: drive the eastbound one.
  // Its table starts from the rounded line. `aligned` is off to build that table, and to find
  // where a save made on the old line stood.
  if (aligned) applyAlignments(data);
  return report;
}

/** Moves a package's stations onto the mapped through road (scripts/hwy1/alignments.mjs), in place.
 * Every station keeps its chainage. The fifth number, where there is one, is a change of height in mm. */
export type PreviousAlignment='rogers-v3'|'yoho-v4'|'west-pass-v5'|'savona-v6'|'golden-west-v7'|'golden-north-v8'|'lake-louise-v9'|'lake-rail-v10'|'tank-hill-v17';
function applyAlignments(data: RoutePackage,legacy?:PreviousAlignment): void {
  const current=alignments[data.id]??[];
  const patches=legacy==='golden-west-v7'&&data.id==='hwy1-revelstoke-golden-dev-v1'?current.flatMap(p=>p.from===GOLDEN_WEST_V7_ALIGNMENT[0]!.from?GOLDEN_WEST_V7_ALIGNMENT:[p]):current;
  for (const patch of patches) {
    if(legacy==='lake-louise-v9'&&data.id===LAKE_LOUISE_ROUTE_ID&&LAKE_LOUISE_ALIGNMENT_FROM_M.some(s=>s===patch.from))continue;
    if(legacy==='rogers-v3'&&data.id===ROGERS_ROUTE_ID&&patch.from===ROGERS_ALIGNMENT_FROM_M||legacy==='yoho-v4'&&data.id===YOHO_ROUTE_ID&&patch.from===YOHO_ALIGNMENT_FROM_M||legacy==='west-pass-v5'&&data.id===WEST_PASS_ROUTE_ID&&patch.from===WEST_PASS_ALIGNMENT_FROM_M||legacy==='savona-v6'&&data.id===SAVONA_ROUTE_ID&&patch.from===SAVONA_ALIGNMENT_FROM_M||legacy==='golden-north-v8'&&data.id===GOLDEN_NORTH_ROUTE_ID&&patch.from===GOLDEN_NORTH_ALIGNMENT_FROM_M)continue;
    data.moved = true;
    if (data.points[patch.first]?.chainage !== patch.from || data.points[patch.first + patch.rows.length - 1]?.chainage !== patch.to) {
      throw Error('Rebuild Highway 1 alignments for ' + data.id);
    }
    patch.rows.forEach(([lat, lon, way, structure, rise], i) => {
      const p = data.points[patch.first + i]!;
      p.lat += lat! / 1e7; p.lon += lon! / 1e7; p.height += (rise ?? 0) / 1000;
      p.sourceId = 'OSM:way:' + way;
      p.structure = structure === 1 ? 'bridge' : structure === 2 ? 'tunnel' : 'road';
    });
  }
}

/** The eased curves of a package's line as it stands, not put in place. */
export function easeLine(data: RoutePackage) {
  const hope = data.id === HOPE_ROUTE_ID;
  return easeCentreline(data.points, data.origin, { denseStartM: hope ? 0 : JOIN_TURN_M + 10, pinned: point => hope && point.chainage === HOPE_SCORING_CHAINAGE_M });
}

/**
 * The centreline every streamed Highway 1 package drives, draws and collides on: the package's
 * own line eased into continuous curves, with extra stations only in bends
 * (src/world/centreline-easing.ts). Ends and the scoring knot keep their exact positions.
 */
export function easeCorridor(data: RoutePackage,legacy?:PreviousAlignment): EasingReport {
  // Keep the original stations for baked tile rows and saved chainages.
  if (data.id === 'hwy1-golden-banff-dev-v1' && !data.eased) {
    for (let i = 1; i < canyon.length - 1; i++) {
      const [lat, lon, height, way, lanes, bridge] = canyon[i]!;
      Object.assign(data.points[i]!, {
        lat: lat! / 1e7, lon: lon! / 1e7, height: height! / 1000,
        sourceId: 'OSM:way:' + way, width: carriagewayWidthForLanes(lanes!),
        structure: bridge ? 'bridge' : 'road',
      });
    }
    taperWidths(data.points.slice(0, canyon.length));
  }
  // The Hope package was moved as its corners were rounded (prepareHopeCorridor).
  if (!data.eased && data.id !== HOPE_ROUTE_ID) applyAlignments(data,legacy);
  if(!data.eased&&hasRailOverpassGrades(data.id)&&legacy!=='lake-louise-v9'&&legacy!=='lake-rail-v10'){
    for(const p of data.points){const rise=railOverpassRise(data.id,p.chainage);if(rise){p.height+=rise;data.moved=true;}}
  }
  const priorTankHill=!data.eased&&!legacy&&data.id==='hwy1-hope-cache-creek-dev-v1'?{...data,points:data.points.map(p=>({...p}))}:undefined;
  if(!data.eased&&!legacy)applyTankHillModel(data);
  // Smoothing preserves the package footprint. Fit the surveyed through
  // lanes only when building the streamed, eased road.
  if (!data.eased) applyLaneSurvey(data);
  const { points, report } = easeLine(data);
  if(priorTankHill)applyLaneSurvey(priorTankHill);
  const bounded=priorTankHill?tankHillBlendEased(easeLine(priorTankHill).points,points):points;
  data.points = !data.eased ? sourceLaneTransferStations(data.id,data.tankHillModel?tankHillExactStations(bounded):bounded) : points;
  report.added+=data.points.length-points.length;report.stations=data.points.length;
  data.eased = true;
  return report;
}

export async function loadWorldRoute(fetcher: typeof fetch = fetch, manifest?: WorldManifest, development?: DevelopmentWorld): Promise<WorldRoute> {
  const m = manifest ?? (await loadWorldManifest(fetcher, development));
  validateWorldManifest(m, development);
  const data = await fetchVerifiedJson<RoutePackage>(m.route, fetcher);
  if (!!data.chapterFinish !== !!m.chapterIndex) throw new Error('Hope chapter requires both a finish and a streaming index');
  if (data.chapterFinish && (data.productionReady !== true || data.collisionReady !== true || data.roadSurfaceVerified !== true)) {
    throw new Error('Offline Hope alignment cannot supply playable coverage');
  }
  // Packages whose tiles carry one row per route station (all of Highway 1); the older opening package is left alone.
  const streamed = data.meshStationSpacingM === 12, source = streamed ? new WorldRoute(data) : undefined;
  if (data.id === HOPE_ROUTE_ID) prepareHopeCorridor(data);
  if (streamed) easeCorridor(data);
  const route = new WorldRoute(data, source, [], m.route.sha256);
  if (route.id !== m.route.id) throw new Error('World route identity mismatch');
  if (Math.abs(route.length - m.totalLength) > 0.01 || route.fullRouteComplete !== m.fullRouteComplete) throw new Error('World manifest coverage mismatch');
  return route;
}
