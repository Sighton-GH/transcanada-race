import {local,base} from '../world/styles/select.ts'
import {districts} from '../world/styles/highway-1.ts'
import {longAxis,pivot} from './field-layout';
/**
 * The ground map: what the land beside the highway looks like, painted square by square from the
 * land cells (land-cells.ts) and laid over the drawn ground by the ground's own material
 * (src/render/land-ground.ts). Fields, lawns, forest floor, lots, streets, ballast and water become
 * colour on the ground that is already there, so they cost no triangles and cannot flicker against it.
 *
 * A square holds three layers over the same stretch of land:
 * - `classes`: the land class of each point (planting, animals and buildings ask it);
 * - `colour`: its colour, and how much of it covers the plain ground (nothing where the map is blank);
 * - `detail`: how far inside a street and inside water each point lies (so that edges stay sharp at any
 *   distance from the camera), and which way the rows of a field run.
 * Everything is fixed by the place, so two tiles that meet in a square paint it the same.
 */
import { CROPS, LAND, REGION_CROPS, type Crop, type Region } from './land-classes';
import { reliefNoise } from './natural-ground';
import { CROP_LOOKS, RIPE_CORN, cornStands, turnSeason, type LandSeason, type Rgb } from './land-seasons';

/** Side of a fine square, metres. The ground's largest cells divide it, so no triangle lies in two. */
export const SQUARE_M = 1024;
/** Beyond this distance from the road the ground takes the coarse squares, four times as wide. */
export const COARSE_FROM_M = 1000;
export const COARSE = 4;
/** Texels across a square's land classes (4 m in a fine square). */
export const CLASS_PX = 256;
/** One map cell plus room for interpolation at a sloping shore. */
export const TREE_SHORE_M = SQUARE_M / CLASS_PX + 2;
/** Metres either side of an edge that the detail layer tells apart, in a fine square. */
export const EDGE_RANGE_M = 8;

/** A land cell as the compiler wrote it (scripts/surroundings/build-surroundings.mjs). */
export interface LandCell {
  readonly schema: 'tcr-land-cell/1'; readonly i: number; readonly j: number; readonly region: Region;
  /** Areas, large ones first and water last: [class, outlines, crop, bearing, number, hectares]. */
  readonly land: readonly (readonly [number, readonly (readonly number[])[], string?, number?, number?, number?,number?,number?,number?,number?])[];
  /** [kind, half width in decimetres, gravel, points, 1 where it has street lamps]. */
  readonly streets: readonly (readonly [number, number, number, readonly number[], number?])[];
  /** [siding, bridge, points], and for tracks that trains run on: the line's number and the metres along it of the first and last point. */
  readonly rails: readonly (readonly [number, number, readonly number[], number?, number?, number?])[];
  /** Streets' own bridges over rivers, from bank to bank, in the cell of their middle: [half width in decimetres, gravel, points]. */
  readonly bridges?: readonly (readonly [number, number, readonly number[]])[];
  /** Brooks, ditches and canals: [half width in decimetres, points]. */
  readonly rivers: readonly (readonly [number, readonly number[]])[];
  /** [kind (BARRIERS), height in decimetres or 0, points]: fences and walls near the road. */
  readonly barriers?: readonly (readonly [number, number, readonly number[]])[];
  /** [kilovolts, points]; under 40 kilovolts wooden poles, and 0 for a telephone line. */
  readonly power: readonly (readonly [number, readonly number[]])[];
  /** [x, z, length, width, bearing in hundredths of a radian, height in decimetres or 0, kind]. */
  readonly buildings: readonly (readonly [number, number, number, number, number, number, number])[];
  /** [kind, x, z, height in decimetres or 0, size in decimetres]. */
  readonly things: readonly (readonly [number, number, number, number, number,...number[]])[];
}
export const LAND_CELL_M = 4096;
/** Cell coordinates are whole steps of this many metres from the cell's corner. */
export const LAND_STEP_M = .5;

/** The drawing brightens the painted colours by this much. */
export const BAKED_LIGHT = 1.22;

export interface LandSquare {
  /** 1, or COARSE. */
  readonly size: number; readonly i: number; readonly j: number;
  readonly classes: Uint8Array;
  readonly colour: Uint8Array; readonly colourPx: number;
  readonly detail: Uint8Array; readonly detailPx: number;
}
/**
 * Texels across the two drawn layers of a square: ordinary computers, and the Minimum level. That one's colours have
 * the pavement and the water painted in, so one picture read a pixel draws the land; its streets are softer for it.
 */
export const MAP_PX = { full: { colour: 256, detail: 384, baked: false }, small: { colour: 256, detail: 256, baked: true } } as const;
export type MapPx = { readonly colour: number; readonly detail: number; readonly baked?: boolean };

