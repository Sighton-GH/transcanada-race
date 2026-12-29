import {routeMarkings} from './styles/markings'
/**
 * Where the centre line of a two-way road is broken. The source data has no passing zones, so
 * they are modelled the way they are laid out: passing is allowed where a driver can see an
 * oncoming car far enough ahead over the crests and round the bends of the route itself, on a
 * plain two-lane road, and only in stretches long enough to use. Each direction is judged
 * separately, so a crest gives a solid line on one side and a broken one on the other.
 */
import { twoWayLayout } from './carriageway';
import type { WorldRoute } from './route';

/** Zones start and end on this grid (one dash period), so dashes are always whole. */
export const PASSING_CELL_M = 12;
/** Sight distance wanted at 100 km/h: 1000 ft (305 m) is the MUTCD figure for 60 mph. */
export const PASSING_SIGHT_M = 300;
/** Eye and target height (3.5 ft). */
export const SIGHT_HEIGHT_M = 1.08;
/** Cut slopes and trees start about this far from the centre line. */
export const SIGHT_CLEAR_M = 9;
export const MIN_PASSING_ZONE_M = 240;

export interface PassingZones { /** Solid line on this direction's side at a chainage? */ ours(chainage: number): boolean; theirs(chainage: number): boolean }
const cache = new WeakMap<WorldRoute, PassingZones>();

export function passingZones(route: WorldRoute): PassingZones {
  let zones = cache.get(route);
  if (!zones) cache.set(route, zones = findZones(route));
  return zones;
}

function findZones(route: WorldRoute): PassingZones {
  const n = Math.floor(route.length / PASSING_CELL_M) + 1, ahead = PASSING_SIGHT_M / PASSING_CELL_M;
  const x = new Float64Array(n), y = new Float64Array(n), z = new Float64Array(n), plain = new Uint8Array(n);
  const joins = route.data.sectionJoins ?? [];
  for (let i = 0; i < n; i++) {
    const s = i * PASSING_CELL_M;
    if (!route.undividedAt(s)) continue;
    const p = route.sample(s);
    x[i] = p.x; y[i] = p.y; z[i] = p.z;
    plain[i] = p.structure !== 'tunnel' && p.structure !== 'bridge' && twoWayLayout(p.width).lanes === 2 && p.width < 10 && !joins.some(at => Math.abs(at - s) < 300) ? 2 : 1;
  }
  const ours = new Uint8Array(n), theirs = new Uint8Array(n);
  for (let i = 0; i + ahead < n; i++) {
    const j = i + ahead;
    if (!plain[i] || !plain[j]) continue;
    const dx = x[j]! - x[i]!, dz = z[j]! - z[i]!, l = Math.hypot(dx, dz) || 1;
    let clear = true;
    for (let k = i + 1; k < j && clear; k++) {
      const t = (k - i) / ahead;
      clear = !!plain[k] && y[k]! - (y[i]! + (y[j]! - y[i]!) * t) < SIGHT_HEIGHT_M && Math.abs((x[k]! - x[i]!) * dz - (z[k]! - z[i]!) * dx) / l < SIGHT_CLEAR_M;
    }
    if (!clear) continue;
    if (plain[i] === 2) ours[i] = 1;
    if (plain[j] === 2) theirs[j] = 1;
  }
  for (const side of [ours, theirs]) for (let i = 0; i < n;) {
    let j = i; while (j < n && side[j]) j++;
    if (j > i && (j - i) * PASSING_CELL_M < MIN_PASSING_ZONE_M) side.fill(0, i, j);
    i = Math.max(j, i + 1);
  }
  const changes=routeMarkings(route)?.zones
  if(changes?.length){
    let j=0
    for(let i=0;i<n;i++){
      while(j+1<changes.length&&changes[j+1][0]<=i*PASSING_CELL_M)j++
      if(!changes[j][1])ours[i]=theirs[i]=0
    }
  }
  const solid = (side: Uint8Array) => (chainage: number) => !side[Math.floor(chainage / PASSING_CELL_M + 1e-6)];
  return { ours: solid(ours), theirs: solid(theirs) };
}
