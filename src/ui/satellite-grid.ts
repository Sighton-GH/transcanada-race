/**
 * The land from above under both maps (docs/MINIMAP.md): squares of a plain grid in degrees, each half the size of the one
 * before. Lines of longitude and latitude are straight on the maps, so a square is drawn by stretching alone.
 */
export interface SatelliteTile { readonly level: number; readonly column: number; readonly row: number }
export interface LonLatBox { readonly west: number; readonly south: number; readonly east: number; readonly north: number }

/** North-west corner of the grid, and a square of level 0 in degrees: about 53 by 56 km, or 217 m a pixel. */
export const GRID = { west: -124.5, north: 52.25, lon: .75, lat: .5, columns: 15, rows: 7 } as const;
export const TILE_PX = 256;
/** Metres a pixel north to south at level 0. */
export const LEVEL_0_M = GRID.lat * 111_195 / TILE_PX;
/** The closest level: 1.7 m a pixel. */
export const CLOSEST_LEVEL = 7;
/** From this level on the land comes from the cells beside the road (fields, lots, streets, water to the metre); before it, from the mountain tiles. */
export const CELLS_FROM_LEVEL = 3;
/** The whole road in one picture, built ahead of time (scripts/satellite-map.mjs): level 0. */
export const OVERVIEW: LonLatBox = { west: GRID.west, north: GRID.north, east: GRID.west + GRID.lon * GRID.columns, south: GRID.north - GRID.lat * GRID.rows };

export const tileKey = (t: SatelliteTile): string => `${t.level}/${t.column}/${t.row}`;
export function tileBox({ level, column, row }: SatelliteTile): LonLatBox {
  const lon = GRID.lon / 2 ** level, lat = GRID.lat / 2 ** level;
  return { west: GRID.west + column * lon, east: GRID.west + (column + 1) * lon, north: GRID.north - row * lat, south: GRID.north - (row + 1) * lat };
}
/** The level whose pixels are about as large as the canvas's own. */
export function levelFor(metresAPixel: number): number {
  return Math.max(0, Math.min(CLOSEST_LEVEL, Math.round(Math.log2(LEVEL_0_M / Math.max(.01, metresAPixel)) + .1)));
}
/** The squares of a level that reach into a box, nearest to its middle first. */
export function tilesIn(box: LonLatBox, level: number): SatelliteTile[] {
  const n = 2 ** level, lon = GRID.lon / n, lat = GRID.lat / n, out: SatelliteTile[] = [];
  const c0 = Math.max(0, Math.floor((box.west - GRID.west) / lon)), c1 = Math.min(GRID.columns * n - 1, Math.floor((box.east - GRID.west) / lon));
  const r0 = Math.max(0, Math.floor((GRID.north - box.north) / lat)), r1 = Math.min(GRID.rows * n - 1, Math.floor((GRID.north - box.south) / lat));
  for (let row = r0; row <= r1; row++) for (let column = c0; column <= c1; column++) out.push({ level, column, row });
  const cx = ((box.west + box.east) / 2 - GRID.west) / lon - .5, cy = (GRID.north - (box.south + box.north) / 2) / lat - .5;
  return out.sort((a, b) => Math.hypot(a.column - cx, a.row - cy) - Math.hypot(b.column - cx, b.row - cy));
}