/** Display colours by class, from what the land is (June to August); `cover` is how much of the plain ground's own colour they replace. */
interface Paint { readonly rgb: Rgb; readonly cover: number; /** How strongly the colour varies over tens of metres. */ readonly mottle: number }
/** The cover of bare ground and rock, unlike any other: by it the drawing knows them again (land-ground.ts). */
export const ROCKY_COVER = .8;
const p = (r: number, g: number, b: number, cover = 1, mottle = .16): Paint => ({ rgb: [r, g, b], cover, mottle });
const PAINT: Readonly<Record<number, Paint>> = {
  [LAND.wetland]: p(104, 112, 62, 1, .34), [LAND.wood]: p(78, 86, 48, .92, .34), [LAND.broadleafWood]: p(88, 96, 52, .92, .34), [LAND.coniferWood]: p(72, 78, 45, .92, .34),
  [LAND.scrub]: p(98, 104, 60, .9, .36), [LAND.grassland]: p(134, 134, 84, .9, .24), [LAND.pasture]: p(108, 126, 62, 1, .16), [LAND.field]: p(110, 124, 64), [LAND.orchard]: p(100, 118, 58), [LAND.vineyard]: p(124, 122, 74),
  [LAND.greenhouses]: p(140, 140, 130), [LAND.farmyard]: p(142, 130, 106, 1, .3), [LAND.lawn]: p(70, 116, 55, 1, .12), [LAND.residential]: p(84, 118, 62, 1, .26), [LAND.commercial]: p(122, 121, 114, 1, .18),
  [LAND.industrial]: p(134, 128, 116, 1, .24), [LAND.parking]: p(84, 84, 84, 1, .12), [LAND.bare]: p(150, 134, 108, ROCKY_COVER, .3), [LAND.sand]: p(178, 166, 138, 1, .16), [LAND.rock]: p(134, 130, 122, ROCKY_COVER, .3),
  [LAND.glacier]: p(226, 234, 240, 1, .06), [LAND.airfield]: p(118, 130, 72), [LAND.civic]: p(108, 126, 66, 1, .2), [LAND.nursery]: p(104, 112, 72), [LAND.railyard]: p(120, 112, 102, 1, .2), [LAND.pitch]: p(92, 122, 62, 1, .06),
};
/** Water by region: the silty Fraser and Thompson, dark lakes, and the pale green meltwater of the Rockies. */
const WATER: Readonly<Record<Region, Rgb>> = {
  [districts.shore]: [38, 62, 62], [districts.city]: [66, 72, 58], [districts.farms]: [74, 78, 60], [districts.upland]: [92, 92, 70], [districts.gorge]: [96, 94, 72], [districts.benches]: [54, 84, 82], [districts.steppe]: [46, 78, 84],
  [districts.lakes]: [34, 62, 70], [districts.interior]: [32, 58, 62], [districts.passes]: [66, 86, 82], [districts.basin]: [84, 98, 88], [districts.alpine]: [74, 108, 106],
};
/** Grassland, scrub and unirrigated pasture take the region's own summer colour. */
/** Lots that are paved from edge to edge: tone of the surface, 0 dark asphalt to 1 pale gravel, and how much it varies. */
const PAVED: Readonly<Record<number, readonly [tone: number, varies: number]>> = { [LAND.commercial]: [.2, .16], [LAND.parking]: [.1, .1], [LAND.industrial]: [.42, .3] };
/** In the last channel of the detail: this point is a lot, not a street or a field with rows. */
const LOT = 20;
/** Lots end this far from the middle of the highway: the rest is its verge, whatever the outline on the map takes in. */
export const VERGE_M = 38;
/**
 * Land nobody mows, ploughs or fences. On the map its outlines are straight lines from point to point; in nature a wood thins out
 * into scrub and scrub into grass. Between two of these the painted border wanders by some metres and runs over from one to the other.
 */
const WILD: ReadonlySet<number> = new Set([LAND.none, LAND.wetland, LAND.wood, LAND.broadleafWood, LAND.coniferWood, LAND.scrub, LAND.grassland, LAND.bare, LAND.sand, LAND.rock, LAND.glacier]);
/** How far such a border wanders from its line, metres, and over what length. */
const WANDER_M: readonly (readonly [by: number, over: number])[] = [[13, 47], [5, 15]];
/** The place whose land shows here: near by, where both are wild; no farther than the square's own edge, so that squares meet. */
function wander(classes: Uint8Array, at: number, x: number, z: number, x0: number, z0: number, side: number): number {
  if (!WILD.has(classes[at]!)) return at;
  const step = side / CLASS_PX, free = Math.min(1, Math.max(0, (Math.min(x - x0, z - z0, x0 + side - x, z0 + side - z) - step) / 24)); if (!free) return at;
  let dx = 0, dz = 0; for (const [by, over] of WANDER_M) { dx += (reliefNoise(x + 7100, z - 3300, over) - .5) * 2 * by; dz += (reliefNoise(x - 5200, z + 8800, over) - .5) * 2 * by; }
  const there = Math.floor((z + dz * free - z0) / step) * CLASS_PX + Math.floor((x + dx * free - x0) / step);
  return WILD.has(classes[there] ?? 255) ? there : at;
}
/** Lets neighbouring colours run into each other, wild land over some 10 m and the edges of fields and lawns over one texel. Water keeps its line. */
function feather(colour: Uint8Array, px: number, kindAt: (o: number) => number, times: number): void {
  const n = px * px, wild = new Uint8Array(n), wet = new Uint8Array(n); for (let k = 0; k < n; k++) { const kind = kindAt(k); wild[k] = WILD.has(kind) ? 1 : 0; wet[k] = kind === LAND.water ? 1 : 0; }
  for (let pass = 0; pass < times; pass++) {
    const from = colour.slice();
    for (let r = 0; r < px; r++) for (let q = 0; q < px; q++) {
      const k = r * px + q; if (wet[k] || pass && !wild[k]) continue;
      let weight = 0, cover = 0, red = 0, green = 0, blue = 0;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const c = q + a, d = r + b; if (c < 0 || d < 0 || c >= px || d >= px) continue; const o = d * px + c; if (wet[o] || pass && !wild[o]) continue;
        const w = (a ? 1 : 2) * (b ? 1 : 2), t = w * from[o * 4 + 3]!; weight += w; cover += t; red += t * from[o * 4]!; green += t * from[o * 4 + 1]!; blue += t * from[o * 4 + 2]!;
      }
      const o = k * 4; if (!cover) continue; colour[o] = Math.round(red / cover); colour[o + 1] = Math.round(green / cover); colour[o + 2] = Math.round(blue / cover); colour[o + 3] = Math.round(cover / weight);
    }
  }
}
const DRY: Partial<Record<Region, number>> = { [districts.benches]: .75, [districts.steppe]: .9, [districts.lakes]: .3 };
/** Verges, ditches and idle land in the farming and town regions. */
const ROUGH: Partial<Record<Region, Rgb>> = { [districts.city]: [78, 112, 61], [districts.farms]: [76, 116, 58], [districts.upland]: [77, 112, 57], [districts.lakes]: [122, 122, 76], [districts.basin]: [116, 122, 74], [districts.benches]: [152, 138, 96], [districts.steppe]: [158, 144, 98] };
const STRAW: Rgb = [176, 158, 108], SAGE: Rgb = [138, 136, 106];

