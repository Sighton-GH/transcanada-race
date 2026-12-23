/**
 * Paints the two texture arrays buildings are drawn from (src/world/facade-layers.ts). Everything
 * is computed here: no image is downloaded and no photograph or facade data is used (modelled).
 *
 * Cladding layers are near-neutral, so one wall texture serves every wall colour: rgb is the
 * surface, alpha is how much of the wall colour it takes (mortar takes little).
 * Opening layers: rgb is the part's own colour, alpha 0 leaves the wall showing, up to .5 covers it,
 * above .5 is glass (`openingAlpha`). Row 0 is the bottom.
 */
import { CLAD, CLAD_LAYERS, OPENING, OPENING_LAYERS, SIGNS_PER_LAYER, SIGN_WORDS } from '../world/facade-layers';

type Rgb = readonly [number, number, number];
export interface LayerArray { data: Uint8Array; size: number; layers: number }

/** Alpha bytes of a covering part (door, frame, sign) and of glass. */
export const SOLID = 128, GLASS = 255;

const hash = (x: number, y: number, seed: number) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** Smooth noise 0..1 that repeats after `period` cells. */
function noise(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const at = (i: number, j: number) => hash(((i % period) + period) % period, ((j % period) + period) % period, seed);
  const a = at(xi, yi) + (at(xi + 1, yi) - at(xi, yi)) * sx, b = at(xi, yi + 1) + (at(xi + 1, yi + 1) - at(xi, yi + 1)) * sx;
  return a + (b - a) * sy;
}

export function paintCladding(size: number): LayerArray {
  const data = new Uint8Array(size * size * 4 * CLAD_LAYERS);
  const layer = (index: number, at: (u: number, v: number, x: number, y: number) => readonly [number, number]) => {
    let o = index * size * size * 4;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const [value, tint] = at((x + .5) / size, (y + .5) / size, x, y), c = Math.max(0, Math.min(255, value * 255));
      data[o++] = c; data[o++] = c; data[o++] = c; data[o++] = Math.max(0, Math.min(255, tint * 255));
    }
  };
  const grain = (x: number, y: number, seed: number) => hash(x, y, seed) - .5;
  layer(CLAD.siding, (u, v, x, y) => {
    // Lap boards about 17 cm to the weather: a shadow under each butt edge, lighter toward it.
    const row = v * 18, t = row - Math.floor(row), n = Math.floor(row), joint = Math.abs(u - hash(n, 3, 5)) < .003 ? -.12 : 0;
    return [(t < .1 ? .66 + t * 2.4 : .9 + .05 * (1 - t)) + joint + (hash(n, 1, 9) - .5) * .035 + grain(x, y, 11) * .02, 1];
  });
  layer(CLAD.stucco, (u, v, x, y) => [.9 + (noise(u * 6, v * 6, 6, 21) - .5) * .05 + (noise(u * 48, v * 48, 48, 22) - .5) * .07 + grain(x, y, 23) * .05, 1]);
  layer(CLAD.brick, (u, v) => {
    const r = v * 40, n = Math.floor(r), c = u * 14 + (n % 2) * .5, m = Math.floor(c), fv = r - n, fu = c - m, mortar = fv < .17 || fu < .055;
    if (mortar) return [.74, .25];
    return [.78 + hash(m % 14, n, 31) * .24 - (fv > .85 ? .05 : 0), 1];
  });
  layer(CLAD.metal, (u, v, x, y) => {
    // Vertical ribs every 30 cm, one flank lit and one in shade.
    const t = u * 10 - Math.floor(u * 10), rib = t < .07 ? 1.02 : t < .13 ? .97 : t < .2 ? .7 : t > .5 && t < .54 ? .85 : .9;
    return [rib + (noise(u * 4, v * 3, 4, 41) - .5) * .03 + grain(x, y, 42) * .012, 1];
  });
  layer(CLAD.concrete, (u, v, x, y) => {
    const joint = Math.min(u, 1 - u) < .004 || Math.abs(v - .5) < .0035 ? -.25 : 0, reveal = Math.abs(v - .08) < .006 ? -.1 : 0;
    return [.88 + joint + reveal + (noise(u * 7, v * 7, 7, 51) - .5) * .09 + (noise(u * 30, v * 4, 30, 52) - .5) * .05 + grain(x, y, 53) * .04, 1];
  });
  layer(CLAD.board, (u, v, x, y) => {
    const b = u * 15, n = Math.floor(b), t = b - n;
    return [(t < .08 ? .52 : .86 + (hash(n, 7, 61) - .5) * .14) + (noise(u * 60, v * 5, 60, 62) - .5) * .12 + grain(x, y, 63) * .03, 1];
  });
  layer(CLAD.shingle, (u, v, x, y) => {
    // 14.5 cm courses of tabs, each tab its own shade.
    const r = v * 20, n = Math.floor(r), t = r - n, c = u * 11 + hash(n, 2, 71), m = Math.floor(c) % 11;
    return [.74 + hash(m, n, 72) * .22 - (t < .14 ? .2 : 0) + grain(x, y, 73) * .12, 1];
  });
  layer(CLAD.seam, (u, v, x, y) => {
    const t = u * 8 - Math.floor(u * 8);
    return [(t < .05 ? 1.04 : t < .13 ? .62 : .9) + (noise(u * 5, v * 5, 5, 81) - .5) * .04 + grain(x, y, 82) * .01, 1];
  });
  layer(CLAD.membrane, (u, v, x, y) => {
    const lap = (v * 3 - Math.floor(v * 3)) < .012 ? -.12 : 0;
    return [.84 + lap + (noise(u * 5, v * 5, 5, 91) - .5) * .2 + (noise(u * 17, v * 17, 17, 92) - .5) * .1 + grain(x, y, 93) * .1, 1];
  });
  layer(CLAD.plain, (u, v, x, y) => [.93 + (noise(u * 5, v * 5, 5, 95) - .5) * .03 + grain(x, y, 96) * .012, 1]);
  // Weathering: broad stains, and streaks running down (read as a multiplier by the material).
  layer(CLAD.grime, (u, v) => [.5 + (noise(u * 6, v * 6, 6, 97) - .5) * .5 + (noise(u * 37, v * 3, 37, 98) - .5) * .32 + (noise(u * 14, v * 14, 14, 99) - .5) * .2, 1]);
  return { data, size, layers: CLAD_LAYERS };
}

