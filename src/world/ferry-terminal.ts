/**
 * The ferry terminal at Horseshoe Bay, where Highway 1 begins: the holding lanes beside the last 400 m of the road, the
 * ticket booths, the covered loading ramp that the traffic drives into, the berth with a ferry at it and the passenger
 * building. The lanes, the ramps and the berth lie where OpenStreetMap has them (ways 198563120 to 198563170, ODbL 1.0),
 * moved beside the drawn road as every mapped road is; the shapes are the game's own, and nothing carries a company's name.
 *
 * The pavement is a mapped road like any other (road-links.ts), so the ground, the wheels and the trees know it. What
 * stands on it goes into the first tile's things (land-things.ts): one drawn part with the houses and lamps round it.
 */
import { startGridSlots, GRID_SIZE, GRID_ROW_M, GRID_STAGGER_M } from './grid-slots';
import { crossSection, oppositeCarriageway } from './carriageway';
import { frameAt, type InterchangePaint, type Vec } from './interchanges';
import { FACE, type Rgb, type ThingBuilder } from './land-things';
import { highwaySide, type GroupPlan, type LinkRow } from './road-links';
import { ROAD_SURFACE_RISE_M } from './road-surface';
import { SEA_ABOVE_ELLIPSOID_M } from './land-seasons';
import type { WaterSurface } from './water-crossings';
import type { WorldRoute } from './route';

export const FERRY_ROUTE_ID = 'nrn-bc-hope-offline-v1';
/** Lanes of the lot, their width, and how far along the road they stand side by side before they close up to the booths. */
const LANES = 11, LANE_M = 2.9, FULL_M = 200, LOT_END_M = 430, NARROW_M = 5;
/** The ticket booths, metres along the road, and the bar where the lanes stop. */
const BOOTHS_M = 318, LANES_FROM_M = 292, STOP_M = -18;
/** The pavement goes on this far behind the road's own beginning, down to the berth. */
const APRON_M = 104, SLOPE_FROM_M = 58, APRON_FALL_M = 4.4;
/** The covered ramp that traffic for the ferry drives into. */
export const LOADING_HALL = { frontM: 17, backM: -16, highM: 6.4 } as const;
/** Depth of the passenger building's lower floor: the ground under its far corner is almost 5 m lower than the road. */
const TERMINAL_BASE_M = 7;
/** The sea below the ellipsoid's height here, as the far water has it (land-seasons.ts). */
const SEA_HEIGHT_M = -SEA_ABOVE_ELLIPSOID_M;
/** Bow of the ferry, its length and the middle of its berth to the left of the road's line. */
const SHIP = { bowM: -122, lengthM: 128, lateralM: -43, halfBeamM: 12.6 } as const;
const STEP_M = 5;
/** The rows of the starting grid, as start-grid.ts has them, and the line just ahead of its first row. */
export const START_LINE_M = (GRID_SIZE / 2 - 1) * GRID_ROW_M + GRID_STAGGER_M + 5;

/** A place `along` metres past the road's beginning (negative: behind it, straight on) and `d` to the right of its line. */
function place(route: WorldRoute, along: number, d: number): { x: number; z: number; y: number; tx: number; tz: number } {
  const f = frameAt(route, Math.max(0, along)), back = Math.min(0, along);
  return { x: f.x + f.tx * back + f.nx * d, z: f.z + f.tz * back + f.nz * d, y: f.y + ROAD_SURFACE_RISE_M, tx: f.tx, tz: f.tz };
}
const lotWidth = (s: number) => s <= FULL_M ? LANES * LANE_M + 1.2 : Math.max(NARROW_M, LANES * LANE_M + 1.2 - (LANES * LANE_M + 1.2 - NARROW_M) * (s - FULL_M) / (LOT_END_M - FULL_M));
/** Fall of the apron behind the road's beginning, eased at both ends. */
const fall = (along: number) => { const t = Math.max(0, Math.min(1, (-along - SLOPE_FROM_M) / (APRON_M - SLOPE_FROM_M))); return APRON_FALL_M * t * t * (3 - 2 * t); };

/** The coarse hillside continues straight through the mapped berth.
 * Recess only the ground behind the loading apron. The same datum that
 * places the hull defines the waterline, even after a section transform. */
