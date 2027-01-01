/**
 * The trains that run on the mapped main lines, and the cars parked in the yards: what each piece of
 * rolling stock looks like, how trains are made up and where they are at a given moment. The makes,
 * colours and timetable are the game's own; no railway's livery or name is used. Pictures only:
 * nothing about them is saved, and they follow from the time alone.
 */
import { landHash as hash } from './land-map';
import { FACE, ThingBuilder, type LandThingPart, type Rgb } from './land-things';

export const STOCK = ['engine-red', 'engine-dark', 'hopper', 'gondola', 'tank', 'boxcar', 'autorack', 'stack-a', 'stack-b', 'stack-c', 'flat', 'coach', 'dome'] as const;
export type Stock = typeof STOCK[number];
/** Length over the couplers, metres. */
export const STOCK_LENGTH_M: Readonly<Record<Stock, number>> = { 'engine-red': 22.6, 'engine-dark': 22.6, hopper: 18, gondola: 16.2, tank: 17.4, boxcar: 18.6, autorack: 28, 'stack-a': 18.4, 'stack-b': 18.4, 'stack-c': 18.4, flat: 22.5, coach: 26, dome: 26 };
const UNDER: Rgb = [38, 38, 40];

/** The shape of one car: along +x, its foot on the top of the rails, its middle at the origin. */
export function buildStock(kind: Stock): LandThingPart {
  const out = new ThingBuilder(), L = STOCK_LENGTH_M[kind] - .9; out.begin(1, 1, false);
  const box = (x: number, y: number, z: number, long: number, wide: number, high: number, wall: Rgb, roof: Rgb = wall, face: number = FACE.plain, gable = 0) => out.box(x, y, z, long, wide, high, 0, wall, roof, face, .37, gable, 0, 0);
  const trucks = (from = L / 2 - 2.6) => { for (const side of [-1, 1]) { box(side * from, .12, 0, 2.7, 2.2, .82, UNDER); } };
  /** Slanted or barrel shapes: rings along x of the same outline. */
  const loft = (rings: readonly (readonly [number, readonly (readonly [number, number])[]])[], rgb: (k: number) => Rgb) => {
    for (let r = 1; r < rings.length; r++) { const [x0, a] = rings[r - 1]!, [x1, b] = rings[r]!; for (let k = 0; k < a.length; k++) { const m = (k + 1) % a.length; out.face([[x0, a[k]![1], a[k]![0]], [x1, b[k]![1], b[k]![0]], [x1, b[m]![1], b[m]![0]], [x0, a[m]![1], a[m]![0]]], rgb(k)); } }
    for (const [ring, flip] of [[rings[0]!, true], [rings.at(-1)!, false]] as const) { const corners = ring[1].map(([z, y]) => [ring[0], y, z] as const); out.face(flip ? [...corners].reverse() : corners, rgb(0)); }
  };
  if (kind === 'engine-red' || kind === 'engine-dark') {
    const body: Rgb = kind === 'engine-red' ? [158, 34, 32] : [44, 46, 50], trim: Rgb = kind === 'engine-red' ? [58, 34, 34] : [196, 84, 40];
    trucks(L / 2 - 3.4); box(-L / 2 + 3.4, .1, 0, 4.3, 2.4, .95, UNDER); box(L / 2 - 3.4, .1, 0, 4.3, 2.4, .95, UNDER); box(0, .45, 0, 6, 2.6, .85, [52, 54, 56]);
    box(0, 1.15, 0, L, 3.05, .38, trim); box(-1.9, 1.53, 0, L - 6.4, 2.05, 2.75, body, [64, 64, 66]); box(-L / 2 + 3.4, 3.7, 0, 5.2, 3, .85, [70, 72, 74]);
    box(L / 2 - 4.3, 1.53, 0, 2.7, 3.05, 3.1, body, body); box(L / 2 - 2.98, 3.35, 0, .16, 2.7, .75, [26, 32, 38]); for (const side of [-1, 1]) box(L / 2 - 4.3, 3.35, side * 1.49, 1.7, .16, .75, [26, 32, 38]);
    box(L / 2 - 1.75, 1.53, 0, 2.4, 1.9, 1.55, body); box(L / 2 - .1, .3, 0, .4, 2.9, .95, trim); for (const side of [-1, 1]) { box(L / 2 - .57, 2.35, side * .28, .16, .3, .26, [255, 246, 222], [255, 246, 222], FACE.lamp); box(L / 2 - .57, 1.05, side * 1.05, .16, .22, .2, [255, 246, 222], [255, 246, 222], FACE.lamp); }
  } else if (kind === 'hopper') {
    trucks(); const o = (w: number, low: number, high: number): (readonly [number, number])[] => [[-w * .35, low], [w * .35, low], [w, low + 1.3], [w, high], [w * .6, high + .35], [-w * .6, high + .35], [-w, high], [-w, low + 1.3]];
    loft([[-L / 2 + .3, o(1.5, 2.2, 4.1)], [-L / 2 + 1.9, o(1.55, .75, 4.1)], [L / 2 - 1.9, o(1.55, .75, 4.1)], [L / 2 - .3, o(1.5, 2.2, 4.1)]], k => k === 4 ? [150, 146, 136] : [172, 166, 152]);
  } else if (kind === 'gondola') { trucks(); box(0, .85, 0, L - .4, 3.1, 2.75, [122, 118, 114], [30, 30, 32], FACE.ribbed); box(-.4, 3.5, 0, L - 2.4, 2.2, .06, [34, 34, 36], [34, 34, 36], FACE.plain, .55); }
  else if (kind === 'tank') {
    trucks(); const ring = (r: number): (readonly [number, number])[] => Array.from({ length: 10 }, (_, k) => [-Math.sin(k / 10 * Math.PI * 2) * r, 2.55 - Math.cos(k / 10 * Math.PI * 2) * r] as const);
    loft([[-L / 2 + .6, ring(.95)], [-L / 2 + 1.2, ring(1.5)], [L / 2 - 1.2, ring(1.5)], [L / 2 - .6, ring(.95)]], () => [46, 47, 50]); box(0, 4, 0, 1.5, 1.2, .5, [66, 68, 70]); box(0, .8, 0, L, .9, .4, UNDER);
  } else if (kind === 'boxcar') { trucks(); box(0, 1.05, 0, L - .3, 3.1, 3.35, [116, 64, 48], [146, 146, 144], FACE.ribbed, 0); for (const side of [-1, 1]) box(0, 1.15, side * 1.54, 3.2, .16, 3, [104, 52, 38]); }
  else if (kind === 'autorack') { trucks(L / 2 - 4); box(0, 1, 0, L - .3, 3.1, 4.6, [170, 168, 158], [150, 152, 152], FACE.ribbed); for (const y of [1.2, 2.7, 4.2]) for (const side of [-1, 1]) box(0, y, side * 1.53, L - 2, .16, 1.15, [142, 144, 140]); }
  else if (kind === 'flat') { trucks(); box(0, 1, 0, L, 2.8, .3, [84, 74, 66]); for (const x of [-7.2, -2.4, 2.4, 7.2]) box(x, 1.3, 0, 4.7, 2.6, 2.5, x < 0 ? [164, 146, 118] : [186, 188, 182], [190, 186, 174]); }
  else if (kind === 'coach' || kind === 'dome') {
    trucks(L / 2 - 4.2); const paint: Rgb = kind === 'dome' ? [30, 58, 96] : [176, 178, 180]; box(0, .75, 0, L - .2, 3, 3.1, paint, [150, 152, 154]); box(0, 2.1, 0, L - 3, 3.06, .95, [30, 36, 42], [30, 36, 42]);
    if (kind === 'dome') box(0, 3.85, 0, L - 5, 2.9, 1.15, [58, 76, 88], [92, 108, 118]); else box(0, 1.6, 0, L - .15, 3.05, .28, [206, 176, 84]);
  } else {
    trucks(L / 2 - 2.2); box(0, .5, 0, L - 3, 2.9, .9, [96, 82, 72]); const colours: readonly (readonly [Rgb, Rgb])[] = [[[112, 70, 62], [78, 92, 106]], [[170, 170, 164], [106, 76, 64]], [[82, 100, 92], [150, 120, 84]]], [low, high] = colours[kind === 'stack-a' ? 0 : kind === 'stack-b' ? 1 : 2]!;
    box(0, .62, 0, 12.2, 2.45, 2.75, low, low, FACE.ribbed); box(0, 3.42, 0, kind === 'stack-c' ? 12.2 : 16.15, 2.55, 2.85, high, high, FACE.ribbed);
  }
  return out.finish()[0]!;
}

