/**
 * Ground cover of a streamed terrain tile from a canyon scenery file (scenery-spec.ts): each
 * terrain face gets one ground material by its zone (chainage), slope, aspect and whether it
 * is the cut face of the road.
 *
 * - Faces steeper than the zone's rock slope (with a few degrees of per-face noise, so rock
 *   bands are ragged) are bare rock; between the talus and rock slopes, talus.
 * - Faces within the road-cut reach that stand above the road and are steeper than the cut
 *   slope are rock: the highway is blasted into the canyon wall there.
 * - Otherwise the zone's base ground, or its north-facing ground on cooler slopes that face
 *   north (in the dry interior those keep trees and needle litter; sunny slopes are grass).
 * - In mountain zones, ground above `alpineAboveM` is alpine (above the tree line) and gentler
 *   ground above `snowAboveM` is snow and ice; heights are the road's height at that chainage
 *   plus the face's height above the road, with a little per-face noise so the lines are ragged.
 * - Where a zone has `patches` (the sections beyond Banff), gentle ground away from the road is
 *   a patchwork of fields or of wild ground instead of the one base material.
 * - Where the scenery has `underPlanting` (the same sections), the ground near the road follows
 *   the planting that stands on it instead of the stretch's zone; a zone's `verge` is the cleared
 *   strip between the road and the forest.
 * The result is visual only: collision uses the tile's own terrain lease unchanged.
 */
import type { Vec3 } from './geodesy';
import type { WorldRoute } from './route';
import { oppositeAt } from './medians';
import { FIELD_GRID_M, type GroundPatches, type GroundZone, type ScenerySpec } from './scenery-spec';
import { positionHash, zoneAt } from './canyon-scenery';
import { profileKeyAt } from './roadside-vegetation';
import type { VegetationSpec } from './vegetation-spec';

const DEG = 180 / Math.PI;
/** Aspect test: the face's downhill direction points north when its north share exceeds this. */
const NORTH_SHARE = .35;

/** Fields and wild patches lie on ground gentler than this, degrees. */
const PATCH_MAX_SLOPE_DEG = 14;

/** A material drawn by its share, `u` in 0..1. */
function byShare(materials: GroundPatches['materials'], u: number): string {
  let total = 0, last = '';
  for (const key in materials) { total += materials[key]!; last = key; }
  let t = u * total;
  for (const key in materials) if ((t -= materials[key]!) < 0) return key;
  return last;
}

/**
 * The ground of a zone's patchwork at a point of the section's frame. Fields are the grid's
 * rectangles, about a third of them split in two; wild patches are the cells around one
 * scattered seed per grid square, so they have no common direction.
 */
export function patchMaterialAt(patches: GroundPatches, x: number, z: number): string {
  const [sx, sz] = patches.sizeM, i = Math.floor(x / sx), k = Math.floor(z / sz);
  if (patches.kind === 'fields') {
    const half = sx % (2 * FIELD_GRID_M) === 0 && positionHash(i, k, 5003) < .35 && x - i * sx >= sx / 2;
    return byShare(patches.materials, positionHash(i, k, half ? 6007 : 7001));
  }
  return byShare(patches.materials, wildPatch(x, z, sx, sz, 7001));
}
/** A number in 0..1 that is the same over one wild patch, and another in the next. */
function wildPatch(x: number, z: number, sx: number, sz: number, salt: number): number {
  const i = Math.floor(x / sx), k = Math.floor(z / sz);
  let best = Infinity, u = 0;
  for (let a = i - 1; a <= i + 1; a++) for (let b = k - 1; b <= k + 1; b++) {
    const dx = (a + positionHash(a, b, 8009)) * sx - x, dz = (b + positionHash(a, b, 9001)) * sz - z, d = dx * dx + dz * dz;
    if (d < best) { best = d; u = positionHash(a, b, salt); }
  }
  return u;
}
/** Between two zones the ground changes over in patches this large where a section has patchworks... */
const ZONE_PATCH_M = 240;
const patchworks = new WeakMap<ScenerySpec, boolean>();
/** ...and face by face where it has none: single faces of field and forest side by side would show the mesh. */
function hasPatches(spec: ScenerySpec): boolean {
  let has = patchworks.get(spec);
  if (has === undefined) patchworks.set(spec, has = Object.values(spec.zones).some(zone => zone.patches));
  return has;
}

/** Ground under planting ends in patches of this size, so forest and field do not meet in a line across the road. */
const PLANTING_PATCH_M = 48;
/** The zone that the planting at a place beside the road asks for, if any. */
function zoneUnderPlanting(spec: ScenerySpec, planting: VegetationSpec, chainage: number, side: -1 | 1, beyondRoadM: number, x: number, z: number): GroundZone | undefined {
  const under = spec.underPlanting!;
  if (beyondRoadM > under.reachM * 1.2) return undefined;
  const u = wildPatch(x, z, PLANTING_PATCH_M, PLANTING_PATCH_M, 23);
  if (beyondRoadM > under.reachM * (.8 + .4 * u)) return undefined;
  const key = under.zones[profileKeyAt(planting, chainage + (u - .5) * PLANTING_PATCH_M, side)];
  return key === undefined ? undefined : spec.zones[key];
}

export interface GroundGroups { [material: string]: number[] }

