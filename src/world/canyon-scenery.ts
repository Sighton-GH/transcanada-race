import { riverProfile } from "./water-profile";
/**
 * Runtime side of the canyon scenery files (tools/scenery/*.json, see scenery-spec.ts):
 * which ground zone covers a chainage, the river level beside the road, and the river water
 * surfaces of one streamed tile.
 *
 * River water is a flat ribbon on the river side of the road at the derived level: the
 * terrain decides the shoreline (ground above the level hides the water), as it does for the
 * water under the Hope route's bridges (water-crossings.ts). The ribbon starts just beyond
 * the shoulder and never reaches across the road except under a bridge (side 0). Visual only.
 */
import type { LocalFrame, Vec3 } from './geodesy';
import { HWY1_HOPE_CACHE_CREEK_SCENERY } from './generated/hwy1-hope-cache-creek-scenery';
import { HWY1_CACHE_CREEK_KAMLOOPS_SCENERY } from './generated/hwy1-cache-creek-kamloops-scenery';
import { HWY1_KAMLOOPS_SALMON_ARM_SCENERY } from './generated/hwy1-kamloops-salmon-arm-scenery';
import { HWY1_SALMON_ARM_REVELSTOKE_SCENERY } from './generated/hwy1-salmon-arm-revelstoke-scenery';
import { HWY1_REVELSTOKE_GOLDEN_SCENERY } from './generated/hwy1-revelstoke-golden-scenery';
import { HWY1_GOLDEN_BANFF_SCENERY } from './generated/hwy1-golden-banff-scenery';
import type { WorldRoute } from './route';
import type { GroundZone, RiverRun, RiverTone, ScenerySpec } from './scenery-spec';

/** Scenery of the Highway 1 legs beyond Hope, by route id. */
export const ROUTE_SCENERY: Readonly<Record<string, ScenerySpec>> = {
  [HWY1_HOPE_CACHE_CREEK_SCENERY.routeId]: HWY1_HOPE_CACHE_CREEK_SCENERY,
  [HWY1_CACHE_CREEK_KAMLOOPS_SCENERY.routeId]: HWY1_CACHE_CREEK_KAMLOOPS_SCENERY,
  [HWY1_KAMLOOPS_SALMON_ARM_SCENERY.routeId]: HWY1_KAMLOOPS_SALMON_ARM_SCENERY,
  [HWY1_SALMON_ARM_REVELSTOKE_SCENERY.routeId]: HWY1_SALMON_ARM_REVELSTOKE_SCENERY,
  [HWY1_REVELSTOKE_GOLDEN_SCENERY.routeId]: HWY1_REVELSTOKE_GOLDEN_SCENERY,
  [HWY1_GOLDEN_BANFF_SCENERY.routeId]: HWY1_GOLDEN_BANFF_SCENERY,
};
export function sceneryFor(routeId: string): ScenerySpec | undefined { return ROUTE_SCENERY[routeId]; }

/** Ribbon rows along the road, metres. */
export const RIVER_ROW_M = 30;
/** The ribbon starts this far beyond the half width of the road, metres. */
export const RIVER_INNER_GAP_M = 4;
/** Farthest reach of the ribbon from the centreline (the near streamed terrain reaches about 740 m). */
export const RIVER_OUTER_M = 760;
/** The ribbon stops this far past the far bank of the channel, metres. */
const BEYOND_CHANNEL_M = 220;

/** Deterministic 0..1 hash of a position (per terrain face). */
export function positionHash(x: number, z: number, salt = 0): number {
  let h = Math.imul(Math.round(x * 4), 374761393) ^ Math.imul(Math.round(z * 4), 668265263) ^ salt;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** The ground zone at a chainage. Near a stretch boundary the two zones mix over `blendM`,
 * decided per face by `u` (0..1), so the change is a patchy transition, not a line. */
export function zoneAt(spec: ScenerySpec, chainage: number, u: number): GroundZone {
  const list = spec.stretches;
  let lo = 0, hi = list.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (list[mid]!.fromM <= chainage) lo = mid; else hi = mid - 1; }
  const here = list[lo]!, half = spec.blendM / 2;
  if (lo > 0 && chainage - here.fromM < half) {
    const t = .5 + (chainage - here.fromM) / spec.blendM;
    if (u > t) return spec.zones[list[lo - 1]!.zone]!;
  } else if (lo < list.length - 1 && here.toM - chainage < half) {
    const t = .5 - (here.toM - chainage) / spec.blendM;
    if (u < t) return spec.zones[list[lo + 1]!.zone]!;
  }
  return spec.zones[here.zone]!;
}

export interface RiverLevel { run: RiverRun; heightM: number; channelM: number }

/** River level (WGS84 ellipsoidal) and channel offset at a chainage, or null where none is drawn. */
export function riverLevelAt(spec: ScenerySpec, chainage: number): RiverLevel | null {
  const index = spec.rivers.findIndex(r => chainage >= r.fromM && chainage <= r.toM);
  if (index < 0) return null;
  const run = spec.rivers[index]!, stations = riverProfile(spec.riverLevels[index]!.stations);
  if (!stations.length) return null;
  const step = spec.riverStationM, first = stations[0]![0];
  const k = Math.max(0, Math.min(stations.length - 1, Math.floor((chainage - first) / step)));
  const a = stations[k]!, b = stations[Math.min(stations.length - 1, k + 1)]!;
  // Runs start and end between stations: hold the nearest station there.
  if (chainage < first) return a[1] === null ? null : { run, heightM: a[1], channelM: a[2] ?? 0 };
  if (a[1] === null || b[1] === null) return null;
  const t = b[0] > a[0] ? Math.max(0, Math.min(1, (chainage - a[0]) / (b[0] - a[0]))) : 0;
  return { run, heightM: a[1] + (b[1] - a[1]) * t, channelM: (a[2] ?? 0) + ((b[2] ?? 0) - (a[2] ?? 0)) * t };
}