const hash = (a: number, b: number, c = 0): number => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** 0..1, fixed by two whole numbers and a salt. */
export const landHash = hash;

/** One field: what grows there, which way its rows run and how far a point lies from its edge. */
export interface Field { boundary?:Float64Array; crop: Crop; bearing: number; edgeM: number; id: number }
/** Largest piece of farmland that is one field, hectares. */
const ONE_FIELD_HA = 9;
const cropFor = (region: Region, u: number): Crop => { const list = Object.entries(local(region)?.crops??REGION_CROPS[base(region)]) as [Crop, number][]; let t = u * list.reduce((s, [, w]) => s + w, 0); for (const [crop, w] of list) if ((t -= w) < 0) return crop; return list[0]![0]; };
/** What a region is known for grows on part of the fields whose crop the map doesn't give: orchards by the Shuswap, hay under the pivots of the dry country, blueberries in the Fraser Valley. */
const localCrop = (region: Region, id: number): Crop | null => region === districts.lakes && hash(id, 17) < .32 ? 'orchard' : region === districts.steppe ? 'hay' : (region === districts.farms || region === districts.upland) && hash(id, 18) < .41 ? 'blueberry' : null;
/**
 * The field a point of farmland belongs to. The map often draws a whole block of farms as one area: that
 * is divided into fields along its own sides, 200 by 400 m blocks cut in one, two or four, as the quarter
 * sections of the valley and the benches of the interior are.
 */
export function fieldAt(area: { readonly kind: number; readonly crop: string; readonly bearing: number; readonly seed: number; readonly hectares: number }, region: Region, x: number, z: number): Field {
  const { bearing, seed } = area;
  if (area.kind === LAND.orchard || area.kind === LAND.vineyard || area.kind === LAND.nursery) return { crop: area.kind === LAND.orchard ? 'orchard' : area.kind === LAND.vineyard ? 'vineyard' : 'nursery', bearing, edgeM: 99, id: seed };
  const known = (CROPS as readonly string[]).includes(area.crop) ? area.crop as Crop : area.crop || area.kind !== LAND.field ? null : undefined, grass = area.kind === LAND.pasture;
  if (area.hectares <= ONE_FIELD_HA) return { crop: known ?? (known === undefined ? localCrop(region, seed) : null) ?? (grass ? 'hay' : cropFor(region, hash(seed, 7))), bearing, edgeM: 99, id: seed };
  const c = Math.cos(bearing), s = Math.sin(bearing), u = x * c + z * s, v = z * c - x * s, U = 400, V = 400;
  const i = Math.floor(u / U), j = Math.floor(v / V), pick = hash(i, j, seed + 3), a = u - i * U, b = v - j * V, cut = .38 + .24 * hash(i, j, seed + 5);
  let k = 0, edge = Math.min(a, U - a, b, V - b);
  if (pick > .18) { const at = V * cut; if (b > at) k = 1; edge = Math.min(edge, Math.abs(b - at)); }
  if (pick > .62) { const at = U * (1 - cut); if (a > at) k += 2; edge = Math.min(edge, Math.abs(a - at)); }
  const id = Math.floor(hash(i * 4 + k, j, seed) * 65536);
  return { crop: known ?? (known === undefined ? localCrop(region, id) : null) ?? (grass ? (hash(id, 1) < .3 ? 'cut-hay' : 'hay') : cropFor(region, hash(id, 7))), bearing, edgeM: edge, id };
}

interface Area { extent?:readonly [number,number,number,number]; kind: number; crop: string; bearing: number; seed: number; hectares: number; /** Edges as x, z pairs in the frame of the section. */ edges: Float64Array; x0: number; x1: number; z0: number; z1: number }
interface Line { x: Float64Array; z: Float64Array; half: number; tone: number; x0: number; x1: number; z0: number; z1: number }
/** A land cell ready to paint from: outlines in the section's own plan. */
export class OpenCell {
  readonly areas: Area[] = []; readonly streets: Line[] = []; readonly rails: Line[] = []; readonly brooks: Line[] = [];
  readonly region: Region; readonly x: number; readonly z: number;
  constructor(readonly data: LandCell) {
    const ox = this.x = data.i * LAND_CELL_M, oz = this.z = data.j * LAND_CELL_M; this.region = data.region;
    for (const [kind, outlines, crop = '', bearing = 0, seed = 0, hectares = 0,left,right,bottom,top] of data.land) {
      const edges: number[] = []; let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const flat of outlines) {
        let u = 0, v = 0, px = 0, pz = 0;
        for (let k = 0; k < flat.length; k += 2) { u += flat[k]!; v += flat[k + 1]!; const x = ox + u * LAND_STEP_M, z = oz + v * LAND_STEP_M; if (k) edges.push(px, pz, x, z); px = x; pz = z; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      }
      const boundary=Float64Array.from(edges);
      const extent=left!==undefined&&right!==undefined&&bottom!==undefined&&top!==undefined?[left,bottom,right,top] as const:undefined;
      const axis=extent?bearing/100:longAxis(boundary,bearing/100);
      this.areas.push({ ...(extent?{extent}:{}), kind, crop, bearing: axis, seed, hectares, edges: boundary, x0, x1, z0, z1 });
    }
    const line = (flat: readonly number[], half: number, tone: number): Line => {
      const n = flat.length / 2, x = new Float64Array(n), z = new Float64Array(n); let u = 0, v = 0, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let k = 0; k < n; k++) { u += flat[k * 2]!; v += flat[k * 2 + 1]!; x[k] = ox + u * LAND_STEP_M; z[k] = oz + v * LAND_STEP_M; x0 = Math.min(x0, x[k]!); x1 = Math.max(x1, x[k]!); z0 = Math.min(z0, z[k]!); z1 = Math.max(z1, z[k]!); }
      return { x, z, half, tone, x0, x1, z0, z1 };
    };
    // Tone of the surface: 0 dark asphalt, 1 pale gravel; ballast lies between.
    for (const [kind, half, gravel, points] of data.streets) this.streets.push(line(points, Math.max(1.3, half / 10), gravel ? .95 : kind === 2 ? .3 : .12));
    for (const [, , points] of data.rails) this.rails.push(line(points, 2.3, .62));
    for (const [half, points] of data.rivers) this.brooks.push(line(points, Math.max(1.3, half / 10), 0));
  }
}

