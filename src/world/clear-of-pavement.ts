import { mappedDeckSides } from './directional-bridges';
/**
 * Room for what stands beside the road. The map gives lamps, poles and fences where they really stand, but the game's
 * highway and its ramps are drawn a few metres to one side of the real ones (`fit` in road-links.ts), so a real lamp
 * beside a real ramp can stand in the middle of the drawn one. Everything with a foot on the ground asks here first.
 */
import { highwaySide, linkPavementAt, tunnelTopAt } from './road-links';
import type { WorldRoute } from './route';
import { westboundProfile } from './westbound';
import { crossSection } from './carriageway';
import { OPPOSITE_CROSSFALL } from './corridor-grading';
import { landBetween } from './medians';

/** Free ground between a post and the pavement, metres. */
export const POST_ROOM_M = .8;
/** Where a post nearest to a wanted place may stand: that place itself if it is free, null if there is none within reach. */
export type Clearing = (x: number, z: number, reachM: number, roomM?: number, /** Top of the post and foot of it: a deck above it is not in its way. */ span?: { foot: number; top: number }) => { x: number; z: number } | null;

const RING_M = .75, WAYS = 16;
/** A wire over a road hangs at least this high above it. */
const WIRE_OVER_M = 5;
/** A line is three wires across, and the head of a lamp has a length. */
const WIRE_ROOM_M = 1.4;
/** Whether a wire at this height would hang in the way on a road, or pass through its deck. */
export type LowWire = (x: number, y: number, z: number) => boolean;
export function lowWireBeside(route: WorldRoute, near: (x: number, z: number) => { chainage: number; lateral: number }): LowWire {
  return (x, y, z) => {
    const { chainage, lateral } = near(x, z), s = Math.max(0, Math.min(route.length, Math.round(chainage))), low = (road: number) => y < road + WIRE_OVER_M && y > road - 2;
    const east = highwaySide(route, s, 1), west = highwaySide(route, s, -1);
    const width = route.hasOppositeCarriageway(s) && route.dividedShare(s) >= 1 ? route.sample(s).width : undefined;
    const mapped = width === undefined ? undefined : westboundProfile(route.id, s, width);
    if (mapped && width !== undefined) {
      const inside = crossSection(width).pavedLeftM;
      if (tunnelTopAt(route, s) === undefined && lateral < east.paved + WIRE_ROOM_M && lateral > inside - WIRE_ROOM_M && low(east.height)) return true;
      // On independent carriageways the westbound pavement can be many metres
      // above or below the eastbound one, with natural land between them.
      if (mapped.structure !== 'tunnel' && lateral > mapped.pavedOuterM - WIRE_ROOM_M && lateral < mapped.pavedInnerM + WIRE_ROOM_M &&
        low(west.height + OPPOSITE_CROSSFALL * (Math.min(mapped.pavedInnerM, Math.max(mapped.pavedOuterM, lateral)) - mapped.pavedOuterM))) return true;
    } else if (tunnelTopAt(route, s) === undefined && lateral < east.paved + WIRE_ROOM_M && lateral > west.paved - WIRE_ROOM_M && low(east.height)) return true;
    return linkPavementAt(route, x, z, chainage, WIRE_ROOM_M).some(hit => low(hit.y));
  };
}
/** The railway bridge that the highway's own links draw here (kind `rail`): its top, and how far to its middle. The map's track runs over it. */
export type RailDeck = (x: number, z: number) => { y: number; dx: number; dz: number } | undefined;
export function railDeckBeside(route: WorldRoute, near: (x: number, z: number) => { chainage: number }): RailDeck {
  return (x, z) => {
    const hit = linkPavementAt(route, x, z, near(x, z).chainage, RAIL_NEAR_M).find(h => h.plan.spec.kind === 'rail'); if (!hit) return undefined;
    return { y: hit.y - hit.row.tilt * hit.o, dx: -hit.row.nx * hit.o, dz: -hit.row.nz * hit.o };
  };
}
const RAIL_NEAR_M = 9;
/** `near` says where a point lies beside the highway. */
export function clearingBeside(route: WorldRoute, near: (x: number, z: number) => { chainage: number; lateral: number }): Clearing {
  const free = (x: number, z: number, room: number, span?: { foot: number; top: number }): boolean => {
    const { chainage, lateral } = near(x, z), s = Math.max(0, Math.min(route.length, Math.round(chainage))), over = (y: number) => !!span && y > span.top + 1.5;
    const right = highwaySide(route, s, 1), left = highwaySide(route, s, -1), sample = route.sample(s), deck = sample.structure === 'bridge';
    // A genuinely separated pair of roads can have natural terrain between them.
    // Keep the same safety buffer as the corridor ground, instead of treating
    // the entire combined footprint as one enormous slab of pavement.
    const gap = lateral < 0 ? landBetween(route, s, sample.width) : undefined;
    const between = gap !== undefined && -lateral > gap[0] + room && -lateral < gap[1] - room;
    const mapped = lateral < 0 && route.hasOppositeCarriageway(s) && route.dividedShare(s) >= 1 ? westboundProfile(route.id, s, sample.width) : undefined;
    const westDeck = mappedDeckSides(route,s)?.west??(mapped?.structure === 'bridge');
    const onWest = mapped && lateral > (westDeck ? mapped.vergeOuterM : mapped.pavedOuterM) - room &&
      lateral < mapped.pavedInnerM + (westDeck ? .3 : 0) + room;
    if (onWest && mapped.structure !== 'tunnel') {
      // A post can stand below a real deck, but not through the opposite
      // carriageway when its height differs from the eastbound road.
      const height = left.height + OPPOSITE_CROSSFALL * (Math.min(mapped.pavedInnerM, Math.max(mapped.pavedOuterM, lateral)) - mapped.pavedOuterM);
      if (!westDeck || !over(height)) return false;
    }
    // A deck reaches out to its parapets, past the pavement.
    if (!onWest && !between && tunnelTopAt(route, s) === undefined && lateral < (deck ? right.verge : right.paved) + room && lateral > (deck ? left.verge : left.paved) - room && !over(right.height)) return false;
    return !linkPavementAt(route, x, z, chainage, room).some(hit => !(hit.row.bridge && over(hit.y)));
  };
  return (x, z, reach, room = POST_ROOM_M, span) => {
    if (free(x, z, room, span)) return { x, z };
    for (let r = RING_M; r <= reach; r += RING_M) for (let k = 0; k < WAYS; k++) { const a = k / WAYS * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; if (free(px, pz, room, span)) return { x: px, z: pz }; }
    return null;
  };
}
