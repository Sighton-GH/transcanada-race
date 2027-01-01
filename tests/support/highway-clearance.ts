/** What stands in the highway's own lanes: every metre along, three lines to a lane, from a hand above the pavement to a car's roof. Walls and barriers are less than half a metre thick: those are looked for every 40 cm, and on the paved shoulders too. */
import { frameAt } from '../../src/world/interchanges';
import { twoWayLayout } from '../../src/world/carriageway';
import { OPPOSITE_CROSSFALL } from '../../src/world/corridor-grading';
import { highwaySide } from '../../src/world/road-links';
import { section as lanesAt } from '../../src/world/road-signs';
import { SurfaceSampler } from '../../src/world/surface-sampler';
import { drawnTiles, type DrawnTile } from './ground-tiles';
import { placed } from './link-clearance';

const SOLID = ['terrain', 'shoulder', 'road', 'barrier', 'structure', 'shed-timber', 'weathering-steel', 'building'] as const;
export interface InLane { km: number; lateral: number; what: string; heightM: number }

/** Findings are kept to one for each kind and 20 m. Both directions, where the other is drawn. */
export async function highwayClearance(from: number, to: number): Promise<{ metres: number; found: InLane[] }> {
  const { race, tiles } = await drawnTiles([[from, to]]), found: InLane[] = [], seen = new Set<string>(); let metres = 0;
  const samplers = SOLID.map(kind => [kind, new SurfaceSampler(tiles.flatMap((t: DrawnTile) => t.surfaces.filter(s => s.kind === kind).map(s => ({ positions: placed(s.positions, t.anchor), indices: s.indices }))), 8)] as const), walls = samplers.filter(([kind]) => kind === 'barrier' || kind === 'structure');
  for (const sec of race.sections) {
    const route = sec.world.route, move = route.frame.transformTo(race.route.frame);
    // A section's package runs on past the point where the next one takes over.
    const first = Math.max(1, Math.ceil(Math.max(from, sec.startM) - sec.offsetM)), last = Math.min(route.length - 1, sec.endM - sec.offsetM, to - sec.offsetM);
    for (let s = first; s < last; s += .4) {
      const f = frameAt(route, s), on = race.route.sample(s + sec.offsetM), was = move.point(f), right = highwaySide(route, s, 1), left = highwaySide(route, s, -1);
      for (const [a, side] of [[right.paved, 1], [left.paved, -1]] as const) for (let d = Math.abs(a) - .3; d > .4; d -= .6) {
        // Only the outer side of a carriageway that stands alone: what lies between two that part is the median's.
        if (side < 0 && route.hasOppositeCarriageway(s)) break;
        const own = move.point({ x: f.x + f.nx * d * side, y: (side > 0 ? right : left).height, z: f.z + f.nz * d * side }), x = own.x + on.x - was.x, y = own.y + on.y - was.y, z = own.z + on.z - was.z;
        for (const [kind, sampler] of walls) {
          const h = sampler.sample(x, z, y + .3, y + 3.2)?.height; if (h === undefined) continue;
          const key = `${kind}:${Math.round(s / 20)}:${side > 0}`; if (seen.has(key)) continue; seen.add(key);
          found.push({ km: Math.round(s + sec.offsetM) / 1000, lateral: Math.round(d * side * 10) / 10, what: kind, heightM: Math.round((h - y) * 100) / 100 });
        }
      }
    }
    for (let s = Math.max(1, Math.ceil(Math.max(from, sec.startM) - sec.offsetM)); s < Math.min(route.length - 1, sec.endM - sec.offsetM, to - sec.offsetM); s++) {
      // The joined route's line, onto which the start of each section is bent.
      const f = frameAt(route, s), on = race.route.sample(s + sec.offsetM), was = move.point(f), x = lanesAt(route, s); metres++;
      // Where the two directions part, theirs lie between the left half of the two-way road and their own carriageway.
      const two = twoWayLayout(f.width), share = route.undividedAt(s) ? 1 : route.dividedShare(s), drift = (d: number, from: number) => from + (d - from) * share;
      // The other direction's own road falls away from us, so its inner lanes stand higher than the outside edge whose height is given.
      const right = highwaySide(route, s, 1), left = highwaySide(route, s, -1), fall = route.hasOppositeCarriageway(s) ? OPPOSITE_CROSSFALL : 0;
      const height = (d: number, side: number) => side > 0 ? right.height : left.height + fall * Math.max(0, d - left.paved);
      for (const [a, b, side] of [[x.laneLeft, x.laneRight, 1], [drift(x.theirLeft, two.leftEdgeM), drift(x.theirRight, two.centreLineM), -1]] as const) for (let d = Math.min(a, b) + .4; d <= Math.max(a, b) - .4; d += .4) {
        const own = move.point({ x: f.x + f.nx * d, y: height(d, side), z: f.z + f.nz * d }), p = { x: own.x + on.x - was.x, y: own.y + on.y - was.y, z: own.z + on.z - was.z };
        // The far lanes of a banked road stand a little higher than its edge.
        for (const [kind, sampler] of samplers) {
          const h = sampler.sampleHeight(p.x, p.z, p.y + (kind === 'road' ? .5 : .3), p.y + 3.2); if (h === undefined) continue;
          const key = `${kind}:${Math.round(s / 20)}:${d > 0}`; if (seen.has(key)) continue; seen.add(key);
          found.push({ km: Math.round(s + sec.offsetM) / 1000, lateral: Math.round(d * 10) / 10, what: kind, heightM: Math.round((h - p.y) * 100) / 100 });
        }
      }
    }
  }
  return { metres, found };
}