export function ferryBasin(route: WorldRoute, anchor: Readonly<{ x: number; y: number; z: number }>, ground: Float32Array): WaterSurface | undefined {
  if (!ferryLot(route)) return;
  const f = frameAt(route, 0), first = route.sample(0);
  const water = first.y + SEA_HEIGHT_M - first.height - anchor.y;
  const left = SHIP.lateralM - SHIP.halfBeamM - 13;
  for (let i = 0; i < ground.length; i += 3) {
    const x = ground[i]! + anchor.x - f.x, z = ground[i + 2]! + anchor.z - f.z;
    const back = -x * f.tx - z * f.tz, side = x * f.nx + z * f.nz;
    const edge = Math.min(back - APRON_M, 390 - back, side - left + 14, 100 - side);
    if (edge <= 0) continue;
    const share = Math.min(1, edge / 14);
    ground[i + 1] = ground[i + 1]! - Math.max(0, ground[i + 1]! - water + 3) * share;
  }
  const positions: number[] = [], indices: number[] = [], uvs: number[] = [];
  // The seaward end overlaps the open bay. The shore clips the other sides.
  for (const along of [-470, -98]) for (const side of [left - 24, 270]) {
    const p = place(route, along, side);
    positions.push(p.x - anchor.x, water, p.z - anchor.z); uvs.push(p.x / 8, p.z / 8);
  }
  indices.push(0, 2, 1, 1, 2, 3);
  return { tone: 'sea', positions: Float32Array.from(positions), indices: Uint32Array.from(indices), uvs };
}

const cache = new WeakMap<WorldRoute, GroupPlan | null>();
/** The lot and the apron as a mapped road, or null on any other route. */
export function ferryLot(route: WorldRoute): GroupPlan | null {
  let plan = cache.get(route); if (plan !== undefined) return plan;
  if (route.id !== FERRY_ROUTE_ID || route.length < LOT_END_M + 100) { cache.set(route, null); return null; }
  const rows: LinkRow[] = [];
  for (let along = -APRON_M; along <= LOT_END_M; along += STEP_M) {
    const p = place(route, along, 0), s = Math.max(0, along), side = highwaySide(route, s, -1), left = side.paved - lotWidth(s), t = Math.max(0, Math.min(1, (-along - SLOPE_FROM_M) / 30));
    // Behind the road's beginning the pavement takes in the road's own width, and closes up towards the berth.
    const right = along >= 0 ? side.paved + .3 : highwaySide(route, 0, 1).paved * (1 - t) + (SHIP.lateralM + 7) * t, l = along >= 0 ? left : left * (1 - t) + (SHIP.lateralM - 7) * t;
    rows.push({ u: along + APRON_M, x: p.x, z: p.z, nx: p.tz, nz: -p.tx, y: side.height - fall(along) - .02, tilt: 0, left: l, right, laneLeft: l, laneRight: right, s: Math.max(.5, s), bridge: false, beside: false, hideLeft: false, hideRight: along >= 0, hideAll: false });
  }
  const spec = { id: 'ferry-lot', kind: 'road' as const, name: 'Ferry terminal', lanes: LANES, oneway: true, level: 0, points: [], plain: true as const };
  plan = { spec: { id: 'ferry', exit: '', name: 'Ferry terminal', fromM: 0, toM: LOT_END_M, edges: [], links: [spec] }, links: [{ spec, rows, grade: .1, fromM: .5, toM: LOT_END_M }], fromM: 0, toM: LOT_END_M };
  cache.set(route, plan); return plan;
}

