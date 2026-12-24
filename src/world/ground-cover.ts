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
 * - Away from the road (from HILLSIDE_FROM_M) a face belongs to the hillside, whose look is worked out
 *   pixel by pixel (src/render/land-shader.ts). Up to HILLSIDE_UNDER_M it is drawn on top of the near
 *   ground, which shows where the hillside begins raggedly. Beyond HILL_WIDE_FROM_M the far mountains
 *   (src/render/mountains.ts) stand in for it wherever they are drawn.
 * The result is visual only: collision uses the tile's own terrain lease unchanged.
 */
import type { Vec3 } from './geodesy';
import type { WorldRoute } from './route';
import type { ScenerySpec } from './scenery-spec';
import { positionHash, zoneAt } from './canyon-scenery';
import { onLinkPavement } from './road-links';

const DEG = 180 / Math.PI;
/** Aspect test: the face's downhill direction points north when its north share exceeds this. */
const NORTH_SHARE = .35;
/** Ground this near a mapped ramp or road was put there with it. */
const BANK_M = 11;

/** Metres from the pavement at which the hillside begins, up to which the near ground is drawn under it, and beyond which the far mountains take its place. */
export const HILLSIDE_FROM_M = 40, HILLSIDE_UNDER_M = 150, HILL_WIDE_FROM_M = 820;
/** Ground groups drawn as hillside, and the coastal ground of a section without a scenery file. */
export const HILL = 'hill', HILL_WIDE = 'hill-wide', COAST_GROUND = 'coast-ground';
/** Height above the ellipsoid less height above the sea along Highway 1, near enough for a tree line. */
export const GEOID_M = -16;

export interface GroundGroups { [material: string]: number[] }

/** The material of one face (centroid in local coordinates, unit upward normal). */
export function groundMaterialAt(spec: ScenerySpec, at: { chainage: number; lateralM: number; aboveRoadM: number; halfWidthM: number; x: number; z: number; elevationM?: number }, normal: Readonly<Vec3>): string {
  const zone = zoneAt(spec, at.chainage, positionHash(at.x, at.z, 17));
  const slope = Math.acos(Math.min(1, Math.max(-1, normal.y))) * DEG, noise = (positionHash(at.x, at.z, 911) - .5) * 6;
  const cuts = spec.roadCuts;
  if (Math.abs(at.lateralM) < at.halfWidthM + cuts.reachM && at.aboveRoadM > cuts.minHeightAboveRoadM && slope > cuts.minSlopeDeg) return zone.rock;
  if (at.elevationM !== undefined && (zone.snow || zone.alpine)) {
    const lift = (positionHash(at.x, at.z, 4441) - .5) * 160;
    if (zone.snow && zone.snowAboveM !== undefined && at.elevationM > zone.snowAboveM + lift && slope < (zone.snowMaxSlopeDeg ?? 38) + noise) return zone.snow;
    if (zone.alpine && zone.alpineAboveM !== undefined && at.elevationM > zone.alpineAboveM + lift) return slope > zone.rockSlopeDeg - 8 + noise ? zone.rock : zone.alpine;
  }
  if (slope > zone.rockSlopeDeg + noise) return zone.rock;
  if (zone.talus && zone.talusSlopeDeg !== undefined && slope > zone.talusSlopeDeg + noise) return zone.talus;
  if (zone.northFacing && slope > (zone.northFacingMinSlopeDeg ?? 0)) {
    const horizontal = Math.hypot(normal.x, normal.z);
    if (horizontal > 1e-6 && normal.z / horizontal > NORTH_SHARE) return zone.northFacing;
  }
  return zone.base;
}

/** A bank within this of the highway's pavement and no higher or deeper than that is one kind of ground. */
const LOW_BANK_WITHIN_M = 16, LOW_BANK_M = 2.5;

/**
 * Splits a tile's terrain triangles (tile-anchored positions) into index lists per ground
 * material. `interval` is the tile's chainage range, used to bound the route search.
 */
export function groundCoverGroups(spec: ScenerySpec | undefined, route: WorldRoute, positions: ArrayLike<number>, indices: ArrayLike<number>, anchor: Readonly<Vec3>, interval: readonly [number, number]): GroundGroups {
  const count = positions.length / 3, chainage = new Float64Array(count), lateral = new Float64Array(count), roadY = new Float64Array(count), width = new Float64Array(count), roadH = new Float64Array(count);
  const middle = (interval[0] + interval[1]) / 2, radius = (interval[1] - interval[0]) / 2 + 900;
  for (let v = 0; v < count; v++) {
    const p = route.project(positions[v * 3]! + anchor.x, positions[v * 3 + 2]! + anchor.z, middle, radius);
    chainage[v] = p.chainage; lateral[v] = p.lateral; roadY[v] = p.sample.y; width[v] = p.sample.width; roadH[v] = p.sample.height;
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
    if (length < 1e-9) key = spec ? zoneAt(spec, chainage[a]!, 0).base : COAST_GROUND;
    else {
      if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const x = (ax + positions[b * 3]! + positions[c * 3]!) / 3 + anchor.x, z = (az + positions[b * 3 + 2]! + positions[c * 3 + 2]!) / 3 + anchor.z;
      const y = (ay + positions[b * 3 + 1]! + positions[c * 3 + 1]!) / 3 + anchor.y;
      const aboveRoadM = y - (roadY[a]! + roadY[b]! + roadY[c]!) / 3;
      const beside = Math.abs(lateral[a]! + lateral[b]! + lateral[c]!) / 3 - (width[a]! + width[b]! + width[c]!) / 6;
      const outer = Math.max(...[a, b, c].map(v => Math.abs(lateral[v]!) - width[v]! / 2));
      if (outer > HILLSIDE_FROM_M) (groups[beside > HILL_WIDE_FROM_M ? HILL_WIDE : HILL] ??= []).push(a, b, c);
      if (beside > HILLSIDE_UNDER_M) continue;
      const place = {
        chainage: (chainage[a]! + chainage[b]! + chainage[c]!) / 3, lateralM: (lateral[a]! + lateral[b]! + lateral[c]!) / 3,
        aboveRoadM, halfWidthM: (width[a]! + width[b]! + width[c]!) / 6, x, z,
        elevationM: (roadH[a]! + roadH[b]! + roadH[c]!) / 3 + aboveRoadM,
      };
      key = !spec ? COAST_GROUND : groundMaterialAt(spec, place, { x: nx / length, y: ny / length, z: nz / length });
      // The banks and bridge ends of the roads beside the highway are earth with one kind of grass on it, however steep.
      // So is the low bank right beside the highway: single steep faces of another ground there show as loose triangles.
      if (spec && key !== COAST_GROUND && (beside < LOW_BANK_WITHIN_M && Math.abs(aboveRoadM) < LOW_BANK_M || onLinkPavement(route, place.chainage, place.lateralM, BANK_M))) key = groundMaterialAt(spec, { ...place, aboveRoadM: 0 }, { x: 0, y: 1, z: 0 });
    }
    (groups[key] ??= []).push(a, b, c);
  }
  return groups;
}