const crossings: number[] = [];
/** Fills an area by the even-odd rule: calls `span` with the texels from..to (exclusive) of each row it covers. */
function fill(area: Area, x0: number, z0: number, step: number, px: number, span: (row: number, from: number, to: number) => void): void {
  const { edges } = area, r0 = Math.max(0, Math.ceil((area.z0 - z0) / step - .5)), r1 = Math.min(px - 1, Math.floor((area.z1 - z0) / step - .5));
  if (r1 < r0 || area.x1 < x0 || area.x0 > x0 + px * step) return;
  // Edges by the first row they cross, so each row looks only at those that reach it.
  const rows: number[][] = [];
  for (let e = 0; e < edges.length; e += 4) {
    const za = edges[e + 1]!, zb = edges[e + 3]!; if (za === zb) continue;
    const first = Math.max(r0, Math.ceil((Math.min(za, zb) - z0) / step - .5)), last = Math.min(r1, Math.ceil((Math.max(za, zb) - z0) / step - .5) - 1);
    if (last < first) continue;
    const slope = (edges[e + 2]! - edges[e]!) / (zb - za);
    for (let r = first; r <= last; r++) (rows[r - r0] ??= []).push(edges[e]! + (z0 + (r + .5) * step - za) * slope);
  }
  for (let r = r0; r <= r1; r++) {
    const list = rows[r - r0]; if (!list || list.length % 2) continue; // an outline with a part missing: leave the row
    crossings.length = 0; crossings.push(...list); crossings.sort((a, b) => a - b);
    for (let k = 0; k + 1 < crossings.length; k += 2) { const from = Math.max(0, Math.ceil((crossings[k]! - x0) / step - .5)), to = Math.min(px, Math.ceil((crossings[k + 1]! - x0) / step - .5)); if (to > from) span(r, from, to); }
  }
}
/** Calls `at` with the distance to a line for every texel within `reach` of it. */
function alongLine(line: Line, x0: number, z0: number, step: number, px: number, reach: number, at: (index: number, distance: number) => void): void {
  const side = px * step;
  if (line.x1 < x0 - reach || line.x0 > x0 + side + reach || line.z1 < z0 - reach || line.z0 > z0 + side + reach) return;
  for (let k = 1; k < line.x.length; k++) segment(line.x[k - 1]!, line.z[k - 1]!, line.x[k]!, line.z[k]!, x0, z0, step, px, reach, at);
}
function segment(ax: number, az: number, bx: number, bz: number, x0: number, z0: number, step: number, px: number, reach: number, at: (index: number, distance: number) => void): void {
  const i0 = Math.max(0, Math.ceil((Math.min(ax, bx) - reach - x0) / step - .5)), i1 = Math.min(px - 1, Math.floor((Math.max(ax, bx) + reach - x0) / step - .5));
  const j0 = Math.max(0, Math.ceil((Math.min(az, bz) - reach - z0) / step - .5)), j1 = Math.min(px - 1, Math.floor((Math.max(az, bz) + reach - z0) / step - .5));
  if (i1 < i0 || j1 < j0) return;
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const x = x0 + (i + .5) * step - ax, z = z0 + (j + .5) * step - az, t = Math.max(0, Math.min(1, (x * dx + z * dz) / l2)), d = Math.hypot(x - dx * t, z - dz * t);
    if (d <= reach) at(j * px + i, d);
  }
}

const mixTo = (out: number[], rgb: Rgb, t: number) => { for (let k = 0; k < 3; k++) out[k] = out[k]! + (rgb[k]! - out[k]!) * t; };

