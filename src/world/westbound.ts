import { BARRIER_MEDIAN_GAP_M, crossSection, type CrossSection } from './carriageway';
import { SURVEY } from './generated/lane-survey';
import { WEST, WEST_STEP_M, type WestStretch } from './generated/westbound';
import { westWidth } from './lane-survey';
import { levelAcross } from './race-vertical';
import { ROAD_SURFACE_RISE_M } from './road-surface';
import type { WorldRoute } from './route';
import { joinBlendWeight, sectionChainage, sectionRefAt } from './route-sections';

/** The stretch under a station, the last one found kept. Drivers, paint and ground ask for the same few again and again. */
let lastId = '', lastStretch: WestStretch | undefined;
export function westStretchAt(routeId: string, chainage: number): WestStretch | undefined {
  if (lastStretch && lastId === routeId && chainage >= lastStretch.first && chainage <= lastStretch.last) return lastStretch;
  const found = WEST[routeId]?.find((r) => chainage >= r.first && chainage <= r.last);
  if (found) { lastId = routeId; lastStretch = found; }
  return found;
}

/** How far a carriageway of a width reaches from its middle, metres. Few widths come up, and each is asked for again and again. */
const reaches = new Map<number, CrossSection>();
function reach(widthM: number): CrossSection {
  let found = reaches.get(widthM);
  if (!found) {
    if (reaches.size >= 2048) reaches.clear();
    reaches.set(widthM, (found = crossSection(widthM)));
  }
  return found;
}
/** The value `t` of the way from one row to the next of a column in whole centimetres, metres. */
const metresAt = (column: readonly number[], i: number, t: number) => (column[i]! * (1 - t) + column[i + 1]! * t) / 100;

interface WestProfile {
  width: number;
  centreM: number;
  gapM: number;
  blend: number;
  lift: number;
  pavedInnerM: number;
  pavedOuterM: number;
  vergeOuterM: number;
  structure: 'bridge' | 'tunnel' | 'road';
  /** Interpolated across a gap in the westbound line, not read from a stretch of its own. */
  bridged: boolean;
}
const blankProfile = (): WestProfile => ({
  width: 0, centreM: 0, gapM: 0, blend: 0, lift: 0, pavedInnerM: 0, pavedOuterM: 0, vergeOuterM: 0, structure: 'road', bridged: false,
});

/** A gap in the westbound line between two stretches is bridged when it is longer than the two
 * stretches' own tie-ins (200 m each) and no longer than this: the road is divided there and the
 * other direction still needs a carriageway to drive on (km 435.0 to 436.7 at the Highway 5
 * merge, 1.6 km between two stretches). A shorter gap is where the two tie-ins already meet, and
 * a gap with a stretch on one side only is where a divided stretch ends; both stay as they are. */
const BRIDGE_GAP_M = 2000, BRIDGE_GAP_MIN_M = 400;

/** The stretches either side of a gap in the westbound line, and how far across it a chainage lies. */
function gapAround(id: string, chainage: number) {
  const list = WEST[id];
  if (!list) return;
  let before: WestStretch | undefined, after: WestStretch | undefined;
  for (const r of list) {
    if (r.last < chainage && (!before || r.last > before.last)) before = r;
    if (r.first > chainage && (!after || r.first < after.first)) after = r;
  }
  if (!before || !after) return;
  const gapM = after.first - before.last;
  if (gapM < BRIDGE_GAP_MIN_M || gapM > BRIDGE_GAP_M) return;
  // Only across a stretch the lane survey calls divided: on a two-way road there is no other
  // carriageway to draw, however the map's ways are split.
  if (!(SURVEY[id]?.divided ?? []).some(([a, b]) => before!.last >= a - 1 && after!.first <= b + 1)) return;
  return { before, after, t: (chainage - before.last) / Math.max(1, after.first - before.last) };
}

/** Puts the profile of `westboundProfile` into `out`, and says whether there is one. Across a gap
 * in the westbound line the two stretches either side are interpolated, so the carriageway runs
 * on without a hole or a step. */
function readProfile(id: string, s: number, eastWidth: number | undefined, out: WestProfile): boolean {
  const section = sectionRefAt(id, s), chainage = section ? s - section.offsetM : s, routeId = section ? section.routeId : id;
  const stretch = westStretchAt(routeId, chainage);
  if (stretch) { readStretch(stretch, chainage, id, s, eastWidth, out); return true; }
  const gap = gapAround(routeId, chainage);
  if (!gap) return false;
  // The two stretches' own ends, so the bridged carriageway meets each of them without a step:
  // they tie in to the mirrored road there, and the bridge runs between the two tie-ins.
  const a = scratch.gapBefore, b = scratch.gapAfter, t = gap.t;
  readStretch(gap.before, gap.before.last, id, s, eastWidth, a);
  readStretch(gap.after, gap.after.first, id, s, eastWidth, b);
  const mix = (x: number, y: number) => x + (y - x) * t;
  out.width = mix(a.width, b.width); out.centreM = mix(a.centreM, b.centreM); out.gapM = mix(a.gapM, b.gapM);
  out.blend = mix(a.blend, b.blend); out.lift = mix(a.lift, b.lift);
  out.pavedInnerM = mix(a.pavedInnerM, b.pavedInnerM); out.pavedOuterM = mix(a.pavedOuterM, b.pavedOuterM);
  out.vergeOuterM = mix(a.vergeOuterM, b.vergeOuterM);
  out.structure = t < .5 ? a.structure : b.structure;
  out.bridged = true;
  return true;
}

