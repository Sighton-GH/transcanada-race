export const ROOT: string;
export const DEFAULT_CONFIG: string;
export const MAP_SCHEMA: string;
export const QUANTUM: number;
export const ROAD_CLASSES: readonly string[];
export type LonLat = [number, number];
export function simplify(points: LonLat[], toleranceM: number): LonLat[];
export function encode(points: LonLat[]): number[];
export function chain(pieces: LonLat[][]): LonLat[][];
export function municipalityName(official: string): { name: string; kind: string };
export function labelPoint(rings: LonLat[][]): LonLat;
export interface MapCounts { water: number; waterVertices: number; roads: number; roadVertices: number; areas: number; places: number }
/** Refuses a delta-coded coordinate list that is not whole points, or is shorter than `minimumPoints`. */
export function assertCodedPairs(label: string, coded: readonly number[], skip?: number, minimumPoints?: number): readonly number[];
/** Refuses an asset whose coordinate lists the game's decoder would silently shorten. */
export function assertMapShape(data: { roads: number[][]; areas: readonly { label: number[]; rings: number[][] }[]; places: readonly { at: number[] }[]; water: number[][] }): void;
/** Water rings of an Overpass response: closed water ways and the outer rings of water multipolygons. */
export function waterRings(elements: readonly { type?: string; tags?: Record<string, string>; geometry?: readonly { lon: number; lat: number }[]; members?: readonly { type: string; role?: string; geometry?: readonly { lon: number; lat: number }[] }[] }[]): LonLat[][];
export function buildMap(configPath?: string): { config: unknown; text: string; file: string; module: string; counts: MapCounts };
export function run(command: 'build' | 'check', configPath?: string): MapCounts;
