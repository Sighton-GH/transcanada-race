/**
 * Cars on the parking lots beside the road. A lot is laid out as a real one is: rows of marked bays along its long side,
 * a lane to drive in between, two rows back to back in the middle. The tile only says where a car stands and which one it
 * is; it is drawn as the traffic is (src/render/parked-cars.ts) and moves when it is hit (src/app/parked-solids.ts).
 */
import type { Clearing } from './clear-of-pavement';
import { VERGE_M, type OpenCell } from './land-map';
import { LAND } from './land-classes';
import type { ThingBuilder } from './land-things';
import type { LandUse } from './land-use';
import type { DamageState } from '../vehicles/types';

/** Numbers a car: its box among the tile's solids, its kind, its paint. */
export const PARKED_STRIDE = 3;
export interface ParkedKind { readonly def: string; /** Which of the class's models (src/render/road-models.ts). */ readonly model: number; readonly share: number; readonly longM: number; readonly wideM: number; readonly highM: number; readonly massKg: number; /** Its middle over the ground, as the traffic's. */ readonly cogM: number }
const sedan = { def: 'traffic-sedan', longM: 4.6, wideM: 1.82, massKg: 1500, cogM: .54 } as const, estate = { def: 'traffic-estate', longM: 4.9, wideM: 1.88, massKg: 1740, cogM: .57 } as const, van = { def: 'traffic-van', longM: 5.5, wideM: 2.03, massKg: 2700, cogM: .92 } as const;
/** The traffic's own models, as many of each as stand on a lot in British Columbia. */
export const PARKED_KINDS: readonly ParkedKind[] = [
  { ...sedan, model: 0, share: .17, highM: 1.45 }, { ...sedan, model: 1, share: .13, highM: 1.49 }, { ...sedan, model: 2, share: .04, highM: 1.38 },
  { ...estate, model: 0, share: .06, highM: 1.5 }, { ...estate, model: 1, share: .19, highM: 1.76 }, { ...estate, model: 2, share: .17, highM: 1.65 },
  { ...van, model: 0, share: .04, highM: 2.35 }, { ...van, model: 1, share: .14, highM: 1.93 }, { ...van, model: 2, share: .06, highM: 1.79 },
  // What stops at rest areas: none of these stands in a marked bay.
  { ...van, model: 3, share: 0, highM: 2.95 }, { def: 'traffic-truck', longM: 12, wideM: 2.55, massKg: 16000, cogM: 1.38, model: 5, share: 0, highM: 3.5 },
  { def: 'traffic-semi', longM: 20, wideM: 2.55, massKg: 32000, cogM: 1.38, model: 0, share: 0, highM: 4.05 }, { def: 'traffic-btrain', longM: 25, wideM: 2.55, massKg: 52000, cogM: 1.38, model: 0, share: 0, highM: 4.05 },
  { def: 'traffic-boat', longM: 12.2, wideM: 2.32, massKg: 3700, cogM: .92, model: 0, share: 0, highM: 2.36 }, { def: 'traffic-trailer', longM: 13, wideM: 2.32, massKg: 4700, cogM: .92, model: 0, share: 0, highM: 3.03 },
];
export const RIGS = { camper: 9, motorhome: 10, semi: 11, btrain: 12, boat: 13, trailer: 14 } as const;
export type RigName = keyof typeof RIGS;
/** Whites, greys and blacks first: most cars are. */
export const PARKED_PAINTS = ['#e6e8e8', '#d8dadc', '#babcc0', '#8b9095', '#5b6066', '#33363a', '#1f2124', '#3b4a46', '#28425f', '#4c6d8d', '#7e2225', '#5a1d22', '#b9a887', '#6d5a45'] as const;
const PAINT_SHARE = [.15, .1, .12, .1, .11, .12, .1, .03, .05, .03, .04, .02, .02, .01];

export const BAY_WIDE_M = 2.7, BAY_LONG_M = 5.4, LANE_M = 6.6;
/** Two rows of bays with the lane between two pairs of them. */
const MODULE_M = 2 * BAY_LONG_M + LANE_M;
const MOST_CARS = 240, MOST_LINES = 420, LINE_WIDE_M = .11, LINE_UP_M = .03;
/** Cars are left out beyond this distance from the verge, and the paint of the bays sooner. */
const REACH_M = 330, LINES_REACH_M = 170;
const hash = (a: number, b: number, c: number): number => { let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c, 2246822519); h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
const choose = (shares: readonly number[], u: number): number => { let left = u * shares.reduce((a, b) => a + b, 0); for (let i = 0; i < shares.length; i++) if ((left -= shares[i]!) < 0) return i; return 0; };

