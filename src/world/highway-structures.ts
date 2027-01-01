import {sites} from './generated/protection-sites';
/**
 * Structures over and around the highway that the route package does not carry: the bridges
 * that carry roads, paths and railways over Highway 1, and the Cassiar Tunnel's twin box,
 * portals and roof. Positions come from the BC Ministry of Transportation and Transit road
 * structure inventory (scripts/highway-structures.mjs -> generated/hope-highway-1-structures.ts);
 * cross-sections and heights are modelled from typical BC practice (see docs/HIGHWAY-STRUCTURES.md).
 *
 * Everything is worked out in route coordinates (chainage s, lateral d, positive right of travel)
 * from the route and the data alone, so neighbouring streamed tiles build matching pieces.
 * Each overpass is built whole by the tile that holds its crossing chainage; the tunnel is
 * built row by row by the tiles it passes through.
 */
import { buildCanyon, roadside } from './canyon';
import { buildRiverSpans, member } from './river-spans';
import { buildSheds } from './snow-sheds';
import { walls } from './generated/active-inventory';
import { buildWalls } from './highway-walls';
import type { WorldRoute } from './route';
import { crossSection } from './carriageway';
import { oppositeAt } from './medians';
import { ROAD_SURFACE_RISE_M } from './road-surface';
import { SurfaceSampler } from './surface-sampler';
import { thinLineU } from './thin-members';
import { tunnelSpanAt, tunnelSpans } from './tunnel-lining';
import type { EdgePair } from './ground-bodies';
import { VERGE_M, vergeEnd, vergeProfile } from './corridor-grading';
import { frameAt, interchangePlans, MeshBuilder, RETURN_WALL_M, rampPoint, rampRow, type TileSurface, type Vec } from './interchanges';
import { hasRoadLinks, linkPavementAt, linkCrossingsOver,sharedCollectorOuterPoint } from './road-links';
import { overpassesOnMappedRoads } from './road-places';
import { eastDecks } from './generated/active-inventory';
import { structureData } from './generated/active-inventory';

export type OverpassKind = 'road' | 'pedestrian' | 'rail' | 'transit';
export interface OverpassSpec {
  id: string; name: string; structureNumber: string; kind: OverpassKind | 'gantry';
  /** Where the deck's line crosses the route line. */
  chainageM: number;
  /** Angle from the route's direction to the deck's line, degrees (90: square). */
  skewDeg: number;
  /** Deck length from the inventory, or null where it has no record across the highway. */
  lengthM: number | null;
  widthM: number;
  alongFromM: number; alongToM: number;
  status: 'checked' | 'modelled';
  note?: string;
}
export interface TunnelSpec { id: string; name: string; structureNumber: string; fromM: number; toM: number }
export interface HighwayStructureData { routeId: string; licence: string; overpasses: readonly OverpassSpec[]; tunnels: readonly TunnelSpec[]; signatures: readonly SignatureBridge[] }

/** Clear height under an overpass, from the highest highway pavement beneath it (BC MoTI minimum is 5.0 m; 5.3 m modelled). */
export const OVERPASS_CLEARANCE_M = 5.3;
export const DECK_DEPTH_M: Record<OverpassKind, number> = { road: 1.3, pedestrian: .9, rail: 1.8, transit: 1.6 };
const PARAPET_M = .85, PARAPET_WIDTH_M = .45;
/** Width of an overpass's edge beside its pavement. */
export const OVERPASS_EDGE_M = PARAPET_WIDTH_M;
/** Ground beyond the carriageways' verges kept clear for each abutment's slope. */
const ABUTMENT_SETBACK_M = 7;
const APPROACH_GRADE = .05, MAX_APPROACH_M = 140, SKIRT_M = 18;
/** Twin box tunnel: clear height to the ceiling, roof slab, portal parapet above the roof. */
export const TUNNEL_CEILING_M = 5.8;
export const TUNNEL_ROOF_M = .9;
const PORTAL_PARAPET_M = 1.6, PORTAL_SPRING_M = 4.4, WING_LENGTH_M = 28;
/** An existing modelled interchange crossroad within this distance replaces the inventory deck. */
const INTERCHANGE_CLEAR_M = 260;
/** The same for a mapped crossing: the two places of one bridge differ by less than this. */
const LINK_CLEAR_M = 70;

export function structuresFor(route: Pick<WorldRoute, 'id'>): HighwayStructureData | null {
  return route.id === structureData.routeId ? structureData : null;
}

export interface OverpassPlan {
  spec: OverpassSpec; kind: OverpassKind;
  /** Deck line: origin on the route line, unit direction across, and the right normal of the route there. */
  ox: number; oz: number; ux: number; uz: number; vx: number; vz: number; sin: number; cos: number;
  /** Deck between abutments, as distances r along the line; approach ends. */
  r0: number; r1: number; a0: number; a1: number;
  half: number; topY: number; undersideY: number; deckGrade: number;
  /** Piers (r along the line). */
  piers: number[];
  ground0: number; ground1: number;
}

const planCache = new WeakMap<WorldRoute, OverpassPlan[]>();
/** Overpass plans for a route (cached). Ground heights are filled in per tile. */
export function overpassPlans(route: WorldRoute): OverpassPlan[] {
  const cached = planCache.get(route);
  if (cached) return cached;
  const known = !eastDecks[route.id] && hasRoadLinks(route) ? overpassesOnMappedRoads(route.id) : undefined, plans = overpassCandidates(route).filter(p => known ? !known.includes(Math.round(p.spec.chainageM)) : !onMappedRoads(route, p));
  planCache.set(route, plans);
  return plans;
}

/** The overpasses of the route's own data, but for those that a crossroads or a mapped road, ramp, path or railway with its own bridge replaces. */
export function crossingClearance(width:number,ordinary:number){
  return Math.min(ordinary,width/2+12);
}
function overpassCandidates(route: WorldRoute): OverpassPlan[] {
  const data = structuresFor(route), crossroads = interchangePlans(route).map(p => p.crossroad.s), mapped = linkCrossingsOver(route);
  const candidates:OverpassSpec[]=[...(data?.overpasses??eastDecks[route.id]??[])];
  for(const [kind,s,w] of sites[route.id]??[]){
    if(kind!=='crossing'||candidates.some(o=>Math.abs(o.chainageM-s)<(o.widthM+w)/2+5))continue;
    if([-1,0,1].some(k=>route.sample(Math.max(0,Math.min(route.length,s+k*w*.45))).structure==='tunnel'))continue;
    candidates.push({id:'wildlife-'+s,name:'Wildlife crossing',structureNumber:String(s),kind:'road',chainageM:s,
      widthM:w,skewDeg:90,lengthM:null,alongFromM:s-w/2,alongToM:s+w/2,status:'modelled'});
  }
  return candidates.filter(o=>{
    const crossing=/wildlife/i.test(o.name);
    const reach=(d:number)=>crossing?crossingClearance(o.widthM,d):d;
    return o.kind!=='gantry'&&o.chainageM>reach(60)&&o.chainageM<route.length-reach(60)
      &&!crossroads.some(s=>Math.abs(s-o.chainageM)<reach(INTERCHANGE_CLEAR_M))
      &&!mapped.some(s=>Math.abs(s-o.chainageM)<reach(LINK_CLEAR_M));
  }).map(o=>planOverpass(route,o));
}
/** Chainages of the ones mapped roads lie under (scripts/road-places.mjs keeps them in a file). */
export const replacedOverpasses = (route: WorldRoute): number[] => overpassCandidates(route).filter(p => onMappedRoads(route, p)).map(p => Math.round(p.spec.chainageM));

