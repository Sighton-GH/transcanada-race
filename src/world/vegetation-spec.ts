/**
 * Shape of a roadside vegetation specification: which kind of planting stands beside each
 * stretch of a packaged route, on each side, and where no tree may stand (water under
 * bridges). The source of truth is a JSON file under tools/vegetation/;
 * scripts/vegetation-stretches.mjs validates it and writes the matching module under
 * src/world/generated/. Edit the JSON, never the generated module.
 */

/** Roadside tree species that have their own foliage card (src/render/coastal-foliage.ts). */
export const TREE_SPECIES = [
  'western-red-cedar', 'douglas-fir', 'veteran-red-cedar', 'western-hemlock',
  'bigleaf-maple', 'black-cottonwood', 'red-alder', 'lombardy-poplar',
  'ponderosa-pine', 'big-sagebrush',
  'engelmann-spruce', 'subalpine-fir', 'lodgepole-pine', 'trembling-aspen', 'paper-birch',
] as const;
export type TreeSpecies = typeof TREE_SPECIES[number];

/**
 * How one layer of trees is laid out beside the road.
 * - `scatter`: single trees, more of them near the road when `nearBias` is above 1.
 * - `clumps`: groups (farmstead shelter, woodlot remnants, park plantings).
 * - `rows-across`: field-boundary hedgerows running away from the road.
 * - `row-along`: a broken line of trees parallel to the road (fence line, right-of-way edge).
 */
export type LayerArrangement = 'scatter' | 'clumps' | 'rows-across' | 'row-along';

export interface VegetationLayer {
  arrangement: LayerArrangement;
  /** Trees per kilometre on one side, before ground checks (slope, water, pavement) drop some. */
  perKm: number;
  /** Distance band beyond the outer verge edge, metres. */
  offsetM: readonly [number, number];
  /** Above 1 crowds trees toward the near edge of the band (scatter only). */
  nearBias?: number;
  /** Relative weights of species in this layer. */
  species: Partial<Record<TreeSpecies, number>>;
  /** Multiplies each species' height range (young or pruned planting below 1). */
  heightScale?: number;
  /** Trees in one clump (clumps). */
  clumpSize?: readonly [number, number];
  /** Radius of a clump, metres (clumps). */
  clumpRadiusM?: number;
  /** Mean spacing of trees along a row, metres (rows). */
  rowSpacingM?: number;
  /** Share of row positions left empty (rows). */
  rowGaps?: number;
}

export interface VegetationProfile {
  label: string;
  layers: readonly VegetationLayer[];
}

/** A stretch of route with one profile on each side (left/right of the direction of travel). */
export interface VegetationStretch {
  fromM: number;
  toM: number;
  left: string;
  right: string;
  place: string;
  /** What the choice rests on, in words, for people reading the data. */
  evidence: string;
}

/** Open water crossed by the route: no tree stands between fromM and toM, out to halfWidthM. */
export interface WaterSpan {
  fromM: number;
  toM: number;
  name: string;
  halfWidthM: number;
  evidence: string;
}

/**
 * A run of route where mapped land use (OpenStreetMap, scripts/osm/build-roadside.mjs) picks
 * the profile on one side instead of the modelled stretch.
 */
export interface VegetationOverride {
  readonly fromM: number;
  readonly toM: number;
  /** -1 left, 1 right of the direction of travel. */
  readonly side: -1 | 1;
  readonly profile: string;
}

export interface VegetationSpec {
  routeId: string;
  status: 'modelled' | 'checked';
  /** When the evidence was last reviewed, YYYY-MM. */
  checked: string;
  licences: readonly string[];
  /** Species heights in metres at maturity, as planted beside this route (every species the profiles use). */
  heightsM: Partial<Record<TreeSpecies, readonly [number, number]>>;
  profiles: Record<string, VegetationProfile>;
  stretches: readonly VegetationStretch[];
  waterSpans: readonly WaterSpan[];
  /** Mapped land use per side, where it is known; elsewhere the stretch decides. */
  overrides?: readonly VegetationOverride[];
}
