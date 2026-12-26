// Types for scripts/vegetation-stretches.mjs, so the tests can call it with checking.
export interface VegetationRouteFile { id: string; points: { chainage: number; structure?: string }[] }
export const ROOT: string;
export const DEFAULT_SPEC: string;
export const SCHEMA: string;
export const TREE_SPECIES: readonly string[];
export const ARRANGEMENTS: readonly string[];
export const MAX_OFFSET_M: number;
export function generatedPath(specPath: string): string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function validateVegetation(spec: any, route: VegetationRouteFile): string[];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function vegetationBody(spec: any): any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function renderModule(spec: any, specPath: string): string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function loadJson(path: string): any;
export function vegetationIsCurrent(specPath?: string): { ok: boolean; errors: string[] };