/** Whether mapped ramps or roads already lie where an overpass and its approaches would. */
function onMappedRoads(route: WorldRoute, p: OverpassPlan): boolean {
  let hits = 0;
  for (let q = p.r0 - MAX_APPROACH_M; q < p.r1 + MAX_APPROACH_M; q += 3) for (const w of [-p.half, 0, p.half]) if (linkPavementAt(route, p.ox + p.ux * q + p.vx * w, p.oz + p.uz * q + p.vz * w, p.spec.chainageM).length) hits++;
  return hits > 8;
}

/** Outside edges (d), inside edges and pavement heights of interchange ramps between two chainages, every 2 m. */
function rampsUnder(route: WorldRoute, s0: number, s1: number): Array<{ s: number; d: number; inside: number; y: number }> {
  const out: Array<{ s: number; d: number; inside: number; y: number }> = [];
  for (const plan of interchangePlans(route)) {
    if (plan.toM < s0 || plan.fromM > s1) continue;
    for (const ramp of plan.ramps) for (let s = Math.max(s0, ramp.fromM); s <= Math.min(s1, ramp.toM); s += 2) {
      const q = (s - ramp.spec.goreM) * ramp.toward;
      if (q < ramp.qStart || q > ramp.qEnd) continue;
      const row = rampRow(route, ramp, q, q < ramp.qNose), sign = row.edge.sign;
      out.push({ s, d: row.edge.line + sign * (row.outside + 1), inside: row.edge.line + sign * row.inside, y: rampPoint(row, Math.max(row.inside, 0))[1] + ROAD_SURFACE_RISE_M });
    }
  }
  return out;
}

function planOverpass(route: WorldRoute, spec: OverpassSpec): OverpassPlan {
  const kind = spec.kind as OverpassKind, f = frameAt(route, spec.chainageM);
  const skew = Math.max(20, Math.min(160, spec.skewDeg)) * Math.PI / 180, sin = Math.sin(skew), cos = Math.cos(skew);
  // Deck direction: the route's direction turned by the skew (clockwise seen from above, as headings are).
  const ux = f.tx * cos + f.nx * Math.sin(skew), uz = f.tz * cos + f.nz * Math.sin(skew);
  const c = crossSection(f.width), o = oppositeAt(route, spec.chainageM, f.width);
  const half = spec.widthM / 2;
  // Ramps of a modelled interchange that pass under the deck: the deck spans them too.
  const reachS = Math.abs((Math.max(c.vergeRightM, -o.vergeOuterM) + 60) * cos / sin) + half / sin + 4;
  const ramps = rampsUnder(route, spec.chainageM - reachS, spec.chainageM + reachS);
  const left = Math.min(route.hasOppositeCarriageway(spec.chainageM) ? o.vergeOuterM : c.vergeLeftM, ...ramps.filter(r => r.d < 0).map(r => r.d));
  const right = Math.max(c.vergeRightM, ...ramps.filter(r => r.d > 0).map(r => r.d));
  // Abutments stand beyond both carriageways; a longer inventory deck keeps its length, centred on the highway.
  const need0 = (left - ABUTMENT_SETBACK_M) / sin, need1 = (right + ABUTMENT_SETBACK_M) / sin, mid = (need0 + need1) / 2;
  const length = Math.max(need1 - need0, Math.min(spec.lengthM ?? 0, 260));
  const r0 = Math.min(need0, mid - length / 2), r1 = Math.max(need1, mid + length / 2);
  // Highest highway or ramp pavement under the deck (both carriageways, across its width).
  let highwayY = -Infinity;
  // In the deck's sheared coordinates (buildOverpass) the point r, w lies at lateral r sin and chainage s + r cos + w / sin.
  for (let r = need0; r <= need1; r += 2) for (const w of [-half, 0, half]) {
    const s = spec.chainageM + r * cos + w / sin;
    highwayY = Math.max(highwayY, route.sample(Math.max(0, Math.min(route.length, s))).y + ROAD_SURFACE_RISE_M);
  }
  // Ramp pavement under the deck's sheared footprint: r = d / sin, chainage s + r cos + w / sin.
  for (const p of ramps) for (const w of [-half, 0, half]) if (Math.abs(p.s - (spec.chainageM + p.d / sin * cos + w / sin)) < 3) highwayY = Math.max(highwayY, p.y);
  const undersideY = highwayY + OVERPASS_CLEARANCE_M, topY = undersideY + DECK_DEPTH_M[kind];
  // Piers: one on the median, and one beyond each carriageway when the span to the abutment is long.
  const piers: number[] = [];
  if (route.hasOppositeCarriageway(spec.chainageM)) piers.push((c.pavedLeftM - (c.pavedLeftM - o.pavedInnerM) / 2) / sin);
  const cr = c.vergeRightM, cl = route.hasOppositeCarriageway(spec.chainageM) ? o.vergeOuterM : c.vergeLeftM;
  for (const [edge, r] of [[(right + 2.5) / sin, r1], [(left - 2.5) / sin, r0]] as const) if (Math.abs(r - edge) > 10) piers.push(edge);
  // Between the highway and a ramp beside it, a pier in the middle of the gap when it is wide enough.
  for (const sign of [1, -1] as const) {
    const near = ramps.filter(p => Math.sign(p.d) === sign).map(p => Math.abs(p.inside));
    const gap0 = sign > 0 ? cr : -cl, gap1 = near.length ? Math.min(...near) : NaN;
    if (gap1 - gap0 > 6) piers.push(sign * (gap0 + gap1) / 2 / sin);
  }
  // No surveyed road profile for these decks. Follow the component of the
  // local grade parallel to the crossing. Limit the rise to 2% or 1.5 m.
  const gradeLimit = Math.min(kind === 'rail' ? .01 : .02, 1.5 / (r1-r0));
  const deckGrade = (kind === 'road' || kind === 'rail') && !/wildlife/i.test(spec.name)
    ? Math.max(-gradeLimit, Math.min(gradeLimit, route.sample(spec.chainageM).grade * cos)) : 0;
  return { spec, kind, deckGrade, ox: f.x, oz: f.z, ux, uz, vx: -uz, vz: ux, sin, cos, r0, r1, a0: r0, a1: r1, half, topY, undersideY, piers, ground0: NaN, ground1: NaN };
}

/** Covered spans (tunnels with a roof over both carriageways), snapped to the route's own tunnel stations. */
const spanCache = new WeakMap<WorldRoute, Array<readonly [number, number]>>();
export function coveredSpans(route: WorldRoute): Array<readonly [number, number]> {
  const cached = spanCache.get(route);
  if (cached) return cached;
  const spans = findCoveredSpans(route);
  spanCache.set(route, spans);
  return spans;
}

/** How far from the route's line the other direction's bore reaches, metres. */
const TWIN_REACH_M = 32;
/** Whether a car at height `y` and `distanceM` from the route's line is in a tunnel of either kind: lined for both ways (tunnel-lining.ts), or a covered stretch of divided road. */
export function insideTunnel(route: WorldRoute, chainage: number, distanceM: number, roadsideM: number, y: number): boolean {
  const road = route.sample(chainage);
  if (y > road.y + TUNNEL_CEILING_M) return false;
  // A snow shed's roof covers both directions of the divided road.
  const reach = route.hasOppositeCarriageway(chainage) ? TWIN_REACH_M : road.width / 2 + roadsideM;
  return distanceM <= reach && !!tunnelSpanAt(tunnelSpans(route), chainage) || distanceM <= TWIN_REACH_M && !!tunnelSpanAt(coveredSpans(route), chainage);
}

