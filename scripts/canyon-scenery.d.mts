// Types for scripts/canyon-scenery.mjs, so the tests can call it with checking.
export const ROOT: string;
export const DEFAULT_SPEC: string;
export const SCHEMA: string;
export const GROUND_TEXTURES: readonly string[];
export const RIVER_STATION_M: number;
export const ROAD_CLEARANCE_M: number;
export const FIELD_GRID_M: number;
export function generatedPath(specPath: string): string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function loadJson(path: string): any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function validateScenery(spec: any, route: any): string[];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function sceneryBody(spec: any, manifestSha: string): any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function manifestSha(spec: any): string;
export function fillLevel(section: number[][], width: number): { level: number; floor: number; channel: number; edge: boolean };
export function sceneryIsCurrent(specPath?: string): { ok: boolean; errors: string[] };
