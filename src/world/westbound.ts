import { BARRIER_MEDIAN_GAP_M, crossSection } from './carriageway';
import { WEST } from './generated/westbound';
import { westWidth } from './lane-survey';
import { levelAcross } from './race-vertical';
import { ROAD_SURFACE_RISE_M } from './road-surface';
import type { WorldRoute } from './route';
import { joinBlendWeight, sectionChainage } from './route-sections';

/** Rows are normal cuts across two distinct OSM lines. Distances in the
 * generated table are integer centimetres. Keep the entire tie-in within
 * the pilot, including on the stand-alone Golden section. */
export function westboundProfile(id: string, s: number, eastWidth?: number) {
  const at = sectionChainage(id, s);
  if (at.routeId !== WEST.routeId || at.chainage < WEST.first || at.chainage > WEST.last) return;
  const station = (at.chainage - WEST.first) / WEST.step;
  const i = Math.min(Math.floor(station), WEST.values.length / 4 - 2);
  const t = station - i;
  const metres = (col: number) => (WEST.values[i * 4 + col]! * (1 - t) + WEST.values[i * 4 + 4 + col]! * t) / 100;
  const blend = 1 - joinBlendWeight(Math.min(at.chainage - WEST.first, WEST.last - at.chainage), 200);
  const own = eastWidth ?? metres(3);
  const width = own + blend * (westWidth({ id }, s, own) - own);
  const east = crossSection(own),
    west = crossSection(width);
  // The paired paved shoulders and barrier must fit even at close approaches.
  const gapM =
    BARRIER_MEDIAN_GAP_M + blend * Math.max(0, metres(0) + east.pavedLeftM + west.pavedLeftM - BARRIER_MEDIAN_GAP_M);
  const centreM = east.pavedLeftM + west.pavedLeftM - gapM;
  const structure = WEST.values[Math.round(station) * 4 + 2];
  return {
    width,
    centreM,
    gapM,
    blend,
    lift: metres(1) * blend,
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
  const at = sectionChainage(route.id, s);
  if (at.routeId !== WEST.routeId) return;
  const d = at.chainage - WEST.first;
  const span = WEST[side].find((p) => d >= p.from && d < p.to);
  if (span) return { ...span, from: s - d + span.from, to: s - d + span.to };
}