const wildlifeCache = new WeakMap<WorldRoute, Array<readonly [number, number]>>();
/** Wildlife overpasses of the twinned highway in Banff National Park: the covered stretches of divided road on the legs beyond Hope. */
export function wildlifeOverpasses(route: WorldRoute): Array<readonly [number, number]> {
  let spans = wildlifeCache.get(route);
  if (!spans) {
    spans = [];
    if (route.undivided) {
      let open: [number, number] | undefined;
      for (let i = 0; i < route.stationCount; i++) { const at = route.stationAt(i); if (route.stationStructure(i) === 'tunnel' && !route.undividedAt(at)) { if (open) open[1] = at; else spans.push(open = [at, at]); } else open = undefined; }
      spans = spans.filter(([a, b]) => b - a > 12);
    }
    wildlifeCache.set(route, spans);
  }
  return spans;
}

function findCoveredSpans(route: WorldRoute): Array<readonly [number, number]> {
  const data = structuresFor(route);
  if (!data) return wildlifeOverpasses(route);
  const spans: Array<[number, number]> = [];
  let open: [number, number] | undefined;
  for (let i = 0; i < route.stationCount; i++) {
    const at = route.stationAt(i); if (route.stationStructure(i) === 'tunnel') { if (open) open[1] = at; else spans.push(open = [at, at]); } else open = undefined;
  }
  return data.tunnels.map(t => spans.find(([a, b]) => a < t.toM && b > t.fromM)).filter((s): s is [number, number] => !!s && s[1] - s[0] > 50);
}

/** Pieces of the structures that fall in one streamed tile (tile-anchored). */
export interface StructureTile {
  /** Deck pavement of road overpasses (asphalt). */
  road: TileSurface;
  /** Verges of overpass approaches, appended to the terrain. */
  ground: TileSurface;
  /** Concrete: decks, parapets, piers, abutments, tunnel walls, ceilings and portals. Collides. */
  structure: TileSurface;
  /** Steel: railings, fences, rails, overhead line masts. */
  steel: TileSurface;
  /** Timber ventilation slats on documented Rogers Pass galleries. */
  timber: TileSurface;
  stats: { overpasses: number; tunnelRows: number; portals: number };
}

export interface StructureTileInput {
  route: WorldRoute;
  anchor: Readonly<{ x: number; y: number; z: number }>;
  interval: readonly [number, number];
  /** The tile's ground (tile-anchored, corridor-ground.ts), for footings and verges. */
  terrain?: { positions: ArrayLike<number>; indices: ArrayLike<number> };
  /** Approach lengths the ground was shaped for, by overpass id. */
  approaches?: ReadonlyMap<string, OverpassApproach>;
}

export function buildStructureTile(input: StructureTileInput): StructureTile {
  const { route, anchor } = input, [start, end] = input.interval;
  const road = new MeshBuilder(anchor), ground = new MeshBuilder(anchor), structure = new MeshBuilder(anchor), steel = new MeshBuilder(anchor),timber=new MeshBuilder(anchor);
  buildCanyon(route, start, end, structure, steel);
  buildSheds(route, start, end, structure,timber);
  buildRiverSpans(route, start, end, structure, steel);
  const stats = { overpasses: 0, tunnelRows: 0, portals: 0 };
  const sampler = input.terrain && input.terrain.positions.length >= 9 ? new SurfaceSampler([input.terrain], 32) : null;
  const groundAt = (x: number, z: number) => { const h = sampler?.sampleHeight(x - anchor.x, z - anchor.z); return h === undefined ? undefined : h + anchor.y; };
  if (sampler) buildWalls(route, start, end, structure, groundAt);
  for (const plan of overpassPlans(route)) {
    if (plan.spec.chainageM < start || plan.spec.chainageM >= end) continue;
    stats.overpasses++;
    buildOverpass(plan, ground, structure, steel, groundAt, input.approaches?.get(plan.spec.id) ?? overpassApproaches(plan, groundAt));
  }
  for (const [from, to] of coveredSpans(route)) {
    if (to + WING_LENGTH_M < start || from - WING_LENGTH_M > end) continue;
    buildTwinTunnel(route, from, to, start, end, structure, stats);
  }
  for (const bridge of signatureBridgesFor(route)) {
    if (bridge.toM < start || bridge.fromM > end) continue;
    if (bridge.kind === 'cable-stayed') buildCableStayed(route, bridge, start, end, structure, steel, groundAt);
    else buildDeckTruss(route, bridge, start, end, steel);
  }
  return { road: road.surface(), ground: ground.surface(), structure: structure.surface(), steel: steel.surface(),timber:timber.surface(), stats };
}

type GroundAt = (x: number, z: number) => number | undefined;

/** Length of an overpass's approach before its first and after its last abutment. */
export interface OverpassApproach { before: number; after: number }
/** How far each approach runs, at a steady grade, until it meets the land. */
export function overpassApproaches(plan: OverpassPlan, groundAt: GroundAt): OverpassApproach {
  const h = plan.half, shear = plan.cos / plan.sin;
  const along = (r: number) => Math.min(...[-h, 0, h].map(w => { const q = r + w * shear; return groundAt(plan.ox + plan.ux * q + plan.vx * w, plan.oz + plan.uz * q + plan.vz * w) ?? plan.undersideY - 6; }));
  const run = (r: number, side: number) => { let t = 0; while (t < MAX_APPROACH_M && along(r + side * t) < approachSurface(plan, r + side * t) - .3) t += 4; return t; };
  return { before: run(plan.r0, -1), after: run(plan.r1, 1) };
}
/** Pavement height along an overpass and its approaches. */
export function approachSurface(plan: OverpassPlan, r: number): number {
  // The low end retains the full modelled clearance over the highest pavement.
  const walk = Math.min(plan.r1, Math.max(plan.r0, r));
  const lift = (walk - (plan.deckGrade < 0 ? plan.r1 : plan.r0)) * plan.deckGrade;
  return plan.topY + lift - APPROACH_GRADE * Math.max(0, plan.r0 - r, r - plan.r1);
}

