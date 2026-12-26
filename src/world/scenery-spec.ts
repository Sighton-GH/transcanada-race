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

/**
 * Several grounds side by side on the gentle land away from the road: farm fields, or the
 * patchwork of moss, open rock and litter of wild country (the sections beyond Banff).
 */
export interface GroundPatches {
  /** 'fields': rectangles on a grid of the section's frame. 'wild': irregular patches. */
  kind: 'fields' | 'wild';
  /** Fields: size east and north, multiples of FIELD_GRID_M so their borders follow the ground
   * mesh's own cell edges. Wild: the rough size of a patch (both numbers the same). */
  sizeM: readonly [number, number];
  /** Nearer than this to the outer edge of the road (either carriageway) the zone's base stays. */
  beyondM: number;
  /** Share of each ground material, as relative weights. */
  materials: Readonly<Record<string, number>>;
}
/** The ground mesh's largest cell (src/world/corridor-ground.ts splits every 256 m root cell). */
export const FIELD_GRID_M = 128;

/** How one kind of country is covered: base ground, rock on steep faces, scree below them. */
export interface GroundZone {
  label: string;
  /** Material of gentle and moderate slopes. */
  base: string;
  /** Material of slopes that face north (cooler, moister), when it differs from `base`. */
  northFacing?: string;
  /** Slopes gentler than this keep `base` whatever they face, degrees. */
  northFacingMinSlopeDeg?: number;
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
  /** Fields or wild patches in place of `base` on gentle ground away from the road. */
  patches?: GroundPatches;
  /** The cleared strip along the road (grass and weeds before the forest begins): its material as
   * far as `reachM` from the outer edge of the road, except where the ground is rock. */
  verge?: { readonly material: string; readonly reachM: number };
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

/**
 * Ground that follows what is planted on it. A zone covers both sides of the road for kilometres,
 * while forest and fields change every few hundred metres and from side to side; near the road
 * the planting profile there (mapped land use where it is known) picks the zone instead, so that
 * litter lies under trees and grass on the clearings.
 */
export interface GroundUnderPlanting {
  /** As far as this from the outer edge of the road, metres (about a fifth more or less from patch to patch). */
  reachM: number;
  /** Zone by planting profile; ground under any other profile keeps the stretch's zone. */
  zones: Readonly<Record<string, string>>;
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
  /** Only the sections beyond Banff have it. */
  underPlanting?: GroundUnderPlanting;
  rivers: readonly RiverRun[];
  /** Derived by the generator from the streamed terrain, one entry per river run. */
  riverLevels: readonly RiverLevels[];
  /** Station spacing of riverLevels, metres. */
  riverStationM: number;
  /** SHA-256 of the streaming manifest the levels were derived from. */
  derivedFrom: string;
}
