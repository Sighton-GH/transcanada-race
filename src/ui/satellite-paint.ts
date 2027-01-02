/**
 * Paints the land from above, square by square (satellite-grid.ts), from what the game already has: the heights and the cover
 * of the mountain tiles (about 32 km either side of the road), the coarse far land beyond them, and from level 3 the land
 * cells beside the road with their fields, lots, streets, water and roofs. Runs in its own worker (src/app/satellite.worker.ts)
 * and, for the picture of the whole road, in scripts/satellite-map.mjs.
 */
import { legWorldFetch, RACE_SECTIONS } from '../race/legs';
import { FAR_TERRAIN_TILES } from '../render/generated/far-terrain';
import { farClimate } from '../world/climate';
import { LocalFrame } from '../world/geodesy';
import { LandCells } from '../world/land-cells';
import { LAND, THINGS } from '../world/land-classes';
import { LAND_STEP_M, MAP_PX, paintSquare, SQUARE_M, type OpenCell } from '../world/land-map';
import { COVER, canUnpackMountains, MOUNTAIN_SAMPLES, mountainColumn, mountainRow, mountainLat, mountainLon, mountainTileAt, MountainTiles } from '../world/mountain-tiles';
import { reliefNoise } from '../world/natural-ground';
import { readBoundedBytes } from '../world/bounded-bytes';
import { sha256 } from '../world/route';
import { stallLimited } from '../world/stall-limited';
import { SECTION_ORIGINS } from './generated/satellite-map';
import { CELLS_FROM_LEVEL, tileBox, TILE_PX, type LonLatBox, type SatelliteTile } from './satellite-grid';

/** How light a slope lies, -1 to 1, with the sun in the north-west as on every shaded map. */
export function hillLight(eastSlope: number, northSlope: number): number { return Math.tanh((eastSlope - northSlope) * 1.9); }

type Rgb = readonly [number, number, number];
/** Cover classes of the mountain tiles seen from above in summer; they match the land cells' own colours (land-map.ts). */
const COLOUR: Readonly<Record<number, Rgb>> = {
  [COVER.town]: [112, 114, 98], [COVER.farm]: [104, 114, 66], [COVER.wood]: [60, 74, 42], [COVER.open]: [120, 124, 78], [COVER.bare]: [138, 130, 114], [COVER.wet]: [92, 104, 62], [COVER.ice]: [226, 234, 240],
};
const STRAW: Rgb = [168, 150, 104], SAGE: Rgb = [124, 122, 88], FOREST: Rgb = [62, 76, 44], ALPINE: Rgb = [118, 118, 84], ROCK: Rgb = [120, 115, 106], SNOW: Rgb = [230, 236, 241];
/** Where the heights end the land goes over into this, the maps' own ground. */
export const MIST: Rgb = [27, 36, 40];
const SEA: Rgb = [30, 54, 64], LAKE: Rgb = [38, 66, 76], MELT: Rgb = [70, 108, 108], ROOFS: readonly Rgb[] = [[168, 162, 152], [112, 108, 106], [142, 110, 92], [188, 186, 180]];
const clamp = (v: number, low = 0, high = 1) => Math.max(low, Math.min(high, v));
const ease = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

const WATER_RGB = [0, 0, 0];
/** The sea, dark inland lakes, and the pale meltwater of the Selkirks and the Rockies. */
function waterAt(rgb: number[], lon: number, height: number): void {
  const sea = (1 - ease(-122.1, -121.6, lon)) * (1 - ease(1, 12, height)), melt = ease(-117.9, -117, lon) * .8;
  for (let m = 0; m < 3; m++) { let t = LAKE[m]!; t += (MELT[m]! - t) * melt; rgb[m] = t + (SEA[m]! - t) * sea; }
}

/** Heights and cover round a square on the mountain tiles' own lattice, one sample wider than it needs. */
interface Window { readonly c0: number; readonly r0: number; readonly columns: number; readonly rows: number; readonly height: Float32Array; readonly cover: Uint8Array }
/** A painted piece of the land cells, in the plan of its road section. */
interface Piece { /** No land cells on its west, east, south and north side. */ readonly open: readonly [boolean, boolean, boolean, boolean]; readonly colour: Uint8Array; readonly wet: Uint8Array; readonly px: number }