/** Lines between the holding lanes, the bar they stop at, and the boxes of the starting grid with the line before it. */
export function ferryPaint(route: WorldRoute, interval: readonly [number, number], anchor: Readonly<{ x: number; y: number; z: number }>, lift: number): InterchangePaint[] {
  if (!ferryLot(route)) return [];
  const out: InterchangePaint[] = [], at = (along: number, d: number): Vec => { const p = place(route, along, d), y = along < 0 || d < highwaySide(route, along, -1).paved ? highwaySide(route, Math.max(0, along), -1).height - .02 : p.y; return [p.x - anchor.x, y + lift - anchor.y, p.z - anchor.z]; };
  // The starting grid (src/ai/start-grid.ts): a bracket before each of the sixteen cars, and the line they start from.
  for (const slot of startGridSlots(route, 0)) {
    const s = slot.chainageM + 2.9, d = slot.lateralM;
    if (s < interval[0] || s >= interval[1]) continue;
    out.push({ colour: 'white', rows: [0, .14].map(v => ({ left: at(s + v, d - 1.2), right: at(s + v, d + 1.2), v })) });
    for (const e of [-1.2, 1.06]) out.push({ colour: 'white', rows: [-1.1, 0].map(v => ({ left: at(Math.max(.02, s + v), d + e), right: at(Math.max(.02, s + v), d + e + .14), v })) });
  }
  { const c = crossSection(route.sample(START_LINE_M).width), from = c.pavedLeftM + .2, count = Math.floor((c.pavedRightM - .2 - from) / .8); if (START_LINE_M >= interval[0] && START_LINE_M < interval[1]) for (let row = 0; row < 2; row++) for (let k = row; k < count; k += 2) out.push({ colour: 'white', rows: [0, .8].map(v => ({ left: at(START_LINE_M + row * .8 + v, from + k * .8), right: at(START_LINE_M + row * .8 + v, from + (k + 1) * .8), v })) }); }
  const mine = (s: number) => Math.max(.01, s) >= interval[0] && Math.max(.01, s) < interval[1];
  const line = (from: number, to: number, d: (s: number) => number, half: number, step = 6) => {
    let rows: InterchangePaint['rows'] = []; const count = Math.max(1, Math.ceil((to - from) / step));
    for (let k = 0; k <= count; k++) { const s = from + (to - from) * k / count; if (mine(s)) rows.push({ left: at(s, d(s) - half), right: at(s, d(s) + half), v: s - from }); else { if (rows.length > 1) out.push({ colour: 'white', rows }); rows = []; } }
    if (rows.length > 1) out.push({ colour: 'white', rows });
  };
  const inner = (s: number) => highwaySide(route, Math.max(0, s), -1).paved - .7;
  for (let k = 0; k <= LANES; k++) { const share = k / LANES; line(STOP_M, LANES_FROM_M, s => inner(s) - share * (lotWidth(Math.max(0, s)) - 1.2), .06); }
  line(STOP_M - .5, STOP_M, () => inner(0) - (LANES * LANE_M) / 2, LANES * LANE_M / 2, 1);
  return out;
}