function buildOverpass(plan: OverpassPlan, ground: MeshBuilder, structure: MeshBuilder, steel: MeshBuilder, groundAt: GroundAt, approach: OverpassApproach): void {
  // Sheared deck coordinates: rows of constant r run parallel to the highway (lateral r sin), so a
  // skewed deck's ends, abutments and piers line up with the highway as built, and none reaches
  // further into the roadside at one corner than at the other.
  const shear = plan.cos / plan.sin;
  const at = (r: number, w: number, y: number): Vec => { const rr = r + w * shear; return [plan.ox + plan.ux * rr + plan.vx * w, y, plan.oz + plan.uz * rr + plan.vz * w]; };
  const h = plan.half, under = plan.undersideY, kind = plan.kind;
  const soffit = (r:number) => approachSurface(plan, Math.min(plan.r1,Math.max(plan.r0,r))) - DECK_DEPTH_M[kind];
  const groundAlong = (r: number) => Math.min(...[-h, 0, h].map(w => { const p = at(r, w, 0); return groundAt(p[0], p[2]) ?? plan.undersideY - 6; }));
  const surface = (r: number) => approachSurface(plan, r), a0 = plan.r0 - approach.before, a1 = plan.r1 + approach.after;
  const rows: number[] = [];
  for (let r = a0; r < a1; r += 4) rows.push(r);
  rows.push(a1, plan.r0, plan.r1);
  const wall0 = Math.max(a0, plan.r0 - RETURN_WALL_M), wall1 = Math.min(a1, plan.r1 + RETURN_WALL_M);
  rows.push(wall0, wall1);
  const sorted = [...new Set(rows.map(r => Math.round(r * 100) / 100))].sort((a, b) => a - b);
  // The deck and approach tops are concrete, not part of the road surface: the highway's paint is draped on that.
  const deckTop = /wildlife/i.test(plan.spec.name) ? ground : structure;
  const verge = (edge: Vec, out: [number, number]) => vergeProfile(edge, out, groundAt, VERGE_M).points.map(p => ground.vertex(p, p[0] / 600, p[2] / 600));
  const join = (a: number[] | null, b: number[] | null) => { if (a && b) for (let k = 1; k < a.length; k++) { ground.up(a[k - 1]!, b[k - 1]!, a[k]!); ground.up(a[k]!, b[k - 1]!, b[k]!); } };
  let prev: number[] | null = null, prevVerges: [number[] | null, number[] | null] = [null, null];
  for (const r of sorted) {
    const y = surface(r), ids = [deckTop.vertex(at(r, -h, y), -h / 3, r / 3)];
    if (kind === 'road' && deckTop === structure) {
      // Two per cent crown, feathered into the earth at the ends of the approaches.
      const crown = .02 * h * Math.max(0, Math.min(1,(r-a0)/12,(a1-r)/12));
      ids.push(deckTop.vertex(at(r,0,y+crown),0,r/3));
    }
    ids.push(deckTop.vertex(at(r, h, y), h / 3, r / 3));
    if (prev) for (let i=1;i<ids.length;i++) {
      deckTop.up(prev[i-1]!,prev[i]!,ids[i]!);
      deckTop.up(prev[i-1]!,ids[i]!,ids[i-1]!);
    }
    prev = ids;
    // Verges beside the approaches beyond the walls that hold the embankment at each abutment.
    const walled = r > wall0 + .01 && r < wall1 - .01;
    const verges: [number[] | null, number[] | null] = walled ? [null, null] : [verge(at(r, -h - PARAPET_WIDTH_M, y - .05), [-plan.vx, -plan.vz]), verge(at(r, h + PARAPET_WIDTH_M, y - .05), [plan.vx, plan.vz])];
    join(prevVerges[0], verges[0]); join(prevVerges[1], verges[1]);
    prevVerges = verges;
    for (const [wall, toward] of [[wall0, 1], [wall1, -1], [a0, -1], [a1, 1]] as const) if (Math.abs(r - wall) < .01) for (const side of [-1, 1] as const) {
      const points = vergeProfile(at(r, side * (h + PARAPET_WIDTH_M), y - .05), [plan.vx * side, plan.vz * side], groundAt).points;
      join(verges[side < 0 ? 0 : 1], vergeEnd(points, [plan.ux * toward, plan.uz * toward], groundAt).map(p => ground.vertex(p, p[0] / 600, p[2] / 600)));
    }
  }
  const box = (r0: number, r1: number, w0: number, w1: number, y0: (r: number) => number, y1: (r: number) => number, mesh = structure, skip: { top?: boolean; bottom?: boolean } = {}) => {
    const corners: Vec[] = [];
    for (const y of [y0, y1]) for (const [r, w] of [[r0, w0], [r1, w0], [r1, w1], [r0, w1]] as const) corners.push(at(r, w, y(r)));
    mesh.box(corners, skip);
  };
  // Deck slab under the whole bridge (its top is the pavement above).
  const outer = h + PARAPET_WIDTH_M;
  box(plan.r0, plan.r1, -outer, outer, soffit, r => surface(r) - .04, structure, { top: true });
  // Parapets along the deck and the approaches; railings and fences in steel.
  for (const side of [-1, 1] as const) {
    const w0 = side * h, w1 = side * outer, wall = kind === 'pedestrian' ? .35 : kind === 'rail' ? 1.1 : PARAPET_M;
    for (let i = 1; i < sorted.length; i++) {
      const ra = sorted[i - 1]!, rb = sorted[i]!;
      box(ra, rb, Math.min(w0, w1), Math.max(w0, w1), r => surface(r) - .3, r => surface(r) + wall, structure, { bottom: true });
    }
    const mid = side * (h + PARAPET_WIDTH_M / 2);
    if(deckTop===ground){
      fence(steel,at,sorted[0],sorted.at(-1)!,mid,surface,wall,Math.max(2.1,2.65-wall));
      // Guide animals onto the crossing with a splayed, terrain-following return.
      for(const end of [-1,1]){
        const origin=end<0?sorted[0]+.3:sorted.at(-1)!-.3;
        let last=surface(origin)+wall;
        for(let i=1;i<=6;i++){
          const r=origin+end*i*2.3,w=mid+side*i*.7,p=at(r,w,0),y=groundAt(p[0],p[2]);
          if(y===undefined||Math.abs(y-last)>2.6)break;
          const point=(back:number,offset:number,up:number)=>at(r-end*back*2.3,w-side*back*.7+offset,(back?last:y)+up);
          const panel:Vec[]=[];
          for(const h of [-.23,2.35])panel.push(point(1,-.025,h),point(0,-.025,h),point(0,.025,h),point(1,.025,h));
          if(end<0){panel.splice(0,4,...panel.slice(0,4).reverse());panel.splice(4,4,...panel.slice(4).reverse());}
          steel.box(panel);
          const post:Vec[]=[];
          for(const h of [-.5,2.42])for(const [u,v] of [[-.07,-.07],[.07,-.07],[.07,.07],[-.07,.07]])post.push(at(r+u,w+v,y+h));
          steel.box(post);last=y;
        }
      }
    }
    else if (kind === 'pedestrian' || kind === 'transit') fence(steel, at, plan.r0, plan.r1, mid, surface, wall, kind === 'pedestrian' ? 2.4 : 1.4);
    else if (kind === 'road') fence(steel, at, sorted[0]!, sorted.at(-1)!, mid, surface, wall, .45);
  }
  // Abutments: concrete from the footing to the deck, a little wider than it; piers between.
  for (const [r0, r1] of [[plan.r0 - 1.4, plan.r0], [plan.r1, plan.r1 + 1.4]] as const) {
    const foot = groundAlong((r0 + r1) / 2) - .8;
    if (soffit(r0) - foot > .5) box(r0, r1, -outer - 1.5, outer + 1.5, () => foot, soffit);
  }
  for (const [face, far] of [[plan.r0, wall0], [plan.r1, wall1]] as const) for (const side of [-1, 1] as const) for (let k = 0; k < 4; k++) {
    if (Math.abs(far - face) < .5) continue;
    const ra = face + (far - face) * k / 4, rb = face + (far - face) * (k + 1) / 4, w0 = side * (h - .02), w1 = side * outer;
    const low = Math.min(...[ra, rb].flatMap(r => [outer, outer + 1.5].map(w => { const p = at(r, side * w, 0); return groundAt(p[0], p[2]) ?? under - 6; }))) - .7;
    box(Math.min(ra, rb), Math.max(ra, rb), Math.min(w0, w1), Math.max(w0, w1), () => low, r => surface(r) - .29);
  }
  // A kerb across each end of the approach, down into the ground.
  for (const [r, into] of [[a0, 1], [a1, -1]] as const) {
    const low = groundAlong(r - into * .5) - .6;
    if (low < surface(r) - .1) box(Math.min(r, r + into * .4), Math.max(r, r + into * .4), -outer, outer, () => low, q => surface(q) - .02);
  }
  for (const r of plan.piers) {
    if (r < plan.r0 + 2 || r > plan.r1 - 2) continue;
    const foot = Math.min(groundAlong(r), under - OVERPASS_CLEARANCE_M) - .6;
    // Cap beam across the deck, and two or three columns under it (one for a narrow path), in a
    // line along the highway.
    box(r - .4 / plan.sin, r + .4 / plan.sin, -outer, outer, q => soffit(q) - 1, q => soffit(q) + .01, structure, { top: true });
    const columns = outer > 8 ? [-outer + 1.6, 0, outer - 1.6] : outer > 3 ? [-outer + 1.2, outer - 1.2] : [0];
    for (const w of columns) box(r - .35 / plan.sin, r + .35 / plan.sin, w - .45, w + .45, () => foot, q => soffit(q) - .99, structure, { bottom: true });
  }
  if (kind === 'rail' || kind === 'transit') {
    // Ballast or plinths with rails along the deck, and catenary masts on a transit guideway.
    const tracks = kind === 'rail' ? [0] : [-1.9, 1.9];
    for (const t of tracks) for (let i = 1; i < sorted.length; i++) {
      const ra = sorted[i - 1]!, rb = sorted[i]!;
      box(ra, rb, t - 1.6, t + 1.6, r => surface(r) - .05, r => surface(r) + .25, structure, { bottom: true });
      for (const g of [-.72, .72]) box(ra, rb, t + g - .04, t + g + .04, r => surface(r) + .25, r => surface(r) + .4, steel, { bottom: true });
    }
  }
}