/** The cells that reach into a square, with a margin for the edges of what lies just outside it. */
function cellsUnder(cells: readonly OpenCell[], x0: number, z0: number, side: number): OpenCell[] {
  return cells.filter(c => c.x < x0 + side + 32 && c.x + LAND_CELL_M > x0 - 32 && c.z < z0 + side + 32 && c.z + LAND_CELL_M > z0 - 32);
}
interface Classified { classes: Uint8Array; /** Index into `areas`, by texel. */ owner: Uint16Array; areas: { area: Area; region: Region }[] }
function classify(near: readonly OpenCell[], x0: number, z0: number, side: number): Classified {
  const classes = new Uint8Array(CLASS_PX * CLASS_PX), owner = new Uint16Array(CLASS_PX * CLASS_PX), step = side / CLASS_PX, areas: { area: Area; region: Region }[] = [{ area: { kind: 0, crop: '', bearing: 0, seed: 0, hectares: 0, edges: new Float64Array(), x0: 0, x1: 0, z0: 0, z1: 0 }, region: near[0]?.region ?? districts.city }];
  for (const cell of near) {
    // Each cell paints only its own land, so where two meet the join is on their border.
    const c0 = Math.max(0, Math.round((cell.x - x0) / step)), c1 = Math.min(CLASS_PX, Math.round((cell.x + LAND_CELL_M - x0) / step)), r0 = Math.round((cell.z - z0) / step), r1 = Math.round((cell.z + LAND_CELL_M - z0) / step);
    for (const area of cell.areas) {
      if (area.x1 < x0 || area.x0 > x0 + side || area.z1 < z0 || area.z0 > z0 + side) continue;
      const id = areas.push({ area, region: cell.region }) - 1;
      fill(area, x0, z0, step, CLASS_PX, (row, from, to) => { if (row < r0 || row >= r1) return; const a = Math.max(from, c0), b = Math.min(to, c1), at = row * CLASS_PX; if (b > a) { classes.fill(area.kind, at + a, at + b); owner.fill(id, at + a, at + b); } });
    }
  }
  return { classes, owner, areas };
}
/** What the ground of a fine square is used for: its classes, with the streets, railways and brooks that cross it, and the field at each point. */
export interface LandUseSquare { disturbance?:(x:number,z:number)=>number; readonly classes: Uint8Array; field(x: number, z: number): Field | null; readonly region: Region | null }
export function useOfSquare(cells: readonly OpenCell[], i: number, j: number): LandUseSquare {
  const x0 = i * SQUARE_M, z0 = j * SQUARE_M, near = cellsUnder(cells, x0, z0, SQUARE_M), { classes, owner, areas } = classify(near, x0, z0, SQUARE_M), step = SQUARE_M / CLASS_PX;
  const stamp = (lines: readonly Line[], kind: number, margin: number) => { for (const line of lines) alongLine(line, x0, z0, step, CLASS_PX, line.half + margin, at => { classes[at] = kind; }); };
  for (const cell of near) { stamp(cell.brooks, LAND.water, 1.5); stamp(cell.streets, LAND.street, 2.5); stamp(cell.rails, LAND.rail, 3); }
  return { classes, region: near[0]?.region ?? null, disturbance:(x,z)=>{
    const at=Math.floor((z-z0)/step)*CLASS_PX+Math.floor((x-x0)/step);
    const a=areas[owner[at]??0].area;
    return disturbance(a.crop,a.hectares);
  },field: (x, z) => {
    const at = Math.floor((z - z0) / step) * CLASS_PX + Math.floor((x - x0) / step), { area, region } = areas[owner[at] ?? 0]!;
    return area.kind === LAND.field || area.kind === LAND.pasture || area.kind === LAND.orchard || area.kind === LAND.vineyard || area.kind === LAND.nursery ? { ...fieldAt(area, region, x, z), boundary: area.edges } : null;
  } };
}