export interface FerryBox { name: string; /** Middle of its foot. */ x: number; y: number; z: number; /** Along the road, across it, and up. */ long: number; wide: number; high: number; /** Direction of its long side, radians from +x towards +z. */ angle: number; wall: Rgb; roof: Rgb; kind: number; solid: boolean }
const WHITE: Rgb = [195, 201, 204], GREY: Rgb = [150, 154, 156], DARK: Rgb = [30, 33, 37], BLUE: Rgb = [36, 78, 122], CONCRETE: Rgb = [158, 156, 150], STEEL: Rgb = [112, 118, 124], GLASS: Rgb = [54, 70, 82], AMBER: Rgb = [255, 206, 120], GREEN: Rgb = [90, 230, 140], RUBBER: Rgb = [38, 38, 40];
const PAINTS: readonly Rgb[] = [[174, 183, 188], [46, 48, 52], [122, 126, 132], [148, 34, 36], [44, 74, 122], [186, 178, 160], [60, 88, 70], [186, 194, 197]];
const roll = (k: number) => { const v = Math.sin(k * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };

const boxes = new WeakMap<WorldRoute, readonly FerryBox[]>();
/** Everything that stands at the terminal, as boxes in the route's frame. */
export function ferryBoxes(route: WorldRoute): readonly FerryBox[] {
  let list = boxes.get(route); if (list) return list; const out: FerryBox[] = []; list = out; boxes.set(route, list);
  if (!ferryLot(route)) return list;
  const width = route.sample(0).width, sea = route.sample(0).y + (SEA_HEIGHT_M - route.sample(0).height);
  const box = (name: string, along: number, d: number, y: number, long: number, wide: number, high: number, wall: Rgb, options: { roof?: Rgb; kind?: number; solid?: boolean; turn?: number; base?: number } = {}) => {
    const p = place(route, along, d), base = options.base ?? (name.startsWith('booth-') || name.startsWith('waiting-') ? highwaySide(route, along, -1).height - .02 : p.y); out.push({ name, x: p.x, y: base + y, z: p.z, long, wide, high, angle: Math.atan2(p.tz, p.tx) + (options.turn ?? 0), wall, roof: options.roof ?? wall, kind: options.kind ?? FACE.plain, solid: options.solid ?? false });
  };
  // ---- Booths -------------------------------------------------------------------------------------
  { const edge = highwaySide(route, BOOTHS_M, -1).paved, w = lotWidth(BOOTHS_M), count = Math.floor((w - 1) / 3.5), step = (w - 1) / count, middle = edge - w / 2;
    box('booth-canopy', BOOTHS_M, middle, 5, 9, w + 1.5, .7, WHITE, { roof: GREY }); box('booth-fascia', BOOTHS_M + 4.6, middle, 4.95, .2, w + 1.5, .8, BLUE);
    for (let k = 0; k <= count; k++) { const d = edge - .5 - k * step; box(`booth-${k}`, BOOTHS_M, d, -.12, 3, 1.05, 2.62, WHITE, { roof: GREY, kind: FACE.works, solid: true }); box(`booth-glass-${k}`, BOOTHS_M, d, 1.1, 3.04, 1.08, .93, GLASS); box(`booth-post-${k}`, BOOTHS_M, d, 2.5, .35, .35, 2.5, STEEL); if (k < count) box(`booth-light-${k}`, BOOTHS_M + 4.75, d - step / 2, 5.1, .12, 1, .45, k % 3 === 2 ? AMBER : GREEN, { kind: FACE.lamp }); } }
  // ---- The covered ramp over the lanes that come to an end here ---------------------------------------
  { const o = oppositeCarriageway(width), outer = o.pavedOuterM - .35, inner = o.pavedInnerM + .35, w = inner - outer, middle = (inner + outer) / 2, { frontM, backM, highM } = LOADING_HALL, long = frontM - backM, mid = (frontM + backM) / 2;
    box('hall-left', mid, outer - .2, 0, long, .4, highM, WHITE, { kind: FACE.ribbed, solid: true }); box('hall-right', mid, inner + .2, 0, long, .4, highM, WHITE, { kind: FACE.ribbed, solid: true });
    box('hall-roof', mid, middle, highM, long + 1.2, w + 1.6, .5, GREY); box('hall-back', backM + .2, middle, 0, .4, w, highM, DARK, { solid: true });
    // The inside is dark, a little in from the walls so that both sides of each are seen as what they are.
    box('hall-inner-left', mid - .3, outer + .06, 0, long - .8, .1, highM, DARK); box('hall-inner-right', mid - .3, inner - .06, 0, long - .8, .1, highM, DARK); box('hall-ceiling', mid - .3, middle, highM - .16, long - .8, w, .12, DARK);
    box('hall-fascia', frontM + .15, middle, highM - 1.5, .3, w + 1.6, 2.3, BLUE); box('hall-stripe', frontM + .32, middle, highM - 1.5, .06, w + 1.6, .22, WHITE);
    for (const l of [0, 1, 2]) box(`hall-lamp-${l}`, frontM - 5 - l * 8, middle, highM - .3, .3, w * .7, .1, AMBER, { kind: FACE.lamp });
    letters('FERRY', frontM + .36, middle, highM - 1.05, 1.5, (along, d, y, s) => box('hall-letter', along, d, y, .08, s, s, WHITE));
    // From the hall to the berth.
    const to = { along: SHIP.bowM + 4, d: SHIP.lateralM }, from = { along: backM, d: middle - 2 }, run = 6;
    for (let k = 0; k < run; k++) { const t = (k + .5) / run, a = from.along + (to.along - from.along) * t, d = from.d + (to.d - from.d) * t, turn = Math.atan2(to.d - from.d, to.along - from.along), l = Math.hypot(to.along - from.along, to.d - from.d) / run, y = -fall(a) - (t > .8 ? 1 : 0); box(`gangway-${k}`, a, d, y + .05, l + .3, 7.2, 5.2, WHITE, { roof: GREY, kind: FACE.ribbed, solid: true, turn }); if (k > 3) box(`gangway-pier-${k}`, a, d, sea - 2 - route.sample(0).y, 1.4, 6, y + route.sample(0).y - sea + 2, CONCRETE, { turn }); } }
  // ---- A few cars that wait for the next sailing -------------------------------------------------------
  { const inner = (s: number) => highwaySide(route, s, -1).paved - .7, line = (s: number, k: number) => inner(s) - (k + .5) / LANES * (lotWidth(s) - 1.2);
    for (let k = 1; k < LANES; k++) { const count = Math.floor(3 + roll(k) * 13); for (let i = 0; i < count; i++) { const s = 3 + i * 6.6 + roll(k * 31 + i) * 1.1, d = line(s, k) + (roll(k * 17 + i) - .5) * .3, tall = roll(k * 7 + i * 3) < .38, paint = PAINTS[Math.floor(roll(k * 13 + i * 5) * PAINTS.length)]!, long = tall ? 4.8 : 4.4;
      box('waiting-car', s, d, .34, long, 1.82, tall ? .78 : .56, paint, { solid: true }); box('waiting-cab', s + .25, d, tall ? 1.12 : .9, long * (tall ? .66 : .52), 1.6, tall ? .62 : .5, DARK, { roof: paint });
      for (const e of [-1, 1]) {
        box('waiting-wheels', s + e * long * .31, d, -.04, .64, 1.87, .61, RUBBER);
        box('waiting-tail', s + long / 2, d + e * .67, .65, .07, .36, .14, [142, 26, 20]);
      } } } }
  // ---- Passenger building, to the right behind the road's beginning -------------------------------------
  // It stands level with the road, where the bank falls away under it: a lower floor of concrete goes down into the ground.
  { box('terminal-base', -44, 25, -TERMINAL_BASE_M, 33.4, 19.4, TERMINAL_BASE_M, CONCRETE, { kind: FACE.works, solid: true });
    box('terminal', -44, 25, 0, 34, 20, 4.4, WHITE, { roof: GREY, kind: FACE.flats, solid: true }); box('terminal-glass', -44, 14.7, .4, 30, .5, 3.4, GLASS, { kind: FACE.glass }); box('terminal-upper', -48, 26, 4.4, 22, 14, 3.6, WHITE, { roof: GREY, kind: FACE.flats }); box('terminal-eaves', -44, 25, 4.3, 36, 23, .35, BLUE, { roof: GREY });
    letters('FERRY TERMINAL', -26.6, 25, 4.9, .95, (along, d, y, s) => box('terminal-letter', along, d, y, .1, s, s, BLUE)); }
  // ---- The ferry -------------------------------------------------------------------------------------
  { const mid = SHIP.bowM - SHIP.lengthM / 2, L = SHIP.lengthM, B = SHIP.halfBeamM * 2, d = SHIP.lateralM, base = sea, ship = (name: string, along: number, y: number, long: number, wide: number, high: number, wall: Rgb, kind: number = FACE.plain, roof = GREY, at: number = d) => box(name, along, at, y, long, wide, high, wall, { base, kind, roof });
    // Double-ended: the hull and the decks close up in steps to both ends.
    for (const [k, [cut, share]] of ([[0, 1], [7, .86], [13, .66], [18, .4]] as const).entries()) { const long = L - 40 + cut * 2; ship(`hull-${k}`, mid, -1.5, long, B * share, 3.4, BLUE); ship(`hull-white-${k}`, mid, 1.9, long + 1.2, B * share + .1, 3.8, WHITE); }
    ship('car-deck', mid, 5.7, L - 18, B - .8, 4.6, WHITE, FACE.works); ship('bow-door', SHIP.bowM - 9 + .2, 5.8, .3, 9, 4.2, DARK);
    ship('saloon', mid, 10.3, L - 34, B - 2.4, 3.1, WHITE, FACE.flats); ship('sun-deck', mid, 13.4, L - 32, B - 1, .35, GREY); ship('upper', mid, 13.7, L - 74, B - 8, 2.8, WHITE, FACE.flats);
    for (const e of [-1, 1]) { ship(`bridge-${e}`, mid + e * (L / 2 - 26), 13.7, 9, B - 6, 3, WHITE, FACE.glass); ship(`bridge-roof-${e}`, mid + e * (L / 2 - 26), 16.7, 10, B - 5, .3, GREY); ship(`mast-${e}`, mid + e * (L / 2 - 26), 17, .4, .4, 5, STEEL); }
    for (const e of [-1, 1]) ship(`funnel-${e}`, mid, 16.5, 6, 3, 5, BLUE, FACE.plain, DARK, d + e * 5.5);
    for (let k = 0; k < 7; k++) for (const e of [-1, 1]) ship('boat', mid - 24 + k * 8, 13.8, 5.4, 1.8, 1.5, [226, 104, 44], FACE.plain, [226, 104, 44], d + e * (SHIP.halfBeamM - 1.4));
    // Piles that the ship lies against.
    for (let k = 0; k < 6; k++) for (const e of [-1, 1]) if (e < 0 || k < 4) box('pile', SHIP.bowM + 6 - k * 22, d + e * (SHIP.halfBeamM + 2.6), -4, 2.4, 2.4, 10, [96, 82, 66], { base }); }
  return list;
}
/** Letters of small squares, 5 wide and 7 high, to be read by whoever comes towards the road's beginning. */
function letters(text: string, along: number, middle: number, y: number, high: number, put: (along: number, d: number, y: number, size: number) => void): void {
  const FONT: Readonly<Record<string, readonly number[]>> = { F: [31, 16, 16, 30, 16, 16, 16], E: [31, 16, 16, 30, 16, 16, 31], R: [30, 17, 17, 30, 20, 18, 17], Y: [17, 17, 10, 4, 4, 4, 4], T: [31, 4, 4, 4, 4, 4, 4], M: [17, 27, 21, 21, 17, 17, 17], I: [14, 4, 4, 4, 4, 4, 14], N: [17, 25, 21, 19, 17, 17, 17], A: [14, 17, 17, 31, 17, 17, 17], L: [16, 16, 16, 16, 16, 16, 31], ' ': [0, 0, 0, 0, 0, 0, 0] };
  const s = high / 7, wide = (text.length * 6 - 1) * s;
  // Seen from ahead of the road's beginning, looking back, the road's right is on the left hand.
  [...text].forEach((c, k) => FONT[c]!.forEach((row, r) => { for (let b = 0; b < 5; b++) if (row >> (4 - b) & 1) put(along, middle + wide / 2 - (k * 6 + b + .5) * s, y + (6 - r) * s, s); }));
}

/** Puts the terminal into a tile's things. */
export function buildFerryTerminal(route: WorldRoute, anchor: Readonly<{ x: number; y: number; z: number }>, out: ThingBuilder): void {
  for (const b of ferryBoxes(route)) { const X = b.x - anchor.x, Z = b.z - anchor.z;
    if (b.solid || /^(booth-(canopy|post|fascia)|waiting-cab|hall-(roof|fascia)|terminal-upper|hull|saloon|car-deck|bridge-|funnel-|ramp)/.test(b.name)) out.terminal();
    else out.begin(X, Z, true);
    out.box(X, b.y - anchor.y, Z, b.long, b.wide, b.high, b.angle, b.wall, b.roof, b.kind, 7, 0, 0); }
}
/** The ship and what stands in the water beside it: a car that leaves the quay meets them too. */
const AT_THE_BERTH = /^(hull|car-deck|saloon|gangway-pier|pile)/;
/** What a car cannot drive through, for the physics: centre, half sizes and heading as the fixtures have them. */
export function ferrySolids(route: WorldRoute): Array<{ name: string; center: { x: number; y: number; z: number }; halfExtents: { x: number; y: number; z: number }; headingRad: number }> {
  // Streamed vertices are transformed from their section into the common race frame.
  // Static colliders need the same translation and rotation.
  const local = route.sections[0]?.route ?? route, move = local.frame.transformTo(route.frame);
  return ferryBoxes(local).filter(b => b.solid || AT_THE_BERTH.test(b.name)).map(b => {
    const along = move.direction({ x: Math.cos(b.angle), y: 0, z: Math.sin(b.angle) });
    // The ship is drawn a little lower at its far end than a level collider would stand.
    const keel = AT_THE_BERTH.test(b.name) ? 2 : 0;
    return { name: `ferry-${b.name}`, center: move.point({ x: b.x, y: b.y + (b.high - keel) / 2, z: b.z }),
      halfExtents: { x: b.wide / 2, y: (b.high + keel) / 2, z: b.long / 2 }, headingRad: Math.atan2(along.x, along.z) };
  });
}
