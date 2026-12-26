export interface FarTerrainSpec { id: string; tileLon: number; tileLat: number; dLon: number; dLat: number; reachKm: number; zoom: number; tileUrl: string; routeDirs: string[] }
export interface FarBox { south: number; west: number; north: number; east: number }
export interface KeptTile { south: number; west: number; maxHeightM: number; sha256: string }
export const FAR_TERRAIN: FarTerrainSpec;
export const WATER_FLAG: number;
export function keptTiles(): Map<string, KeptTile>;
export function tileBoxes(spec?: FarTerrainSpec): FarBox[];
export function decodePng(bytes: Buffer): { width: number; height: number; bpp: number; data: Buffer };
export function packagedProblems(spec?: FarTerrainSpec): string[];
