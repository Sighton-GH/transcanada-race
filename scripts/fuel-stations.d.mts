// Types for scripts/fuel-stations.mjs, so the tests can call it with checking.
import type { FuelStation } from '../src/world/fuel-stations';
import type { RouteFile } from './corridor-sections.mjs';

export const DEFAULT_STATIONS: string;
export const STATION_SCHEMA: string;
export const MIN_SPACING_M: number;
export const MAX_PROJECTION_M: number;
export function generatedStationsPath(specPath: string): string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function resolveStations(spec: any, route: RouteFile & { points: { structure?: string }[] }, rules?: { joinClearanceM?: number; structureClearanceM?: readonly [number, number] }): { errors: string[]; stations: FuelStation[] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function renderStationsModule(spec: any, stations: FuelStation[], specPath: string): string;
export function stationsAreCurrent(specPath?: string): { ok: boolean; errors: string[] };
