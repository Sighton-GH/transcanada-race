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

export interface CorridorSpec {
  routeId: string;
  /** Lane count used where no section applies and the packaged width is narrower. */
  minLanesEachWay: number;
  /** Length over which a lane is added or dropped. */
  laneTaperM: number;
  laneSections: readonly LaneSection[];
  median: { kind: MedianKind; status: 'modelled' | 'checked'; note: string };
  opposite: { status: 'modelled' | 'checked'; note: string; exclusions: readonly OppositeExclusion[] };
  /** When the evidence was last reviewed, YYYY-MM. */
  checked: string;
  licences: readonly string[];
}
