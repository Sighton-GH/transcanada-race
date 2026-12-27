/**
 * The power lines of the whole race road without its tiles: every section of the route's own list, stretch after stretch,
 * on a made-up ground that follows the road. It takes seconds where the real tiles take a quarter of an hour, and a section
 * that is added to the route is looked at too. tests/line-ends.test.ts asks the same of real tiles in some places.
 */
import { besideRoute, boundsAlong, LAND_REACH_M, plannedPoles, roadside, takenBeside, wholeRoad } from '../../src/app/tile-land';
import { clearingBeside } from '../../src/world/clear-of-pavement';
import { LandCells } from '../../src/world/land-cells';
import { ThingBuilder, type LandThingPart } from '../../src/world/land-things';
import { LandUseMap } from '../../src/world/land-use';
import { buildLines, LineBook, type LineSheet } from '../../src/world/land-wires';
import { reliefNoise } from '../../src/world/natural-ground';
import type { RaceWorld } from '../../src/world/race-world';

const STRETCH_M = 2000, GROUND_M = 830;
export interface LineStretch { readonly id: string; readonly parts: readonly LandThingPart[]; readonly anchor: { x: number; y: number; z: number }; readonly ground: (x: number, z: number) => number | undefined; /** The wires that hang here cross these chainages of the race road. */ readonly fromM: number; readonly toM: number; /** Which of the planned poles stand here, and what could not be hung. */ readonly sheet: LineSheet }

export async function* lineStretches(race: RaceWorld, sections: readonly RaceWorld['sections'][number][] = race.sections): AsyncGenerator<LineStretch> {
  for (const section of sections) {
    const { route } = section.world, whole = besideRoute(route), land = new LandUseMap(new LandCells(route.id, section.fetch)), book = new LineBook();
    const from = section.startM - section.offsetM, to = Math.min(route.length, section.endM - section.offsetM), n = Math.max(1, Math.round((to - from) / STRETCH_M));
    for (let k = 0; k < n; k++) {
      const interval = [from + (to - from) * k / n, from + (to - from) * (k + 1) / n] as const, bounds = boundsAlong(route, interval, LAND_REACH_M), use = await land.read(bounds.x0, bounds.z0, bounds.x1, bounds.z1), middle = route.sample((interval[0] + interval[1]) / 2), anchor = { x: middle.x, y: middle.y, z: middle.z }, near = roadside(route, Math.max(0, interval[0] - 500), Math.min(route.length, interval[1] + 500));
      /** Hills beside the road, up to 30 m; each stretch has the land that is nearest to its own road. */
      const ground = (x: number, z: number) => { const { chainage, beyond } = whole(x, z); if (chainage < interval[0] || chainage >= interval[1] || beyond > GROUND_M) return undefined; return route.sample(chainage).y - 1 + 30 * reliefNoise(x, z, 260) * Math.min(1, Math.max(0, beyond - 10) / 200); };
      const past = (x: number, z: number) => { const { chainage } = whole(x, z); return chainage >= to || chainage < from; };
      const taken = takenBeside(route, near, []), out = new ThingBuilder(), id = `${route.id}:${k}`, sheet = book.open(id, route.id);
      buildLines({
        cells: use.cells, use, bounds, anchor, region: 'valley', sampler: { sample: () => undefined, sampleHeight: () => undefined }, beyondVerge: (x, z) => near(x, z).beyond, toRoad: () => ({ x: 1, z: 0 }), taken, built: (x, z) => taken(x, z, 2),
        clearing: clearingBeside(route, near), lowWire: () => false, railDeck: () => undefined, highwayLamps: [], roadFence: [], highwayPoles: plannedPoles(route, interval, anchor), past, plan: wholeRoad(route, anchor), lines: { book, sheet },
      }, out, (x, z) => { const y = ground(x, z); return y === undefined ? undefined : y - anchor.y; });
      yield { id, sheet, parts: out.finish(), anchor, ground, fromM: interval[0] + section.offsetM, toM: interval[1] + section.offsetM };
    }
  }
}
