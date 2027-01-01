import {LAKE_LOUISE_ROUTE_ID,LAKE_LOUISE_V9_WEST} from './generated/lake-louise-v9-westbound';
import { BARRIER_MEDIAN_GAP_M, crossSection, type CrossSection } from './carriageway';
import { WEST, WEST_STEP_M, type WestStretch } from './generated/westbound';
import { NORTH_VAN_V2_WEST } from './generated/north-van-v2-westbound';
import {ROGERS_ROUTE_ID,ROGERS_V3_WEST} from './generated/rogers-v3-westbound';
import {YOHO_ROUTE_ID,YOHO_V4_WEST} from './generated/yoho-v4-westbound';
import {GOLDEN_NORTH_ROUTE_ID,GOLDEN_NORTH_V8_WEST} from './generated/golden-north-v8-westbound';
import {GOLDEN_WEST_ROUTE_ID,GOLDEN_WEST_V7_WEST} from './generated/golden-west-v7-westbound';
import {SAVONA_ROUTE_ID,SAVONA_V6_WEST} from './generated/savona-v6-westbound';
import {WEST_PASS_ROUTE_ID,WEST_PASS_V5_WEST} from './generated/west-pass-v5-westbound';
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
}
const blankProfile = (): WestProfile => ({
  width: 0, centreM: 0, gapM: 0, blend: 0, lift: 0, pavedInnerM: 0, pavedOuterM: 0, vergeOuterM: 0, structure: 'road',
});

/** Puts the profile of `westboundProfile` into `out`, and says whether there is one. */
function readProfile(id: string, s: number, eastWidth: number | undefined, out: WestProfile, legacy: boolean|'rogers-v3'|'yoho-v4'|'west-pass-v5'|'savona-v6'|'golden-west-v7'|'golden-north-v8'|'lake-louise-v9'=false): boolean {
  const section = sectionRefAt(id, s), chainage = section ? s - section.offsetM : s;
  const routeId=section?.routeId??id;
  const archived=legacy==='lake-louise-v9'?(routeId===LAKE_LOUISE_ROUTE_ID?LAKE_LOUISE_V9_WEST:undefined):legacy==='golden-north-v8'?(routeId===GOLDEN_NORTH_ROUTE_ID?GOLDEN_NORTH_V8_WEST:undefined):legacy==='golden-west-v7'?(routeId===GOLDEN_WEST_ROUTE_ID?GOLDEN_WEST_V7_WEST:undefined):legacy==='savona-v6'?(routeId===SAVONA_ROUTE_ID?SAVONA_V6_WEST:undefined):legacy==='west-pass-v5'?(routeId===WEST_PASS_ROUTE_ID?WEST_PASS_V5_WEST:undefined):legacy==='yoho-v4'?(routeId===YOHO_ROUTE_ID?YOHO_V4_WEST:undefined):legacy==='rogers-v3'?(routeId===ROGERS_ROUTE_ID?ROGERS_V3_WEST:undefined):legacy===true?(routeId==='nrn-bc-hope-offline-v1'?NORTH_VAN_V2_WEST:undefined):undefined;
  const stretch = legacy ? (archived&&chainage>=archived.first&&chainage<=archived.last?archived:undefined) : westStretchAt(routeId, chainage);
  if (!stretch) return false;
  const station = (chainage - stretch.first) / WEST_STEP_M;
  const i = Math.min(Math.floor(station), stretch.apart.length - 2);
  const t = station - i;
  // The archival slice is deep inside the original 2–169.6 km stretch.
  const blend = legacy===true||legacy==='yoho-v4' ? 1 : 1 - joinBlendWeight(Math.min(chainage - stretch.first, stretch.last - chainage), 200);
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
  return true;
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
const scratch = { profile: blankProfile(), beside: blankProfile(), own: place(), before: place(), after: place(), here: place(), a: place(), b: place() };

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
export function westboundAt(route: WorldRoute, s: number, legacy:boolean|'rogers-v3'|'yoho-v4'|'west-pass-v5'|'savona-v6'|'golden-west-v7'|'golden-north-v8'|'lake-louise-v9'=false) {
  const { profile: p, beside } = scratch;
  if (!readProfile(route.id, s, undefined, p,legacy)) return;
  const here = centre(route, s, p, scratch.here);
  const a = readProfile(route.id, s - 8, undefined, beside,legacy) ? centre(route, s - 8, beside, scratch.a) : here,
    b = readProfile(route.id, s + 8, undefined, beside,legacy) ? centre(route, s + 8, beside, scratch.b) : here;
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