/** One stretch's profile at a chainage inside it. */
function readStretch(stretch: WestStretch, chainage: number, id: string, s: number, eastWidth: number | undefined, out: WestProfile): void {
  const station = (chainage - stretch.first) / WEST_STEP_M;
  const i = Math.min(Math.floor(station), stretch.apart.length - 2);
  const t = station - i;
  const blend = 1 - joinBlendWeight(Math.min(chainage - stretch.first, stretch.last - chainage), 200);
  const own = eastWidth ?? metresAt(stretch.width, i, t);
  const width = own + blend * (westWidth({ id }, s, own) - own);
  const east = reach(own),
    west = reach(width);
  // The paired paved shoulders and barrier must fit even at close approaches.
  const gapM =
    BARRIER_MEDIAN_GAP_M + blend * Math.max(0, metresAt(stretch.apart, i, t) + east.pavedLeftM + west.pavedLeftM - BARRIER_MEDIAN_GAP_M);
  const centreM = east.pavedLeftM + west.pavedLeftM - gapM;
  const structure = stretch.structure[Math.round(station)];
  out.width = width;
  out.centreM = centreM;
  out.gapM = gapM;
  out.blend = blend;
  out.lift = metresAt(stretch.lift, i, t) * blend;
  out.pavedInnerM = centreM - west.pavedLeftM;
  out.pavedOuterM = centreM - west.pavedRightM;
  out.vergeOuterM = centreM - west.vergeRightM;
  out.structure = structure === 1 ? 'bridge' : structure === 2 ? 'tunnel' : 'road';
  out.bridged = false;
}

/** Rows are normal cuts across two distinct OSM lines. Distances in the
 * generated table are whole centimetres. Each stretch ties in to the
 * mirrored road within its own ends, on a section driven alone too. */
export function westboundProfile(id: string, s: number, eastWidth?: number): WestProfile | undefined {
  // Most of the highway has no road of its own on the other side: that answer costs nothing.
  return readProfile(id, s, eastWidth, scratch.profile) ? { ...scratch.profile } : undefined;
}

/** Whether the other side has a road of its own here: the question alone, without its measures. */
export function hasOwnWestbound(id: string, s: number): boolean {
  const section = sectionRefAt(id, s);
  return !!westStretchAt(section ? section.routeId : id, section ? s - section.offsetM : s);
}

/** Convert the difference in geographic heights to this route's tilted frame. */
export function westRise(route: WorldRoute, s: number, p: Pick<WestProfile, 'lift' | 'centreM' | 'blend'>) {
  return p.lift + levelAcross(route, s, route.headingAt(s)) * p.centreM * p.blend;
}

/** Working values of the two functions below. They are asked for thousands of times a second by the oncoming traffic, and new objects each time were almost half of all the garbage of a drive. */
const place = () => ({ x: 0, y: 0, z: 0, width: 0 });
const scratch = { profile: blankProfile(), beside: blankProfile(), gapBefore: blankProfile(), gapAfter: blankProfile(), own: place(), before: place(), after: place(), here: place(), a: place(), b: place() };

function centre(route: WorldRoute, s: number, p: WestProfile, out: { x: number; y: number; z: number }) {
  const { own, before: a, after: b } = scratch;
  route.placeAt(s, own);
  route.placeAt(s - 8, a);
  route.placeAt(s + 8, b);
  const h = Math.atan2(b.x - a.x, b.z - a.z);
  out.x = own.x + Math.cos(h) * p.centreM;
  out.z = own.z - Math.sin(h) * p.centreM;
  out.y = own.y + 0.04 - ROAD_SURFACE_RISE_M + westRise(route, s, p) - 0.02 * (p.pavedInnerM - p.centreM);
  return out;
}

/** East-facing tangent, route height convention (before the surface rise).
 * Chainage remains the race station even where the arc lengths differ. */
export function westboundAt(route: WorldRoute, s: number) {
  const { profile: p, beside } = scratch;
  if (!readProfile(route.id, s, undefined, p)) return;
  const here = centre(route, s, p, scratch.here);
  const a = readProfile(route.id, s - 8, undefined, beside) ? centre(route, s - 8, beside, scratch.a) : here,
    b = readProfile(route.id, s + 8, undefined, beside) ? centre(route, s + 8, beside, scratch.b) : here;
  const dx = b.x - a.x,
    dz = b.z - a.z;
  return { ...p, x: here.x, y: here.y, z: here.z, heading: Math.atan2(dx, dz), grade: (b.y - a.y) / Math.hypot(dx, dz) };
}

/** Direction-specific OSM limits in the caller's station frame. The shared
 * structure renderer separately uses the package's twin-portal schedule. */
export function mappedPilotSpan(route: Pick<WorldRoute, 'id'>, s: number, side: 'east' | 'west') {
  const at = sectionChainage(route.id, s), stretch = westStretchAt(at.routeId, at.chainage);
  if (!stretch) return;
  const d = at.chainage - stretch.first;
  const span = stretch[side].find((p) => d >= p.from && d < p.to);
  if (span) return { ...span, from: s - d + span.from, to: s - d + span.to };
}

/** The widest median on a route, between the two paved edges. */
export function widestWestboundGap(routeId: string): number {
  let most = widest.get(routeId);
  if (most === undefined) {
    most = 0;
    for (const r of WEST[routeId] ?? []) for (const cm of r.apart) most = Math.max(most, cm / 100);
    widest.set(routeId, most);
  }
  return most;
}
const widest = new Map<string, number>();