/** A painter for one opening layer, in metres of a bay `w` wide and a storey `h` high. */
class Bay {
  private readonly from: number;
  constructor(private readonly data: Uint8Array, private readonly size: number, layer: number, readonly w = 3.2, readonly h = 2.9, base: Rgb = [190, 188, 182]) {
    this.from = layer * size * size * 4;
    for (let i = this.from, end = this.from + size * size * 4; i < end; i += 4) { data[i] = base[0]; data[i + 1] = base[1]; data[i + 2] = base[2]; data[i + 3] = 0; }
  }
  fill(x0: number, y0: number, x1: number, y1: number, colour: Rgb | ((fx: number, fy: number, px: number, py: number) => Rgb), alpha: number) {
    const s = this.size, X0 = Math.max(0, Math.round(x0 / this.w * s)), X1 = Math.min(s, Math.max(X0 + 1, Math.round(x1 / this.w * s))), Y0 = Math.max(0, Math.round(y0 / this.h * s)), Y1 = Math.min(s, Math.max(Y0 + 1, Math.round(y1 / this.h * s)));
    for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) {
      const c = typeof colour === 'function' ? colour((x - X0 + .5) / (X1 - X0), (y - Y0 + .5) / (Y1 - Y0), x, y) : colour, o = this.from + (y * s + x) * 4;
      this.data[o] = c[0]; this.data[o + 1] = c[1]; this.data[o + 2] = c[2]; this.data[o + 3] = alpha;
    }
  }
  /** Glass with a soft sky reflection, shaded where the wall's reveal overhangs it. */
  glass(x0: number, y0: number, x1: number, y1: number, options: { blind?: number; curtains?: number; dark?: number; seed?: number } = {}) {
    const { blind = 0, curtains = 0, dark = 1, seed = 0 } = options, width = x1 - x0, height = y1 - y0;
    this.fill(x0, y0, x1, y1, (fx, fy, px, py) => {
      const sheen = .5 + .5 * Math.sin((fx * 1.7 + fy * 2.3) * 2.1 + seed), reveal = Math.min(1, .45 + (1 - fy) * height / .14 * .55) * Math.min(1, .62 + fx * width / .1 * .38);
      if (fy > 1 - blind) { const slat = Math.floor(py / 3) % 2 ? .93 : 1; return [178 * slat * reveal, 174 * slat * reveal, 164 * slat * reveal]; }
      if (fx < curtains || fx > 1 - curtains) { const fold = .82 + .18 * Math.sin(px * .9); return [150 * fold * reveal, 142 * fold * reveal, 128 * fold * reveal]; }
      const k = dark * reveal * (.8 + .35 * fy + .16 * sheen);
      return [46 * k, 58 * k, 68 * k];
    }, GLASS);
  }
  /** A framed window: shadow round the reveal, casing, sill, glass and mullions. */
  window(x: number, y: number, w: number, h: number, o: { frame?: Rgb; casing?: number; panes?: number; bar?: number; sill?: boolean; blind?: number; curtains?: number; dark?: number; seed?: number } = {}) {
    const { frame = [226, 225, 219], casing = .09, panes = 1, sill = true } = o, bar = .045;
    this.fill(x - casing - .03, y - casing - .13, x + w + casing + .03, y + h + casing + .02, [30, 28, 26], 40);
    this.fill(x - casing, y - casing, x + w + casing, y + h + casing, (_fx, fy) => fy > .97 ? [frame[0] * .8, frame[1] * .8, frame[2] * .8] : frame, SOLID);
    if (sill) this.fill(x - casing - .04, y - casing - .03, x + w + casing + .04, y - casing + .05, [Math.min(255, frame[0] * 1.06), Math.min(255, frame[1] * 1.06), Math.min(255, frame[2] * 1.06)], SOLID);
    this.fill(x - .025, y - .025, x + w + .025, y + h + .025, [frame[0] * .55, frame[1] * .55, frame[2] * .55], SOLID);
    this.glass(x, y, x + w, y + h, o);
    for (let i = 1; i < panes; i++) this.fill(x + w * i / panes - bar / 2, y, x + w * i / panes + bar / 2, y + h, [frame[0] * .92, frame[1] * .92, frame[2] * .92], SOLID);
    if (o.bar !== undefined) this.fill(x, y + h * o.bar - bar / 2, x + w, y + h * o.bar + bar / 2, [frame[0] * .92, frame[1] * .92, frame[2] * .92], SOLID);
  }
  /** Raised panels on a door leaf. */
  leaf(x: number, y: number, w: number, h: number, colour: Rgb, cols: number, rows: number) {
    const mul = (k: number): Rgb => [colour[0] * k, colour[1] * k, colour[2] * k];
    this.fill(x, y, x + w, y + h, colour, SOLID);
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const m = .07 * Math.min(1, w / cols / .5), px = x + w * i / cols + m, py = y + h * j / rows + m, pw = w / cols - 2 * m, ph = h / rows - 2 * m;
      this.fill(px, py, px + pw, py + ph, mul(.72), SOLID); this.fill(px + .02, py + .02, px + pw, py + ph - .02, mul(1.05), SOLID); this.fill(px + .035, py + .035, px + pw - .02, py + ph - .035, mul(.95), SOLID);
    }
  }
}

