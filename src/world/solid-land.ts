/**
 * What stops a car on the land beside the road, besides the planted trees (src/render/roadside-trees.ts) and the first
 * row of buildings: the trunks of the forest behind them, trees of the mapped land, its farther buildings, poles, lamps,
 * parked cars, bales and walls.
 *
 * It is the same at every graphics level, and what is solid is drawn at every level when the car comes near. The numbers
 * are made with the tile, in its worker, together with an index by place: the page only looks up what is near the car,
 * so a new stretch of road costs it nothing (src/app/land-solids.ts).
 */
import { FOREST_SPECIES, formOf, type ForestSpecies } from './forest-mix';
import { TREE_TABLE } from '../render/generated/trees';
import type { Vec3 } from './geodesy';

/** Numbers a tree: x, y (ground), z in the route's frame, height in metres, and species plus a random share (0..1) of the tree's own. */
export const TREE_STRIDE = 5;
/** Numbers a thing: x, y (ground), z in the route's frame, half its length (0: it is round), half its width or its radius, how far it reaches up and down from there, and its turn from x toward z. */
export const THING_STRIDE = 8;
/** A car gets at most this far beyond the verge, beside the widest interchanges (src/app/map-edge.ts): what stands farther out is a picture only. */
export const CAR_REACH_M = 520;

/** Things by place: the numbers of those in a square follow each other in `items`. */
export interface CellIndex { /** Squares that hold something, in order. */ readonly keys: Uint32Array; /** Where each one's items begin, and the end. */ readonly starts: Uint32Array; readonly items: Uint32Array }
export interface SolidLand {
  /** Trees that are drawn only near the camera: they take the place of a picture of one or several trees there. */
  readonly close: Float32Array;
  readonly things: Float32Array;
  /** The way up for the things, where it is not the y axis: a section's land leans by up to three degrees in the joined route's frame, and a long hall with it. */
  readonly up?: Vec3;
  /** Solid trees: numbers below the forest's own count are trees of the tile's forest, the others follow in `close`. */
  readonly treeCells: CellIndex;
  readonly thingCells: CellIndex;
}

export const CELL_M = 24;
/** Squares along x first, so those of one x and a run of z follow each other. */
const cellKey = (cx: number, cz: number) => (cx + 0x8000) * 0x10000 + (cz + 0x8000);
const cellOf = (metres: number) => Math.floor(metres / CELL_M);

/** `extent` gives the plan rectangle of item `i`, or null where it is left out. */
export function indexByCell(count: number, extent: (i: number) => readonly [x0: number, z0: number, x1: number, z1: number] | null): CellIndex {
  const cells = new Map<number, number[]>(); let total = 0;
  for (let i = 0; i < count; i++) {
    const e = extent(i); if (!e || !e.every(Number.isFinite)) continue;
    for (let cx = cellOf(e[0]); cx <= cellOf(e[2]); cx++) for (let cz = cellOf(e[1]); cz <= cellOf(e[3]); cz++) { const key = cellKey(cx, cz), cell = cells.get(key); if (cell) cell.push(i); else cells.set(key, [i]); total++; }
  }
  const keys = Uint32Array.from(cells.keys()).sort(), starts = new Uint32Array(keys.length + 1), items = new Uint32Array(total); let at = 0;
  keys.forEach((key, k) => { starts[k] = at; for (const i of cells.get(key)!) items[at++] = i; });
  starts[keys.length] = at; return { keys, starts, items };
}
/** Every item in the squares that a circle touches; an item that lies in several comes several times. */
export function itemsAround(index: CellIndex, x: number, z: number, radiusM: number, visit: (item: number) => void): void {
  const { keys, starts, items } = index; if (!keys.length) return;
  const z0 = cellOf(z - radiusM), z1 = cellOf(z + radiusM);
  for (let cx = cellOf(x - radiusM), last = cellOf(x + radiusM); cx <= last; cx++) {
    const from = cellKey(cx, z0), to = cellKey(cx, z1); let low = 0, high = keys.length;
    while (low < high) { const mid = (low + high) >> 1; if (keys[mid]! < from) low = mid + 1; else high = mid; }
    for (; low < keys.length && keys[low]! <= to; low++) for (let i = starts[low]!; i < starts[low + 1]!; i++) visit(items[i]!);
  }
}

