import type { OsmRoadsideIndex } from './osm-roadside';
import type { RoadsideSection } from './corridor-spec';
import type { ScenerySpec } from './scenery-spec';
import type { VegetationSpec } from './vegetation-spec';

/**
 * Data that belongs to one section of the race and is loaded with its package, by route id.
 *
 * The sections from Horseshoe Bay to Banff keep theirs in generated modules under
 * src/world/generated/, which are part of the game's own code. The forty sections beyond Banff
 * would make that code several times larger, so each carries its corridor data in its route
 * package and its planting, ground zones, roadside land use and water in files beside it
 * (scripts/section-companions.mjs, scripts/section-water.mjs). Whoever loads a section registers
 * them here, on the page and in the tile worker; the lookups by route id (medians.ts,
 * canyon-scenery.ts, hwy1-vegetation.ts, osm-roadside-routes.ts, section-water.ts) ask here after
 * their own tables.
 */

/** Corridor data of a route package built from its own survey (scripts/hwy1/surveyed-stage.mjs). */
export interface SectionCorridorData {
  readonly schema: 'tcr-section-corridor/1';
  /** The survey file it was built from. */
  readonly source: string;
  /** Width between the two carriageways' inside paved edges, [chainage, metres], linear between
   * entries. Narrow means a concrete barrier, wide a grass median. Empty on two-way road. */
  readonly medianGaps: readonly (readonly [number, number])[];
  /** Where the outside of the road has no guardrail. */
  readonly roadsideSections: readonly RoadsideSection[];
  /** Traffic drives on the divided carriageways inside the package's dividedSpans. */
  readonly dividedTraffic: boolean;
  /** How far out from the road the package's terrain reaches. */
  readonly groundReachM: number;
  /** Structures whose deck or roadway follows a height profile of its own. */
  readonly ownProfiles?: readonly { readonly name: string; readonly fromM: number; readonly toM: number }[];
}

/** world/companions-<sha16>.json of a section. */
export interface SectionCompanions {
  readonly schema: 'tcr-section-companions/1';
  readonly routeId: string;
  readonly vegetation: VegetationSpec;
  readonly scenery: ScenerySpec | null;
  readonly roadside: OsmRoadsideIndex;
}

export type WaterBodyTone = 'clear' | 'silty' | 'sea';
/** world/water-<sha16>.json of a section: water beside and under the road, as cells of a grid fixed
 * in the package's own frame (x east, z north). Cell (i, k) covers [i, i + 1) x [k, k + 1) times cellM. */
export interface SectionWaterFile {
  readonly schema: 'tcr-section-water/1';
  readonly routeId: string;
  readonly routeSha256: string;
  readonly cellM: number;
  readonly licences: readonly string[];
  readonly bodies: readonly {
    readonly tone: WaterBodyTone;
    readonly name?: string;
    /** Flat list of [i, k, mask, level]: `mask` has one bit per quarter-cell square (bit = 4 * row + column,
     * rows along z), `level` is the water surface in centimetres, WGS84 ellipsoidal. */
    readonly cells: readonly number[];
    /** Flat list of [i, k, count, level]: `count` cells wholly under water from (i, k) on along x. */
    readonly runs?: readonly number[];
  }[];
}

export interface SectionData {
  readonly corridor?: SectionCorridorData;
  readonly companions?: SectionCompanions;
  readonly water?: SectionWaterFile;
}

const sections = new Map<string, SectionData>();

/** Adds (or completes) what is known of a section. */
export function registerSection(routeId: string, data: SectionData): void {
  sections.set(routeId, { ...sections.get(routeId), ...data });
}
/** Forgets a section whose package is no longer in use. */
export function forgetSection(routeId: string): void { sections.delete(routeId); }

let materials: ScenerySpec['materials'] = {};
/** Every ground material the sections use, by key, known from the start (src/race/race-index.ts), so that a tile can be
 * drawn on a page that has not loaded its section itself. */
export function registerGroundMaterials(all: ScenerySpec['materials']): void { materials = all; }
export function groundMaterials(): ScenerySpec['materials'] { return materials; }

export function sectionData(routeId: string): SectionData | undefined { return sections.get(routeId); }
export function sectionCorridor(routeId: string): SectionCorridorData | undefined { return sections.get(routeId)?.corridor; }
export function sectionVegetation(routeId: string): VegetationSpec | undefined { return sections.get(routeId)?.companions?.vegetation; }
export function sectionScenery(routeId: string): ScenerySpec | undefined { return sections.get(routeId)?.companions?.scenery ?? undefined; }
export function sectionRoadside(routeId: string): OsmRoadsideIndex | undefined { return sections.get(routeId)?.companions?.roadside; }
export function sectionWater(routeId: string): SectionWaterFile | undefined { return sections.get(routeId)?.water; }