/** Paints one square from the land cells that reach into it. */
export function paintSquare(cells: readonly OpenCell[], size: number, i: number, j: number, px: MapPx = MAP_PX.full, season: LandSeason = 'summer', highway: readonly number[] = []): LandSquare {
  const crops = CROP_LOOKS[season];
  const side = SQUARE_M * size, x0 = i * side, z0 = j * side, near = cellsUnder(cells, x0, z0, side), { classes, owner, areas } = classify(near, x0, z0, side);

  // ---- Colour ----------------------------------------------------------------------------------
  const cpx = px.colour, cstep = side / cpx, colour = new Uint8Array(cpx * cpx * 4), detail = new Uint8Array(px.detail * px.detail * 4), rows = new Uint8Array(cpx * cpx * 2), rgb = [0, 0, 0];
  const regionOf = (x: number, z: number): Region => (near.find(c => x >= c.x && x < c.x + LAND_CELL_M && z >= c.z && z < c.z + LAND_CELL_M) ?? near[0])?.region ?? districts.city;
  const home = regionOf(x0 + side / 2, z0 + side / 2);
  for (let r = 0; r < cpx; r++) for (let q = 0; q < cpx; q++) {
    const x = x0 + (q + .5) * cstep, z = z0 + (r + .5) * cstep, at = wander(classes, Math.floor((r + .5) * CLASS_PX / cpx) * CLASS_PX + Math.floor((q + .5) * CLASS_PX / cpx), x, z, x0, z0, side), kind = classes[at]!, o = (r * cpx + q) * 4;
    // Lots are pavement with an edge of their own (below); what lies under it is rough ground.
    if (!kind || PAVED[kind]) {
      // Land the map leaves blank between farms and towns is rough grass and brush; elsewhere the plain ground shows.
      const rough = ROUGH[base(home)]; if (!rough) continue;
      const shade = 1 + ((reliefNoise(x, z, 92) - .5) * .5 + (reliefNoise(x + 900, z + 300, 17) - .5) * .5) * .4;
      rgb[0] = rough[0]; rgb[1] = rough[1]; rgb[2] = rough[2]; turnSeason(rgb, DRY[base(home)] ? 'dryGrass' : 'grass', season, home);
      for (let k = 0; k < 3; k++) colour[o + k] = Math.min(255, rgb[k]! * shade); colour[o + 3] = 228; continue;
    }
    const { area, region } = areas[owner[at]!]!;
    if (kind === LAND.water) { const w = WATER[base(region)]; colour[o] = w[0]; colour[o + 1] = w[1]; colour[o + 2] = w[2]; colour[o + 3] = 255; continue; }
    const paint = PAINT[kind]!; rgb[0] = paint.rgb[0]; rgb[1] = paint.rgb[1]; rgb[2] = paint.rgb[2];
    const broad = reliefNoise(x, z, 92), fine = reliefNoise(x + 900, z + 300, 17), dry = DRY[base(region)] ?? 0;
    const soil = kind===LAND.bare ? local(region)?.soilRGB : undefined
    if(soil){rgb[0]=soil[0];rgb[1]=soil[1];rgb[2]=soil[2]}
    // Damp exposed soil in the coastal lowlands picks up patches of
    // ground cover. Keep sand, crops and the tan interior palette distinct.
    if (kind === LAND.bare && (region === districts.farms || region === districts.upland || region === districts.city || region === districts.shore)) {
      const green = season === 'summer' || season === 'spring';
      mixTo(rgb,green ? [64, 105, 60] : [93, 89, 71],Math.min(1,.44+.42*broad+.28*fine));
    } else if (kind === LAND.field || kind === LAND.pasture || kind === LAND.orchard || kind === LAND.vineyard || kind === LAND.nursery) {
      const field = fieldAt(area, region, x, z), look = field.crop === 'corn' && season === 'autumn' && cornStands(season, hash(field.id, 13)) ? RIPE_CORN : crops[field.crop], tone = hash(field.id, 3);
      rgb[0] = look.rgb[0]; rgb[1] = look.rgb[1]; rgb[2] = look.rgb[2];
      // Seen from afar the rows and the ground between them are one colour; near by the material draws them apart.
      mixTo(rgb, look.between, look.rows ? .42 : .3 * fine);
      if (kind === LAND.pasture) mixTo(rgb, STRAW, dry * (season === 'spring' ? .3 : .7));
      if (region !== districts.city && region !== districts.farms && region !== districts.upland && season === 'winter') mixTo(rgb, [150, 134, 96], .5);
      if(region===districts.steppe&&season!=='winter'){
        const amount=area.extent?pivot(x,z,...area.extent):pivot(x,z,area.x0,area.z0,area.x1,area.z1);
        mixTo(rgb,season==='autumn'?[164,139,72]:[90,127,54],amount);
      }
      const stage=fieldStage(field.crop,season,tone);
      const v=z*Math.cos(field.bearing)-x*Math.sin(field.bearing);
      const stripe=.5+.5*Math.cos(v*1.4+field.id%13);
      if(stage==='windrow')mixTo(rgb,STRAW,.18+.46*stripe**4);
      else if(stage==='bloom')mixTo(rgb,[213,185,174],.18+.19*stripe);
      else if(stage==='flood')mixTo(rgb,[104,63,67],.4+.24*fine);
      else if(stage==='stubble')mixTo(rgb,[155,132,86],.23+.34*stripe);
      else if(stage==='dormant')mixTo(rgb,[106,92,77],.15+.28*stripe);
      // Mountain meadows are mapped like pasture, but nobody waters or feeds them.
      if (region === districts.passes || region === districts.alpine || region === districts.interior) mixTo(rgb, season === 'winter' ? [140, 126, 90] : season === 'autumn' ? [148, 130, 78] : [112, 118, 70], .65);
      for (let k = 0; k < 3; k++) rgb[k] = rgb[k]! * (.88 + .24 * tone);
      if (field.edgeM < 5) mixTo(rgb, season === 'winter' || season === 'autumn' ? [116, 108, 68] : [92, 104, 56], 1 - field.edgeM / 5 * .6); // rough grass and a ditch along the field's edge
      else if (look.rows && size === 1) { rows[(r * cpx + q) * 2] = Math.round(((field.bearing % Math.PI + Math.PI) % Math.PI) / Math.PI * 255); rows[(r * cpx + q) * 2 + 1] = look.rows; }
    } else if (kind === LAND.grassland || kind === LAND.scrub) { mixTo(rgb, kind === LAND.scrub ? SAGE : STRAW, dry); turnSeason(rgb, dry > .5 ? 'dryGrass' : 'grass', season, region); }
    else if (kind === LAND.residential) { if (fine > .72) mixTo(rgb, [118, 112, 104], .5); else if (fine < .24) mixTo(rgb, [62, 82, 42], .6); mixTo(rgb, STRAW, dry * .3); turnSeason(rgb, 'grass', season, region); } else if (kind === LAND.wetland) { mixTo(rgb, [70, 78, 52], Math.max(0, .8 - broad) * .9); turnSeason(rgb, 'marsh', season, region); } else if (kind === LAND.broadleafWood) turnSeason(rgb, 'leafyWood', season, region); else if (kind === LAND.wood) turnSeason(rgb, 'wood', season, region);
    else if (kind === LAND.lawn || kind === LAND.civic || kind === LAND.pitch || kind === LAND.airfield) turnSeason(rgb, 'grass', season, region);
    if(kind===LAND.wood){
      const gap=disturbance(area.crop,area.hectares);
      if(gap>0){
        const shade:Rgb=gap===3?[60,52,48]:gap===2?[121,97,62]:[135,140,110];
        mixTo(rgb,shade,season==='winter'?.4:season==='spring'?.68:.87);
        if(gap!==1)mixTo(rgb,season==='autumn'?[159,120,61]:[84,119,62],Math.min(.7,area.hectares*.045));
      }
    }
    if(kind===LAND.grassland||kind===LAND.scrub){
      const patch=reliefNoise(x+44,z-20,5);
      const alpine=region===districts.alpine||region===districts.passes,wet=region===districts.interior||region===districts.lakes;
      mixTo(rgb,alpine?[151,146,129]:wet?[51,84,51]:dry>.4?[173,140,92]:[69,106,53],.48*Math.max(0,(patch-.28)*1.38));
    }
    const shade = 1 + ((broad - .5) * .9 + (fine - .5) * .7) * paint.mottle * 1.6;
    colour[o] = Math.min(255, Math.max(0, rgb[0]! * shade)); colour[o + 1] = Math.min(255, Math.max(0, rgb[1]! * shade)); colour[o + 2] = Math.min(255, Math.max(0, rgb[2]! * shade)); colour[o + 3] = Math.round(paint.cover * 255);
  }
  feather(colour, cpx, k => classes[Math.floor((Math.floor(k / cpx) + .5) * CLASS_PX / cpx) * CLASS_PX + Math.floor((k % cpx + .5) * CLASS_PX / cpx)]!, size > 1 ? 1 : 3);

  // ---- Edges -----------------------------------------------------------------------------------
  const dpx = px.detail, dstep = side / dpx, range = EDGE_RANGE_M * size, code = (inside: number) => Math.max(0, Math.min(255, Math.round((inside / range + 1) * 127.5)));
  for (let r = 0; r < dpx; r++) for (let q = 0; q < dpx; q++) { const s = (Math.floor(r * cpx / dpx) * cpx + Math.floor(q * cpx / dpx)) * 2, o = (r * dpx + q) * 4; detail[o + 2] = rows[s]!; detail[o + 3] = rows[s + 1]!; }
  const ballast = new Uint8Array(dpx * dpx);
  // Lots: how far inside their outlines each point lies. What the map draws on them (a lawn, a pond) stays free.
  const lots = near.flatMap(cell => cell.areas.filter(area => PAVED[area.kind] && !(area.x1 < x0 - range || area.x0 > x0 + side + range || area.z1 < z0 - range || area.z0 > z0 + side + range)).map(area => ({ cell, area })));
  for (const { cell, area } of lots) {
    const inside = new Uint8Array(dpx * dpx), off = new Float32Array(dpx * dpx).fill(range), e = area.edges, border = (v: number, low: number) => Math.abs(v - (low - 32)) < .3 || Math.abs(v - (low + LAND_CELL_M + 32)) < .3;
    const c0 = cell.x - x0, c1 = c0 + LAND_CELL_M, r0 = cell.z - z0, r1 = r0 + LAND_CELL_M, [tone, varies] = PAVED[area.kind]!;
    fill(area, x0, z0, dstep, dpx, (row, from, to) => { const mid = (row + .5) * dstep; if (mid < r0 || mid >= r1) return; inside.fill(1, row * dpx + Math.max(from, Math.ceil(c0 / dstep - .5)), row * dpx + Math.min(to, Math.ceil(c1 / dstep - .5))); });
    for (let k = 0; k < e.length; k += 4) {
      if ((e[k] === e[k + 2] && border(e[k]!, cell.x)) || (e[k + 1] === e[k + 3] && border(e[k + 1]!, cell.z))) continue;
      segment(e[k]!, e[k + 1]!, e[k + 2]!, e[k + 3]!, x0, z0, dstep, dpx, range, (at, d) => { if (d < off[at]!) off[at] = d; });
    }
    for (let at = 0; at < inside.length; at++) {
      if (!inside[at] && off[at]! >= range) continue;
      const o = at * 4, v = code(inside[at] ? off[at]! : -off[at]!); if (v <= detail[o]!) continue;
      const r = Math.floor(at / dpx), q = at % dpx, here = classes[Math.floor((r + .5) * CLASS_PX / dpx) * CLASS_PX + Math.floor((q + .5) * CLASS_PX / dpx)]!;
      if (v > 127 && here && !PAVED[here]) { detail[o] = Math.max(detail[o]!, code(-1)); continue; }
      const x = x0 + (q + .5) * dstep, z = z0 + (r + .5) * dstep;
      detail[o] = v; detail[o + 2] = Math.round(255 * Math.min(1, Math.max(0, tone + (reliefNoise(x + 300, z, 46) - .5) * 2 * varies))); detail[o + 3] = LOT;
    }
  }
  if (lots.length) for (let k = 2; k < highway.length; k += 2) {
    const ax = highway[k - 2]!, az = highway[k - 1]!, bx = highway[k]!, bz = highway[k + 1]!; if (Math.hypot(bx - ax, bz - az) > 60) continue;
    segment(ax, az, bx, bz, x0, z0, dstep, dpx, VERGE_M + range, (at, d) => { const o = at * 4; if (detail[o + 3] === LOT) detail[o] = Math.min(detail[o]!, code(d - VERGE_M)); });
  }
  // Streets, then rails over them: the surface with the point deepest inside it decides the tone.
  for (const cell of near) for (const list of [cell.streets, cell.rails]) for (const line of list) {
    if (size > 1 && line.half < 3.2) continue; // lost at the coarse squares' distance
    const tone = Math.round(line.tone * 255);
    alongLine(line, x0, z0, dstep, dpx, line.half + range, (at, d) => { const o = at * 4, v = code(line.half - d); if (v > detail[o]! || v > 120) { detail[o] = Math.max(v, detail[o]!); if (v > 72) { detail[o + 2] = tone; detail[o + 3] = 0; } } if (list === cell.rails) ballast[at] = 1; });
  }
  // Water: which side of its outlines each point lies on, and how near them it is.
  const wet = new Uint8Array(dpx * dpx), away = new Float32Array(dpx * dpx).fill(range); let any = false;
  for (const cell of near) for (const area of cell.areas) {
    if (area.kind !== LAND.water || area.x1 < x0 - range || area.x0 > x0 + side + range || area.z1 < z0 - range || area.z0 > z0 + side + range) continue;
    any = true;
    const c0 = cell.x - x0, c1 = c0 + LAND_CELL_M, r0 = cell.z - z0, r1 = r0 + LAND_CELL_M;
    fill(area, x0, z0, dstep, dpx, (row, from, to) => { const mid = (row + .5) * dstep; if (mid < r0 || mid >= r1) return; wet.fill(1, row * dpx + Math.max(from, Math.ceil(c0 / dstep - .5)), row * dpx + Math.min(to, Math.ceil(c1 / dstep - .5))); });
    const e = area.edges, border = (v: number, low: number) => Math.abs(v - (low - 32)) < .3 || Math.abs(v - (low + LAND_CELL_M + 32)) < .3;
    for (let k = 0; k < e.length; k += 4) {
      // Sides made by cutting the area to its cell are not shores.
      if ((e[k] === e[k + 2] && border(e[k]!, cell.x)) || (e[k + 1] === e[k + 3] && border(e[k + 1]!, cell.z))) continue;
      segment(e[k]!, e[k + 1]!, e[k + 2]!, e[k + 3]!, x0, z0, dstep, dpx, range, (at, d) => { if (d < away[at]!) away[at] = d; });
    }
  }
  // A railway crosses water on its own bridge (land-rails.ts), not on a bed of stones.
  if (any) for (let k = 0; k < wet.length; k++) if (wet[k] && ballast[k]) detail[k * 4] = 0;
  if (any) for (let k = 0; k < wet.length; k++) detail[k * 4 + 1] = code(wet[k] ? away[k]! : -away[k]!);
  if (size === 1) for (const cell of near) for (const line of cell.brooks) alongLine(line, x0, z0, dstep, dpx, line.half + range, (at, d) => { const v = code(line.half - d); if (v > detail[at * 4 + 1]!) detail[at * 4 + 1] = v; });
  // Hide only brook paint inside the road formation. Preserve polygon water
  // under actual bridges, including the colour pass below.
  if(size===1)for(let k=2;k<highway.length;k+=2){
    const ax=highway[k-2],az=highway[k-1],bx=highway[k],bz=highway[k+1];
    if(Math.hypot(bx-ax,bz-az)>60)continue;
    segment(ax,az,bx,bz,x0,z0,dstep,dpx,VERGE_M+range,(at,d)=>{
      if(!wet[at])detail[at*4+1]=Math.min(detail[at*4+1],code(d-VERGE_M));
    });
  }
  // Under brooks and the first metres of a shore the colour layer still holds the land: give it the water's.
  for (let r = 0; r < cpx; r++) for (let q = 0; q < cpx; q++) {
    const o = (r * cpx + q) * 4, d = (Math.floor((r + .5) * dpx / cpx) * dpx + Math.floor((q + .5) * dpx / cpx)) * 4;
    if (detail[d + 1]! > 100 && classes[Math.floor((r + .5) * CLASS_PX / cpx) * CLASS_PX + Math.floor((q + .5) * CLASS_PX / cpx)] !== LAND.water && colour[o + 3]! < 128) { const w = WATER[home]; colour[o] = w[0] + 14; colour[o + 1] = w[1] + 12; colour[o + 2] = w[2] + 8; colour[o + 3] = 128; }
  }
  // The shader knows this picture's water by its blue (land-ground.ts), so a silty river is painted bluer than it is: it was taken for brown ground.
  if (px.baked) for (let k = 0; k < cpx * cpx; k++) {
    const d = (Math.floor((Math.floor(k / cpx) + .5) * dpx / cpx) * dpx + Math.floor((k % cpx + .5) * dpx / cpx)) * 4, o = k * 4, metres = (v: number) => (v / 255 * 2 - 1) * EDGE_RANGE_M * size;
    const paved = Math.min(1, Math.max(0, metres(detail[d]!) / dstep + .5)), water = Math.min(1, Math.max(0, metres(detail[d + 1]!) / dstep + .5)) * (1 - paved), tone = detail[d + 2]! / 255;
    if (paved + water < .01) continue;
    for (let c = 0; c < 3; c++) { const land = colour[o + c]!, street = [73, 73, 74][c]! + ([143, 133, 117][c]! - [73, 73, 74][c]!) * tone; colour[o + c] = Math.round(land * (1 - paved - water) + street / BAKED_LIGHT * paved + (land * .3 + [24, 42, 62][c]! / BAKED_LIGHT) * water); }
    colour[o + 3] = Math.max(colour[o + 3]!, Math.round(255 * (paved + water)));
  }
  // Colours are stored multiplied by their cover, so that blank land beside a field does not darken its edge.
  for (let o = 0; o < colour.length; o += 4) { const a = colour[o + 3]! / 255; if (a < 1) for (let k = 0; k < 3; k++) colour[o + k] = Math.round(colour[o + k]! * a); }
  return { size, i, j, classes, colour, colourPx: cpx, detail, detailPx: dpx };
}

