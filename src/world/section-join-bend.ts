/** How two packages' roads are brought together where one section of the race meets the next. */
import { crossSection } from './carriageway';
import type { Vec3 } from './geodesy';
import { oppositeAt } from './medians';
import type { WorldRoute } from './route';
import { JOIN_TURN_REACH_M, joinOffset, type JoinBend } from './route-sections';

/** The unit bearing on which the section before arrives at `beforeM`, in this section's frame. */
function lastBearing(before: WorldRoute, beforeM: number, route: WorldRoute): { x: number; z: number } {
  const { heading } = before.sample(Math.min(before.length, beforeM) - 1e-6), d = before.packageFrame.transformTo(route.packageFrame).direction({ x: Math.sin(heading), y: 0, z: Math.cos(heading) }), n = Math.hypot(d.x, d.z);
  return { x: d.x / n, z: d.z / n };
}
/**
 * Where the section before ends (at its `beforeM`), less where this one starts (at `atM`), in
 * this section's own frame: the offset its first JOIN_BLEND_M are bent by. Only the sideways and
 * vertical parts: a step along the road is taken up by the join offset of the chainage, and
 * bending it in would stretch or squeeze the road's length. Along the road is this section's own
 * bearing, or the last bearing of the one before where the two differ so much that the step would
 * leave its line by more than JOIN_OFF_LINE_M: the section's start is turned onto that bearing.
 *
 * A section beyond Banff takes in the step along the road too: only the first has one, 1.5 m, which left
 * a slit across the other carriageway and the median barrier. Over JOIN_BLEND_M it is 0.6 % of the length.
 */
export const JOIN_OFF_LINE_M = .2;
export function sectionJoinDelta(before: WorldRoute, beforeM: number, route: WorldRoute, atM: number): Vec3 {
  const end = before.packageFrame.transformTo(route.packageFrame).point(before.sample(Math.min(before.length, beforeM))), start = route.sample(atM);
  const d = { x: end.x - start.x, y: end.y - start.y, z: end.z - start.z }, last = lastBearing(before, beforeM, route);
  if (route.data.corridor) return d;
  let tx = Math.sin(start.heading), tz = Math.cos(start.heading), along = d.x * tx + d.z * tz;
  // At Banff the packages leave 1.5 m between them and differ by 15 degrees: 40 cm sideways, seen as a zigzag.
  if (Math.abs(along * (last.x * tz - last.z * tx)) > JOIN_OFF_LINE_M) { tx = last.x; tz = last.z; along = d.x * tx + d.z * tz; }
  return { x: d.x - along * tx, y: d.y, z: d.z - along * tz };
}

/** What the other carriageway of a section beyond Banff needs to meet that of the section before it: the difference
 * between the two frames' levels, and the turn as far out as it lies. */
function otherCarriagewayBend(before: WorldRoute, beforeM: number, route: WorldRoute, atM: number): Pick<JoinBend, 'roll' | 'reachM'> {
  if (!route.data.corridor || !before.hasOppositeCarriageway(beforeM) || !route.hasOppositeCarriageway(atM)) return {};
  const end = before.sample(beforeM), start = route.sample(atM), right = before.packageFrame.transformTo(route.packageFrame).direction({ x: Math.cos(end.heading), y: 0, z: -Math.sin(end.heading) });
  const outer = Math.max(...[oppositeAt(before, beforeM, end.width), oppositeAt(route, atM, start.width)].map(o => -o.vergeOuterM));
  return { roll: { perM: right.y / Math.hypot(right.x, right.z), fromM: crossSection(start.width).vergeLeftM }, ...(outer + OTHER_VERGE_M > JOIN_TURN_REACH_M ? { reachM: outer + OTHER_VERGE_M } : {}) };
}
/** Ground beside the other carriageway that turns with it. */
const OTHER_VERGE_M = 10;

/** The whole bend of a section's start onto the section before it: the offset above, the turn
 * between the two bearings and the difference of the two grades (src/world/route-sections.ts). */
export function sectionJoinBend(before: WorldRoute, beforeM: number, route: WorldRoute, atM: number): JoinBend {
  const start = route.sample(atM), end = before.sample(Math.min(before.length, beforeM) - 1e-6);
  const d = before.packageFrame.transformTo(route.packageFrame).direction({ x: Math.sin(end.heading), y: end.grade, z: Math.cos(end.heading) }), turn = Math.atan2(d.x, d.z) - start.heading;
  return { delta: sectionJoinDelta(before, beforeM, route, atM), start: { x: start.x, z: start.z }, turnRad: Math.atan2(Math.sin(turn), Math.cos(turn)), grade: d.y / Math.hypot(d.x, d.z) - start.grade, ...otherCarriagewayBend(before, Math.min(before.length, beforeM) - 1e-6, route, atM) };
}

/**
 * How far a place lies past the line a section's ground starts at (`atM`, square to its own first bearing); negative
 * before it. With `bend` the place is where the bent ground stands, else as the package has it. Out to the side this
 * line and the one the section before ends at part by the turn between the two roads: at Banff 15 degrees.
 */
export function pastSectionStart(route: WorldRoute, atM: number, bend?: JoinBend): (x: number, z: number) => number {
  const start = route.sample(atM), sin = Math.sin(start.heading), cos = Math.cos(start.heading);
  const past = (x: number, z: number): number => {
    const { chainage } = route.project(x, z, atM, 1200), along = (x - start.x) * sin + (z - start.z) * cos;
    // Outside a bend a few metres of road face a wide stretch of land, so the way straight on counts as well.
    return chainage > atM + .01 ? Math.max(chainage - atM, along) : Math.min(0, along);
  };
  if (!bend) return past;
  return (x, z) => {
    let ux = x, uz = z;
    // The bend moves a place by metres and changes slowly from one to the next.
    for (let i = 0; i < 3; i++) {
      const p = route.project(ux, uz, atM, 1200), d = joinOffset(bend, { x: ux, z: uz }, p.chainage - atM, p.lateral, p.sample.heading);
      ux = x - d.x; uz = z - d.z;
    }
    return past(ux, uz);
  };
}

/** Length over which a section's road takes up the width of the section before it: a lane is added over
 * about this length at highway speed (a 3.6 m lane at a 1:40 taper is 144 m). */
export const JOIN_WIDTH_TAPER_M = 160;
/** Has a section's road start (at `startM` of its own) as wide as the one before it ends. */
export function taperJoinWidth(route: WorldRoute, startM: number, width: number): void {
  for (const p of route.data.points) {
    const t = (p.chainage - startM) / JOIN_WIDTH_TAPER_M;
    if (t >= 1) break;
    p.width = width + (p.width - width) * (t <= 0 ? 0 : t * t * (3 - 2 * t));
  }
}
