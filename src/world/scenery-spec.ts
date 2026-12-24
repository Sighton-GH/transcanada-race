/**
 * Shape of a canyon scenery specification: which ground covers the terrain beside each stretch
 * of a packaged route (by slope, aspect and road cuts), and where a river runs beside the road.
 * The source of truth is a JSON file under tools/scenery/; scripts/canyon-scenery.mjs validates
 * it, derives the river water levels from the route's own streamed terrain and writes the
 * matching module under src/world/generated/. Edit the JSON, never the generated module.
 */

/** Scanned textures a ground material may reuse (src/render/material-assets.ts). */
export const GROUND_TEXTURES = ['forrest_ground_01', 'gravel_ground_01'] as const;
export type GroundTexture = typeof GROUND_TEXTURES[number];

/** One ground material: a scanned texture, its physical repeat and a linear albedo tint. */
export interface GroundMaterial {
  label: string;
  texture: GroundTexture;
  /** Width of one texture repeat on the ground, metres. */
  repeatM: number;
  /** Linear albedo multiplier applied to the texture (1 = unchanged). */
  tint: readonly [number, number, number];
}

/** How one kind of country is covered: base ground, rock on steep faces, scree below them. */
export interface GroundZone {
  label: string;
  /** Material of gentle and moderate slopes. */
  base: string;
  /** Material of slopes that face north (cooler, moister), when it differs from `base`. */
  northFacing?: string;
  /** Slopes gentler than this keep `base` whatever they face, degrees. */
  northFacingMinSlopeDeg?: number;
  /** Slope from which a road cut in this zone is bare rock, where it differs from the section's `roadCuts.minSlopeDeg`: the cuts through the Kamloops hills are earth. */
  cutSlopeDeg?: number;
  /** Material of exposed rock (steep faces and road cuts). */
  rock: string;
  /** Faces steeper than this are rock, degrees (a few degrees of noise are added per face). */
  rockSlopeDeg: number;
  /** Material of scree and talus between `talusSlopeDeg` and `rockSlopeDeg`. */
  talus?: string;
  talusSlopeDeg?: number;
  /** Ground above the tree line (alpine meadow and rock), from this height up, metres above the
   * WGS84 ellipsoid (about 15 to 20 m above sea level in the interior; a few tens of metres of noise per face). */
  alpine?: string;
  alpineAboveM?: number;
  /** Snow and ice from this height up on slopes gentler than `snowMaxSlopeDeg` (steeper faces stay rock). */
  snow?: string;
  snowAboveM?: number;
  snowMaxSlopeDeg?: number;
}

/** A stretch of route with one kind of country on both sides. */
export interface GroundStretch {
  fromM: number;
  toM: number;
  zone: string;
  place: string;
  evidence: string;
}

/** Cut faces beside the road: terrain above the road this close to it, and this steep, is bare rock. */
export interface RoadCutRule {
  reachM: number;
  minHeightAboveRoadM: number;
  minSlopeDeg: number;
}

export type RiverTone = 'silty' | 'clear';

/** A river beside the road on one side (or under the road at a crossing, side 0). */
export interface RiverRun {
  name: string;
  tone: RiverTone;
  fromM: number;
  toM: number;
  /** -1 left, 1 right of the direction of travel, 0 under a bridge (both sides). */
  side: -1 | 0 | 1;
  /** Half the width of open water, metres: the level is set so the valley holds this much water. */
  halfWidthM: number;
  evidence: string;
}

/** River water level along the route: chainage and WGS84 ellipsoidal height, or null where the
 * river is out of the terrain's reach or too close to the road's level to draw. */
export interface RiverLevels {
  name: string;
  side: -1 | 0 | 1;
  /** Lateral distance of the deepest ground (the channel) from the centreline, metres, per station. */
  stations: ReadonlyArray<readonly [chainage: number, heightM: number | null, channelM: number | null]>;
}

export interface ScenerySpec {
  routeId: string;
  status: 'modelled' | 'checked';
  checked: string;
  licences: readonly string[];
  /** Stretches blend into each other over this length, metres. */
  blendM: number;
  materials: Record<string, GroundMaterial>;
  zones: Record<string, GroundZone>;
  stretches: readonly GroundStretch[];
  roadCuts: RoadCutRule;
  rivers: readonly RiverRun[];
  /** Derived by the generator from the streamed terrain, one entry per river run. */
  riverLevels: readonly RiverLevels[];
  /** Station spacing of riverLevels, metres. */
  riverStationM: number;
  /** SHA-256 of the streaming manifest the levels were derived from. */
  derivedFrom: string;
}
