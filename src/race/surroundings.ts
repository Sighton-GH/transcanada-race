import type { Kept } from '../app/scene-body';
import type { Scar } from '../world/roadside-damage';
import { validCargo, type CargoPose } from '../world/scene-loads';
import type { Fall } from '../world/tree-fall';

/** What crashes did to the surroundings, small enough for a save and a replay: the hardest blow at each place of a wall, and where each fallen or
 * struck thing lies. Loading strikes and fells the same things again. */
export interface Surroundings { cargo?: CargoPose[]; at: number; walls: Scar[]; trees: Fallen[]; land: Fallen[]; props: [string, Kept][] }
/** Tile, number in it, and how it fell. */
export type Fallen = [string, number, Fall];
type Place = { x: number; z: number };
/** So many of each kind are kept, and all within this distance of the car first: nothing in sight mends itself. */
export const MOST_KEPT = 96;
const IN_SIGHT_M = 800, UNKNOWN_M = 50_000;

/** Drops the farthest, then the least (`weight`, in metres of distance) and oldest; the order stays. */
export function keepNear<T>(items: T[], eye: Place, place: (item: T) => Partial<Place>, weight: (item: T) => number = () => 0, most = MOST_KEPT): T[] {
  if (items.length <= most) return items;
  const rank = items.map((item, i) => { const { x, z } = place(item), away = x === undefined || z === undefined ? UNKNOWN_M : Math.min(UNKNOWN_M, Math.hypot(x - eye.x, z - eye.z)); return { item, i, score: (away < IN_SIGHT_M ? 1e9 : 0) - away + weight(item) + i * 4 }; });
  return rank.sort((a, b) => b.score - a.score).slice(0, most).sort((a, b) => a.i - b.i).map(r => r.item);
}
export const keepFalls = (list: Fallen[], eye: Place): Fallen[] => keepNear(list, eye, ([, , fall]) => ({ x: fall.atX, z: fall.atZ }));
/** A wall shows its hardest blow at a place, so the lighter ones there need no keeping. A hole outlasts scratches. */
export function keepScars(hits: readonly Scar[], eye: Place): Scar[] {
  const places = new Map<string, Scar>();
  for (const hit of hits) {
    const key = [hit.x, hit.y, hit.z, hit.nx, hit.nz].map(Math.round).join('/') + (hit.material ?? '');
    if ((places.get(key)?.dv ?? 0) < hit.dv) places.set(key, hit);
  }
  return keepNear([...places.values()], eye, hit => hit, hit => hit.dv * 40);
}
export const keepProps = (props: [string, Kept][], eye: Place): [string, Kept][] => keepNear(props, eye, ([, kept]) => kept.at);

const MATERIALS = ['wood', 'brick', 'glass', 'concrete', 'metal', 'stucco', 'shed'];
export function validSurroundings(s: Surroundings): boolean {
  const finite = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e7;
  const point = (p: { x: number; y: number; z: number } | undefined) => !!p && finite(p.x) && finite(p.y) && finite(p.z);
  if (!s || !finite(s.at) || !validCargo(s.cargo) || ![s.trees, s.land, s.props, s.walls].every(list => Array.isArray(list) && list.length <= MOST_KEPT)) return false;
  return s.walls.every(h => point(h) && finite(h.dv) && finite(h.nx) && finite(h.nz) && (h.material === undefined || MATERIALS.includes(h.material)))
    && [...s.trees, ...s.land].every(r => Array.isArray(r) && typeof r[0] === 'string' && Number.isSafeInteger(r[1]) && !!r[2] && [r[2].dx, r[2].dz, r[2].angle, r[2].seconds, r[2].atX ?? 0, r[2].atZ ?? 0, r[2].rest ?? 0].every(finite))
    && s.props.every(r => Array.isArray(r) && typeof r[0] === 'string' && !!r[1] && point(r[1].at) && point(r[1].turn) && finite(r[1].turn.w) && Math.abs(Math.hypot(r[1].turn.x, r[1].turn.y, r[1].turn.z, r[1].turn.w) - 1) < .02 && finite(r[1].crush) && (!r[1].velocity || point(r[1].velocity)) && (!r[1].spin || point(r[1].spin)));
}