/** Local height of a level (ellipsoidal metres) at a local point. */
function levelY(frame: LocalFrame, x: number, nearY: number, z: number, heightM: number): number {
  const g = frame.toGlobal({ x, y: nearY, z });
  return frame.toLocal({ lat: g.lat, lon: g.lon, height: heightM }).y;
}

/** Signed radius of the road's curve at a chainage (positive: turning right), metres. */
function curveRadius(route: WorldRoute, chainage: number): number {
  const a = route.sample(chainage - 60), b = route.sample(chainage + 60);
  let turn = b.heading - a.heading;
  while (turn > Math.PI) turn -= 2 * Math.PI;
  while (turn < -Math.PI) turn += 2 * Math.PI;
  return Math.abs(turn) < 1e-6 ? Infinity : (b.chainage - a.chainage) / turn;
}

/** Lateral span of the ribbon on one side at a chainage, metres from the centreline (signed). */
function ribbonSpan(route: WorldRoute, chainage: number, level: RiverLevel, side: -1 | 1): [number, number] {
  const sample = route.sample(chainage), inner = sample.width / 2 + RIVER_INNER_GAP_M;
  let outer = Math.min(RIVER_OUTER_M, Math.max(inner + 60, Math.abs(level.channelM) + level.run.halfWidthM + BEYOND_CHANNEL_M));
  // On the inside of a bend the rows would fold over each other past the bend's centre.
  const radius = curveRadius(route, chainage);
  if (Number.isFinite(radius) && Math.sign(radius) === side) outer = Math.max(inner + 20, Math.min(outer, Math.abs(radius) * .8));
  return [side * inner, side * outer];
}

export interface RiverSurface { tone: RiverTone; positions: Float32Array; indices: Uint32Array; uvs: number[] }

/**
 * River water of one tile (rows whose chainage lies in [start, end], so neighbouring tiles
 * share their edge row), in tile-anchored coordinates: local position = vertex + anchor.
 */
export function riverSurfacesForTile(spec: ScenerySpec, route: WorldRoute, frame: LocalFrame, anchor: Readonly<Vec3>, interval: readonly [number, number]): RiverSurface[] {
  const out = new Map<RiverTone, { positions: number[]; indices: number[]; uvs: number[] }>();
  for (const run of spec.rivers) {
    const from = Math.max(run.fromM, interval[0]), to = Math.min(run.toM, interval[1]);
    if (to <= from) continue;
    const rows: number[] = [];
    for (let c = Math.ceil(from / RIVER_ROW_M) * RIVER_ROW_M; c < to; c += RIVER_ROW_M) rows.push(c);
    if (!rows.length || rows[0]! > from) rows.unshift(from);
    rows.push(to);
    const sides: Array<-1 | 1> = run.side === 0 ? [-1, 1] : [run.side];
    const target = out.get(run.tone) ?? { positions: [], indices: [], uvs: [] };
    out.set(run.tone, target);
    for (const side of sides) {
      let previous = -1;
      for (const c of rows) {
        const level = riverLevelAt(spec, Math.min(run.toM, Math.max(run.fromM, c)));
        if (!level || level.run !== run) { previous = -1; continue; }
        const s = route.sample(c), nx = Math.cos(s.heading), nz = -Math.sin(s.heading);
        const span = ribbonSpan(route, c, level, side), b = span[1];
        // Under a bridge the water passes beneath the deck: both halves meet at the centreline.
        const a = run.side === 0 ? 0 : span[0];
        const base = target.positions.length / 3;
        for (const lateral of [a, (a + b) / 2, b]) {
          const x = s.x + nx * lateral, z = s.z + nz * lateral, y = levelY(frame, x, s.y, z, level.heightM);
          target.positions.push(x - anchor.x, y - anchor.y, z - anchor.z);
          target.uvs.push(x / 8, z / 8);
        }
        if (previous >= 0) for (let j = 0; j < 2; j++) {
          const p0 = previous + j, p1 = previous + j + 1, q0 = base + j, q1 = base + j + 1;
          // Upward-facing whichever side the ribbon lies on.
          if (side > 0) target.indices.push(p0, q0, p1, p1, q0, q1);
          else target.indices.push(p0, p1, q0, p1, q1, q0);
        }
        previous = base;
      }
    }
  }
  return [...out.entries()].filter(([, s]) => s.indices.length).map(([tone, s]) => ({ tone, positions: Float32Array.from(s.positions), indices: Uint32Array.from(s.indices), uvs: s.uvs }));
}

/** True where a point lies in drawn river water (for keeping trees out of the river). */
export function inRiverWater(spec: ScenerySpec, route: WorldRoute, x: number, z: number, groundY: number, hint?: number): boolean {
  const p = route.project(x, z, hint, hint === undefined ? undefined : 900);
  const level = riverLevelAt(spec, p.chainage);
  if (!level) return false;
  const side = p.lateral < 0 ? -1 : 1;
  if (level.run.side !== 0 && level.run.side !== side) return false;
  const [a, b] = ribbonSpan(route, p.chainage, level, side);
  if (Math.abs(p.lateral) < Math.abs(a) && level.run.side !== 0) return false;
  if (Math.abs(p.lateral) > Math.abs(b)) return false;
  return groundY < levelY(route.frame, x, groundY, z, level.heightM) + .5;
}
