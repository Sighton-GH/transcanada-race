import { HOPE_ROUTE_ID } from './highway-lanes';
import { carriagewayWidthForLanes } from './carriageway';
import { SURVEY } from './generated/lane-survey';
import { WEST } from './generated/westbound';
import { sectionChainage } from './route-sections';
import { passRoute, sheds } from './generated/pass-structures';
import type { RoutePackage } from './route';

type Road = { readonly id?: string };
type Counts = readonly [number, number][];
const WIDENING = .02; // One 3.6 m lane over 180 m.
const TWO = carriagewayWidthForLanes(2);

/** Whether the opposite carriageway is modelled at a chainage: a divided span with no westbound
 * stretch beside it has no other direction to draw (km 584.6 at Sicamous, km 609.9 at Three
 * Valley Gap, where a short OSM way is tagged one-way with no opposite way beside it).
 * A Rogers Pass snow shed covers both carriageways in one structure, so its stretch has no
 * westbound line of its own in the map data and must keep its divided layout. */
const hasOpposite = (id: string, s: number) =>
  (id === passRoute && sheds.some(d => s >= d.from - 1 && s <= d.to + 1)) ||
  (WEST[id]?.some(r => s >= r.first && s <= r.last) ?? false);

/** Width of the mapped lane block, including the approaches to changes.
 * Take the upper envelope of tapers so that short adjacent sections do not
 * acquire a sudden step. No transition from one to five lanes reaches 721 m. */
function width(counts: Counts, s: number): number {
  let i = 0;
  while (i + 1 < counts.length && counts[i+1]![0] <= s) i++;
  let w = carriagewayWidthForLanes(counts[i]![1]);
  for (let j=i+1;j<counts.length && counts[j]![0]-s<721;j++)
    w = Math.max(w, carriagewayWidthForLanes(counts[j]![1]) - WIDENING * (counts[j]![0]-s));
  for (let j=i;j>0 && s-counts[j]![0]<721;j--)
    w = Math.max(w, carriagewayWidthForLanes(counts[j-1]![1]) - WIDENING * (s-counts[j]![0]));
  return w;
}

/** The odd lane on a two-way road defaults east unless directional tags
 * assign it west. The same decision is used for centre paint and drivers. */
export function eastHasExtra(route: Road, s: number): boolean {
  if (!route.id) return true;
  const { routeId, chainage } = sectionChainage(route.id, s);
  return !SURVEY[routeId]?.pass.some(([from,to]) => chainage >= from && chainage < to);
}

/** The separate westbound carriageway's own lane width, including its tapers. */
export function westWidth(route: Road, s: number, fallback: number): number {
  if (!route.id) return fallback;
  const { routeId, chainage } = sectionChainage(route.id, s);
  const table = SURVEY[routeId];
  return table ? width(table.west, chainage) : fallback;
}

/** Apply only to the original stations of each streamed package. The Hope
 * start grid and the surveyed approach to the Water Avenue scoring line
 * retain their checked geometry. No point moves along or across the road. */
export function applyLaneSurvey(data: RoutePackage): void {
  const table = SURVEY[data.id];
  if (!table || data.eased) return;
  // A divided stretch the other direction has no road beside is not divided: the road stays
  // two-way, with a lane each way, rather than a single 5.4 m lane and no oncoming carriageway.
  const divided = table.divided.filter(([from, to]) => hasOpposite(data.id, (from + to) / 2));
  if (data.undivided) data.dividedSpans = divided.map(([from, to]) => [from, to]);
  const end = data.points.at(-1)!.chainage;
  for (const point of data.points) {
    const s = point.chainage;
    let w = width(table.east,s);
    // A centre line can only swap sides of a passing lane where the third
    // lane has ended. Taper to two lanes at a direct change of direction.
    for (const [a,b] of table.pass) {
      const d = Math.min(Math.abs(a-s), Math.abs(b-s));
      if (d < 360) w = Math.min(w, TWO + d * WIDENING);
    }
    // One-lane split roads still need space for both directions at the noses.
    if (w < TWO) {
      const span = divided.find(([a,b]) => s >= a && s <= b);
      w = span ? Math.max(w, TWO - WIDENING * Math.min(s-span[0],span[1]-s)) : TWO;
    }
    if (data.id === HOPE_ROUTE_ID) {
      const blend = Math.min(1, Math.max(0, Math.min(s-200,end-s-1200)/600));
      w = point.width + blend*(w-point.width);
    }
    point.width = w;
  }
}