/** Posts and rails along one edge of a deck: a road bridge's top rail, a fence on a footbridge. */
function fence(steel: MeshBuilder, at: (r: number, w: number, y: number) => Vec, r0: number, r1: number, w: number, surface: (r: number) => number, base: number, height: number): void {
  const post = .07, step = height > 1 ? 2.5 : 3;
  const length=r1-r0-.6;
  if(length<=0)return;
  const count=Math.ceil(length/step);
  for(let i=0;i<=count;i++){
    const r=r0+.3+i*length/count;
    const y = surface(r) + base, c: Vec[] = [];
    for (const yy of [y, y + height]) for (const [dr, dw] of [[-post, -post], [post, -post], [post, post], [-post, post]] as const) c.push(at(r + dr, w + dw, yy));
    steel.box(c);
  }
  for (const level of height > 1 ? [.35, height / 2, height] : [height]) {
    for (let r = r0 + .3; r < r1 - .3 - 1e-6; r += 4) {
      const ra = r, rb = Math.min(r1 - .3, r + 4), c: Vec[] = [];
      for (const dy of [-.05, .05]) for (const [rr, dw] of [[ra, -.05], [rb, -.05], [rb, .05], [ra, .05]] as const) c.push(at(rr, w + dw, surface(rr) + base + level + dy));
      steel.box(c);
    }
  }
  // A footbridge's fence is mesh between the rails: draw it as a thin panel.
  if (height > 2) {
    for (let r = r0 + .3; r < r1 - .3; r += 2.5) {
      const rb = Math.min(r1 - .3, r + 2.5), c: Vec[] = [];
      for (const yy of [.35, height - .05]) for (const [rr, dw] of [[r, -.01], [rb, -.01], [rb, .01], [r, .01]] as const) c.push(at(rr, w + dw, surface(rr) + base + yy));
      steel.box(c);
    }
  }
}

/**
 * Cut-and-cover twin tunnel over both carriageways (the Cassiar Tunnel): a box with a centre
 * wall between the two directions, a flat ceiling TUNNEL_CEILING_M over the pavement, a roof
 * slab (the ground lies over it, corridor-ground.ts), and a portal wall with an arched opening over each bore at both
 * ends, with wing walls along the open approach cut.
 */