export function paintOpenings(size: number): LayerArray {
  const data = new Uint8Array(size * size * 4 * OPENING_LAYERS), bay = (layer: number, w?: number, h?: number, base?: Rgb) => new Bay(data, size, layer, w, h, base);
  const dark: Rgb = [58, 58, 60], steel: Rgb = [150, 152, 154], white: Rgb = [226, 225, 219];
  bay(OPENING.house);
  bay(OPENING.house + 1).window(.75, .95, 1.7, 1.2, { panes: 2, curtains: .12, seed: 1 });
  { const b = bay(OPENING.house + 2); for (const x of [.62, 1.72]) b.window(x, .85, .86, 1.4, { bar: .5, blind: x < 1 ? .42 : .3, seed: x * 3 }); }
  bay(OPENING.house + 3).window(1.15, 1.3, .9, .85, { bar: .5, blind: .5, seed: 4 });
  bay(OPENING.house + 4).window(.45, .7, 2.3, 1.5, { panes: 3, curtains: .15, seed: 6 });
  { const b = bay(OPENING.apartment); b.window(.35, .05, 1.55, 2.1, { panes: 2, frame: [205, 206, 206], casing: .05, sill: false, curtains: .2, seed: 2 }); b.window(2.2, .9, .7, 1.25, { frame: [205, 206, 206], casing: .05, blind: .35, seed: 5 }); }
  bay(OPENING.apartment + 1).window(.6, .8, 2, 1.4, { panes: 2, frame: [205, 206, 206], casing: .05, blind: .25, seed: 7 });
  { // Front door with a sidelight, a lamp and a step.
    const b = bay(OPENING.door);
    b.fill(.95, .0, 2.55, 2.3, [30, 28, 26], 40); b.fill(1, 0, 2.5, 2.25, white, SOLID); b.leaf(1.08, .04, .95, 2.1, [96, 52, 44], 2, 3);
    b.glass(2.13, .15, 2.4, 2.1, { dark: 1.2 }); b.fill(1.92, 1, 1.97, 1.08, [200, 180, 120], SOLID); b.fill(.75, 1.75, .87, 1.95, [235, 215, 160], GLASS); b.fill(.8, 0, 2.7, .05, [150, 148, 142], SOLID);
  }
  for (const [layer, w, cols] of [[OPENING.garage, 3.2, 4], [OPENING.garageDouble, 5.8, 8]] as const) {
    const b = bay(layer, w), x = .3, leafW = w - .6;
    b.fill(x - .14, 0, x + leafW + .14, 2.42, white, SOLID); b.leaf(x, .02, leafW, 2.2, [205, 203, 196], cols, 4);
    b.fill(x, 2.14, x + leafW, 2.24, [80, 78, 74], SOLID);
    for (let i = 0; i < cols; i++) b.glass(x + leafW * i / cols + .1, 1.76, x + leafW * (i + 1) / cols - .1, 2.05, { dark: .9 });
  }
  for (const layer of [OPENING.shop, OPENING.shopDoor]) {
    const b = bay(layer, 3.2, 3.6);
    b.fill(0, 0, 3.2, 3.05, dark, SOLID); b.fill(0, 0, 3.2, .42, [112, 108, 102], SOLID);
    // The glazing runs from bay to bay; a transom row above the main panes.
    for (const [x0, x1] of [[.05, 1.57], [1.63, 3.15]] as const) { b.glass(x0, .5, x1, 2.35, { dark: 1.15, seed: x0 }); b.glass(x0, 2.42, x1, 2.97, { dark: .9, seed: x1 }); }
    if (layer === OPENING.shopDoor) { b.fill(.5, 0, 2.7, 2.4, dark, SOLID); for (const x of [.58, 1.64]) { b.glass(x, .22, x + .98, 2.3, { dark: 1.1 }); b.fill(x + (x < 1 ? .84 : .06), 1, x + (x < 1 ? .9 : .12), 1.4, steel, SOLID); } }
    else for (let i = 0; i < 3; i++) b.fill(.25 + i * .42, .75, .52 + i * .42, 1.35 + (i % 2) * .25, [[176, 150, 96], [120, 72, 60], [92, 112, 92]][i] as unknown as Rgb, GLASS);
  }
  { const b = bay(OPENING.ribbon, 3.2, 3.6); b.fill(0, .95, 3.2, 2.75, [30, 28, 26], 40); b.fill(0, 1, 3.2, 2.7, [70, 72, 74], SOLID); for (const x of [.04, 1.1, 2.16]) b.glass(x, 1.06, x + 1, 2.64, { dark: 1.1, seed: x * 4, blind: x > 2 ? .4 : 0 }); }
  { const b = bay(OPENING.curtain, 3.2, 3.2); b.fill(0, 0, 3.2, 3.2, [84, 90, 94], SOLID); for (const x of [.03, 1.09, 2.15]) { b.glass(x, .95, x + 1.02, 3.17, { dark: 1.3, seed: x * 3 }); b.fill(x, .03, x + 1.02, .9, (_x, fy) => [60 + fy * 14, 72 + fy * 14, 82 + fy * 14], SOLID); } }
  { // Loading door: ribbed curtain, bumpers, a lamp.
    const b = bay(OPENING.dock, 4, 4.2); b.fill(.3, 0, 3.7, 3.85, [78, 78, 78], SOLID);
    b.fill(.42, .02, 3.58, 3.65, (_x, fy) => { const t = fy * 22 - Math.floor(fy * 22), k = t < .18 ? .7 : .95 + .08 * t; return [196 * k, 197 * k, 195 * k]; }, SOLID);
    b.fill(.3, 0, .42, 1.1, [200, 170, 50], SOLID); b.fill(3.58, 0, 3.7, 1.1, [200, 170, 50], SOLID); b.fill(1.85, 3.9, 2.15, 4.05, [235, 220, 175], GLASS);
  }
  { const b = bay(OPENING.manDoor); b.fill(1.1, 0, 2.1, 2.2, [70, 70, 72], SOLID); b.fill(1.17, 0, 2.03, 2.13, [122, 126, 128], SOLID); b.fill(1.9, .95, 1.96, 1.1, [40, 40, 40], SOLID); b.fill(1.5, 2.35, 1.7, 2.45, [235, 220, 175], GLASS); }
  { // One motel unit: door, window with drapes, air conditioner under it.
    const b = bay(OPENING.motel, 3.9, 2.7); b.fill(.35, 0, 1.4, 2.2, white, SOLID); b.leaf(.42, .02, .91, 2.08, [70, 92, 98], 1, 2);
    b.window(1.85, .95, 1.55, 1.15, { curtains: .3, panes: 2, seed: 2 }); b.fill(2.2, .3, 3.1, .72, (_x, fy) => Math.floor(fy * 8) % 2 ? [150, 148, 142] : [110, 108, 104], SOLID); b.fill(1.52, 1.75, 1.64, 1.95, [235, 215, 160], GLASS);
  }
  { const b = bay(OPENING.barnDoor, 4.6, 4), red: Rgb = [214, 208, 194]; b.fill(.3, 0, 4.3, 3.5, red, SOLID); for (const x of [.42, 2.36]) { b.fill(x, .1, x + 1.82, 3.4, (fx) => Math.floor(fx * 9) % 2 ? [92, 54, 46] : [84, 48, 42], SOLID);
    b.fill(x, .1, x + 1.82, 3.4, (fx, fy) => Math.abs(fx - fy) < .06 || fx < .07 || fx > .93 || fy < .04 || fy > .96 ? red : Math.floor(fx * 9) % 2 ? [92, 54, 46] : [84, 48, 42], SOLID); } }
  bay(OPENING.basement).window(1, 1.35, 1.2, .7, { panes: 2, blind: .2, seed: 3 });
  bay(OPENING.punched, 3.2, 3.4).window(.7, 1, 1.8, 1.6, { frame: dark, casing: .06, panes: 2, bar: .75, dark: 1.1, blind: .2, seed: 5 });
  { const b = bay(OPENING.clerestory, 4, 3); b.fill(0, 1.95, 4, 2.65, [96, 98, 98], SOLID); for (let i = 0; i < 4; i++) b.glass(i + .05, 2, i + .95, 2.6, { dark: 1.6, seed: i }); }
  { const b = bay(OPENING.church, 3, 5), x = 1.05, w = .9; b.fill(x - .12, .9, x + w + .12, 3.6, white, SOLID); b.fill(x + .1, 3.6, x + w - .1, 4, white, SOLID); b.fill(x + .3, 4, x + w - .3, 4.2, white, SOLID);
    b.fill(x, 1, x + w, 3.6, (fx, fy) => { const c = hash(Math.floor(fx * 3), Math.floor(fy * 7), 5); return c < .3 ? [92, 58, 52] : c < .6 ? [52, 70, 98] : [104, 92, 56]; }, GLASS); b.fill(x + .16, 3.6, x + w - .16, 3.88, [52, 70, 98], GLASS); }
  { const b = bay(OPENING.soffitLight, 4, 4, [225, 226, 224]); b.fill(0, 0, 4, 4, (fx, fy) => Math.floor(fx * 8) % 1 || fx * 8 % 1 < .04 ? [196, 198, 197] : [222 - fy, 223 - fy, 221 - fy], SOLID); b.fill(1.45, 1.45, 2.55, 2.55, [150, 152, 152], SOLID); b.fill(1.55, 1.55, 2.45, 2.45, [252, 250, 240], GLASS); }
  { const b = bay(OPENING.pump, 1, 1); b.fill(0, 0, 1, 1, [206, 208, 208], SOLID); b.fill(0, .82, 1, 1, [38, 74, 112], SOLID); b.fill(.18, .52, .82, .76, [26, 30, 32], SOLID); b.fill(.24, .57, .6, .71, [150, 178, 150], GLASS); for (let i = 0; i < 3; i++) b.fill(.2 + i * .22, .38, .36 + i * .22, .47, [[176, 60, 48], [210, 170, 60], [70, 120, 80]][i] as unknown as Rgb, SOLID); b.fill(.12, .08, .24, .34, [40, 40, 42], SOLID); b.fill(.76, .08, .88, .34, [40, 40, 42], SOLID); }
  paintLettering(data, size);
  return { data, size, layers: OPENING_LAYERS };
}