export interface LotInput {
  readonly cells: readonly OpenCell[]; readonly use: Pick<LandUse, 'at'>; readonly anchor: Readonly<{ x: number; z: number }>; readonly bounds: { readonly x0: number; readonly z0: number; readonly x1: number; readonly z1: number };
  beyondVerge(x: number, z: number): number; offMiddle?(x: number, z: number): number; taken(x: number, z: number): boolean; built(x: number, z: number): boolean; readonly clearing: Clearing; readonly serviceLane?: (x: number, z: number) => boolean; readonly past?: ((x: number, z: number) => boolean) | undefined;
}
interface Bay { x: number; z: number; y: number; turn: number; away: number; lot: number; row: number; bay: number }

/** Marks the bays of every lot in the tile and parks cars in them; returns the cars, PARKED_STRIDE numbers each. */
export function parkCars(input: LotInput, out: ThingBuilder, ground: (x: number, z: number) => number | undefined): number[] {
  const { cells, use, bounds: b, anchor } = input, bays: Bay[] = []; let lines = 0;
  for (const cell of cells) for (const lot of cell.areas) {
    if (lot.kind !== LAND.parking || lot.x1 < b.x0 || lot.x0 > b.x1 || lot.z1 < b.z0 || lot.z0 > b.z1) continue;
    const c = Math.cos(lot.bearing), s = Math.sin(lot.bearing), { edges } = lot; let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let k = 0; k < edges.length; k += 2) { const u = edges[k]! * c + edges[k + 1]! * s, v = edges[k + 1]! * c - edges[k]! * s; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const id = Math.round(lot.x0) * 31 + Math.round(lot.z0), busy = .3 + .5 * hash(id, 1, 91), rows: number[] = [];
    // The first row stands along the edge, noses out; then a lane, two rows back to back, a lane, and so on.
    for (let v = v0 + .5; v + BAY_LONG_M <= v1 - .3; v += MODULE_M) { rows.push(v); if (v + MODULE_M <= v1 - .3) rows.push(v + BAY_LONG_M + LANE_M); }
    rows.forEach((v, row) => {
      let open = false;
      for (let n = 0, u = u0 + .6; u + BAY_WIDE_M <= u1 + BAY_WIDE_M; n++, u += BAY_WIDE_M) {
        const bay = u + BAY_WIDE_M <= u1 ? stands(u + BAY_WIDE_M / 2, v + BAY_LONG_M / 2) : null;
        // A line on each side of a bay, one between two.
        if ((bay || open) && lines < MOST_LINES) line(u, v, row);
        open = !!bay; if (!bay) continue;
        const [x, y, z, away] = bay, ends = 1 - .35 * Math.min(1, Math.abs(2 * (u - u0) / (u1 - u0 || 1) - 1) ** 3);
        if (hash(id + row, n, 93) < busy * ends) bays.push({ x, y, z, away, turn: lot.bearing + (hash(id + row, n, 95) < .72 ? .5 : -.5) * Math.PI * (row % 2 ? 1 : -1) + (hash(id + row, n, 97) - .5) * .05, lot: id, row, bay: n });
      }
    });
    /** The middle of a bay in plan and height, where all of it lies on level open lot. */
    function stands(u: number, v: number): readonly [number, number, number, number] | null {
      const x = u * c - v * s, z = u * s + v * c;
      if (x < b.x0 || x >= b.x1 || z < b.z0 || z >= b.z1 || use.at(x, z) !== LAND.parking) return null;
      // Each cell gives the part of a lot that lies in it.
      if (x < cell.x || x >= cell.x + 4096 || z < cell.z || z >= cell.z + 4096) return null;
      const away = input.beyondVerge(x, z); if ((input.offMiddle?.(x, z) ?? Infinity) < VERGE_M + 4 || away < 9 || away > REACH_M || input.taken(x, z) || input.past?.(x, z) || input.serviceLane?.(x, z) || !input.clearing(x, z, 0, 2)) return null;
      const y = ground(x, z); if (y === undefined) return null;
      for (const [du, dv] of [[-1, -1], [-1, 1], [1, 1], [1, -1]] as const) {
        const a = du * BAY_WIDE_M * .45, d = dv * BAY_LONG_M * .47, X = x + a * c - d * s, Z = z + a * s + d * c, h = ground(X, Z);
        if (use.at(X, Z) !== LAND.parking || input.built(X, Z) || h === undefined || Math.abs(h - y) > .3) return null;
      }
      return [x, y, z, away];
    }
    function line(u: number, v: number, row: number): void {
      // Open toward the lane.
      const from = v + (row % 2 ? .5 : .1), to = from + BAY_LONG_M - .6, corners: [number, number, number][] = [];
      for (const [du, dv] of [[-LINE_WIDE_M / 2, from], [-LINE_WIDE_M / 2, to], [LINE_WIDE_M / 2, to], [LINE_WIDE_M / 2, from]] as const) {
        const x = (u + du) * c - dv * s, z = (u + du) * s + dv * c, h = ground(x, z); if (h === undefined || use.at(x, z) !== LAND.parking || (input.offMiddle?.(x, z) ?? Infinity) < VERGE_M + 1) return;
        corners.push([x - anchor.x, h + LINE_UP_M, z - anchor.z]);
      }
      const [first] = corners; if (input.beyondVerge(first![0] + anchor.x, first![2] + anchor.z) > LINES_REACH_M) return;
      out.begin(first![0], first![2], true); out.face(corners, [178, 179, 174]); lines++;
    }
  }
  // The nearest to the road first, whatever cell or lot they came from.
  bays.sort((p, q) => p.away - q.away || p.x - q.x || p.z - q.z);
  const cars: number[] = [];
  for (const bay of bays.slice(0, MOST_CARS)) {
    const kind = choose(PARKED_KINDS.map(k => k.share), hash(bay.lot + bay.row, bay.bay, 99)), paint = choose(PAINT_SHARE, hash(bay.lot + bay.row, bay.bay, 101)), { longM, wideM, highM } = PARKED_KINDS[kind]!;
    cars.push(out.solidCount, kind, paint);
    const off = (hash(bay.lot + bay.row, bay.bay, 103) - .5) * .5, dx = Math.cos(bay.turn), dz = Math.sin(bay.turn);
    out.solid(bay.x - anchor.x + dx * off, bay.y, bay.z - anchor.z + dz * off, longM / 2, wideM / 2, highM, .3, bay.turn);
  }
  return cars;
}

