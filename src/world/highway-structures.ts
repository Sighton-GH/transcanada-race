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
import type { WorldRoute } from './route';
import { crossSection } from './carriageway';
import { oppositeAt } from './medians';
import { ROAD_SURFACE_RISE_M } from './road-surface';
import { SurfaceSampler } from './surface-sampler';
import { frameAt, interchangePlans, MeshBuilder, rampPoint, rampRow, type TileSurface, type Vec } from './interchanges';
import { HOPE_HIGHWAY_1_STRUCTURES } from './generated/hope-highway-1-structures';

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
export interface HighwayStructureData { routeId: string; licence: string; overpasses: readonly OverpassSpec[]; tunnels: readonly TunnelSpec[] }

/** Clear height under an overpass, from the highest highway pavement beneath it (BC MoTI minimum is 5.0 m; 5.3 m modelled). */
export const OVERPASS_CLEARANCE_M = 5.3;
export const DECK_DEPTH_M: Record<OverpassKind, number> = { road: 1.3, pedestrian: .9, rail: 1.8, transit: 1.6 };
const PARAPET_M = .85, PARAPET_WIDTH_M = .45;
/** Ground beyond the carriageways' verges kept clear for each abutment's slope. */
const ABUTMENT_SETBACK_M = 7;
const APPROACH_GRADE = .05, MAX_APPROACH_M = 140, SKIRT_M = 18;
/** Twin box tunnel: clear height to the ceiling, roof slab, portal parapet above the roof. */
export const TUNNEL_CEILING_M = 5.8;
export const TUNNEL_ROOF_M = .9;
const PORTAL_PARAPET_M = 1.6, PORTAL_SPRING_M = 4.4, WING_LENGTH_M = 28;
/** An existing modelled interchange crossroad within this distance replaces the inventory deck. */
const INTERCHANGE_CLEAR_M = 260;

export function structuresFor(route: Pick<WorldRoute, 'id'>): HighwayStructureData | null {
  return route.id === HOPE_HIGHWAY_1_STRUCTURES.routeId ? HOPE_HIGHWAY_1_STRUCTURES : null;
}

export interface OverpassPlan {
  spec: OverpassSpec; kind: OverpassKind;
  /** Deck line: origin on the route line, unit direction across, and the right normal of the route there. */
  ox: number; oz: number; ux: number; uz: number; vx: number; vz: number; sin: number; cos: number;
  /** Deck between abutments, as distances r along the line; approach ends. */
  r0: number; r1: number; a0: number; a1: number;
  half: number; topY: number; undersideY: number;
  /** Piers (r along the line). */
  piers: number[];
  ground0: number; ground1: number;
}