const SIGN_COLOURS: readonly (readonly [Rgb, string])[] = [[[92, 40, 34], '#f3ead6'], [[32, 74, 58], '#f2f0e4'], [[214, 206, 188], '#3a3430'], [[34, 62, 96], '#eef1f2'], [[58, 56, 54], '#f0d9a0'], [[176, 134, 54], '#2c2620'], [[226, 224, 216], '#7a2f28'], [[70, 92, 98], '#f4f2ea']];
/** Sign faces and the fuel price board. Lettering needs a canvas; without one (tests) the boards stay blank. */
function paintLettering(data: Uint8Array, size: number) {
  const rowH = size / SIGNS_PER_LAYER, canvas = typeof document === 'undefined' ? null : document.createElement('canvas');
  const board = (layer: number, bottom: number, height: number, ground: Rgb, draw: (c: CanvasRenderingContext2D) => void) => {
    let pixels: Uint8ClampedArray | null = null;
    if (canvas) {
      canvas.width = size; canvas.height = height; const c = canvas.getContext('2d', { willReadFrequently: true });
      if (c) { c.fillStyle = `rgb(${ground.join()})`; c.fillRect(0, 0, size, height); c.textAlign = 'center'; c.textBaseline = 'middle'; draw(c); pixels = c.getImageData(0, 0, size, height).data; }
    }
    for (let y = 0; y < height; y++) for (let x = 0; x < size; x++) {
      const o = ((layer * size + bottom + y) * size + x) * 4, i = ((height - 1 - y) * size + x) * 4;
      for (let k = 0; k < 3; k++) data[o + k] = pixels ? pixels[i + k]! : ground[k]!;
      data[o + 3] = SOLID;
    }
  };
  SIGN_WORDS.forEach((word, i) => {
    const [ground, ink] = SIGN_COLOURS[i % SIGN_COLOURS.length]!;
    board(OPENING.signs + Math.floor(i / SIGNS_PER_LAYER), (i % SIGNS_PER_LAYER) * rowH, rowH, ground, c => {
      c.strokeStyle = ink; c.lineWidth = size / 128; c.strokeRect(size * .02, size * .02, size * .96, rowH - size * .04);
      c.fillStyle = ink; let px = rowH * .56; c.font = `700 ${px}px Arial, sans-serif`; const w = c.measureText(word).width; if (w > size * .86) { px *= size * .86 / w; c.font = `700 ${px}px Arial, sans-serif`; } c.fillText(word, size / 2, rowH / 2 + px * .04);
    });
  });
  board(OPENING.price, 0, size, [30, 62, 100], c => {
    c.fillStyle = '#f0f0ea'; c.font = `700 ${size * .17}px Arial, sans-serif`; c.fillText('FUEL', size / 2, size * .15);
    [['REG', '169.9'], ['MID', '184.9'], ['DSL', '176.9']].forEach(([name, price], i) => { const y = size * (.4 + i * .22); c.fillStyle = '#15181a'; c.fillRect(size * .06, y - size * .09, size * .88, size * .18); c.fillStyle = '#e8e6dc'; c.font = `600 ${size * .1}px Arial, sans-serif`; c.fillText(name!, size * .24, y); c.fillStyle = '#ffd27a'; c.font = `700 ${size * .15}px Arial, sans-serif`; c.fillText(price!, size * .66, y); });
  });
}