/** Sides of the pieces painted from the land cells, in kilometre squares, by level: 16 m a pixel, then 4, then 2. */
const PIECE_SIZE: Readonly<Record<number, number>> = { 3: 4, 4: 4, 5: 2, 6: 1, 7: .5 };
const farSquares = new Set(FAR_TERRAIN_TILES.tiles.map(t => `${Math.round(t.west / FAR_TERRAIN_TILES.tileLon)},${Math.round(t.south / FAR_TERRAIN_TILES.tileLat)}`));
/** How much of the land shows at a place: none where there are no heights, all of it some 25 km inside them. */
export function known(lon: number, lat: number): number {
  const u = lon / FAR_TERRAIN_TILES.tileLon, v = lat / FAR_TERRAIN_TILES.tileLat, i = Math.floor(u), j = Math.floor(v); let least = 1;
  for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (!farSquares.has(`${i + a},${j + b}`)) least = Math.min(least, Math.hypot(Math.max(0, a < 0 ? u - i : a > 0 ? i + 1 - u : 0), Math.max(0, b < 0 ? v - j : b > 0 ? j + 1 - v : 0)));
  return ease(.02, .5, least);
}
interface FarGrid { readonly west: number; readonly south: number; readonly columns: number; readonly rows: number; readonly heights: Int16Array }
const WOODS: ReadonlySet<number> = new Set([LAND.wood, LAND.broadleafWood, LAND.coniferWood]);
const FADE_M = 700;
const PIECES_KEPT = 48, ROOFS_FROM_LEVEL = 5;

/** Do not return a worker slot while sibling reads from its paint are still in progress. */
async function finishReads<T>(reads: readonly Promise<T>[]): Promise<T[]> {
  return (await Promise.allSettled(reads)).map(result => { if (result.status === 'rejected') throw result.reason; return result.value; });
}

export class SatellitePainter {
  private readonly mountains: MountainTiles;
  private readonly sections = RACE_SECTIONS.map(({ leg }) => ({ cells: null as LandCells | null, leg, frame: SECTION_ORIGINS[leg.routeId] ? new LocalFrame(SECTION_ORIGINS[leg.routeId]!) : null }));
  private readonly pieces = new Map<string, Promise<Piece | null>>();
  private readonly far = new Map<string, Promise<FarGrid | null>>();
  constructor(private readonly fetcher: typeof fetch = (input, init) => fetch(input, init)) { this.mountains = new MountainTiles(fetcher, 48); }

  paint(tile: SatelliteTile): Promise<Uint8ClampedArray<ArrayBuffer>> { return this.paintBox(tileBox(tile), TILE_PX, TILE_PX, tile.level); }

