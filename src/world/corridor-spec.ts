/**
 * Shape of a corridor specification: the lane counts, medians and other-direction
 * carriageway for one packaged route. The source of truth is a JSON file under
 * tools/corridor/; scripts/corridor-sections.mjs validates it and writes the matching
 * module under src/world/generated/. Edit the JSON, never the generated module.
 */

/** One stretch where the packaged width under-counts the through lanes each way. */
export interface LaneSection {
  fromM: number;
  toM: number;
  /** Through lanes in the direction of travel (auxiliary and exit lanes are not counted). */
  lanes: number;
  place: string;
  /** What the count was checked against, in words, for people reading the data. */
  evidence: string;
  /** OpenStreetMap way ids the count was read from, when it came from OSM. */
  osmWays?: readonly number[];
}

/** A stretch where the other direction's carriageway is not drawn. */
export interface OppositeExclusion { fromM: number; toM: number; reason: string }

/** Median kinds the renderer can build. */
export type MedianKind = 'concrete-barrier';

/** Water surface tone: silty river, clearer stream or sea water. */
export type WaterTone = 'silty' | 'clear' | 'sea';

/**
 * A bridge over water. The water surface is drawn as a level plane under the bridge; the
 * terrain model (MRDEM) already holds the flattened water surface of large rivers and the
 * plane shows where the ground is lower. Small creeks in ravines the 30 m terrain cannot
 * resolve get a channel carved below the water level (`carveM`).
 */
export interface WaterCrossing {
  name: string;
  /** The bridge (structure) span on the route. */
  fromM: number;
  toM: number;
  /** Where the water itself lies under the bridge. */
  waterFromM: number;
  waterToM: number;
  /** Water surface height, CGVD2013 metres. */
  levelCGVD2013M: number;
  /** Geoid height (WGS84 ellipsoidal minus CGVD2013) at the crossing, from the route tiles. */
  geoidM: number;
  /** How far the water plane reaches either side of the road. */
  halfWidthM: number;
  /** Terrain lower than level + carveM inside the water span is cut below the water (0: none). */
  carveM: number;
  tone: WaterTone;
  evidence: string;
  status: 'modelled' | 'checked';
  /** Length of the navigation span, centred on the water, that has no piers (modelled). */
  clearSpanM?: number;
}

export interface CorridorSpec {
  routeId: string;
  /** Lane count used where no section applies and the packaged width is narrower. */
  minLanesEachWay: number;
  /** Length over which a lane is added or dropped. */
  laneTaperM: number;
  laneSections: readonly LaneSection[];
  median: { kind: MedianKind; status: 'modelled' | 'checked'; note: string };
  /** Bridges over rivers and the sea. */
  waterCrossings: readonly WaterCrossing[];
  opposite: { status: 'modelled' | 'checked'; note: string; exclusions: readonly OppositeExclusion[] };
  /** When the evidence was last reviewed, YYYY-MM. */
  checked: string;
  licences: readonly string[];
}