interface TwinSection { s: number; y: number; x: number; z: number; nx: number; nz: number; tx: number; tz: number; outerL: number; innerL: number; innerR: number; outerR: number }
function twinSection(route: WorldRoute, s: number): TwinSection {
  const f = frameAt(route, s), c = crossSection(f.width), o = oppositeAt(route, s, f.width);
  return { s, y: f.y + ROAD_SURFACE_RISE_M, x: f.x, z: f.z, nx: f.nx, nz: f.nz, tx: f.tx, tz: f.tz,
    outerL: o.vergeOuterM - .2, innerL: o.pavedInnerM + .1, innerR: c.pavedLeftM - .1, outerR: c.vergeRightM + .2 };
}
/** The twin tunnel's portal stands in the hillside as a box: how far its wall reaches beside the bores, its depth, and its top over the pavement. */
const TWIN_PORTAL_SIDE_M = 2.2, TWIN_PORTAL_DEPTH_M = 6;
export const TWIN_PORTAL_TOP_M = TUNNEL_CEILING_M + TUNNEL_ROOF_M + .5;
/** Boxes of the covered spans' portals, for the ground to be cut round. */
export function twinPortalBoxes(route: WorldRoute): Array<{ x: number; z: number; ix: number; iz: number; rx: number; rz: number; left: number; right: number; depth: number; roadY: number; topY: number }> {
  return coveredSpans(route).flatMap(([from, to]) => ([[from, 1], [to, -1]] as const).map(([s, into]) => {
    const q = twinSection(route, s);
    return { x: q.x, z: q.z, ix: q.tx * into, iz: q.tz * into, rx: q.nx, rz: q.nz, left: q.outerL - TWIN_PORTAL_SIDE_M, right: q.outerR + TWIN_PORTAL_SIDE_M, depth: TWIN_PORTAL_DEPTH_M, roadY: q.y, topY: q.y + TWIN_PORTAL_TOP_M };
  }));
}
/** Top of the earth over a covered span's roof between two chainages. */
export function twinTunnelCover(route: WorldRoute, from: number, to: number): EdgePair[] {
  const steps = Math.max(1, Math.ceil((to - from) / 10));
  return Array.from({ length: steps + 1 }, (_, k) => {
    const q = twinSection(route, from + (to - from) * k / steps), y = q.y + TWIN_PORTAL_TOP_M, l = q.outerL - 1.5, r = q.outerR + 1.5;
    return { lx: q.x + q.nx * l, ly: y, lz: q.z + q.nz * l, rx: q.x + q.nx * r, ry: y, rz: q.z + q.nz * r };
  });
}
function buildTwinTunnel(route: WorldRoute, from: number, to: number, start: number, end: number, structure: MeshBuilder, stats: StructureTile['stats']): void {
  type Section = TwinSection;
  const section = (s: number) => twinSection(route, s);
  const at = (q: Section, d: number, y: number, along = 0): Vec => [q.x + q.nx * d + q.tx * along, y, q.z + q.nz * d + q.tz * along];
  // Rows of this tile inside the tunnel.
  const a = Math.max(from, start), b = Math.min(to, end);
  const ss: number[] = [];
  if (b > a) { for (let s = Math.ceil(a / 5) * 5; s < b; s += 5) ss.push(s); ss.push(a, b); }
  const rows = [...new Set(ss.map(s => Math.round(s * 1000) / 1000))].sort((x, y) => x - y).map(section);
  const ceiling = (q: Section) => q.y + TUNNEL_CEILING_M, roof = (q: Section) => q.y + TUNNEL_CEILING_M + TUNNEL_ROOF_M;
  for (let i = 0; i < rows.length; i++) {
    const q = rows[i]!, p = rows[i - 1];
    stats.tunnelRows++;
    if (p) {
      // Walls face into their bore; the outside point given is beyond each wall.
      const wall = (dp: number, dq: number, away: number) => structure.face([at(p, dp, p.y - .4), at(q, dq, q.y - .4), at(q, dq, ceiling(q)), at(p, dp, ceiling(p))], at(q, dq + away, q.y + 2));
      wall(p.outerR, q.outerR, 3); wall(p.innerR, q.innerR, -3); wall(p.innerL, q.innerL, 3); wall(p.outerL, q.outerL, -3);
      // Ceilings face down into each bore.
      for (const [l, r] of [[(x: Section) => x.innerR, (x: Section) => x.outerR], [(x: Section) => x.outerL, (x: Section) => x.innerL]] as const) {
        structure.face([at(p, l(p), ceiling(p)), at(p, r(p), ceiling(p)), at(q, r(q), ceiling(q)), at(q, l(q), ceiling(q))], at(q, (l(q) + r(q)) / 2, ceiling(q) + 3));
      }
    }
  }
  // Portals: built by the tile holding each end.
  for (const [s, outward] of [[from, -1], [to, 1]] as const) {
    if (s < start || s >= end) continue;
    stats.portals++;
    const q = section(s), topY = roof(q) + PORTAL_PARAPET_M, left = q.outerL - TWIN_PORTAL_SIDE_M, right = q.outerR + TWIN_PORTAL_SIDE_M;
    const bores = [[q.innerR, q.outerR], [q.outerL, q.innerL]] as const;
    // Opening: vertical jambs to the springing, then a segmental arch to just under the ceiling.
    // The Cassiar south facade has two scallops per bore. Keep the
    // spring between them above the traffic envelope, without a lane pier.
    const south = outward === 1 && route.id === structureData.routeId;
    const opening = (d: number): number | null => {
      for (const [l, r] of bores) {
        const lo = Math.min(l, r) + .25, hi = Math.max(l, r) - .25;
        if (d <= lo || d >= hi) continue;
        const u = (d - (lo + hi) / 2) / ((hi - lo) / 2), rise = TUNNEL_CEILING_M - .15 - PORTAL_SPRING_M;
        const v = south ? 2 * Math.abs(u) - 1 : u;
        const spring = south ? 5.2 : PORTAL_SPRING_M;
        return q.y + spring + (rise + PORTAL_SPRING_M - spring) * Math.sqrt(Math.max(0, 1 - v * v));
      }
      return null;
    };
    const ds: number[] = [];
    for (let d = left; d < right; d += .5) ds.push(d);
    for (const [l, r] of bores) ds.push(Math.min(l, r) + .25, Math.max(l, r) - .25);
    ds.push(right);
    const sorted = [...new Set(ds.map(d => Math.round(d * 1000) / 1000))].sort((x, y) => x - y);
    const face = (outwardM: number) => (p: Vec[]) => structure.face(p as [Vec, Vec, Vec, Vec], at(q, (left + right) / 2, q.y + 3, -outward * 6 + outwardM));
    const front = face(0);
    for (let i = 1; i < sorted.length; i++) {
      const d0 = sorted[i - 1]!, d1 = sorted[i]!, mid = (d0 + d1) / 2, hole = opening(mid);
      const lo0 = hole === null ? q.y - .4 : opening(d0 + 1e-6) ?? hole, lo1 = hole === null ? q.y - .4 : opening(d1 - 1e-6) ?? hole;
      front([at(q, d0, lo0), at(q, d1, lo1), at(q, d1, topY), at(q, d0, topY)]);
      if (hole !== null) {
        // Soffit of the arch, from the portal face to the ceiling a metre inside.
        structure.face([at(q, d0, lo0), at(q, d1, lo1), at(q, d1, ceiling(q), -outward * 1.2), at(q, d0, ceiling(q), -outward * 1.2)], at(q, mid, q.y, -outward * .6));
      }
    }
    // Top of the portal wall and its coping.
    const c: Vec[] = [];
    for (const y of [roof(q), topY]) for (const [d, al] of [[left, 0], [right, 0], [right, -outward * .8], [left, -outward * .8]] as const) c.push(at(q, d, y, al));
    structure.box(c, { bottom: true });
    // Sides, top and back of the box the portal stands in, where the ground is cut round it.
    const into = -outward * (TWIN_PORTAL_DEPTH_M + .15), cap = q.y + TWIN_PORTAL_TOP_M, inside = at(q, (left + right) / 2, q.y + 2, into / 2);
    for (const d of [left, right]) structure.face([at(q, d, q.y - 1), at(q, d, q.y - 1, into), at(q, d, cap, into), at(q, d, cap)], inside);
    structure.face([at(q, left, cap), at(q, right, cap), at(q, right, cap, into), at(q, left, cap, into)], inside);
    structure.face([at(q, left, ceiling(q), into), at(q, right, ceiling(q), into), at(q, right, cap, into), at(q, left, cap, into)], inside);
    // Wing walls along the open cut, falling from the portal's top to 1.2 m over the pavement.
    for (const d of [left, right]) {
      const n = 8;
      for (let k = 0; k < n; k++) {
        const t0 = k / n, t1 = (k + 1) / n, s0 = s + outward * t0 * WING_LENGTH_M, s1 = s + outward * t1 * WING_LENGTH_M;
        const q0 = section(s0), q1 = section(s1), dd0 = d === left ? q0.outerL - 2.2 : q0.outerR + 2.2, dd1 = d === left ? q1.outerL - 2.2 : q1.outerR + 2.2;
        const y0 = topY + (q0.y + 1.2 - topY) * t0, y1 = topY + (q1.y + 1.2 - topY) * t1, th = d === left ? -.6 : .6;
        const cc: Vec[] = [];
        for (const [yA, yB] of [[q0.y - .6, q1.y - .6], [y0, y1]] as const) cc.push(at(q0, dd0, yA), at(q1, dd1, yB), at(q1, dd1 + th, yB), at(q0, dd0 + th, yA));
        structure.box(cc, { bottom: true });
      }
    }
  }
}

const coversCache = new WeakMap<WorldRoute, { spans: ReturnType<typeof coveredSpans>; towers: readonly number[]; marks: readonly number[] }>(), MARK_STEP_M = 40, MARK_REACH_M = 80 + WING_LENGTH_M + MARK_STEP_M;
/** Covered spans and bridge towers of a route, with a point of the road (x, z) at least every 40 m along them. */
function coversAndTowers(route: WorldRoute) {
  let known = coversCache.get(route); if (known) return known;
  const spans = coveredSpans(route), towers = signatureBridgesFor(route).flatMap(b => b.kind === 'cable-stayed' ? b.towersM : []), marks: number[] = [];
  const mark = (s: number) => { const p = route.sample(Math.max(0, Math.min(route.length, s))); marks.push(p.x, p.z); };
  for (const [from, to] of spans) { for (let s = from; s < to; s += MARK_STEP_M) mark(s); mark(to); }
  for (const w of walls[route.id] ?? []) for (let s = w.from; s <= w.to; s += MARK_STEP_M) mark(s);
  towers.forEach(mark); coversCache.set(route, known = { spans, towers, marks }); return known;
}

// A vegetation or roadside-prop tile asks about thousands of points. Index
// the conservative, immutable route-local bounds; retain the exact geometry
// and margin tests below. Large/unusual margins fall back to the full list.
const STRUCTURE_GRID_M=256,STRUCTURE_INDEX_MARGIN_M=32;
type StructureGrid<T>=Map<string,T[]>;
const structureKey=(x:number,z:number)=>Math.floor(x/STRUCTURE_GRID_M)+':'+Math.floor(z/STRUCTURE_GRID_M);
function indexSquare<T>(grid:StructureGrid<T>,x:number,z:number,reach:number,value:T){
  for(let i=Math.floor((x-reach)/STRUCTURE_GRID_M);i<=Math.floor((x+reach)/STRUCTURE_GRID_M);i++)
    for(let j=Math.floor((z-reach)/STRUCTURE_GRID_M);j<=Math.floor((z+reach)/STRUCTURE_GRID_M);j++){
      const key=i+':'+j,list=grid.get(key);if(list)list.push(value);else grid.set(key,[value]);
    }
}
const nearIndexCache=new WeakMap<WorldRoute,{plans:StructureGrid<OverpassPlan>;marks:StructureGrid<number>}|null>();
function nearIndex(route:WorldRoute){
  let index=nearIndexCache.get(route);if(index!==undefined)return index;
  const plans=overpassPlans(route),{marks}=coversAndTowers(route);
  if(plans.length<12&&marks.length<64){nearIndexCache.set(route,null);return null;}
  index={plans:new Map(),marks:new Map()};
  for(const plan of plans){
    const reach=Math.max(Math.abs(plan.r0),Math.abs(plan.r1))+MAX_APPROACH_M+plan.half+SKIRT_M+40+STRUCTURE_INDEX_MARGIN_M;
    indexSquare(index.plans,plan.ox,plan.oz,reach,plan);
  }
  for(let i=0;i<marks.length;i+=2)indexSquare(index.marks,marks[i]!,marks[i+1]!,MARK_REACH_M+STRUCTURE_INDEX_MARGIN_M,i);
  nearIndexCache.set(route,index);return index;
}
/**
 * Whether a point (route-local x, z) is on or beside an overpass, its approach fills, the covered
 * tunnel or a cable-stayed tower, to keep trees and other scenery off them.
 */
