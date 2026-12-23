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

/** A stretch whose left-most lane, in both directions, is a high-occupancy (HOV) lane. It is one of the lanes of the lane section there. */
export interface HovSection {
  fromM: number;
  toM: number;
  /** People a vehicle needs aboard, as signed. */
  occupants: number;
  place: string;
  evidence: string;
  sources?: readonly string[];
  status: 'modelled' | 'checked';
}

/** A stretch where the other direction's carriageway is not drawn. */
export interface OppositeExclusion { fromM: number; toM: number; reason: string }

/** Median kinds the renderer can build. The corridor default (`median.kind`) is always a
 * concrete barrier; other kinds are listed by stretch in `medianSections`. */
export type MedianKind = 'concrete-barrier';
/** Median of one stretch: a concrete barrier between the inside shoulders, a sunken grass
 * median (optionally with a cable barrier along it), or a grass median with a double-sided
 * steel W-beam guardrail down its middle. */
export type MedianSectionKind = 'concrete-barrier' | 'grass' | 'w-beam';
/** Barrier standing in a grass median. */
export type GrassMedianBarrier = 'none' | 'cable';
/**
 * A stretch whose median differs from the corridor default. `widthM` is measured between
 * the inside paved edges of the two carriageways; the other direction moves out to match,
 * spreading the change over `medianTaperM` beyond each end (unless the next section touches).
 */
export interface MedianSection {
  fromM: number;
  toM: number;
  kind: MedianSectionKind;
  widthM: number;
  /** Grass medians only: what stands in the grass. */
  barrier?: GrassMedianBarrier;
  place: string;
  /** What the median type was checked against, in words. */
  evidence: string;
  /** Where the evidence came from (page titles or source names; no copied text). */
  sources?: readonly string[];
  status: 'modelled' | 'checked';
}
/** Outside (right of travel) roadside of one stretch. `open`: a paved shoulder running out to
 * a ditch, fence or field, with no guardrail except on bridges. */
export type RoadsideKind = 'open';
export interface RoadsideSection {
  fromM: number;
  toM: number;
  outside: RoadsideKind;
  place: string;
  evidence: string;
  sources?: readonly string[];
  status: 'modelled' | 'checked';
}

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
  /** Stretches with an HOV lane on the left. */
  hovSections?: readonly HovSection[];
  median: { kind: MedianKind; status: 'modelled' | 'checked'; note: string };
  /** Length over which the median widens or narrows beyond a median section's ends. */
  medianTaperM?: number;
  /** Stretches whose median differs from `median.kind` (see docs/CORRIDOR-TOOLS.md). */
  medianSections?: readonly MedianSection[];
  /** Stretches whose outside roadside is open (no guardrail except on bridges). */
  roadsideSections?: readonly RoadsideSection[];
  /** Bridges over rivers and the sea. */
  waterCrossings: readonly WaterCrossing[];
  opposite: { status: 'modelled' | 'checked'; note: string; exclusions: readonly OppositeExclusion[] };
  /** When the evidence was last reviewed, YYYY-MM. */
  checked: string;
  licences: readonly string[];
  /** Interchanges and overpasses (ramps, crossroad bridges); see docs/CORRIDOR-TOOLS.md. */
  interchangeDefaults?: InterchangeDefaults;
  interchanges?: readonly InterchangeSpec[];
}

/** Which carriageway a ramp leaves or joins: the route's own direction or the other one. */
export type RampCarriageway = 'with' | 'against';
/** One ramp of an interchange. The gore is where the ramp lane separates from (or joins) the through lanes. */
export interface RampSpec {
  carriageway: RampCarriageway;
  kind: 'off' | 'on';
  /** Route chainage of the gore (the painted nose where the lane lines part). */
  goreM: number;
  /** Parallel deceleration or acceleration lane before the taper; defaults from interchangeDefaults. */
  parallelM?: number;
}
/** How a ramp layout is drawn. Loops and parclos are not drawn yet; see docs/CORRIDOR-TOOLS.md. */
export type InterchangeType = 'diamond' | 'half-diamond' | 'overpass';
export interface InterchangeSpec {
  id: string;
  /** Exit number as signed, or '' for a crossing with no ramps. */
  exit: string;
  name: string;
  /** Route chainage where the crossroad's centreline crosses the highway. */
  chainageM: number;
  type: InterchangeType;
  /** The crossroad passes over Highway 1 (the only crossing drawn so far). */
  crossing: 'over';
  ramps: readonly RampSpec[];
  status: 'modelled' | 'checked';
  evidence: string;
}
/** Dimensions shared by every interchange of a corridor (all modelled from typical BC practice). */
export interface InterchangeDefaults {
  /** Linear taper at the start of a deceleration lane or the end of an acceleration lane. */
  taperM: number;
  decelParallelM: number;
  accelParallelM: number;
  /** Outward distance from the through lanes' outside edge line to a ramp lane's inside edge at the crossroad. */
  terminalOffsetM: number;
  /** Clear height from the highway pavement to the underside of a crossroad bridge. */
  clearanceM: number;
  /** Bridge depth from the deck surface to the underside of the girders. */
  deckDepthM: number;
  crossroadLanes: number;
}