/** A square's layer at half its size, and so on down to one texel: the pictures the graphics card draws it from in the distance. */
export function mapLevels(data: Uint8Array, px: number): Uint8Array[] {
  const out = [data];
  for (let size = px, from = data; size > 1;) {
    const half = Math.max(1, size >> 1), to = new Uint8Array(half * half * 4);
    for (let r = 0; r < half; r++) for (let q = 0; q < half; q++) for (let k = 0; k < 4; k++) { const a = (Math.min(size - 1, r * 2) * size + Math.min(size - 1, q * 2)) * 4 + k, right = size > 1 ? 4 : 0, down = size > 1 ? size * 4 : 0; to[(r * half + q) * 4 + k] = (from[a]! + from[a + right]! + from[a + down]! + from[a + right + down]! + 2) >> 2; }
    out.push(to); from = to; size = half;
  }
  return out;
}

/** The last numeric slot records age in years for non-farmed event polygons. */
export function disturbance(event:string,age:number){
  if(event==='slide')return 1;
  if(event==='burn')return age>=24?-1:3;
  if(event==='cut')return age>=16?-1:2;
  return 0;
}

export function fieldStage(crop:Crop,season:LandSeason,seed:number){
 if(season==='winter')return 'dormant';
 if(season==='spring'&&(crop==='orchard'||crop==='blueberry'))return 'bloom';
 if(season==='autumn'&&crop==='cranberry')return 'flood';
 if(season==='summer'&&(crop==='cut-hay'||crop==='alfalfa'||crop==='hay'&&seed<.48))return 'windrow';
 if(season==='autumn'&&(crop==='grain'||crop==='hay'||crop==='cut-hay'))return 'stubble';
 return 'growing';
}
