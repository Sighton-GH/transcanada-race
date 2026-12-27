import { BARRIER_MEDIAN_GAP_M, crossSection } from './carriageway';
import { WEST, WEST_STEP_M, type WestStretch } from './generated/westbound';
import { westWidth } from './lane-survey';
import { levelAcross } from './race-vertical';
import { ROAD_SURFACE_RISE_M } from './road-surface';
import type { WorldRoute } from './route';
import { joinBlendWeight, sectionChainage } from './route-sections';

/** The stretch under a station, the last one found kept. Drivers, paint and ground ask for the same few again and again. */
let lastId = '', lastStretch: WestStretch | undefined;
export function westStretchAt(routeId: string, chainage: number): WestStretch | undefined {
  if (lastStretch && lastId === routeId && chainage >= lastStretch.first && chainage <= lastStretch.last) return lastStretch;
  const found = WEST[routeId]?.find((r) => chainage >= r.first && chainage <= r.last);
  if (found) { lastId = routeId; lastStretch = found; }
  return found;
}

/** Rows are normal cuts across two distinct OSM lines. Distances in the
 * generated table are whole centimetres. Each stretch ties in to the
 * mirrored road within its own ends, on a section driven alone too. */
export function westboundProfile(id: string, s: number, eastWidth?: number) {
  const at = sectionChainage(id, s), stretch = westStretchAt(at.routeId, at.chainage);
  if (!stretch) return;
  const station = (at.chainage - stretch.first) / WEST_STEP_M;
  const i = Math.min(Math.floor(station), stretch.apart.length - 2);
  const t = station - i;
  const metres = (column: readonly number[]) => (column[i]! * (1 - t) + column[i + 1]! * t) / 100;
  const blend = 1 - joinBlendWeight(Math.min(at.chainage - stretch.first, stretch.last - at.chainage), 200);
  const own = eastWidth ?? metres(stretch.width);
  const width = own + blend * (westWidth({ id }, s, own) - own);
  const east = crossSection(own),
    west = crossSection(width);
  // The paired paved shoulders and barrier must fit even at close approaches.
  const gapM =
    BARRIER_MEDIAN_GAP_M + blend * Math.max(0, metres(stretch.apart) + east.pavedLeftM + west.pavedLeftM - BARRIER_MEDIAN_GAP_M);
  const centreM = east.pavedLeftM + west.pavedLeftM - gapM;
  const structure = stretch.structure[Math.round(station)];
  return {
    width,
    centreM,
    gapM,
    blend,
    lift: metres(stretch.lift) * blend,
    pavedInnerM: centreM - west.pavedLeftM,
    pavedOuterM: centreM - west.pavedRightM,
    vergeOuterM: centreM - west.vergeRightM,
    structure: structure === 1 ? 'bridge' : structure === 2 ? 'tunnel' : 'road',
  };
}

type WestProfile = NonNullable<ReturnType<typeof westboundProfile>>;

/** Convert the difference in geographic heights to this route's tilted frame. */
export function westRise(route: WorldRoute, s: number, p: WestProfile) {
  return p.lift + levelAcross(route, s) * p.centreM * p.blend;
}

function centre(route: WorldRoute, s: number, p: WestProfile) {
  const own = route.sample(s),
    a = route.sample(s - 8),
    b = route.sample(s + 8);
  const h = Math.atan2(b.x - a.x, b.z - a.z);
  return {
    x: own.x + Math.cos(h) * p.centreM,
    z: own.z - Math.sin(h) * p.centreM,
    y: own.y + 0.04 - ROAD_SURFACE_RISE_M + westRise(route, s, p) - 0.02 * (p.pavedInnerM - p.centreM),
  };
}

/** East-facing tangent, route height convention (before the surface rise).
 * Chainage remains the race station even where the arc lengths differ. */
export function westboundAt(route: WorldRoute, s: number) {
  const p = westboundProfile(route.id, s);
  if (!p) return;
  const here = centre(route, s, p);
  const near = (d: number) => {
    const other = westboundProfile(route.id, s + d);
    return other ? centre(route, s + d, other) : here;
  };
  const a = near(-8),
    b = near(8);
  const dx = b.x - a.x,
    dz = b.z - a.z;
  return { ...p, ...here, heading: Math.atan2(dx, dz), grade: (b.y - a.y) / Math.hypot(dx, dz) };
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
