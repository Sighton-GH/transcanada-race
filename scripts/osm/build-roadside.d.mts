// Types for scripts/osm/build-roadside.mjs, so the tests can call it with checking.
/* eslint-disable @typescript-eslint/no-explicit-any */
export function validateConfig(config: any, route: any, vegetation?: any): string[];
export function readRaw(config: any): any[];
export function uniqueElements(raw: any[]): any[];
export function smoothCells(list: (string | null)[], passes?: number): (string | null)[];
export function readExtraBuildings(config: any): any[];
/** Where a section's land-use samples start (metres from the centreline) and which buildings it keeps. */
export interface RoadLayout { innerM?: (side: -1 | 1, chainage: number) => number; keepBuildings?: (buildings: any[], projector: any) => any[] }
export function compile(config: any, route: any, raw: any[], extras?: any[], road?: RoadLayout): { moduleText: string; index: any; assetText: string | null; assetName: string | null; report: any; summary: any };
export function roadsideIsCurrent(configPath?: string): { ok: boolean; errors: string[] };
