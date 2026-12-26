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
export function manitobaMunicipality(official: string): { official: string; name: string; kind: string };
export function labelPoint(rings: LonLat[][]): LonLat;
export interface MapCounts { roads: number; roadVertices: number; areas: number; places: number }
export interface MapFile { id: string; text: string; sha256: string; bytes: number; sources: readonly string[]; counts: MapCounts; file: string }
export function buildMap(configPath?: string): { config: unknown; files: MapFile[]; module: string };
/** Counts by file id. */
export function run(command: 'build' | 'check', configPath?: string): Record<string, MapCounts>;