const planCache = new WeakMap<WorldRoute, OverpassPlan[]>();
/** Overpass plans for a route (cached). Ground heights are filled in per tile. */
export function overpassPlans(route: WorldRoute): OverpassPlan[] {
  const cached = planCache.get(route);
  if (cached) return cached;
  const data = structuresFor(route), crossroads = interchangePlans(route).map(p => p.crossroad.s);
  const plans = (data?.overpasses ?? []).filter(o => o.kind !== 'gantry' && o.chainageM > 60 && o.chainageM < route.length - 60
    && !crossroads.some(s => Math.abs(s - o.chainageM) < INTERCHANGE_CLEAR_M)).map(o => planOverpass(route, o));
  planCache.set(route, plans);
  return plans;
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
  return { spec, kind, ox: f.x, oz: f.z, ux, uz, vx: -uz, vz: ux, sin, cos, r0, r1, a0: r0, a1: r1, half, topY, undersideY, piers, ground0: NaN, ground1: NaN };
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

function findCoveredSpans(route: WorldRoute): Array<readonly [number, number]> {
  const data = structuresFor(route);
  if (!data) return [];
  const spans: Array<[number, number]> = [];
  let open: [number, number] | undefined;
  for (const p of route.points) {
    if (p.structure === 'tunnel') { if (open) open[1] = p.chainage; else spans.push(open = [p.chainage, p.chainage]); } else open = undefined;
  }
  return data.tunnels.map(t => spans.find(([a, b]) => a < t.toM && b > t.fromM)).filter((s): s is [number, number] => !!s && s[1] - s[0] > 50);
}

/** Pieces of the structures that fall in one streamed tile (tile-anchored). */
export interface StructureTile {
  /** Deck pavement of road overpasses (asphalt). */
  road: TileSurface;
  /** Tunnel roof cover and approach fills, appended to the terrain. */
  ground: TileSurface;
  /** Concrete: decks, parapets, piers, abutments, tunnel walls, ceilings and portals. Collides. */
  structure: TileSurface;
  /** Steel: railings, fences, rails, overhead line masts. */
  steel: TileSurface;
  stats: { overpasses: number; tunnelRows: number; portals: number };
}

export interface StructureTileInput {
  route: WorldRoute;
  anchor: Readonly<{ x: number; y: number; z: number }>;
  interval: readonly [number, number];
  /** Graded terrain of the tile (tile-anchored), for footings, approaches and slope toes. */
  terrain?: { positions: ArrayLike<number>; indices: ArrayLike<number> };
}

export function buildStructureTile(input: StructureTileInput): StructureTile {
  const { route, anchor } = input, [start, end] = input.interval;
  const road = new MeshBuilder(anchor), ground = new MeshBuilder(anchor), structure = new MeshBuilder(anchor), steel = new MeshBuilder(anchor);
  const stats = { overpasses: 0, tunnelRows: 0, portals: 0 };
  const sampler = input.terrain && input.terrain.positions.length >= 9 ? new SurfaceSampler([input.terrain], 32) : null;
  const groundAt = (x: number, z: number) => { const h = sampler?.sampleHeight(x - anchor.x, z - anchor.z); return h === undefined ? undefined : h + anchor.y; };
  for (const plan of overpassPlans(route)) {
    if (plan.spec.chainageM < start || plan.spec.chainageM >= end) continue;
    stats.overpasses++;
    buildOverpass(plan, road, ground, structure, steel, groundAt);
  }
  for (const [from, to] of coveredSpans(route)) {
    if (to + WING_LENGTH_M < start || from - WING_LENGTH_M > end) continue;
    buildTwinTunnel(route, from, to, start, end, ground, structure, groundAt, stats);
  }
  for (const bridge of signatureBridgesFor(route)) {
    if (bridge.toM < start || bridge.fromM > end) continue;
    if (bridge.kind === 'cable-stayed') buildCableStayed(route, bridge, start, end, structure, steel, groundAt);
    else buildDeckTruss(route, bridge, start, end, steel);
  }
  return { road: road.surface(), ground: ground.surface(), structure: structure.surface(), steel: steel.surface(), stats };
}

type GroundAt = (x: number, z: number) => number | undefined;

/** Earth slope from a pavement edge out to the ground: down at 1:2 (fill) or up at 1:2 (cut). */
function slopeColumn(mesh: MeshBuilder, edge: Vec, out: readonly [number, number], width: number, groundAt: GroundAt): number[] {
  const ids: number[] = [];
  let previous = edge[1];
  for (const f of [0, .15, .35, .6, 1]) {
    const dist = f * width, x = edge[0] + out[0] * dist, z = edge[2] + out[1] * dist, g = groundAt(x, z) ?? previous;
    let y = edge[1];
    if (f > 0) y = g < edge[1] ? Math.max(g - .15, edge[1] - dist / 2) : Math.min(g - .15, edge[1] + dist / 2);
    if (f === 1) y = Math.min(y, g - .4);
    previous = g;
    ids.push(mesh.vertex([x, y, z], x / 600, z / 600));
  }
  return ids;
}
function joinSlopes(mesh: MeshBuilder, a: number[] | null, b: number[] | null): void {
  if (!a || !b) return;
  for (let k = 1; k < a.length; k++) { mesh.up(a[k - 1]!, b[k - 1]!, a[k]!); mesh.up(a[k]!, b[k - 1]!, b[k]!); }
}

function buildOverpass(plan: OverpassPlan, road: MeshBuilder, ground: MeshBuilder, structure: MeshBuilder, steel: MeshBuilder, groundAt: GroundAt): void {
  // Sheared deck coordinates: rows of constant r run parallel to the highway (lateral r sin), so a
  // skewed deck's ends, abutments and piers line up with the highway as built, and none reaches
  // further into the roadside at one corner than at the other.
  const shear = plan.cos / plan.sin;
  const at = (r: number, w: number, y: number): Vec => { const rr = r + w * shear; return [plan.ox + plan.ux * rr + plan.vx * w, y, plan.oz + plan.uz * rr + plan.vz * w]; };
  const h = plan.half, top = plan.topY, under = plan.undersideY, kind = plan.kind;
  const groundAlong = (r: number) => Math.min(...[-h, 0, h].map(w => { const p = at(r, w, 0); return groundAt(p[0], p[2]) ?? plan.undersideY - 6; }));
  // Approaches: from each deck end, down at a steady grade until the deck meets the ground.
  const ends = [-1, 1].map(side => {
    const r = side < 0 ? plan.r0 : plan.r1;
    let length = 0;
    for (let t = 0; t <= MAX_APPROACH_M; t += 4) { length = t; if (groundAlong(r + side * t) >= top - APPROACH_GRADE * t - .3) break; }
    return { side, r, length };
  });
  const surface = (r: number) => {
    if (r < plan.r0) return top - APPROACH_GRADE * (plan.r0 - r);
    if (r > plan.r1) return top - APPROACH_GRADE * (r - plan.r1);
    return top;
  };
  const a0 = plan.r0 - ends[0]!.length, a1 = plan.r1 + ends[1]!.length;
  const rows: number[] = [];
  for (let r = a0; r < a1; r += 4) rows.push(r);
  rows.push(a1, plan.r0, plan.r1);
  const sorted = [...new Set(rows.map(r => Math.round(r * 100) / 100))].sort((a, b) => a - b);
  // The deck and approach tops are concrete, not part of the road surface: the highway's paint is draped on that.
  const deckTop = structure;
  let prev: [number, number] | null = null, prevSlopes: [number[] | null, number[] | null] = [null, null];
  for (const r of sorted) {
    const y = surface(r), ids: [number, number] = [deckTop.vertex(at(r, -h, y), -h / 3, r / 3), deckTop.vertex(at(r, h, y), h / 3, r / 3)];
    if (prev) { deckTop.up(prev[0], prev[1], ids[1]); deckTop.up(prev[0], ids[1], ids[0]); }
    prev = ids;
    // Approach fill beyond the abutments; open space under the deck.
    const onDeck = r > plan.r0 + .01 && r < plan.r1 - .01;
    const slopes: [number[] | null, number[] | null] = onDeck ? [null, null]
      : [slopeColumn(ground, at(r, -h - PARAPET_WIDTH_M, y - .05), [-plan.vx, -plan.vz], SKIRT_M, groundAt), slopeColumn(ground, at(r, h + PARAPET_WIDTH_M, y - .05), [plan.vx, plan.vz], SKIRT_M, groundAt)];
    joinSlopes(ground, prevSlopes[0], slopes[0]); joinSlopes(ground, prevSlopes[1], slopes[1]);
    prevSlopes = slopes;
  }
  const box = (r0: number, r1: number, w0: number, w1: number, y0: (r: number) => number, y1: (r: number) => number, mesh = structure, skip: { top?: boolean; bottom?: boolean } = {}) => {
    const corners: Vec[] = [];
    for (const y of [y0, y1]) for (const [r, w] of [[r0, w0], [r1, w0], [r1, w1], [r0, w1]] as const) corners.push(at(r, w, y(r)));
    mesh.box(corners, skip);
  };
  // Deck slab under the whole bridge (its top is the pavement above).
  const outer = h + PARAPET_WIDTH_M;
  box(plan.r0, plan.r1, -outer, outer, () => under, () => top - .04, structure, { top: true });
  // Parapets along the deck and the approaches; railings and fences in steel.
  for (const side of [-1, 1] as const) {
    const w0 = side * h, w1 = side * outer, wall = kind === 'pedestrian' ? .35 : kind === 'rail' ? 1.1 : PARAPET_M;
    for (let i = 1; i < sorted.length; i++) {
      const ra = sorted[i - 1]!, rb = sorted[i]!;
      box(ra, rb, Math.min(w0, w1), Math.max(w0, w1), r => surface(r) - .3, r => surface(r) + wall, structure, { bottom: true });
    }
    const mid = side * (h + PARAPET_WIDTH_M / 2);
    if (kind === 'pedestrian' || kind === 'transit') fence(steel, at, plan.r0, plan.r1, mid, surface, wall, kind === 'pedestrian' ? 2.4 : 1.4);
    else if (kind === 'road') fence(steel, at, sorted[0]!, sorted.at(-1)!, mid, surface, wall, .45);
  }
  // Abutments: concrete from the footing to the deck, a little wider than it; piers between.
  for (const [r0, r1] of [[plan.r0 - 1.4, plan.r0], [plan.r1, plan.r1 + 1.4]] as const) {
    const foot = groundAlong((r0 + r1) / 2) - .8;
    if (under - foot > .5) box(r0, r1, -outer - 1.5, outer + 1.5, () => foot, () => under);
  }
  for (const r of plan.piers) {
    if (r < plan.r0 + 2 || r > plan.r1 - 2) continue;
    const foot = Math.min(groundAlong(r), under - OVERPASS_CLEARANCE_M) - .6;
    // Cap beam across the deck, and two or three columns under it (one for a narrow path), in a
    // line along the highway.
    box(r - .4 / plan.sin, r + .4 / plan.sin, -outer, outer, () => under - 1, () => under + .01, structure, { top: true });
    const columns = outer > 8 ? [-outer + 1.6, 0, outer - 1.6] : outer > 3 ? [-outer + 1.2, outer - 1.2] : [0];
    for (const w of columns) box(r - .35 / plan.sin, r + .35 / plan.sin, w - .45, w + .45, () => foot, () => under - .99, structure, { bottom: true });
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
  for (let r = r0 + .3; r <= r1 - .3; r += step) {
    const y = surface(r) + base, c: Vec[] = [];
    for (const yy of [y, y + height]) for (const [dr, dw] of [[-post, -post], [post, -post], [post, post], [-post, post]] as const) c.push(at(r + dr, w + dw, yy));
    steel.box(c, { bottom: true, top: true });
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
      steel.box(c, { bottom: true, top: true });
    }
  }
}

/**
 * Cut-and-cover twin tunnel over both carriageways (the Cassiar Tunnel): a box with a centre
 * wall between the two directions, a flat ceiling TUNNEL_CEILING_M over the pavement, a roof
 * slab with earth on top, and a portal wall with an arched opening over each bore at both
 * ends, with wing walls along the open approach cut.
 */
function buildTwinTunnel(route: WorldRoute, from: number, to: number, start: number, end: number, ground: MeshBuilder, structure: MeshBuilder, groundAt: GroundAt, stats: StructureTile['stats']): void {
  interface Section { s: number; y: number; x: number; z: number; nx: number; nz: number; tx: number; tz: number; outerL: number; innerL: number; innerR: number; outerR: number }
  const section = (s: number): Section => {
    const f = frameAt(route, s), c = crossSection(f.width), o = oppositeAt(route, s, f.width);
    return { s, y: f.y + ROAD_SURFACE_RISE_M, x: f.x, z: f.z, nx: f.nx, nz: f.nz, tx: f.tx, tz: f.tz,
      outerL: o.vergeOuterM - .2, innerL: o.pavedInnerM + .1, innerR: c.pavedLeftM - .1, outerR: c.vergeRightM + .2 };
  };
  const at = (q: Section, d: number, y: number, along = 0): Vec => [q.x + q.nx * d + q.tx * along, y, q.z + q.nz * d + q.tz * along];
  // Rows of this tile inside the tunnel.
  const a = Math.max(from, start), b = Math.min(to, end);
  const ss: number[] = [];
  if (b > a) { for (let s = Math.ceil(a / 5) * 5; s < b; s += 5) ss.push(s); ss.push(a, b); }
  const rows = [...new Set(ss.map(s => Math.round(s * 1000) / 1000))].sort((x, y) => x - y).map(section);
  const ceiling = (q: Section) => q.y + TUNNEL_CEILING_M, roof = (q: Section) => q.y + TUNNEL_CEILING_M + TUNNEL_ROOF_M;
  let prevCover: [number[] | null, number[] | null] = [null, null], prevTop: number[] | null = null;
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
    // Earth over the roof: a level top across the box, falling or rising to the ground beside it.
    const l = at(q, q.outerL - 1.5, roof(q) + .3), r = at(q, q.outerR + 1.5, roof(q) + .3);
    const topIds = [ground.vertex(l, l[0] / 600, l[2] / 600), ground.vertex(r, r[0] / 600, r[2] / 600)];
    if (prevTop) { ground.up(prevTop[0]!, prevTop[1]!, topIds[1]!); ground.up(prevTop[0]!, topIds[1]!, topIds[0]!); }
    prevTop = topIds;
    const cover: [number[], number[]] = [slopeColumn(ground, l, [-q.nx, -q.nz], 22, groundAt), slopeColumn(ground, r, [q.nx, q.nz], 22, groundAt)];
    joinSlopes(ground, prevCover[0], cover[0]); joinSlopes(ground, prevCover[1], cover[1]);
    prevCover = cover;
  }
  // Portals: built by the tile holding each end.
  for (const [s, outward] of [[from, -1], [to, 1]] as const) {
    if (s < start || s >= end) continue;
    stats.portals++;
    const q = section(s), topY = roof(q) + PORTAL_PARAPET_M, left = q.outerL - 2.2, right = q.outerR + 2.2;
    const bores = [[q.innerR, q.outerR], [q.outerL, q.innerL]] as const;
    // Opening: vertical jambs to the springing, then a segmental arch to just under the ceiling.
    const opening = (d: number): number | null => {
      for (const [l, r] of bores) {
        const lo = Math.min(l, r) + .25, hi = Math.max(l, r) - .25;
        if (d <= lo || d >= hi) continue;
        const u = (d - (lo + hi) / 2) / ((hi - lo) / 2), rise = TUNNEL_CEILING_M - .15 - PORTAL_SPRING_M;
        return q.y + PORTAL_SPRING_M + rise * Math.sqrt(Math.max(0, 1 - u * u));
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

/**
 * Whether a point (route-local x, z) is on or beside an overpass, its approach fills, the covered
 * tunnel or a cable-stayed tower, to keep trees and other scenery off them.
 */
export function nearHighwayStructure(route: WorldRoute, x: number, z: number, margin = 6): boolean {
  for (const plan of overpassPlans(route)) {
    const dx = x - plan.ox, dz = z - plan.oz, reach = Math.max(Math.abs(plan.r0), Math.abs(plan.r1)) + MAX_APPROACH_M + plan.half + SKIRT_M + margin + 40;
    if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
    // Sheared deck coordinates (buildOverpass): position = origin + u (r + w cos / sin) + v w.
    const w = dx * plan.vx + dz * plan.vz, r = dx * plan.ux + dz * plan.uz - w * plan.cos / plan.sin;
    if (Math.abs(w) < plan.half + SKIRT_M + margin && r > plan.r0 - MAX_APPROACH_M - margin && r < plan.r1 + MAX_APPROACH_M + margin) return true;
  }
  const spans = coveredSpans(route), towers = signatureBridgesFor(route).flatMap(b => b.kind === 'cable-stayed' ? b.towersM : []);
  if (!spans.length && !towers.length) return false;
  const p = route.project(x, z);
  for (const [from, to] of spans) if (p.chainage > from - WING_LENGTH_M - margin && p.chainage < to + WING_LENGTH_M + margin && p.distance < 80) return true;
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
 * Lowers tile terrain (tile-anchored, in place) that stands above an overpass's underside
 * between its abutments, so the ground slopes away under the deck instead of passing through it.
 */
export function clipTerrainUnderOverpasses(route: WorldRoute, positions: Float32Array, anchor: Readonly<{ x: number; y: number; z: number }>, interval: readonly [number, number]): number {
  const [start, end] = interval;
  const near = overpassPlans(route).filter(p => p.spec.chainageM > start - 400 && p.spec.chainageM < end + 400);
  let lowered = 0;
  for (const plan of near) {
    const reach = Math.max(Math.abs(plan.r0), Math.abs(plan.r1)) + 30;
    for (let v = 0; v < positions.length; v += 3) {
      const x = positions[v]! + anchor.x - plan.ox, z = positions[v + 2]! + anchor.z - plan.oz;
      if (Math.abs(x) > reach || Math.abs(z) > reach) continue;
      const w = x * plan.vx + z * plan.vz, r = x * plan.ux + z * plan.uz - w * plan.cos / plan.sin;
      if (r < plan.r0 || r > plan.r1 || Math.abs(w) > plan.half + 4) continue;
      // Under the deck, then down at 1:2 toward each side.
      const cap = plan.undersideY - .8 - Math.max(0, Math.abs(w) - plan.half - 1) * 0;
      if (positions[v + 1]! + anchor.y > cap) { positions[v + 1] = cap - anchor.y; lowered++; }
    }
  }
  return lowered;
}


/**
 * The two big crossings' superstructures, which the route's bridge decks do not draw. Sizes are
 * from public descriptions of each bridge (cited in docs/HIGHWAY-STRUCTURES.md); positions along
 * the route are modelled (main spans centred on the water, as tools/corridor/hope-highway-1.json's
 * clear spans are).
 */
export interface CableStayedSpec { kind: 'cable-stayed'; name: string; fromM: number; toM: number; towersM: readonly number[]; pylonAboveDeckM: number; mainSpanM: number; backSpanM: number; cablesPerFan: number }
export interface DeckTrussSpec { kind: 'deck-truss'; name: string; fromM: number; toM: number; mainFromM: number; mainToM: number; armM: number; panelM: number; approachDepthM: number; midDepthM: number; pierDepthM: number }
export type SignatureBridge = CableStayedSpec | DeckTrussSpec;
const HOPE_SIGNATURE_BRIDGES: readonly SignatureBridge[] = [
  // Port Mann Bridge (2012): 470 m cable-stayed main span between two towers about 75 m above the
  // deck, 288 stay cables, about 850 m between the ends of the cables. The towers stand in the
  // median with the cables fanning down to it (seen from the deck).
  { kind: 'cable-stayed', name: 'Port Mann Bridge', fromM: 44564, toM: 46624, towersM: [45270, 45740], pylonAboveDeckM: 75, mainSpanM: 470, backSpanM: 190, cablesPerFan: 36 },
  // Ironworkers Memorial Second Narrows Crossing: steel cantilever deck truss, 335 m main span,
  // trusses under the deck, deepest over the main piers.
  { kind: 'deck-truss', name: 'Ironworkers Memorial Second Narrows Crossing', fromM: 22865, toM: 24189, mainFromM: 23418, mainToM: 23753, armM: 140, panelM: 15, approachDepthM: 7, midDepthM: 9, pierDepthM: 34 },
];
export function signatureBridgesFor(route: Pick<WorldRoute, 'id'>): readonly SignatureBridge[] {
  return route.id === HOPE_HIGHWAY_1_STRUCTURES.routeId ? HOPE_SIGNATURE_BRIDGES : [];
}

/** A straight member between two points, square in section (steel or concrete). */
function member(mesh: MeshBuilder, a: Vec, b: Vec, size: number): void {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l = Math.hypot(dx, dy, dz) || 1;
  // Two directions across the member.
  let px = -dz, pz = dx; const py = 0, pl = Math.hypot(px, pz);
  if (pl < 1e-6) { px = 1; pz = 0; } else { px /= pl; pz /= pl; }
  const qx = (dy * pz - dz * py) / l, qy = (dz * px - dx * pz) / l, qz = (dx * py - dy * px) / l;
  const h = size / 2, c: Vec[] = [];
  for (const p of [a, b]) for (const [u, v] of [[-h, -h], [h, -h], [h, h], [-h, h]] as const) c.push([p[0] + px * u + qx * v, p[1] + py * u + qy * v, p[2] + pz * u + qz * v]);
  // box() wants bottom four then top four: here the two ends.
  mesh.box(c, { top: true, bottom: true });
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
    // Two planes of cables, one on each side of the tower, fanning to the median.
    for (const side of [-1, 1] as const) {
      const reach = side > 0 === (tower === Math.min(...bridge.towersM)) ? bridge.mainSpanM / 2 - 6 : bridge.backSpanM;
      for (const plane of [-.9, .9]) {
        for (let k = 0; k < bridge.cablesPerFan; k++) {
          const t = k / (bridge.cablesPerFan - 1), dist = 16 + t * (reach - 16), anchorY = topY - 4 - (1 - t) * 30;
          const s = tower + side * dist, deck = frameAt(route, s).y + ROAD_SURFACE_RISE_M + .9;
          member(steel, at(tower + side * .9, median + plane, anchorY), at(s, median + plane, deck), .16);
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
  const first = Math.ceil((Math.max(start, bridge.fromM) - bridge.fromM) / bridge.panelM), last = Math.floor((Math.min(end, bridge.toM) - bridge.fromM) / bridge.panelM);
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
      if (k === first && k > 0) continue;
      const tn = point(k + 1, lateral, 'top'), bn = point(k + 1, lateral, 'bottom');
      if (bridge.fromM + (k + 1) * bridge.panelM > bridge.toM + 1e-6) continue;
      member(steel, t, tn, .8); member(steel, b, bn, .9);
      // Warren diagonals, alternating.
      if (k % 2 === 0) member(steel, t, bn, .5); else member(steel, b, tn, .5);
    }
  }
}