export function nearHighwayStructure(route: WorldRoute, x: number, z: number, margin = 6, useIndex = true): boolean {
  const index=useIndex&&Number.isFinite(x)&&Number.isFinite(z)&&Number.isFinite(margin)&&margin<=STRUCTURE_INDEX_MARGIN_M?nearIndex(route):undefined;
  const key=index?structureKey(x,z):'';
  for (const plan of index?(index.plans.get(key)??[]):overpassPlans(route)) {
    const dx = x - plan.ox, dz = z - plan.oz, reach = Math.max(Math.abs(plan.r0), Math.abs(plan.r1)) + MAX_APPROACH_M + plan.half + SKIRT_M + margin + 40;
    if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
    // Sheared deck coordinates (buildOverpass): position = origin + u (r + w cos / sin) + v w.
    const w = dx * plan.vx + dz * plan.vz, r = dx * plan.ux + dz * plan.uz - w * plan.cos / plan.sin;
    if (Math.abs(w) < plan.half + SKIRT_M + margin && r > plan.r0 - MAX_APPROACH_M - margin && r < plan.r1 + MAX_APPROACH_M + margin) return true;
  }
  const { spans, towers, marks } = coversAndTowers(route); let beside = false;
  // Most points are far from every tunnel and tower: only the others are looked up along the road.
  if(index){
    for(const i of index.marks.get(key)??[])if(Math.abs(marks[i]!-x)<MARK_REACH_M+margin&&Math.abs(marks[i+1]!-z)<MARK_REACH_M+margin){beside=true;break;}
  }else for (let i = 0; !beside && i < marks.length; i += 2) beside = Math.abs(marks[i]! - x) < MARK_REACH_M + margin && Math.abs(marks[i + 1]! - z) < MARK_REACH_M + margin;
  if (!beside) return false;
  const p = route.project(x, z);
  for (const [from, to] of spans) if (p.chainage > from - WING_LENGTH_M - margin && p.chainage < to + WING_LENGTH_M + margin && p.distance < 80) return true;
  for (const w of walls[route.id] ?? []) {
    if (p.chainage < w.from - margin || p.chainage > w.to + margin) continue;
    const pos = roadside(route,p.chainage,w.side)(1.55,0);
    if (Math.hypot(pos[0]-x,pos[2]-z) <= margin + .65) return true;
  }
  return towers.some(t => Math.abs(p.chainage - t) < 10 + margin && p.distance < 30);
}

/**
 * nearHighwayStructure for a footprint: true when any of its points comes within `margin` of an
 * overpass (deck, approach fill or skirt), a covered span's portals and wing walls, or a bridge
 * tower. `centre` is the footprint centre's projection on the route and `radius` its reach from
 * the centre; only the overpasses that can reach the footprint are tested point by point, and
 * the spans and towers are judged from the centre (conservatively), so this stays cheap for the
 * hundreds of buildings of a metro tile.
 */
export function footprintNearHighwayStructure(route: WorldRoute, points: readonly { x: number; z: number }[], centre: { x: number; z: number; chainage: number; distance: number }, radius: number, margin: number): boolean {
  const spans = coveredSpans(route), towers = signatureBridgesFor(route).flatMap(b => b.kind === 'cable-stayed' ? b.towersM : []);
  for (const [from, to] of spans) if (centre.chainage + radius > from - WING_LENGTH_M - margin && centre.chainage - radius < to + WING_LENGTH_M + margin && centre.distance - radius < 80) return true;
  if (towers.some(t => Math.abs(centre.chainage - t) < radius + 10 + margin && centre.distance - radius < 30)) return true;
  for (const w of walls[route.id] ?? []) {
    if (centre.chainage + radius < w.from - margin || centre.chainage - radius > w.to + margin) continue;
    const pos = roadside(route,Math.min(w.to,Math.max(w.from,centre.chainage)),w.side)(1.55,0);
    if (Math.hypot(pos[0]-centre.x,pos[2]-centre.z) <= radius + margin + .65) return true;
  }
  const near = overpassPlans(route).filter(plan => {
    const reach = Math.max(Math.abs(plan.r0), Math.abs(plan.r1)) + MAX_APPROACH_M + plan.half + SKIRT_M + margin + 40 + radius;
    return Math.abs(centre.x - plan.ox) < reach && Math.abs(centre.z - plan.oz) < reach;
  });
  if (!near.length) return false;
  for (const { x, z } of points) for (const plan of near) {
    const dx = x - plan.ox, dz = z - plan.oz;
    const w = dx * plan.vx + dz * plan.vz, r = dx * plan.ux + dz * plan.uz - w * plan.cos / plan.sin;
    if (Math.abs(w) < plan.half + SKIRT_M + margin && r > plan.r0 - MAX_APPROACH_M - margin && r < plan.r1 + MAX_APPROACH_M + margin) return true;
  }
  return false;
}

/**
 * The two big crossings' superstructures, which the route's bridge decks do not draw. Sizes are
 * from public descriptions of each bridge (cited in docs/HIGHWAY-STRUCTURES.md); positions along
 * the route are modelled; Port Mann uses observed tower locations and the published main span.
 */
export interface CableStayedSpec { kind: 'cable-stayed'; name: string; fromM: number; toM: number; towersM: readonly number[]; pylonAboveDeckM: number; mainSpanM: number; backSpanM: number; cablesPerFan: number }
/** `trussFromM`: where the trusses begin, a whole number of panels past the start of the bridge: what comes before stands on its piers alone. */
export interface DeckTrussSpec { kind: 'deck-truss'; name: string; fromM: number; toM: number; trussFromM: number; mainFromM: number; mainToM: number; armM: number; panelM: number; approachDepthM: number; midDepthM: number; pierDepthM: number }
export type SignatureBridge = CableStayedSpec | DeckTrussSpec;
export function signatureBridgesFor(route: Pick<WorldRoute, 'id'>): readonly SignatureBridge[] {
  return structuresFor(route)?.signatures ?? [];
}
/** The modeled three-span cable-stayed unit has no intermediate river piers.
 * The separately mapped collector pavement belongs to that same bridge. */
export function cableSupportedSpans(route:Pick<WorldRoute,'id'>):Array<readonly[number,number]>{
 return signatureBridgesFor(route).flatMap(b=>b.kind==='cable-stayed'?[[Math.min(...b.towersM)-b.backSpanM,Math.max(...b.towersM)+b.backSpanM] as const]:[]);
}
export function cableSupportedSpanAt(route:Pick<WorldRoute,'id'>,s:number):boolean{
 return signatureBridgesFor(route).some(b=>b.kind==='cable-stayed'&&s>Math.min(...b.towersM)-b.backSpanM&&s<Math.max(...b.towersM)+b.backSpanM);
}

