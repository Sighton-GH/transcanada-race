// Types for scripts/race-bake.mjs, so the tests can call it with checking.
export const ROOT: string;
export const RACE_FOLDER: string;
export const INDEX_MODULE: string;
export const OLDER_ROUTES: string;
export interface LegFolder { id: string; servedAt: string; folder: string }
export function legFolders(spec?: string): LegFolder[];
export function besideFile(folder: string, kind: 'companions' | 'water'): { url: string; bytes: Uint8Array<ArrayBuffer> } | null;
export function worldFetch(legs: readonly LegFolder[]): typeof fetch;
export function forgottenRoad(indexModule: string, olderRoutes: string, nextHash: string): string | null;
export function gzip(bytes: Uint8Array): Uint8Array<ArrayBuffer>;