/** One parked car of an installed tile, in the route's frame: the same for the picture and the physics. */
export interface ParkedCar { readonly id: string; /** Number of its box among the tile's things. */ readonly solid: number; readonly kind: number; readonly paint: number; /** Middle of its footprint on the ground. */ readonly x: number; readonly y: number; readonly z: number; /** As a vehicle's heading: from z toward x. */ readonly heading: number; /** The way up, where it is not y. */ readonly up?: Readonly<{ x: number; y: number; z: number }> }
export function parkedCars(tile: string, parked: ArrayLike<number>, things: Float32Array, up?: ParkedCar['up']): ParkedCar[] {
  const out: ParkedCar[] = [];
  for (let i = 0; i + PARKED_STRIDE <= parked.length; i += PARKED_STRIDE) {
    const at = parked[i]! * 8; out.push({ id: `${tile}:${parked[i]!}`, solid: parked[i]!, kind: parked[i + 1]!, paint: parked[i + 2]!, x: things[at]!, y: things[at + 1]!, z: things[at + 2]!, heading: Math.PI / 2 - things[at + 7]!, ...(up && { up }) });
  }
  return out;
}

export interface CarPose { x: number; y: number; z: number; /** Of the car's middle, `middleM` over its foot while it stood. */ turn: Readonly<{ x: number; y: number; z: number; w: number }> }
/** A parked car that something ran into: where it is now, how it got there, and how it is dented. */
export interface StruckCar { readonly car: ParkedCar; readonly middleM: number; pose: CarPose; /** Time of the newest live pose, even between retained samples. */ poseTimeS?: number; /** The way it moved, for a replay of it. */ readonly track: { readonly timeS: number; readonly pose: CarPose }[]; /** What the traffic's cars have too, dents and all. */ readonly damage: DamageState; /** Goes up with every new dent. */ hits: number }
/** For this session: what was hit stays where it was pushed until another drive begins. */
export const struckCars = new Map<string, StruckCar>();
const TRACK_STEP_S = .05, MOST_TRACK = 400;
export function moveStruck(entry: StruckCar, pose: CarPose, timeS: number): void {
  const track=entry.track;let last=track.at(-1);
  // Time that runs backwards is another try from an earlier save.
  if (last && timeS < (entry.poseTimeS??last.timeS)) {track.length=0;last=undefined;}
  entry.pose=pose;entry.poseTimeS=timeS;
  if(!last||timeS-last.timeS>=TRACK_STEP_S){
    if(track.length>=MOST_TRACK){
      // Keep the strike time and recent detailed motion. Thin older samples instead of
      // freezing the track at 400 entries and substituting the final pose for the whole tail.
      const older=Math.floor(MOST_TRACK/2);let write=1;
      for(let read=2;read<older;read+=2)track[write++]=track[read]!;
      for(let read=older;read<track.length;read++)track[write++]=track[read]!;
      track.length=write;
    }
    track.push({timeS,pose});
  }
}
/** Where a struck car was at a moment of the drive, or null while it still stood in its bay. */
export function struckAt(entry: StruckCar, timeS: number): CarPose | null {
  const { track } = entry; if (!track.length || timeS < track[0]!.timeS) return null;
  let low = 0, high = track.length - 1; while (low < high) { const mid = low + high + 1 >> 1; if (track[mid]!.timeS <= timeS) low = mid; else high = mid - 1; }
  return timeS >= (entry.poseTimeS??track.at(-1)!.timeS) ? entry.pose : track[low]!.pose;
}
