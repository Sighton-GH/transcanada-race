/**
 * What the game knows of the whole race road without loading it: written by the bake (src/race/bake.ts,
 * `npm run race:bake`) from every section's package, as src/race/generated/race-index.ts and two files under
 * assets/geodata/race, served from /world/race/.
 *
 * The index is part of the game's code and names every other file by its checksum, so a game never mixes
 * two versions of the road. Sections themselves (route package, tile list, planting, water) load as the
 * drive comes near them (src/app/race-section-store.ts).
 */
import type { Geodetic } from '../world/geodesy';
import type { NationalManifest } from '../world/national-data';
import type { JoinBend } from '../world/route-sections';
import type { RoutePackage } from '../world/route';
import type { ScenerySpec } from '../world/scenery-spec';
import type { SectionCorridorData } from '../world/section-registry';

/** A file of a section or of the race: `url` as its section's own folder names it (/world/...). */
export interface RaceFile { readonly url: string; readonly sha256: string; readonly bytes: number }
export interface RaceIndexSection {
  readonly routeId: string;
  /** Length of the section's own package, which may run on past the start of the next one. */
  readonly length: number;
  readonly startM: number;
  readonly endM: number;
  readonly offsetM: number;
  readonly nationalChainageOffsetM: number;
  /** Origin of the package's own frame, which its road is level in (WorldRoute.levelRise). */
  readonly origin: Readonly<Geodetic>;
  readonly route: RaceFile;
  /** The package's coarse elevation grid, which the ground beside its tiles runs out into. */
  readonly terrain: RaceFile;
  /** The package's own tile list. */
  readonly tiles: RaceFile;
  /** Planting, ground and land use (scripts/section-companions.mjs), and mapped water (scripts/section-water.mjs):
   * null for the sections up to Banff, which have theirs in the game's code, and while a section's file is not made yet. */
  readonly companions: RaceFile | null;
  readonly water: RaceFile | null;
  /** Carriageway facts (src/world/section-profile.ts). */
  readonly undivided: boolean;
  readonly dividedSpans?: ReadonlyArray<readonly [number, number]>;
  readonly undividedFromM?: number;
  readonly dividedTraffic?: boolean;
  /** Beyond Banff: opening and closing length of each divided span. */
  readonly openings?: ReadonlyArray<readonly [number, number]>;
  /** Width of the road before it where the two meet, which its own road starts with; null for the first. */
  readonly joinWidthM: number | null;
  /** How its start is bent onto the end of the section before it. */
  readonly joinBend: JoinBend | null;
}
export interface RaceIndex {
  readonly schema: 'tcr-race-index/1';
  readonly routeId: string;
  /** Identity of the whole joined road (joinedRouteHash): the one saves of this game carry. */
  readonly routeHash: string;
  readonly lengthM: number;
  /** The joined centreline (src/world/road-line.ts), compressed. */
  readonly line: RaceFile & { readonly contentBytes: number; readonly contentSha256: string };
  /** `RaceRoadFile`. */
  readonly road: RaceFile;
  readonly sections: readonly RaceIndexSection[];
}

/** /world/race/tiles-<sha16>.json. */
export interface RaceRoadFile {
  readonly schema: 'tcr-race-road/1';
  readonly title: string;
  readonly coverage: string;
  readonly attribution: readonly string[];
  readonly knownLimitations: readonly string[];
  /** The joined route package without its points. */
  readonly route: Omit<RoutePackage, 'points'>;
  /** Every tile of the road at joined chainage. */
  readonly manifest: NationalManifest;
  /** How many tiles each section has, in road order. */
  readonly tileCounts: readonly number[];
  /** Medians, open roadsides and traffic sides of the sections beyond Banff, by route id. */
  readonly corridors: Readonly<Record<string, SectionCorridorData>>;
  /** Every ground material the sections use, by its key. */
  readonly groundMaterials: ScenerySpec['materials'];
}