  /** `width` by `height` pixels, red, green, blue and alpha, the north-west one first. */
  async paintBox(box: LonLatBox, width: number, height: number, level: number): Promise<Uint8ClampedArray<ArrayBuffer>> {
    const out = new Uint8ClampedArray(width * height * 4), land = await this.window(box);
    const dLon = (box.east - box.west) / width, dLat = (box.north - box.south) / height;
    // Columns and rows of the lattice under each pixel: its rows are not quite evenly spaced in latitude.
    const columns = new Float64Array(width), rows = new Float64Array(height);
    for (let q = 0; q < width; q++) columns[q] = mountainColumn(box.west + (q + .5) * dLon) - land.c0;
    for (let r = 0; r < height; r++) rows[r] = mountainRow(box.north - (r + .5) * dLat) - land.r0;
    const near = level >= CELLS_FROM_LEVEL ? await this.beside(box, level) : [];
    const spacing = 156_543.034 / 1024 * Math.cos((box.north + box.south) / 2 * Math.PI / 180), W = land.columns, H = land.height, rgb = [0, 0, 0];
    const edge = [box.west, box.east].some(lon => [box.south, box.north].some(lat => known(lon, lat) < 1));
    const at = (x: number, y: number): number => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, k = j * W + i; return (H[k]! * (1 - u) + H[k + 1]! * u) * (1 - v) + (H[k + W]! * (1 - u) + H[k + W + 1]! * u) * v; };
    for (let r = 0; r < height; r++) {
      const lat = box.north - (r + .5) * dLat, y = rows[r]!;
      for (let q = 0; q < width; q++) {
        const lon = box.west + (q + .5) * dLon, x = columns[q]!, o = (r * width + q) * 4, h = at(x, y);
        const wet = this.ground(rgb, land, x, y, h, lon, lat, level);
        // Steep country first: fine shading lies over the painted ground as well.
        let light = (1 - wet) * hillLight((at(x + 1, y) - at(x - 1, y)) / (2 * spacing), (at(x, y - 1) - at(x, y + 1)) / (2 * spacing)), cover = 0;
        for (const s of near) {
          const u = (q + .5) / width, v = (r + .5) / height, px = (s.x[0]! * (1 - u) + s.x[1]! * u) * (1 - v) + (s.x[2]! * (1 - u) + s.x[3]! * u) * v, pz = (s.z[0]! * (1 - u) + s.z[1]! * u) * (1 - v) + (s.z[2]! * (1 - u) + s.z[3]! * u) * v;
          const i = Math.floor(px / s.side), j = Math.floor(pz / s.side), piece = s.pieces.get(`${i},${j}`); if (!piece) continue;
          const k = (Math.min(piece.px - 1, Math.floor((pz / s.side - j) * piece.px)) * piece.px + Math.min(piece.px - 1, Math.floor((px / s.side - i) * piece.px))) * 4;
          if (piece.wet[k >> 2]) { waterAt(rgb, lon, h); light = 0; break; }
          cover = piece.colour[k + 3]! / 255; if (!cover) continue;
          // Where the cells end their land goes over into the open country, without an edge.
          const [west, east, south, north] = piece.open, inside = Math.min(west ? px - i * s.side : Infinity, east ? (i + 1) * s.side - px : Infinity, south ? pz - j * s.side : Infinity, north ? (j + 1) * s.side - pz : Infinity);
          if (inside < FADE_M) cover *= ease(0, FADE_M, inside);
          const grain = 1 + (reliefNoise(px, pz, 9) - .5) * .22 * Math.min(1, (level - 2) / 3);
          for (let c = 0; c < 3; c++) rgb[c] = rgb[c]! + (piece.colour[k + c]! * grain - rgb[c]!) * cover;
          break;
        }
        light *= 1 + .18 * (reliefNoise(lon * 71_000, lat * 111_000, 60 + 900 / (level + 1)) - .5);
        const lit = (light > 0 ? 1 + .42 * light : 1 + .55 * light) * .96;
        const shown = edge ? known(lon, lat) : 1;
        out[o] = rgb[0]! * lit * shown + MIST[0] * (1 - shown); out[o + 1] = rgb[1]! * lit * shown + MIST[1] * (1 - shown); out[o + 2] = (rgb[2]! * lit + (light < 0 ? -9 * light : 0)) * shown + MIST[2] * (1 - shown); out[o + 3] = 255;
      }
    }
    return out;
  }

  /** The colour of the open country at a place on the lattice; gives back how much of it is water. */
  private ground(rgb: number[], land: Window, x: number, y: number, height: number, lon: number, lat: number, level: number): number {
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, k = j * land.columns + i, climate = farClimate(lon, lat), e = lon * 71_000, n = lat * 111_000;
    const broad = reliefNoise(e, n, 2300), fine = reliefNoise(e + 900, n + 300, 420), tree = (1480 + 480 * ease(-122.1, -121.1, lon)) * climate.coast + 2000 * climate.dry + 1950 * climate.wet + 2180 * climate.rockies + 240 * (broad - .5);
    let wet = 0; rgb[0] = rgb[1] = rgb[2] = 0; let weight = 0;
    for (let c = 0; c < 4; c++) {
      const kind = land.cover[k + (c & 1) + (c >> 1) * land.columns]!, w = (c & 1 ? u : 1 - u) * (c >> 1 ? v : 1 - v); if (!w) continue;
      if (kind === COVER.water) { wet += w; continue; }
      let colour: Rgb = COLOUR[kind] ?? FOREST, dry = 0;
      if (kind === COVER.unknown || kind === COVER.open) {
        // Nothing mapped: sagebrush and grass low in the dry country, forest up to the tree line, then meadow, rock and lasting snow.
        const low = climate.dry * (1 - ease(650, 1150, height + 260 * (fine - .5))), above = ease(tree - 130, tree + 130, height), rock = ease(tree + 120, tree + 520, height + 260 * (fine - .5)), snow = ease(2650, 2950, height + 240 * (fine - .5));
        const base = kind === COVER.open ? colour : FOREST, mixed = [0, 0, 0];
        for (let m = 0; m < 3; m++) { let t = base[m]!; t += (SAGE[m]! + (STRAW[m]! - SAGE[m]!) * ease(.3, .7, broad) - t) * low * .9; t += (ALPINE[m]! - t) * above; t += (ROCK[m]! - t) * rock; t += (SNOW[m]! - t) * snow; mixed[m] = t; }
        colour = mixed as unknown as Rgb;
      } else if (kind === COVER.farm || kind === COVER.wet) dry = climate.dry * .35;
      for (let m = 0; m < 3; m++) rgb[m] = rgb[m]! + w * (colour[m]! + (STRAW[m]! - colour[m]!) * dry); weight += w;
    }
    // Close up bushes and bare patches show where the map has nothing finer.
    const close = level > 3 ? (reliefNoise(e, n, 44) - .5) * .16 + (reliefNoise(e, n, 11) - .5) * .2 : 0, shade = (1 + (broad - .5) * .16 + (fine - .5) * .2 + close) / (weight || 1); for (let m = 0; m < 3; m++) rgb[m] = rgb[m]! * shade;
    // A shore is a line, not a slope of colour.
    const share = weight ? level < 3 ? ease(.36, .64, wet) : ease(.22, .78, wet) : 1; if (share <= 0) return 0;
    waterAt(WATER_RGB, lon, height); for (let m = 0; m < 3; m++) rgb[m] = rgb[m]! + (WATER_RGB[m]! - rgb[m]!) * share;
    return share;
  }

  private async window(box: LonLatBox): Promise<Window> {
    const c0 = Math.floor(mountainColumn(box.west)) - 2, c1 = Math.floor(mountainColumn(box.east)) + 3, r0 = Math.floor(mountainRow(box.north)) - 2, r1 = Math.floor(mountainRow(box.south)) + 3, columns = c1 - c0 + 1, rows = r1 - r0 + 1;
    const height = new Float32Array(columns * rows).fill(NaN), cover = new Uint8Array(columns * rows), waits: Promise<void>[] = [], unpack = canUnpackMountains(); let blank = false;
    for (let ty = r0 >> 8; ty <= r1 >> 8; ty++) for (let tx = c0 >> 8; tx <= c1 >> 8; tx++) {
      const info = mountainTileAt(tx, ty); if (!info || !unpack) { blank = true; continue; }
      waits.push(this.mountains.load(info).then(tile => {
        // Only unindexed land and browsers without decompression deliberately use the far grid.
        if (!tile) throw new Error(`Satellite mountain source incomplete at ${tx}/${ty}`);
        for (let r = Math.max(r0, ty << 8); r <= Math.min(r1, (ty << 8) + 255); r++) for (let c = Math.max(c0, tx << 8); c <= Math.min(c1, (tx << 8) + 255); c++) {
          const from = (r - (ty << 8)) * MOUNTAIN_SAMPLES + c - (tx << 8), to = (r - r0) * columns + c - c0; height[to] = tile.heights[from]!; cover[to] = tile.cover[from]!;
        }
      }));
    }
    await finishReads(waits);
    if (blank) await this.fillFar(box, { c0, r0, columns, rows, height, cover });
    return { c0, r0, columns, rows, height, cover };
  }
  private farGrid(info: (typeof FAR_TERRAIN_TILES.tiles)[number]): Promise<FarGrid | null> {
    let asked = this.far.get(info.url);
    if (!asked) {
      const failed = () => { this.far.delete(info.url); return null; };
      asked = (async () => {
        const answer = await stallLimited(this.fetcher)(info.url);
        if (!answer.ok || !answer.body) { void answer.body?.cancel().catch(() => undefined); return failed(); }
        const bytes = await readBoundedBytes(answer.body, info.bytes);
        if (await sha256(bytes.buffer) !== info.sha256) return failed();
        return { west: info.west, south: info.south, columns: info.columns, rows: info.rows, heights: new Int16Array(bytes.buffer) };
      })().catch(failed);
      this.far.set(info.url, asked);
    }
    return asked;
  }
  /** Beyond the mountain tiles: the far land's heights, and water where they stand at the sea or lie level. */
  private async fillFar(box: LonLatBox, land: Window): Promise<void> {
    const margin = .01, infos = FAR_TERRAIN_TILES.tiles.filter(t => t.west < box.east + margin && t.west + FAR_TERRAIN_TILES.tileLon > box.west - margin && t.south < box.north + margin && t.south + FAR_TERRAIN_TILES.tileLat > box.south - margin);
    const loaded = await Promise.all(infos.map(t => this.farGrid(t))), grids = loaded.filter(g => g !== null), missing = infos.filter((_, i) => loaded[i] === null);
    for (let r = 0; r < land.rows; r++) {
      const lat = mountainLat(r + land.r0);
      for (let c = 0; c < land.columns; c++) {
        const k = r * land.columns + c; if (!Number.isNaN(land.height[k]!)) continue;
        const lon = mountainLon(c + land.c0); land.height[k] = 0; let filled = false;
        for (const g of grids) {
          const fx = (lon - g.west) / FAR_TERRAIN_TILES.dLon, fy = (lat - g.south) / FAR_TERRAIN_TILES.dLat; if (fx < 0 || fy < 0 || fx > g.columns - 1 || fy > g.rows - 1) continue;
          const i = Math.min(g.columns - 2, Math.floor(fx)), j = Math.min(g.rows - 2, Math.floor(fy)), a = g.heights[j * g.columns + i]!, b = g.heights[j * g.columns + i + 1]!, d = g.heights[(j + 1) * g.columns + i]!, e = g.heights[(j + 1) * g.columns + i + 1]!;
          const u = fx - i, v = fy - j; land.height[k] = (a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + e * u) * v;
          if (Math.max(a, b, d, e) <= 0 || a === b && b === d && d === e && a < 1900) land.cover[k] = COVER.water;
          filled = true; break;
        }
        // A neighboring successful grid may cover a shared edge. Otherwise an indexed gap is a retry, not sea level.
        if (!filled && missing.some(info => {
          const x = (lon - info.west) / FAR_TERRAIN_TILES.dLon, y = (lat - info.south) / FAR_TERRAIN_TILES.dLat;
          return x >= 0 && y >= 0 && x <= info.columns - 1 && y <= info.rows - 1;
        })) throw new Error(`Satellite far terrain source incomplete near ${lon},${lat}`);
      }
    }
  }

  /** The painted land cells under a square, with the plan coordinates of its corners, by road section. */
  private async beside(box: LonLatBox, level: number): Promise<{ side: number; x: number[]; z: number[]; pieces: Map<string, Piece> }[]> {
    const size = PIECE_SIZE[level] ?? 1, side = SQUARE_M * size;
    let failed = false;
    const found = await finishReads(this.sections.map(async (section, n) => {
      if (!section.frame) return null;
      const corners = ([[box.west, box.north], [box.east, box.north], [box.west, box.south], [box.east, box.south]] as const).map(([lon, lat]) => section.frame!.toLocal({ lon, lat, height: section.frame!.origin.height })), x = corners.map(p => p.x), z = corners.map(p => p.z);
      if (Math.min(...x.map(Math.abs)) > 2e5) return null;
      const cells = section.cells ??= new LandCells(section.leg.routeId, legWorldFetch(section.leg, this.fetcher)), pieces = new Map<string, Piece>();
      for (let j = Math.floor(Math.min(...z) / side); j <= Math.floor(Math.max(...z) / side); j++) for (let i = Math.floor(Math.min(...x) / side); i <= Math.floor(Math.max(...x) / side); i++) {
        if (!cells.has(i * side, j * side, (i + 1) * side - 1, (j + 1) * side - 1)) continue;
        if (failed) return null;
        try { const piece = await this.piece(cells, n, size, i, j, level); if (piece) pieces.set(`${i},${j}`, piece); }
        catch (error) { failed = true; throw error; }
      }
      return pieces.size ? { side, x, z, pieces } : null;
    }));
    return found.filter(s => s !== null);
  }
  private piece(cells: LandCells, section: number, size: number, i: number, j: number, level: number): Promise<Piece | null> {
    const key = `${section}:${size}:${i},${j}`, had = this.pieces.get(key); if (had) { this.pieces.delete(key); this.pieces.set(key, had); return had; }
    const side = SQUARE_M * size, made: Promise<Piece | null> = (async () => {
      const { cells: open, complete } = await cells.aroundWithStatus(i * side - 32, j * side - 32, (i + 1) * side + 32, (j + 1) * side + 32);
      // A missing indexed source is not blank land. Keep the coarser map under this square until a complete retry.
      if (!complete) throw new Error(`Satellite land source incomplete for ${cells.routeId}, piece ${size}/${i}/${j}`);
      if (!open.length) return null;
      const { colour, colourPx: px, classes, detail } = paintSquare(open, size, i, j, MAP_PX.small), wet = new Uint8Array(px * px);
      for (let k = 0; k < px * px; k++) {
        const o = k * 4, paved = detail[o]! > 127; wet[k] = detail[o + 1]! > 127 ? 1 : 0;
        // Where the map is blank the open country shows, and everything is a little greyer and darker than from the driver's seat.
        if (!classes[k] && !paved && !wet[k]) { colour[o + 3] = 0; continue; }
        const grey = (colour[o]! * .35 + colour[o + 1]! * .5 + colour[o + 2]! * .15) * .28, tint = paved ? .98 : .7;
        for (let c = 0; c < 3; c++) colour[o + c] = Math.min(255, colour[o + c]! * tint + grey);
        // Woods look the same whichever of the two maps they come from.
        if (!paved && WOODS.has(classes[k]!)) colour[o + 3] = colour[o + 3]! * .35;
      }
      if (level >= ROOFS_FROM_LEVEL) roofs(colour, px, side / px, i * side, j * side, open);
      const none = (a: number, b: number) => !cells.has((i + a) * side, (j + b) * side, (i + a + 1) * side - 1, (j + b + 1) * side - 1);
      return { open: [none(-1, 0), none(1, 0), none(0, -1), none(0, 1)] as const, colour, wet, px };
    })().then(result => {
      if (!result && this.pieces.get(key) === made) this.pieces.delete(key);
      return result;
    }, error => {
      // An evicted, older painting must not remove a newer in-flight request for the same square.
      if (this.pieces.get(key) === made) this.pieces.delete(key);
      throw error;
    });
    this.pieces.set(key, made); for (const old of this.pieces.keys()) { if (this.pieces.size <= PIECES_KEPT) break; this.pieces.delete(old); }
    return made;
  }
}