/*
 * Optional, data-only parts of a corridor file (added for the Hope-Calgary survey). Nothing in
 * the renderer reads them yet; they carry the surveyed road so later work and audits can.
 * Every item says whether it was checked against a source or modelled, what the evidence is,
 * and the day it was last checked. Positions are chainage metres in the file's frame; the
 * generated module adds latitude and longitude so items can be projected onto any route.
 */

export type SurveyStatus = 'checked' | 'modelled';

/** A WGS84 position the generator computed from the frame for one chainage. */
export interface CorridorGeo { lat: number; lon: number }

interface Surveyed { evidence: string; status: SurveyStatus; /** YYYY-MM-DD */ checked: string }
interface Span extends Surveyed { fromM: number; toM: number; geo?: { from: CorridorGeo; to: CorridorGeo } }
interface Spot extends Surveyed { atM: number; geo?: CorridorGeo }

/** Where chainage comes from when no packaged route exists yet. */
export interface CorridorFrame {
  kind: 'national-candidate';
  /** The national route candidate file the chainage is measured along. */
  file: string;
  /** Chainage 0: the nearest candidate vertex to this point. */
  start: { lat: number; lon: number; note: string };
  lengthM: number;
  note: string;
}

export type CarriagewayLayout = 'two-lane' | 'four-lane-undivided' | 'four-lane-divided' | 'freeway' | 'urban-arterial';
export type SurveyMedian = 'none' | 'painted' | 'concrete-barrier' | 'cable-barrier' | 'grass' | 'unknown';
export interface Carriageway extends Span { layout: CarriagewayLayout; lanesEachWay: number; median: SurveyMedian; place: string }
export interface AuxiliaryLane extends Span { totalLanes: number; kind: 'passing-lane' | 'passing-lanes-both-ways' | 'climbing-lane' }
export type StructureKind = 'bridge' | 'tunnel' | 'snowshed' | 'wildlife-overpass' | 'underpass';
export interface CorridorStructure extends Span { kind: StructureKind; name: string; nrnStructureId?: string; osmWays?: readonly number[] }
export interface MountainPass extends Spot { name: string; elevationM: number }
/** Average grade over the span, positive uphill in the direction of travel (towards Calgary). */
export interface GradeSection extends Span { percent: number; name: string }
export interface Junction extends Spot { name: string; kind: 'interchange' | 'at-grade' | 'signalized'; exit?: string }
export interface WildlifeMeasure extends Span { kind: 'fence-and-crossings' | 'fence'; name: string }
export interface SpeedLimit extends Span { kmh: number }
export interface FuelStop extends Spot { community: string }
export interface FuelGap { fromM: number; toM: number; note: string; status: SurveyStatus; checked: string }
export type SceneryZone = 'coastal-rainforest' | 'canyon-transition' | 'dry-interior' | 'dry-interior-grassland' | 'interior-douglas-fir'
  | 'interior-wet-belt' | 'subalpine' | 'montane-trench' | 'montane-canyon' | 'montane' | 'foothills-parkland' | 'prairie-urban';
export interface SceneryBand extends Span { zone: SceneryZone; vegetation: string }

/** The optional survey parts; present only in files that have them. */
export interface CorridorSurvey {
  frame?: CorridorFrame;
  carriageways?: readonly Carriageway[];
  auxiliaryLanes?: readonly AuxiliaryLane[];
  structures?: readonly CorridorStructure[];
  passes?: readonly MountainPass[];
  grades?: readonly GradeSection[];
  junctions?: readonly Junction[];
  wildlife?: readonly WildlifeMeasure[];
  speedLimits?: readonly SpeedLimit[];
  fuel?: readonly FuelStop[];
  fuelGaps?: readonly FuelGap[];
  scenery?: readonly SceneryBand[];
}

/** A corridor file with any survey parts it carries. */
export type SurveyedCorridorSpec = CorridorSpec & CorridorSurvey;