const TALL_OF = new Map(TREE_TABLE.map(row => [row.key as string, row.heightM]));
/** Height of a tree model at scale 1. */
const MODEL_HEIGHT_M = 20.3;
/** Trunk of a tree 20 m tall, metres across the half, as thick as it is drawn. */
const TRUNK_M: Readonly<Partial<Record<ForestSpecies, number>>> = {
  'veteran-red-cedar': .4, 'western-red-cedar': .35, 'bigleaf-maple': .29, 'red-alder': .26, 'lombardy-poplar': .27, 'trembling-aspen': .25, 'paper-birch': .24, 'lodgepole-pine': .26, 'subalpine-fir': .27, snag: .26,
  'vine-maple': .13, willow: .16, 'rocky-mountain-juniper': .2,
};
const USUAL_TRUNK_M = .3;
/** A tree this tall stops a car: the same line as for the planted ones (MIN_SOLID_TREE_HEIGHT_M). Brush and saplings give way. */
export const SOLID_TREE_FROM_M = 3;
/** The highest part of a trunk that a car can touch. */
const TRUNK_UP_M = 6;
/** The trunk of tree `i` of a list, or null for brush and saplings. `heightM` in the list is the tree model's scale; a bush model is far lower than its number. */
export function trunkOf(list: Float32Array, i: number): { radiusM: number; upM: number; tallM: number; species: number } | null {
  const at = i * TREE_STRIDE, code = list[at + 4]!, species = Math.floor(code), own = code - species, kind = FOREST_SPECIES[species]!, scaled = list[at + 3]!;
  if (kind === 'big-sagebrush' || !(scaled >= SOLID_TREE_FROM_M)) return null;
  const turned = own * 61.1, tall = (TALL_OF.get(formOf(kind, scaled, turned - Math.floor(turned))) ?? MODEL_HEIGHT_M) * scaled / MODEL_HEIGHT_M;
  if (tall < SOLID_TREE_FROM_M) return null;
  return { radiusM: Math.max(.1, (TRUNK_M[kind] ?? USUAL_TRUNK_M) * scaled / 20), upM: Math.min(TRUNK_UP_M, tall * .8), tallM: tall, species };
}

const EMPTY = new Float32Array(0);
/** The solids of a finished tile, in the frame it stands in: call it last, when nothing moves any more. */
export function solidLand(forest: Float32Array = EMPTY, close: Float32Array = EMPTY, things: Float32Array = EMPTY, up?: Vec3): SolidLand {
  const inForest = Math.floor(forest.length / TREE_STRIDE), count = inForest + Math.floor(close.length / TREE_STRIDE);
  return {
    close, things, ...(up && { up }),
    treeCells: indexByCell(count, i => { const list = i < inForest ? forest : close, k = i < inForest ? i : i - inForest, x = list[k * TREE_STRIDE]!, z = list[k * TREE_STRIDE + 2]!; return trunkOf(list, k) && [x, z, x, z]; }),
    thingCells: indexByCell(Math.floor(things.length / THING_STRIDE), i => {
      const at = i * THING_STRIDE, x = things[at]!, z = things[at + 2]!, l = things[at + 3]!, w = things[at + 4]!, c = Math.abs(Math.cos(things[at + 7]!)), s = Math.abs(Math.sin(things[at + 7]!)), a = l ? l * c + w * s : w, b = l ? l * s + w * c : w;
      return [x - a, z - b, x + a, z + b];
    }),
  };
}
/** The things of a tile, each put through `to`: a box goes with the middles of its sides, so it turns and stretches as what is drawn does. */
export function moveThings(things: Float32Array, to: (x: number, y: number, z: number) => Readonly<{ x: number; y: number; z: number }>): Float32Array {
  const out = things.slice();
  for (let i = 0; i < out.length; i += THING_STRIDE) {
    const x = out[i]!, y = out[i + 1]!, z = out[i + 2]!, long = out[i + 3]!, wide = out[i + 4]!, c = Math.cos(out[i + 7]!), s = Math.sin(out[i + 7]!); let at = to(x, y, z);
    if (long) {
      const a = to(x - c * long, y, z - s * long), b = to(x + c * long, y, z + s * long), d = to(x + s * wide, y, z - c * wide), e = to(x - s * wide, y, z + c * wide);
      at = { x: (a.x + b.x + d.x + e.x) / 4, y: (a.y + b.y + d.y + e.y) / 4, z: (a.z + b.z + d.z + e.z) / 4 };
      out[i + 3] = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / 2; out[i + 4] = Math.hypot(e.x - d.x, e.y - d.y, e.z - d.z) / 2; out[i + 7] = Math.atan2(b.z - a.z, b.x - a.x);
    }
    out[i] = at.x; out[i + 1] = at.y; out[i + 2] = at.z;
  }
  return out;
}