/** Roofs, each with its shadow to the south-east. */
function roofs(colour: Uint8Array, px: number, step: number, x0: number, z0: number, cells: readonly OpenCell[]): void {
  const stamp = (x: number, z: number, long: number, wide: number, turn: number, rgb: Rgb | null) => {
    const reach = Math.hypot(long, wide) / 2, c = Math.cos(turn), s = Math.sin(turn), half = [Math.max(long / 2, step * .5), Math.max(wide / 2, step * .5)];
    for (let r = Math.max(0, Math.floor((z - reach - z0) / step)); r <= Math.min(px - 1, Math.floor((z + reach - z0) / step)); r++) for (let q = Math.max(0, Math.floor((x - reach - x0) / step)); q <= Math.min(px - 1, Math.floor((x + reach - x0) / step)); q++) {
      const dx = x0 + (q + .5) * step - x, dz = z0 + (r + .5) * step - z, o = (r * px + q) * 4; if (Math.abs(dx * c + dz * s) > half[0]! || Math.abs(dz * c - dx * s) > half[1]!) continue;
      if (rgb) { colour[o] = rgb[0]; colour[o + 1] = rgb[1]; colour[o + 2] = rgb[2]; } else for (let k = 0; k < 3; k++) colour[o + k] = colour[o + k]! * .55;
      colour[o + 3] = 255;
    }
  };
  for (const shadow of [true, false]) for (const cell of cells) for (const [u, v, long, wide, turn, tall, kind] of cell.data.buildings) {
    if (kind >= THINGS.hydrant) continue;
    const x = cell.x + u * LAND_STEP_M, z = cell.z + v * LAND_STEP_M; if (x < x0 - 60 || z < z0 - 60 || x > x0 + px * step + 60 || z > z0 + px * step + 60) continue;
    const drop = shadow ? Math.min(14, Math.max(3, tall / 10 || 5)) * .6 : 0; stamp(x + drop, z - drop, long * LAND_STEP_M, wide * LAND_STEP_M, turn / 100, shadow ? null : ROOFS[(u * 7 + v * 3) % ROOFS.length]!);
  }
}
