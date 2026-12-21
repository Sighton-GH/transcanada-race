// Types for scripts/osm/build-roadside.mjs, so the tests can call it with checking.
/* eslint-disable @typescript-eslint/no-explicit-any */
export function validateConfig(config: any, route: any, vegetation?: any): string[];
export function readRaw(config: any): any[];
export function uniqueElements(raw: any[]): any[];
export function smoothCells(list: (string | null)[], passes?: number): (string | null)[];
export function readExtraBuildings(config: any): any[];
export function compile(config: any, route: any, raw: any[], extras?: any[]): { moduleText: string; assetText: string | null; assetName: string | null; report: any; summary: any };
export function roadsideIsCurrent(configPath?: string): { ok: boolean; errors: string[] };