/** The material of one face (centroid in local coordinates, unit upward normal). */
export function groundMaterialAt(spec: ScenerySpec, at: { chainage: number; lateralM: number; aboveRoadM: number; halfWidthM: number; x: number; z: number; elevationM?: number; beyondRoadM?: number }, normal: Readonly<Vec3>, planting?: VegetationSpec): string {
  const beyondRoadM = at.beyondRoadM ?? Math.abs(at.lateralM) - at.halfWidthM;
  const zone = (spec.underPlanting && planting ? zoneUnderPlanting(spec, planting, at.chainage, at.lateralM < 0 ? -1 : 1, beyondRoadM, at.x, at.z) : undefined)
    ?? zoneAt(spec, at.chainage, hasPatches(spec) ? wildPatch(at.x, at.z, ZONE_PATCH_M, ZONE_PATCH_M, 17) : positionHash(at.x, at.z, 17));
  const slope = Math.acos(Math.min(1, Math.max(-1, normal.y))) * DEG, noise = (positionHash(at.x, at.z, 911) - .5) * 6;
  const cuts = spec.roadCuts;
  if (Math.abs(at.lateralM) < at.halfWidthM + cuts.reachM && at.aboveRoadM > cuts.minHeightAboveRoadM && slope > cuts.minSlopeDeg) return zone.rock;
  if (at.elevationM !== undefined && (zone.snow || zone.alpine)) {
    const lift = (positionHash(at.x, at.z, 4441) - .5) * 160;
    if (zone.snow && zone.snowAboveM !== undefined && at.elevationM > zone.snowAboveM + lift && slope < (zone.snowMaxSlopeDeg ?? 38) + noise) return zone.snow;
    if (zone.alpine && zone.alpineAboveM !== undefined && at.elevationM > zone.alpineAboveM + lift) return slope > zone.rockSlopeDeg - 8 + noise ? zone.rock : zone.alpine;
  }
  if (slope > zone.rockSlopeDeg + noise) return zone.rock;
  if (zone.verge && beyondRoadM < zone.verge.reachM) return zone.verge.material;
  if (zone.talus && zone.talusSlopeDeg !== undefined && slope > zone.talusSlopeDeg + noise) return zone.talus;
  if (zone.northFacing && slope > (zone.northFacingMinSlopeDeg ?? 0)) {
    const horizontal = Math.hypot(normal.x, normal.z);
    if (horizontal > 1e-6 && normal.z / horizontal > NORTH_SHARE) return zone.northFacing;
  }
  if (zone.patches && slope < PATCH_MAX_SLOPE_DEG + noise && beyondRoadM > zone.patches.beyondM) return patchMaterialAt(zone.patches, at.x, at.z);
  return zone.base;
}

/**
 * Splits a tile's terrain triangles (tile-anchored positions) into index lists per ground
 * material. `interval` is the tile's chainage range, used to bound the route search; `planting`
 * is what stands beside the road there, for scenery whose ground follows it (`underPlanting`).
 */
export function groundCoverGroups(spec: ScenerySpec, route: WorldRoute, positions: ArrayLike<number>, indices: ArrayLike<number>, anchor: Readonly<Vec3>, interval: readonly [number, number], planting?: VegetationSpec): GroundGroups {
  const count = positions.length / 3, chainage = new Float64Array(count), lateral = new Float64Array(count), roadY = new Float64Array(count), width = new Float64Array(count), roadH = new Float64Array(count);
  // How far each vertex lies beyond the road's outer edge, for the zones that keep the roadside clear of fields.
  const beyond = hasPatches(spec) ? new Float64Array(count) : null;
  const middle = (interval[0] + interval[1]) / 2, radius = (interval[1] - interval[0]) / 2 + 900;
  for (let v = 0; v < count; v++) {
    const p = route.project(positions[v * 3]! + anchor.x, positions[v * 3 + 2]! + anchor.z, middle, radius);
    chainage[v] = p.chainage; lateral[v] = p.lateral; roadY[v] = p.sample.y; width[v] = p.sample.width; roadH[v] = p.sample.height;
    if (beyond) beyond[v] = p.lateral < 0 && route.hasOppositeCarriageway(p.chainage) ? oppositeAt(route, p.chainage, p.sample.width).vergeOuterM - p.lateral : Math.abs(p.lateral) - p.sample.width / 2;
  }
  const groups: GroundGroups = {};
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = indices[t]!, b = indices[t + 1]!, c = indices[t + 2]!;
    const ax = positions[a * 3]!, ay = positions[a * 3 + 1]!, az = positions[a * 3 + 2]!;
    const e1x = positions[b * 3]! - ax, e1y = positions[b * 3 + 1]! - ay, e1z = positions[b * 3 + 2]! - az;
    const e2x = positions[c * 3]! - ax, e2y = positions[c * 3 + 1]! - ay, e2z = positions[c * 3 + 2]! - az;
    let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    const length = Math.hypot(nx, ny, nz);
    let key: string;
    if (length < 1e-9) key = zoneAt(spec, chainage[a]!, 0).base;
    else {
      if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const x = (ax + positions[b * 3]! + positions[c * 3]!) / 3 + anchor.x, z = (az + positions[b * 3 + 2]! + positions[c * 3 + 2]!) / 3 + anchor.z;
      const y = (ay + positions[b * 3 + 1]! + positions[c * 3 + 1]!) / 3 + anchor.y;
      const aboveRoadM = y - (roadY[a]! + roadY[b]! + roadY[c]!) / 3;
      key = groundMaterialAt(spec, {
        chainage: (chainage[a]! + chainage[b]! + chainage[c]!) / 3, lateralM: (lateral[a]! + lateral[b]! + lateral[c]!) / 3,
        aboveRoadM, halfWidthM: (width[a]! + width[b]! + width[c]!) / 6, x, z,
        elevationM: (roadH[a]! + roadH[b]! + roadH[c]!) / 3 + aboveRoadM,
        ...(beyond ? { beyondRoadM: (beyond[a]! + beyond[b]! + beyond[c]!) / 3 } : {}),
      }, { x: nx / length, y: ny / length, z: nz / length }, planting);
    }
    (groups[key] ??= []).push(a, b, c);
  }
  return groups;
}
