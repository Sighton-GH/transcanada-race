// Types for scripts/corridor-sections.mjs, so the tests can call it with checking.
import type { LaneSection } from '../src/world/corridor-spec';

export interface RouteFile { id: string; origin: { lat: number; lon: number; height: number }; points: { lat: number; lon: number; chainage: number; width?: number; sourceId?: string; structure?: string }[] }
export interface SuggestedSection extends LaneSection { osmWays: number[] }
export interface OverpassSuggestion {
  routeId: string;
  matchedWays: number;
  laneSections: SuggestedSection[];
  against: SuggestedSection[];
  unmapped: { with: { fromM: number; toM: number }[]; against: { fromM: number; toM: number }[] };
}
export const ROOT: string;
export const DEFAULT_SPEC: string;
export const SCHEMA: string;
export const MAX_LANES: number;
export const MEDIAN_KINDS: readonly string[];
export const MEDIAN_SECTION_KINDS: readonly string[];
export const GRASS_MEDIAN_BARRIERS: readonly string[];
export const ROADSIDE_KINDS: readonly string[];
export const BARRIER_MEDIAN_GAP_M: number;
export const MEDIAN_WIDTHS: Readonly<Record<string, readonly [number, number]>>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function validateMedians(spec: any, route: RouteFile): string[];
export const WATER_TONES: readonly string[];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function waterLevelsFromTiles(spec: any, tilesDir: string): { name: string; fromM: number; toM: number; groundUnderRoadCGVD2013M: { min: number | null; p05: number | null; median: number | null }; suggestedLevelCGVD2013M: number | null; geoidM: number | null; current: { levelCGVD2013M: number; geoidM: number } }[];
export function generatedPath(specPath: string): string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function validateCorridor(spec: any, route: RouteFile): string[];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function renderModule(spec: any, specPath: string): string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function loadJson(path: string): any;
export function routeProjector(route: RouteFile, cellM?: number): (point: { lat: number; lon: number }) => { chainage: number; distance: number; lateral: number; heading: number; x: number; z: number } | null;
export function directionalLanes(tags: Record<string, string>): number | null;
export function lanesFromOverpass(route: RouteFile, overpass: { elements?: unknown[] }, options?: { binM?: number; minRunM?: number; maxOffsetM?: number; minLanes?: number; highways?: string[] }): OverpassSuggestion;
export function compareSections(current: readonly LaneSection[], suggested: readonly LaneSection[]): string[];
export function corridorIsCurrent(specPath?: string): { ok: boolean; errors: string[] };