/** Trains on one line follow each other this far apart, all the same way: most of the line is one track. */
export const TRAIN_SPACING_M = 21000;
const FREIGHT_MPS = 17.5;
const FREIGHT_MIN_CARS=62,FREIGHT_EXTRA_CARS=40,PASSENGER_CARS=14;
// A deliberately conservative bound: the longest possible freight train
// has three engines and at most 101 cars, each no longer than an autorack.
const MAX_STOCK_LENGTH_M=Math.max(...Object.values(STOCK_LENGTH_M));
const MAX_TRAIN_LENGTH_M=Math.max(FREIGHT_MIN_CARS+FREIGHT_EXTRA_CARS-1+3,PASSENGER_CARS+1)*MAX_STOCK_LENGTH_M;
export interface Train { readonly cars: readonly Stock[]; /** Distance of each car's middle behind the front of the train. */ readonly behind: Float32Array; readonly lengthM: number }
const made = new Map<number, Train>();
/** What the `n`th train of a line is made up of. */
export function trainOf(line: number, n: number): Train {
  const key = line * 4096 + n, had = made.get(key); if (had) return had;
  const u = hash(line, n, 301), engine: Stock = hash(line, 7, 303) < .55 ? 'engine-red' : 'engine-dark', cars: Stock[] = [engine, engine];
  if (u < .1) { cars.pop(); for (let k = 0; k < PASSENGER_CARS; k++) cars.push(k % 5 === 2 ? 'dome' : 'coach'); } else {
    const count = FREIGHT_MIN_CARS + Math.floor(FREIGHT_EXTRA_CARS * hash(line, n, 305)); let kind: Stock = 'boxcar', left = 0; const mixed: readonly Stock[] = ['boxcar', 'tank', 'hopper', 'flat', 'autorack', 'gondola'];
    for (let k = 0; k < count; k++) {
      const v = hash(line * 131 + n, k, 307);
      if (u < .34) cars.push('hopper'); else if (u < .56) cars.push('gondola'); else if (u < .8) cars.push((['stack-a', 'stack-b', 'stack-c'] as const)[Math.floor(v * 3)]!);
      else { if (left-- <= 0) { kind = mixed[Math.floor(v * mixed.length)]!; left = 1 + Math.floor(9 * hash(line * 131 + n, k, 309)); } cars.push(kind); }
      // One more engine helps in the middle of a long train.
      if (k === Math.floor(count * .55)) cars.push(engine);
    }
  }
  const behind = new Float32Array(cars.length); let at = 0; cars.forEach((car, k) => { const long = STOCK_LENGTH_M[car]; behind[k] = at + long / 2; at += long; });
  const train = { cars, behind, lengthM: at }; if (made.size > 200) made.clear(); made.set(key, train); return train;
}
/** Which way the trains of a line run, and how fast. */
export const lineSpeed = (line: number): number => (hash(line, 11, 311) < .5 ? -1 : 1) * FREIGHT_MPS * (.85 + .4 * hash(line, 13, 313));
/** Fronts of the trains that reach into a stretch of a line at `timeS`: number of the train and metres along the line. */
export function trainsBetween(line: number, lengthM: number, timeS: number, fromM: number, toM: number): { n: number; frontM: number; way: 1 | -1 }[] {
  const speed = lineSpeed(line), way = speed < 0 ? -1 : 1, round = Math.ceil((lengthM + 2200) / TRAIN_SPACING_M) * TRAIN_SPACING_M, trains = round / TRAIN_SPACING_M, out: { n: number; frontM: number; way: 1 | -1 }[] = [];
  for (let n = 0; n < trains; n++) {
    const run = ((n * TRAIN_SPACING_M + Math.abs(speed) * timeS + hash(line, 17, 315) * TRAIN_SPACING_M) % round + round) % round, frontM = way > 0 ? run : lengthM - run;
    // Do not construct or look up an invisible train's entire consist.
    if(way>0?frontM<fromM||frontM-MAX_TRAIN_LENGTH_M>toM:frontM>toM||frontM+MAX_TRAIN_LENGTH_M<fromM)continue;
    const backM = frontM - way * trainOf(line, n).lengthM;
    if (Math.max(frontM, backM) >= fromM && Math.min(frontM, backM) <= toM) out.push({ n, frontM, way });
  }
  return out;
}
/** Cars standing on a siding: positions along it, or none. */
export function parkedCars(seed: number, lengthM: number): { car: Stock; atM: number }[] {
  if (lengthM < 90 || hash(seed, 3, 321) > .55) return [];
  const kinds: readonly Stock[] = ['hopper', 'tank', 'boxcar', 'gondola', 'flat', 'autorack', 'stack-b'], out: { car: Stock; atM: number }[] = []; let at = 20 + 60 * hash(seed, 5, 323), kind = kinds[Math.floor(hash(seed, 7, 325) * kinds.length)]!; const until = lengthM - 15 - 80 * hash(seed, 9, 327);
  for (let k = 0; ; k++) { if (hash(seed, k, 329) < .16) kind = kinds[Math.floor(hash(seed, k, 331) * kinds.length)]!; const long = STOCK_LENGTH_M[kind]; if (at + long > until) return out; out.push({ car: kind, atM: at + long / 2 }); at += long; }
}
