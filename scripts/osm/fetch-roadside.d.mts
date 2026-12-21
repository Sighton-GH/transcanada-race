// Types for scripts/osm/fetch-roadside.mjs, so the tests can call it with checking.
/* eslint-disable @typescript-eslint/no-explicit-any */
export function chunkQuery(config: any, polyline: { lat: number; lon: number }[]): string;
export function chunks(config: any, line: any): { index: number; fromM: number; toM: number }[];
export function rawPath(config: any, index: number): string;