/** A straight cable. Its faces share their corners, so that the drawing can keep it whole from far off (render/thin-lines.ts). */
function cable(mesh: MeshBuilder, a: Vec, b: Vec, size: number): void {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l = Math.hypot(dx, dy, dz) || 1, pl = Math.hypot(dx, dz) || 1, px = -dz / pl, pz = dx / pl;
  const qx = dy * pz / l, qy = (dz * px - dx * pz) / l, qz = -dy * px / l, h = size / 2, u = thinLineU(size), first = mesh.positions.length / 3;
  for (const p of [a, b]) for (const [s, t] of [[-h, -h], [h, -h], [h, h], [-h, h]] as const) mesh.vertex([p[0] + px * s + qx * t, p[1] + qy * t, p[2] + pz * s + qz * t], u);
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; mesh.indices.push(first + i, first + j, first + j + 4, first + i, first + j + 4, first + i + 4); }
}

function buildCableStayed(route: WorldRoute, bridge: CableStayedSpec, start: number, end: number, structure: MeshBuilder, steel: MeshBuilder, groundAt: GroundAt): void {
  for (const tower of bridge.towersM) {
    if (tower < start || tower >= end) continue;
    const f = frameAt(route, tower), c = crossSection(f.width), median = c.pavedLeftM - (c.pavedLeftM - oppositeAt(route, tower, f.width).pavedInnerM) / 2;
    const deckY = f.y + ROAD_SURFACE_RISE_M, at = (s: number, d: number, y: number): Vec => {
      const g = frameAt(route, s);
      return [g.x + g.nx * d, y, g.z + g.nz * d];
    };
    const footY = Math.min(groundAt(f.x + f.nx * median, f.z + f.nz * median) ?? deckY - 30, deckY - 20) - 2, topY = deckY + bridge.pylonAboveDeckM;
    // Tower: tapering from 3 m across and 6 m along at the deck to 2 m and 3.5 m at the top; wider below.
    const ring = (y: number, across: number, along: number): Vec[] => [[-along, -across], [along, -across], [along, across], [-along, across]].map(([a, w]) => at(tower + a!, median + w!, y));
    const levels: Array<[number, number, number]> = [[footY, 3.2, 7], [deckY - 2, 1.5, 3], [deckY + 1.2, 1.5, 3], [topY, 1, 1.75]];
    for (let k = 1; k < levels.length; k++) {
      const [y0, a0, l0] = levels[k - 1]!, [y1, a1, l1] = levels[k]!;
      if (k === 2) continue; // the deck passes the tower here
      structure.box([...ring(y0, a0, l0), ...ring(y1, a1, l1)], { bottom: k > 1 });
    }
    // The tower through the deck, kept inside the median shoulders so the lanes stay clear.
    structure.box([...ring(deckY - 2, 1.5, 3), ...ring(deckY + 1.2, 1.5, 3)], { top: true, bottom: true });
    // Four planes of stays, one at each inner and outer deck edge. Each
    // plane fans toward both adjacent spans (8 fans of 18 stays per tower).
    // The outboard anchors must follow the local deck edges, not the median.
    // This is a visual model, not a surveyed stay-anchor schedule.
    const planes = (s: number) => {
      const g=frameAt(route,s),east=crossSection(g.width),west=oppositeAt(route,s,g.width);
      return [west.vergeOuterM+.12,west.pavedInnerM+.18,east.vergeLeftM+.12,east.vergeRightM-.12] as const;
    };
    for (const side of [-1, 1] as const) {
      const reach = side > 0 === (tower === Math.min(...bridge.towersM)) ? bridge.mainSpanM / 2 - 6 : bridge.backSpanM;
      for (let plane=0;plane<4;plane++) {
        for (let k = 0; k < bridge.cablesPerFan; k++) {
          const t = k / (bridge.cablesPerFan - 1), dist = 16 + t * (reach - 16), anchorY = topY - 4 - (1 - t) * 30;
          const s = tower + side * dist, deck = frameAt(route, s).y + ROAD_SURFACE_RISE_M + .9;
          const towerAnchor=[-.96,-.45,.45,.96][plane]!;
          const edgeSide=plane===0?-1:plane===3?1:undefined;
          const deckAnchor=edgeSide===undefined?undefined:sharedCollectorOuterPoint(route,s,edgeSide);
          // The actual bridge anchors its outer stays on outboard brackets.
          // Model a compact bucket beyond the collector parapet, rather than
          // leaving a low cable over the outer traffic lane.
          if(deckAnchor&&edgeSide!==undefined){
            const root=sharedCollectorOuterPoint(route,s,edgeSide,-.12,.05);
            if(root)member(steel,root,deckAnchor,.22);
          }
          cable(steel, at(tower + side * .9, median + towerAnchor, anchorY), deckAnchor??at(s, planes(s)[plane]!, deck), .16);
        }
      }
    }
  }
}

function buildDeckTruss(route: WorldRoute, bridge: DeckTrussSpec, start: number, end: number, steel: MeshBuilder): void {
  const mid = (bridge.mainFromM + bridge.mainToM) / 2, half = (bridge.mainToM - bridge.mainFromM) / 2;
  const depth = (s: number) => {
    if (s >= bridge.mainFromM && s <= bridge.mainToM) { const u = (s - mid) / half; return bridge.midDepthM + (bridge.pierDepthM - bridge.midDepthM) * u * u; }
    const beyond = s < bridge.mainFromM ? bridge.mainFromM - s : s - bridge.mainToM;
    if (beyond < bridge.armM) { const u = 1 - beyond / bridge.armM; return bridge.approachDepthM + (bridge.pierDepthM - bridge.approachDepthM) * u * u; }
    return bridge.approachDepthM;
  };
  // Panel points from the bridge's start, so every tile places them the same way.
  // A tile has the panels that begin in it, whole: the last one reaches over into the next tile.
  const nearest = (m: number) => Math.ceil((m - bridge.fromM) / bridge.panelM - 1e-6), first = Math.max(nearest(bridge.trussFromM), nearest(start)), last = Math.min(Math.floor((bridge.toM - bridge.fromM) / bridge.panelM), end > bridge.toM ? Infinity : nearest(end) - 1);
  const point = (k: number, lateral: (s: number) => number, chord: 'top' | 'bottom'): Vec => {
    const s = Math.min(bridge.toM, bridge.fromM + k * bridge.panelM), f = frameAt(route, s), top = f.y + ROAD_SURFACE_RISE_M - 1.5;
    const d = lateral(s);
    return [f.x + f.nx * d, chord === 'top' ? top : top - depth(s), f.z + f.nz * d];
  };
  const planes = [
    (s: number) => crossSection(frameAt(route, s).width).vergeRightM - .4,
    (s: number) => { const w = frameAt(route, s).width; return oppositeAt(route, s, w).vergeOuterM + .4; },
  ];
  for (const lateral of planes) {
    for (let k = first; k <= last; k++) {
      const t = point(k, lateral, 'top'), b = point(k, lateral, 'bottom');
      member(steel, t, b, .55);
      const tn = point(k + 1, lateral, 'top'), bn = point(k + 1, lateral, 'bottom');
      if (bridge.fromM + (k + 1) * bridge.panelM > bridge.toM + 1e-6) continue;
      member(steel, t, tn, .8); member(steel, b, bn, .9);
      // Warren diagonals, alternating.
      if (k % 2 === 0) member(steel, t, bn, .5); else member(steel, b, tn, .5);
    }
  }
}
