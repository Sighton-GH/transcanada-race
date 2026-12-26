// Types for scripts/section-companions.mjs, so the tests can call it with checking.
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { FuelStation } from '../src/world/fuel-stations';
import type { SectionPaths } from './section-inputs.mjs';

export const COMPANIONS_SCHEMA: string;
export const STATIONS_MODULE: string;
export const STATION_JOIN_M: number;
export const STATION_STRUCTURE_M: readonly [number, number];
export interface RoadEdges { line: any; gapAt(chainage: number): number; divided(chainage: number): boolean; edgeM(side: -1 | 1, chainage: number): number }
export function roadEdges(route: any): RoadEdges;
export function simplifyRing(ring: number[], toleranceM: number): number[];
export function clearOfRoad(ring: number[], projector: any, edges: RoadEdges): number;
export function keepBuildings(buildings: any[], projector: any, edges: RoadEdges, cfg: any, tiles: { startChainage: number; endChainage: number }[], counts?: Record<string, number>, landAt?: (lon: number, lat: number) => string | null): any[];
export function shareInWater(ring: number[], landAt: (lon: number, lat: number) => string | null): number;
export function buildingLimits(id: string): { clearOfVergeM: number; maxPerTile: number; maxCornersPerTile: number; simplifyM: number };
export function rawState(paths: Pick<SectionPaths, 'rawDir' | 'routeId'>, length: number): { files: string[]; chunks: any[]; missing: string };
export function compileRoadside(config: any, route: any, tiles: any[], chunks: any[]): { index: any; assetText: string | null; assetName: string | null; report: any; summary: any; dropped: Record<string, number> };
export function modelledPart(id: string): { paths: SectionPaths; route: any; config: any; vegetation: any; scenery: any };
export function buildSection(id: string, options?: { log?: (text: string) => void; force?: boolean }): { id: string; name: string; complete: boolean; roadside: any };
export function checkSection(id: string, options?: { full?: boolean }): { errors: string[]; pending: boolean };
export function sectionStations(id: string): { paths: SectionPaths; route: any; spec: any; errors: string[]; stations: FuelStation[] };
export function stationsModuleText(ids?: string[]): string;
export function stationsModuleIsCurrent(): boolean;
export function proposeStations(id: string, reachM?: number): { missing: string; stations: any[] };
export function adoptStations(id: string): string[];
