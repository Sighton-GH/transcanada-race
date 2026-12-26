import { LocalFrame, assertGeodetic, geodesicDistance } from './geodesy';
import type { Geodetic, Vec3 } from './geodesy';
import { readBoundedBytes } from './bounded-bytes';
import { HOPE_ROUTE_ID, applyHopeLaneSections } from './highway-lanes';
import { smoothCentreline, taperWidths, type SmoothingReport } from './centreline-smoothing';
import { EASED_SCALE_TOLERANCE, easeCentreline, type EasingReport } from './centreline-easing';
import { JOIN_BLEND_M, JOIN_TURN_M, indexAt, joinRollRise, type JoinBend } from './route-sections';
import { joinedFrame, mapInto, type FrameLike } from './drive-frame';
import { openingLengthM, widthTaperM, MAX_OPENING_M } from './carriageway-opening';
import { corridorGapM } from './section-corridor';
import { registerSection, type SectionCorridorData } from './section-registry';
import type { RoadLine } from './road-line';
import { SectionProfile, HOPE_SCORING_CHAINAGE_M, type SectionRules } from './section-profile';
export { HOPE_SCORING_CHAINAGE_M, MEDIAN_OPENING_M } from './section-profile';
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
  /** Where a divided package hands over to a two-way road: its median closes over the MEDIAN_OPENING_M before this chainage. */
  undividedFromM?: number;
  /** Sections beyond Banff: median widths, open roadsides and the like, built from the section's own survey. */
  corridor?: SectionCorridorData;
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
/** Road segments per block that an unhinted projection rules in or out together. */
const PROJECT_BLOCK = 64;
export const MAX_WORLD_PACKAGE_BYTES = 25 * 1024 * 1024;
/** Largest sideways step allowed where two sections of a joined race route meet. */
export const MAX_SECTION_JOIN_STEP_M = 8;
/** Scale tolerance over the first JOIN_BLEND_M of a section, where its line bends a few metres sideways onto the section before it and turns onto its last bearing (at Cache Creek 14 degrees and 8 m on a bend, which changes its length by up to 6%). */
export const MAX_JOIN_BLEND_SCALE = .07;
export const MAX_CHAPTER_INDEX_BYTES = 512 * 1024;
export const HOPE_COLLISION_CAP_M = HOPE_SCORING_CHAINAGE_M + 90;
const HOPE_WATER_AVENUE_APPROACH = 'NRN_BC_14_0_ROADSEG:4de9c5fe968311d99c9f000ea65e52d8:11089:0';
const HOPE_WATER_AVENUE_RUNOUT = 'NRN_BC_14_0_ROADSEG:ba12fc14968311d99c9f000ea65e52d8:2186:0';
const HOPE_DOUGLAS_KNOT = { lat: 49.38084916925842, lon: -121.44609833030665 };
const HORSESHOE_BAY_KNOT = { lat: 49.37332865898518, lon: -123.27204873213584 };
function validSha256(value: string): boolean { return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value); }
function validPackageBytes(bytes: number): boolean { return Number.isSafeInteger(bytes) && bytes > 0 && bytes <= MAX_WORLD_PACKAGE_BYTES; }
/** The same-origin folders packages are served from: the road's under /world/, the corner map's under /map/. */
export type PackageFolder = 'world' | 'map';
function validPackageDescriptor(descriptor: WorldAssetDescriptor, folder: PackageFolder = 'world'): boolean {
  return !!descriptor && typeof descriptor.url === 'string' && /^\/[a-z]+\/[a-zA-Z0-9_./-]+$/.test(descriptor.url) && descriptor.url.startsWith(`/${folder}/`) && !descriptor.url.includes('..') && validSha256(descriptor.sha256) && validPackageBytes(descriptor.bytes);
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
      if (join ? Math.abs(d - measured) > MAX_SECTION_JOIN_STEP_M : Math.abs(d - measured) / measured > (blending ? MAX_JOIN_BLEND_SCALE : data.eased ? EASED_SCALE_TOLERANCE : 0.005)) throw new Error(`Route scale mismatch exceeds ${data.eased ? EASED_SCALE_TOLERANCE * 100 : .5}%`);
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
/** One section of a joined race route: the corridor rules of a world package, by its own chainage. They are
 * the package's own route where it is loaded, or what the race index knows of it (src/race/open-race-world.ts). */
export interface WorldRouteSection {
  readonly route: SectionRules;
  /** Joined chainage where the section starts and ends. */
  readonly startM: number;
  readonly endM: number;
  /** Joined chainage of the section route's own chainage zero. */
  readonly offsetM: number;
  /** What the road is level to, which is the package's own frame, and how its start is bent (`levelRise`). */
  readonly level?: { readonly origin: Readonly<Geodetic>; readonly joinBend?: JoinBend | null };
  /** Beyond Banff: a package with its own corridor data. */
  readonly corridor?: boolean;
}
/** Spacing of the places where `levelRise` works out how a package's level leans in the race's frame; it changes by less than a millimetre a metre out between two. */
const LEVEL_STEP_M = 1000;
/** Canonical route remains geographic. Local coordinates may be rebuilt on rebasing. */
export class WorldRoute implements SectionRules {
  /** Every station as an object. A joined route opened from its baked line (`line`) has none until something asks
   * for them all, which only tests and tools do. */
  get points(): RoutePoint[] { return this.list ??= this.line!.points(this.frame); }
  set points(points: RoutePoint[]) { this.list = points; }
  private list: RoutePoint[] | null;
  /** The baked line of a joined route. */
  readonly line: RoadLine | null;
  /** The frame `points` are in: a package's own tangent frame, or the race's (src/world/drive-frame.ts) on a joined route. */
  frame: FrameLike;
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
  /**
   * A joined race route (src/world/race-world.ts): its sections in road order, each one world
   * package's own route in this route's frame. Empty for a single package. Corridor rules that
   * belong to one package (the other carriageway, divided spans) are asked of its section.
   */
  readonly sections: readonly WorldRouteSection[];
  /** The carriageway rules of a single package. */
  private readonly profile: SectionProfile;
  constructor(data: RoutePackage, source?: WorldRoute, sections: readonly WorldRouteSection[] = [], line: RoadLine | null = null) {
    // A baked line was checked as a route when it was made (src/race/bake.ts).
    if (!line) validateRoute(data);
    this.sections = Object.freeze([...sections]);
    this.line = line;
    this.data = line ? { ...data } : structuredClone(data);
    if (line) Object.defineProperty(this.data, 'points', { enumerable: true, get: () => this.points });
    this.frame = this.sections.length ? joinedFrame(data.origin) : new LocalFrame(data.origin);
    this.list = line ? null : this.localPoints();
    const end = this.pointAt(this.pointCount - 1);
    this.length = end.chainage;
    this.endsAtHope = end.sourceId === HOPE_WATER_AVENUE_RUNOUT && geodesicDistance(end, HOPE_DOUGLAS_KNOT) < 100;
    this.id = data.id; this.title = data.title; this.fullRouteComplete = data.fullRouteComplete; this.undivided = data.undivided === true; this.elevationStatus = data.elevationStatus;
    this.source = source ?? this;
    const own = this.data, length = this.length;
    this.profile = new SectionProfile({ id: data.id, length, undivided: this.undivided, get dividedSpans() { return own.dividedSpans; }, get undividedFromM() { return own.undividedFromM; }, corridor: own.corridor,
      structureAt: chainage => this.sample(chainage).structure, openingOf: span => this.openingOf(span) });
    // The lookups by route id (medians.ts, corridor-ground.ts) read a section's corridor data here, on the page and in the tile worker alike.
    if (data.corridor) registerSection(data.id, { corridor: this.data.corridor });
  }
  /** The carriageway rules (SectionProfile): on a joined race route, those of the section under the chainage. */
  hasOppositeCarriageway(chainage: number): boolean { const s = this.ruled(chainage); return s ? s.route.hasOppositeCarriageway(chainage - s.offsetM) : this.profile.hasOppositeCarriageway(chainage); }
  twoWayAt(chainage: number): boolean { const s = this.ruled(chainage); return s ? s.route.twoWayAt(chainage - s.offsetM) : this.profile.twoWayAt(chainage); }
  undividedAt(chainage: number): boolean { const s = this.ruled(chainage); return s ? s.route.undividedAt(chainage - s.offsetM) : this.profile.undividedAt(chainage); }
  dividedShare(chainage: number): number { const s = this.ruled(chainage); return s ? s.route.dividedShare(chainage - s.offsetM) : this.profile.dividedShare(chainage); }
  private ruled(chainage: number): WorldRouteSection | undefined { return this.sections.length ? this.sectionAt(chainage) : undefined; }
  private openings: Map<number, readonly [number, number]> | undefined;
  /**
   * Beyond Banff: the lengths over which a divided span opens at its start and closes at its end (0
   * where it runs on into the next package). Long enough for the other direction's traffic to move
   * across at highway speed, and for the lanes added or dropped there (carriageway-opening.ts).
   */
  openingOf(span: readonly [number, number]): readonly [number, number] {
    let lengths = this.openings?.get(span[0]);
    if (!lengths) {
      const limit = Math.min(MAX_OPENING_M, (span[1] - span[0]) / 2), length = (at: number, into: number) => {
        const widthAt = (d: number) => this.sample(at + into * d).width, taper = widthTaperM(widthAt, limit), settled = Math.min(limit, Math.max(taper, 300));
        return Math.min(limit, Math.max(taper, openingLengthM(widthAt(settled), corridorGapM(this.data.corridor!, at + into * settled))));
      };
      lengths = [span[0] < 1 ? 0 : length(span[0], 1), span[1] > this.length - 1 ? 0 : length(span[1], -1)];
      (this.openings ??= new Map()).set(span[0], lengths);
    }
    return lengths;
  }
  /** The section holding a joined chainage (a section's end belongs to the next one). A single
   * package is its own only section. */
  sectionAt(chainage: number): WorldRouteSection {
    if (!this.sections.length) return { route: this, startM: 0, endM: this.length, offsetM: 0 };
    return this.sections[indexAt(this.sections, chainage)]!;
  }
  /** A single package's rigid frame. A joined route has none: its frame is not rigid east of Banff. */
  get packageFrame(): LocalFrame {
    if (!(this.frame instanceof LocalFrame)) throw new Error('A joined route has no rigid frame');
    return this.frame;
  }
  /**
   * How much higher than the centreline the road stands `lateralM` to its right, in this route's frame. A package's
   * other carriageway is built at the height of this one in the package's own frame, and the race's frame leans from
   * that: up to 2.6 degrees before Hope, where the other carriageway is up to 28 m to the side (1.1 m), and up to
   * 3.6 degrees beyond Banff, where it is 20 to 85 m to the side (3 m). Always 0 for a package by itself.
   */
  levelRise(at: Pick<RouteSample, 'chainage' | 'heading'>, lateralM: number): number {
    const section = this.ruled(at.chainage);
    if (!section?.level) return 0;
    const steps = Math.max(0, at.chainage - section.startM) / LEVEL_STEP_M, k = Math.floor(steps), a = this.leanAt(section, k), b = this.leanAt(section, k + 1), t = steps - k;
    const lean = Math.cos(at.heading) * (a.x + (b.x - a.x) * t) - Math.sin(at.heading) * (a.z + (b.z - a.z) * t);
    return lean * lateralM + (section.level.joinBend ? joinRollRise(section.level.joinBend, at.chainage - section.startM, lateralM) : 0);
  }
  private readonly leans = new Map<WorldRouteSection, Array<{ x: number; z: number }>>();
  /** Rise of a package's level per metre along this frame's x and z, `k` steps into its section. */
  private leanAt(section: WorldRouteSection, k: number): { x: number; z: number } {
    let list = this.leans.get(section);
    if (!list) this.leans.set(section, list = []);
    if (!list[k]) {
      const own = new LocalFrame(section.level!.origin), m = mapInto(own, this.frame, Infinity).rotationAt(own.toLocal(this.sample(Math.min(section.endM, section.startM + k * LEVEL_STEP_M))));
      list[k] = { x: -m[1] / m[4], z: -m[7] / m[4] };
    }
    return list[k]!;
  }
  /** Number of stations, and one of them, without making the rest. */
  get pointCount(): number { return this.list ? this.list.length : this.line!.count; }
  pointAt(i: number): RoutePoint { return this.list ? this.list[i]! : this.line!.point(i, this.frame); }
  private chainageAt(i: number): number { return this.list ? this.list[i]!.chainage : this.line!.chainage[i]!; }
  /** Index of the first station at or beyond a chainage (`pointCount` past the end). */
  firstPointFrom(chainage: number): number {
    let low = 0, high = this.pointCount;
    while (low < high) { const mid = (low + high) >>> 1; if (this.chainageAt(mid) < chainage) low = mid + 1; else high = mid; }
    return low;
  }
  structureOf(i: number): RouteCoordinate['structure'] { return this.list ? this.list[i]!.structure : this.line!.structureOf(i); }
  private localPoints(): RoutePoint[] { return this.data.points.map(p => ({ ...p, ...this.frame.toLocal(p) })); }
  /** Caller must atomically rebase every scene/physics entity using oldFrame->global->newFrame. */
  rebase(origin: Geodetic): { oldFrame: LocalFrame; newFrame: LocalFrame } {
    const oldFrame = this.packageFrame, newFrame = new LocalFrame(origin);
    this.frame = newFrame; this.points = this.localPoints();
    if (this.source !== this) this.source.rebase(origin);
    return { oldFrame, newFrame };
  }
  sample(chainage: number): RouteSample {
    if (!Number.isFinite(chainage)) throw new Error('Invalid route chainage');
    const s = Math.max(this.chainageAt(0), Math.min(chainage, this.length));
    let low = 0, high = this.pointCount - 1;
    while (high - low > 1) { const mid = (low + high) >>> 1; if (this.chainageAt(mid) <= s) low = mid; else high = mid; }
    const a = this.pointAt(low), b = this.pointAt(high), t = (s - a.chainage) / (b.chainage - a.chainage);
    const lerp = (x: number, y: number) => x + (y - x) * t;
    const dx = b.x - a.x, dz = b.z - a.z;
    return { x: lerp(a.x, b.x), y: lerp(a.y, b.y), z: lerp(a.z, b.z), lat: lerp(a.lat, b.lat), lon: lerp(a.lon, b.lon), height: lerp(a.height, b.height), chainage: s, width: lerp(a.width, b.width), sourceId: a.sourceId, structure: a.structure ?? 'unknown', heading: Math.atan2(dx, dz), grade: (b.y - a.y) / Math.max(0.001, Math.hypot(dx, dz)) };
  }
  private blockBounds: { points: unknown; bounds: Float64Array } | null = null;
  /** In order, the blocks of PROJECT_BLOCK segments that can hold the road's nearest point to x, z. */
  private nearBlocks(x: number, z: number): number[] | null {
    const points = this.list ?? this.line, length = this.pointCount, count = Math.ceil((length - 1) / PROJECT_BLOCK);
    if (count < 3) return null;
    if (this.blockBounds?.points !== points) {
      const bounds = new Float64Array(count * 4);
      for (let b = 0; b < count; b++) {
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (let i = b * PROJECT_BLOCK, last = Math.min(length - 1, i + PROJECT_BLOCK); i <= last; i++) {
          const p = this.pointAt(i); minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
        }
        bounds.set([minX, maxX, minZ, maxZ], b * 4);
      }
      this.blockBounds = { points, bounds };
    }
    const { bounds } = this.blockBounds!, away = (b: number, far: boolean) => {
      // Nearest and furthest that a point inside the box can be.
      const x0 = bounds[b * 4]! - x, x1 = x - bounds[b * 4 + 1]!, z0 = bounds[b * 4 + 2]! - z, z1 = z - bounds[b * 4 + 3]!;
      return far ? Math.hypot(Math.max(Math.abs(x0), Math.abs(x1)), Math.max(Math.abs(z0), Math.abs(z1))) : Math.hypot(Math.max(0, x0, x1), Math.max(0, z0, z1));
    };
    // Some road is at least as near as the furthest corner of the best box; a millimetre over, so rounding never drops a tie.
    let limit = Infinity;
    for (let b = 0; b < count; b++) limit = Math.min(limit, away(b, true));
    limit += .001;
    const near: number[] = [];
    for (let b = 0; b < count; b++) if (away(b, false) <= limit) near.push(b);
    return near;
  }
  /** Projection is not sufficient for race validation: caller must limit progress to traversed adjacent segments. */
  project(x: number, z: number, previousChainage?: number, searchRadius = 250): RouteProjection {
    if (![x, z].every(Number.isFinite)) throw new Error('Invalid local point');
    const count = this.pointCount;
    let firstSegment = 1, endSegment = count;
    if (previousChainage !== undefined) {
      if (!Number.isFinite(previousChainage)) throw new Error('Invalid route projection chainage hint');
      if (!Number.isFinite(searchRadius) || searchRadius < 0) throw new Error('Invalid route projection search radius');
      const lowerChainage = previousChainage - searchRadius, upperChainage = previousChainage + searchRadius;
      firstSegment = Math.max(1, this.firstPointFrom(lowerChainage));
      let low = 0, high = count - 1;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (this.chainageAt(mid) <= upperChainage) low = mid + 1; else high = mid;
      }
      endSegment = low + 1;
    }
    // With no hint, only the blocks of road that can hold the nearest point are searched.
    const blocks = previousChainage === undefined ? this.nearBlocks(x, z) : null;
    let nearest = Infinity, segment = 0, along = 0, block = 0;
    for (let i = firstSegment; i < endSegment; i++) {
      if (blocks) {
        // Segment i belongs to block (i - 1) / PROJECT_BLOCK: leap to the start of the next one worth searching.
        while (block < blocks.length && blocks[block]! < Math.floor((i - 1) / PROJECT_BLOCK)) block++;
        if (block === blocks.length) break;
        i = Math.max(i, blocks[block]! * PROJECT_BLOCK + 1);
      }
      const a = this.pointAt(i - 1), b = this.pointAt(i);
      const dx = b.x - a.x, dz = b.z - a.z, d2 = dx * dx + dz * dz;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / d2));
      const ox = x - (a.x + dx * t), oz = z - (a.z + dz * t), squared = ox * ox + oz * oz;
      if (squared < nearest) { nearest = squared; segment = i; along = t; }
    }
    if (!Number.isFinite(nearest)) throw new Error('No nearby canonical route segment');
    const a = this.pointAt(segment - 1), b = this.pointAt(segment), dx = b.x - a.x, dz = b.z - a.z, qx = a.x + dx * along, qz = a.z + dz * along;
    const best = a.chainage + (b.chainage - a.chainage) * along, distance = Math.hypot(x - qx, z - qz);
    const lateral = ((x - qx) * dz - (z - qz) * dx) / Math.sqrt(dx * dx + dz * dz);
    return { chainage: best, lateral, distance, sample: this.sample(best) };
  }
}
export async function sha256(data: ArrayBuffer): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), b => b.toString(16).padStart(2, '0')).join('');
}
export async function fetchVerifiedJson<T>(descriptor: WorldAssetDescriptor, fetcher: typeof fetch = fetch, folder: PackageFolder = 'world'): Promise<T> {
  if (!validPackageDescriptor(descriptor, folder)) throw new Error('Invalid world package descriptor');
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
export function prepareHopeCorridor(data: RoutePackage): SmoothingReport {
  applyHopeLaneSections(data.points);
  // Taper through the starting approach too, so it still meets the canonical start exactly.
  const approach = data.startApproach ?? [];
  taperWidths([...approach.slice(0, -1), ...data.points]);
  if (approach.length) approach[approach.length - 1]!.width = data.points[0]!.width;
  return smoothCentreline(data.points, data.origin, {
    pinned: point => point.chainage === HOPE_SCORING_CHAINAGE_M,
  });
}

/**
 * The centreline every streamed Highway 1 package drives, draws and collides on: the package's
 * own line eased into continuous curves, with extra stations only in bends
 * (src/world/centreline-easing.ts). Ends and the scoring knot keep their exact positions.
 */
export function easeCorridor(data: RoutePackage): EasingReport {
  const { points, report } = easeCentreline(data.points, data.origin, { denseStartM: data.id === HOPE_ROUTE_ID ? 0 : JOIN_TURN_M + 10, pinned: point => data.id === HOPE_ROUTE_ID && point.chainage === HOPE_SCORING_CHAINAGE_M });
  data.points = points;
  data.eased = true;
  return report;
}

/** The route that is driven, from its package as published (which it keeps as `source`). Changes `data`. */
export function corridorRoute(data: RoutePackage): WorldRoute {
  // Packages whose tiles carry one row per route station (all of Highway 1); the older opening package is left alone.
  const streamed = data.meshStationSpacingM === 12, source = streamed ? new WorldRoute(data) : undefined;
  if (data.id === HOPE_ROUTE_ID) prepareHopeCorridor(data);
  if (streamed) easeCorridor(data);
  return new WorldRoute(data, source);
}

export async function loadWorldRoute(fetcher: typeof fetch = fetch, manifest?: WorldManifest, development?: DevelopmentWorld): Promise<WorldRoute> {
  const m = manifest ?? (await loadWorldManifest(fetcher, development));
  validateWorldManifest(m, development);
  const data = await fetchVerifiedJson<RoutePackage>(m.route, fetcher);
  const route = corridorRoute(data);
  if (!!data.chapterFinish !== !!m.chapterIndex) throw new Error('Hope chapter requires both a finish and a streaming index');
  if (data.chapterFinish && (data.productionReady !== true || data.collisionReady !== true || data.roadSurfaceVerified !== true)) {
    throw new Error('Offline Hope alignment cannot supply playable coverage');
  }
  if (route.id !== m.route.id) throw new Error('World route identity mismatch');
  if (Math.abs(route.length - m.totalLength) > 0.01 || route.fullRouteComplete !== m.fullRouteComplete) throw new Error('World manifest coverage mismatch');
  return route;
}
