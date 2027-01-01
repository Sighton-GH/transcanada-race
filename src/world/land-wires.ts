/**
 * Wires over the land: the mapped transmission lines on their pylons, and wooden poles with power and
 * telephone wires along the streets, country roads and the highway through settled land. Built with the
 * other things on the land (land-things.ts); src/render/land-things.ts keeps wires a pixel wide.
 *
 * OpenStreetMap has nearly every pylon but few of the wooden poles, so where it gives none the poles
 * stand by a rule (docs/SURROUNDINGS.md). Which pole follows on which is planned in line-plan.ts.
 *
 * No wire ends in the air. A span hangs between two poles that stand, and is built whole by the tile that is prepared
 * second of the two it joins: only then are both heights known (LineBook). Where a road or a hill is in the way the poles
 * are taller or one more stands between them; where nothing helps, the wires go down the poles and under the ground.
 */
import type { Vec3 } from './geodesy';
import { LAND } from './land-classes';
import { landHash as hash } from './land-map';
import { FADES, type Rgb, type ThingBuilder, type ThingsInput } from './land-things';
import { planLines, type LineEnd, type PlannedLine, type Site } from './line-plan';
export { walk } from './line-plan';

/** Height above the tile's anchor, only where the tile has ground. */
export type Ground = (x: number, z: number) => number | undefined;
export const LINE_COLOURS = { steel: [138, 142, 146], wire: [58, 60, 64], wood: [102, 91, 78], cable: [44, 44, 46], guy: [122, 126, 130], marker: [204, 176, 44], pipe: [112, 114, 116] } as const satisfies Record<string, Rgb>;
const { steel: STEEL, wire: WIRE, wood: WOOD, cable: CABLE, guy: GUY, marker: MARKER, pipe: PIPE } = LINE_COLOURS;
/** A mapped pole that stands in a drawn road moves at most this far, and a pylon this far. */
const POLE_MOVE_M = 12, PYLON_MOVE_M = 40, PYLON_FOOT_M = 7;
/** A tower that nobody mapped keeps this far from the verge of the highway. */
const TOWER_ROOM_M = 25;
/** Room under the lowest wire over the ground. */
const CLEAR_M = { wood: 4.4, tall: 5.5, pylon: 7 } as const;
/** How much taller than usual a pole may stand to lift its wires over a road. */
const TALLER_M = { wood: 7, tall: 9, pylon: 42 } as const, RAISE_STEP_M = 1;
/** A single span of street wires reaches no farther, as over a river. */
const LONGEST_M = { wood: 340, tall: 900, pylon: Infinity } as const;
/** Poles this near to the road are round, tapered trunks; the ones beyond are drawn as lines. */
const ROUND_POLE_M = 45;

/** One place of the lines that follow the highway. */
export interface HighwayPole { readonly x: number; readonly z: number; /** Height of the road here, above the tile's anchor. */ readonly roadY: number; readonly dx: number; readonly dz: number; readonly own: boolean; /** The line begins anew here. */ readonly first: boolean }

/** A pole or pylon that stands. Heights are the section's own, not a tile's. */
export interface Standing { readonly site: Pick<Site, 'id' | 'kind' | 'kilovolts' | 'dx' | 'dz'>; readonly x: number; readonly z: number; readonly foot: number; top: number }
export interface FenceStanding { readonly x:number; readonly y:number; readonly z:number; readonly kind:number }
/** What one tile stands and hangs of the lines. `null`: nothing can stand there. */
export interface LineSheet { readonly route: string; readonly poles: Map<string, Standing | null>; readonly spans: Set<string>; readonly fencePosts: Map<string,FenceStanding>; readonly fenceBays: Set<string>; /** Spans that no height and no pole between could clear: their wires go under the ground, or are missing between pylons. */ readonly below: { readonly p: Standing; readonly q: Standing }[] }
/** The sheets of the tiles that are prepared and not yet released. */
export class LineBook {
  private readonly sheets = new Map<string, LineSheet>();
  open(tile: string, route: string): LineSheet { const sheet: LineSheet = { route, poles: new Map(), spans: new Set(), fencePosts:new Map(), fenceBays:new Set(), below: [] }; this.sheets.delete(tile); this.sheets.set(tile, sheet); return sheet; }
  /** A tile that was prepared again keeps its newer sheet. */
  close(tile: string, sheet?: LineSheet): void { if (!sheet || this.sheets.get(tile) === sheet) this.sheets.delete(tile); }
  sheet(tile: string): LineSheet | undefined { return this.sheets.get(tile); }
  pole(own: LineSheet, id: string): Standing | null | undefined { let none: null | undefined; for (const sheet of this.sheets.values()) if (sheet !== own && sheet.route === own.route) { const pole = sheet.poles.get(id); if (pole) return pole; if (pole === null) none = null; } return none; }
  spans(own: LineSheet, id: string): boolean { for (const sheet of this.sheets.values()) if (sheet !== own && sheet.route === own.route && sheet.spans.has(id)) return true; return false; }
  fencePost(own:LineSheet,id:string):FenceStanding|undefined { for(const sheet of this.sheets.values())if(sheet!==own&&sheet.route===own.route){const post=sheet.fencePosts.get(id);if(post)return post;}return undefined; }
  fenceBay(own:LineSheet,id:string):boolean { for(const sheet of this.sheets.values())if(sheet!==own&&sheet.route===own.route&&sheet.fenceBays.has(id))return true;return false; }

}

/** Where the ground of this tile ends between a point on it and one that is not, and the height there; the tile beyond finds the same. */
export function edgeBetween(from: { x: number; z: number }, to: { x: number; z: number }, ground: Ground): { x: number; z: number; y: number; t: number } | null {
  let a = 0, b = 1, y = ground(from.x, from.z); if (y === undefined) return null;
  for (let k = 0; k < 9; k++) { const t = (a + b) / 2, h = ground(from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t); if (h === undefined) b = t; else { a = t; y = h; } }
  return { x: from.x + (to.x - from.x) * a, z: from.z + (to.z - from.z) * a, y, t: a };
}

/** Where a pole holds its wires: across the line and down from its top. The last of a wooden pole's is the telephone cable. */
interface Hold { readonly across: number; readonly drop: number; readonly half: number; readonly rgb: Rgb }
const HOLDS: readonly Hold[] = [{ across: -1.05, drop: .35, half: .011, rgb: WIRE }, { across: 0, drop: -.12, half: .011, rgb: WIRE }, { across: 1.05, drop: .35, half: .011, rgb: WIRE }, { across: 0, drop: 4, half: .03, rgb: CABLE }];
const highOf = (p: Standing) => p.top - p.foot;
const armOf = (p: Standing) => p.site.kind === 'pylon' ? Math.min(46, highOf(p)) * .21 : p.site.kind === 'tall' ? 1.6 : 1.05;
/** The heights that the arms of a pylon hang below its top. */
const armDrop = (p: Standing) => p.site.kind === 'pylon' ? Math.min(46, highOf(p)) * .2 : p.site.kind === 'tall' ? highOf(p) * .03 : .35;
function holds(p: Standing, q: Standing): readonly (readonly [p: Hold, q: Hold])[] {
  if (p.site.kind === 'wood' && q.site.kind === 'wood') return HOLDS.map(h => [h, h] as const);
  const wires = p.site.kind === 'pylon' && q.site.kind === 'pylon' ? [-1, 0, 1] : [-1, 1];
  const at = (s: Standing, w: number): Hold => ({ across: w * armOf(s), drop: armDrop(s), half: p.site.kind === 'pylon' || q.site.kind === 'pylon' ? .018 : .014, rgb: WIRE });
  return wires.map(w => [at(p, w), at(q, w)] as const);
}
const sagOf = (p: Standing, q: Standing, length: number) => p.site.kind === 'pylon' && q.site.kind === 'pylon' ? Math.min(14 + Math.max(0, length - 355) * .03, length * length / 9000) : p.site.kind === 'wood' && q.site.kind === 'wood' ? length * length / (2600 + 14 * Math.max(0, length - 60)) : length * length / (4200 + 8 * Math.max(0, length - 100));
const kindOfSpan = (p: Standing, q: Standing) => p.site.kind === 'wood' || q.site.kind === 'wood' ? 'wood' : p.site.kind === 'tall' || q.site.kind === 'tall' ? 'tall' : 'pylon';

/** Where a pole between two others is tried: from the middle outward, on the line first and then a little beside it. */
const SHARES = Array.from({ length: 21 }, (_, k) => .5 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * .044), ASIDE_M = { wood: [0, 3, -3, 7, -7], tall: [0, 8, -8, 16, -16], pylon: [0, 25, -25, 50, -50] } as const;
interface Span { readonly id: string; readonly p: Standing; readonly q: Standing }
/** The mapped lines, and the lines that the map leaves out: along the streets and roads of settled land, and along the highway. */
export function buildLines(input: ThingsInput, out: ThingBuilder, ground: Ground): void {
  const { bounds, anchor, use, taken, built } = input, plan = input.plan ?? input, { beyondVerge, clearing, lowWire } = plan;
  const lines = planLines({ cells: input.cells, use, bounds, beyondVerge, highway: input.highwayPoles });
  const book = input.lines?.book ?? new LineBook(), sheet = input.lines?.sheet ?? book.open('', ''), own = new Set<Standing>(), all = new Map<string, Standing | null | undefined>();
  // A few letters of the section's name are enough to tell its poles from the next section's.
  let mark = 7; for (let k = 0; k < sheet.route.length; k++) mark = (mark * 31 + sheet.route.charCodeAt(k)) % 46_656; out.named = `${mark.toString(36)}:`;
  const height = (x: number, z: number) => { const y = ground(x, z); return y === undefined ? undefined : y + anchor.y; };
  const inWay = (x: number, y: number, z: number) => lowWire(x, y - anchor.y, z);
  /** The pole of a site: null where none can stand, undefined where another tile will say. */
  const pole = (site: Site): Standing | null | undefined => {
    if (all.has(site.id)) return all.get(site.id);
    // Past the end of a section the next one plans its own.
    if (input.past?.(site.x, site.z)) { all.set(site.id, null); return null; }
    let made: Standing | null | undefined = book.pole(sheet, site.id);
    // A site exactly on a shared edge belongs to the tile on its lower-bound side.
    if (made === undefined && site.x >= bounds.x0 && site.x < bounds.x1 && site.z >= bounds.z0 && site.z < bounds.z1) {
      const large = site.kind === 'pylon', here = height(site.x, site.z), at = here === undefined ? null : site.ruled && !large ? clearing(site.x, site.z, 0) : clearing(site.x, site.z, large ? PYLON_MOVE_M : POLE_MOVE_M, large ? PYLON_FOOT_M : undefined), y = at && (at.x !== site.x || at.z !== site.z) ? height(at.x, at.z) : here;
      if (y !== undefined) {
        // The highway's own line stands on the outer edge of the verge, any other beyond it.
        const away = at ? site.topY === undefined ? beyondVerge(at.x, at.z) : Infinity : 0;
        if (!at || away <= (large ? site.ruled ? TOWER_ROOM_M : 3 : 0) || site.ruled && (taken(at.x, at.z) || use.at(at.x, at.z) === LAND.water)) made = null;
        else { made = { site, x: at.x, z: at.z, foot: y, top: y + (site.topY === undefined ? site.high : Math.min(17, Math.max(10, site.topY + anchor.y - y))) }; own.add(made); }
        sheet.poles.set(site.id, made);
      }
    }
    all.set(site.id, made); return made;
  };

  /** The lowest and the highest wire of a span at a share of its way. */
  const wiresAt = (p: Standing, q: Standing, t: number, length = Math.hypot(q.x - p.x, q.z - p.z)) => {
    const sag = 4 * sagOf(p, q, length) * t * (1 - t), wood = p.site.kind === 'wood' && q.site.kind === 'wood', low = (s: Standing) => s.top - (wood ? 4 : armDrop(s)), high = (s: Standing) => s.top + (wood ? .12 : -armDrop(s));
    return [low(p) + (low(q) - low(p)) * t - sag, high(p) + (high(q) - high(p)) * t - sag] as const;
  };
  /** The poles of a span that may still grow, by how much they would have to for its wires to clear every road and the ground; -1 if they cannot. */
  const lift = (p: Standing, q: Standing, most: (s: Standing) => number): number => {
    const length = Math.hypot(q.x - p.x, q.z - p.z), clear = CLEAR_M[kindOfSpan(p, q)], n = Math.max(6, Math.ceil(length / (length > 160 ? 6 : 4))), rises = [own.has(p) ? 1 : 0, own.has(q) ? 1 : 0] as const, room = Math.min(rises[0] ? most(p) : Infinity, rises[1] ? most(q) : Infinity);
    let rise = 0;
    for (let turn = 0; turn < 4; turn++) {
      const before = rise;
      for (let k = 0; k <= n; k++) {
        const t = k / n, x = p.x + (q.x - p.x) * t, z = p.z + (q.z - p.z) * t, [low, high] = wiresAt(p, q, t, length), share = rises[0] * (1 - t) + rises[1] * t, floor = k && k < n ? height(x, z) : undefined;
        if (floor !== undefined && low + rise * share < floor + clear) { if (share < .05) return -1; rise = Math.max(rise, (floor + clear - low) / share); }
        while (inWay(x, low + rise * share, z) || inWay(x, high + rise * share, z) || high - low > 3 && inWay(x, (low + high) / 2 + rise * share, z)) { if (share < .05) return -1; rise += RAISE_STEP_M / share; if (rise > room) return -1; }
        if (rise > room) return -1;
      }
      if (rise === before) return rise;
    }
    return -1;
  };
  const taller = (s: Standing) => TALLER_M[s.site.kind] - (s.top - s.foot - (base.get(s) ?? s.top - s.foot)), base = new Map<Standing, number>();
  const raise = (p: Standing, q: Standing, by: number) => { if (by > 0) for (const s of [p, q]) if (own.has(s)) { if (!base.has(s)) base.set(s, highOf(s)); s.top += by; } };
  const fresh = new Set<Standing>();
  /** Puts one more pole into a span, where it stands on this tile and both halves then clear. */
  const between = (p: Standing, q: Standing, id: string): Standing | null => {
    const like = p.site.kind === 'pylon' && q.site.kind === 'pylon' ? p : p.site.kind === 'wood' ? p : q.site.kind === 'wood' ? q : p, length = Math.hypot(q.x - p.x, q.z - p.z), dx = (q.x - p.x) / length, dz = (q.z - p.z) / length, large = like.site.kind === 'pylon', clear = CLEAR_M[like.site.kind];
    if (length < (large ? 120 : 24)) return null; let best: Standing | null = null, worst = 0;
    for (const aside of ASIDE_M[like.site.kind]) for (const t of SHARES) {
      const x = p.x + (q.x - p.x) * t - dz * aside, z = p.z + (q.z - p.z) * t + dx * aside, y = height(x, z); if (y === undefined || Math.min(t, 1 - t) * length < (large ? 40 : 9)) continue;
      if (!clearing(x, z, 0, large ? PYLON_FOOT_M : undefined) || large && beyondVerge(x, z) < TOWER_ROOM_M || taken(x, z) || use.at(x, z) === LAND.water) continue;
      const usual = like.site.kind === 'wood' ? 11.5 : Math.min(46, base.get(like) ?? highOf(like)), made: Standing = { site: { id, kind: like.site.kind, kilovolts: like.site.kilovolts, dx, dz }, x, z, foot: y, top: y + usual };
      own.add(made); let fits = true;
      for (const [a, b] of [[p, made], [made, q]] as const) { const by = lift(a, b, s => s === made ? TALLER_M[like.site.kind] : 0); if (by < 0) { fits = false; break; } if (by > 0) made.top += by; }
      if (fits && lift(p, made, () => 0) === 0 && lift(made, q, () => 0) === 0) { base.set(made, usual); return made; }
      own.delete(made);
      // Over a long ridge one is not enough: the first stands where the hill is highest under the wires, the rest follow on both sides.
      const under = y + clear - wiresAt(p, q, t, length)[0]; if (under > worst) { worst = under; best = { ...made, top: y + usual }; }
    }
    if (best) { own.add(best); base.set(best, highOf(best)); fresh.add(best); }
    return best;
  };

  // ---- Which spans hang -------------------------------------------------------------------------
  const spans: Span[] = [], hung = new Map<Standing, Standing[]>(), stopped = new Map<Standing, 'guy' | 'ground'>(), waits = new Set<Standing>();
  const spanId = (a: string, b: string) => a < b ? `${a}|${b}` : `${b}|${a}`;
  const hangs = (p: Standing, q: Standing) => { for (const [a, b] of [[p, q], [q, p]] as const) { const list = hung.get(a); if (list) list.push(b); else hung.set(a, [b]); } };
  const wanted: Span[] = [], stop = (s: Standing, how: 'guy' | 'ground') => { if (own.has(s)) stopped.set(s, how); };
  const want = (p: Standing, q: Standing): boolean => {
    if (p === q) return true;
    if (Math.hypot(q.x - p.x, q.z - p.z) > LONGEST_M[kindOfSpan(p, q)]) return false;
    const id = spanId(p.site.id, q.site.id); if (sheet.spans.has(id)) return true;
    // Hung by the tile that has it, with whatever it needed on the way.
    if (book.spans(sheet, id)) { hangs(p, q); return true; }
    sheet.spans.add(id); wanted.push({ id, p, q }); return true;
  };
  /** The first pole that stands from an end of a line inward. */
  const outermost = (line: PlannedLine, e: 0 | 1): Standing | null | undefined => { const { sites } = line; for (let k = 0; k < sites.length; k++) { const s = pole(sites[e ? sites.length - 1 - k : k]!); if (s !== null) return s; } return null; };
  const tied = (end: Exclude<LineEnd, string>): Standing | null | undefined => { const s = pole(end.to); if (s !== null) return s; const { sites } = end.line; return end.to === sites[0] ? outermost(end.line, 0) : end.to === sites.at(-1) ? outermost(end.line, 1) : null; };
  for (const line of lines) {
    let last: Standing | null | undefined = null;
    for (const site of line.sites) {
      const here = pole(site); if (here === null) continue;
      if (here && last && !want(last, here)) { stop(last, 'guy'); stop(here, 'guy'); }
      // Another tile stands the one beyond, and hangs the wires to it.
      if (here && last === undefined) waits.add(here); if (!here && last) waits.add(last);
      last = here;
    }
    for (const e of [0, 1] as const) {
      const s = outermost(line, e), end = line.ends[e]; if (!s) continue; if (end === 'open') { waits.add(s); continue; }
      const to = end === 'end' ? null : tied(end); if (to === undefined) { waits.add(s); continue; }
      if (!to || !want(s, to)) stop(s, line.buried && hash(Math.round(s.x), Math.round(s.z), 151) < .7 ? 'ground' : 'guy');
    }
  }
  // Poles grow until every span clears; what no height helps gets a pole between, or goes underground.
  for (let turn = 0; turn < 3; turn++) { let grew = false; for (const { p, q } of wanted) { const by = lift(p, q, taller); if (by > 0) { raise(p, q, by); grew = true; } } if (!grew) break; }
  const settle = (id: string, p: Standing, q: Standing, depth: number): void => {
    const grow = lift(p, q, s => fresh.has(s) ? taller(s) : 0); if (grow > 0) for (const s of [p, q]) if (fresh.has(s)) s.top += grow;
    if (lift(p, q, () => 0) === 0) { spans.push({ id, p, q }); hangs(p, q); return; }
    const mid = depth < 4 ? between(p, q, `${id}:${depth}`) : null;
    if (mid) { settle(`${id}a`, p, mid, depth + 1); settle(`${id}b`, mid, q, depth + 1); return; }
    sheet.below.push({ p, q });
    for (const s of [p, q]) if (own.has(s)) { if (s.site.kind !== 'pylon') stopped.set(s, 'ground'); } else if (s.site.kind !== 'pylon') down(out, s, s === p ? q : p, anchor);
  };
  for (const { id, p, q } of wanted) settle(id, p, q, 0);

  // ---- What is drawn ----------------------------------------------------------------------------
  for (const p of own) {
    const to = hung.get(p); if (!to && !waits.has(p)) { if (sheet.poles.has(p.site.id)) sheet.poles.set(p.site.id, null); continue; }
    const away = beyondVerge(p.x, p.z); if (p.site.kind === 'pylon') { pylon(out, p, anchor); continue; }
    const how = stopped.get(p), stay = how === 'guy' && to ? anchorFor(p, to) : null, pipes = () => { if (how && to && !stay) riser(out, p, to[0]!, anchor); };
    out.lineParts(p.site.kind === 'tall', true); const finish = out.pole(p.site.id);
    if (p.site.kind === 'tall') tallPole(out, p, anchor, pipes); else woodenPole(out, p, anchor, away < ROUND_POLE_M, pipes);
    finish(); if (stay) guy(out, p, stay, anchor);
  }
  for (const { p, q } of spans) string(out, p, q, anchor);

  /** Where the guy of a last pole meets the ground: behind it, away from its wires, clear of roads and water. */
  function anchorFor(p: Standing, to: readonly Standing[]): Vec3 | null {
    let dx = 0, dz = 0; for (const q of to) { const n = Math.hypot(q.x - p.x, q.z - p.z) || 1; dx -= (q.x - p.x) / n; dz -= (q.z - p.z) / n; } const n = Math.hypot(dx, dz);
    // Pulled evenly from both sides it needs none.
    if (n < .35) return null; dx /= n; dz /= n; const high = Math.min(14, highOf(p));
    for (const reach of [.55, .4, .28]) for (const turn of [0, .35, -.35, .7, -.7]) {
      const c = Math.cos(turn), s = Math.sin(turn), x = p.x + (dx * c - dz * s) * high * reach, z = p.z + (dz * c + dx * s) * high * reach, y = height(x, z);
      if (y !== undefined && Math.abs(y - p.foot) < 4 && clearing(x, z, 0, .7) && !taken(x, z) && !built(x, z) && use.at(x, z) !== LAND.water && use.at(x, z) !== LAND.street && beyondVerge(x, z) > .5) return { x, y, z };
    }
    return null;
  }
}

// ---- Shapes ---------------------------------------------------------------------------------------
/** Across the line at a pole, turned so that its wires do not cross on the way to the next one. */
function acrossFrom(p: Standing, q: Standing): readonly [px: number, pz: number, qx: number, qz: number] {
  const px = p.site.dz, pz = -p.site.dx, qx = q.site.dz, qz = -q.site.dx, dx = q.x - p.x, dz = q.z - p.z;
  // Which side of the span each arm's first end is on.
  const same = (px * dz - pz * dx) * (qx * dz - qz * dx) >= 0; return same ? [px, pz, qx, qz] : [px, pz, -qx, -qz];
}
/** The wires of a span, each hanging in a curve; they move with the poles that hold them (roadside-damage.ts). */
function string(out: ThingBuilder, p: Standing, q: Standing, anchor: Readonly<Vec3>): void {
  const length = Math.hypot(q.x - p.x, q.z - p.z), sag = sagOf(p, q, length), [px, pz, qx, qz] = acrossFrom(p, q), tall = p.site.kind !== 'wood' || q.site.kind !== 'wood', steps = tall ? Math.max(3, Math.min(8, Math.round(length / 45))) : length > 70 ? 5 : 3;
  out.lineParts(tall, false);
  for (const [a, b] of holds(p, q)) {
    const from = { x: p.x - anchor.x + px * a.across, y: p.top - anchor.y - a.drop, z: p.z - anchor.z + pz * a.across }, to = { x: q.x - anchor.x + qx * b.across, y: q.top - anchor.y - b.drop, z: q.z - anchor.z + qz * b.across };
    out.wire(from, to, sag, steps, a.half, a.rgb, { from: p.site.kind === 'pylon' ? '' : p.site.id, to: q.site.kind === 'pylon' ? '' : q.site.id, fromUp: highOf(p) - a.drop, toUp: highOf(q) - b.drop }, tall ? FADES.tall : FADES.pole);
  }
}
/** The cables go down the pole in a pipe and on under the ground. */
function riser(out: ThingBuilder, p: Standing, to: Standing, anchor: Readonly<Vec3>): void {
  const n = Math.hypot(to.x - p.x, to.z - p.z) || 1, X = p.x - anchor.x - (to.x - p.x) / n * .22, Z = p.z - anchor.z - (to.z - p.z) / n * .22, foot = p.foot - anchor.y, top = p.top - anchor.y;
  out.line({ x: X, y: foot - .2, z: Z }, { x: X, y: top - 3.9, z: Z }, .05, PIPE); out.line({ x: X, y: top - 3.9, z: Z }, { x: X, y: top - .5, z: Z }, .03, CABLE);
}
/** The same for a pole that another tile stands. */
function down(out: ThingBuilder, p: Standing, to: Standing, anchor: Readonly<Vec3>): void {
  const n = Math.hypot(to.x - p.x, to.z - p.z) || 1, X = p.x - anchor.x - (to.x - p.x) / n * .22, Z = p.z - anchor.z - (to.z - p.z) / n * .22, foot = p.foot - anchor.y, up = highOf(p) - .5; out.lineParts(p.site.kind !== 'wood', false);
  out.wire({ x: X, y: foot + up, z: Z }, { x: X, y: foot - .1, z: Z }, 0, 1, .05, PIPE, { from: p.site.id, to: p.site.id, fromUp: up, toUp: -.1 }, 0);
}
/** The guy of a last pole, with the yellow guard at its foot. */
function guy(out: ThingBuilder, p: Standing, at: Vec3, anchor: Readonly<Vec3>): void {
  const from = { x: p.x - anchor.x, y: p.top - anchor.y - .7, z: p.z - anchor.z }, to = { x: at.x - anchor.x, y: at.y - anchor.y - .05, z: at.z - anchor.z }, t = Math.max(.6, 1 - 2.2 / Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z)), guard = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, z: from.z + (to.z - from.z) * t };
  const tall = p.site.kind !== 'wood', fades = tall ? FADES.tall : FADES.pole; out.lineParts(tall, false);
  out.wire(from, to, 0, 1, .009, GUY, { from: p.site.id, to: '', fromUp: highOf(p) - .7, toUp: 0 }, fades); out.wire(guard, to, 0, 1, .03, MARKER, { from: '', to: '', fromUp: 0, toUp: 0 }, fades);
}
/** A wooden pole: three power wires on its cross-arm and the telephone cable below; a transformer on some. */
function woodenPole(out: ThingBuilder, p: Standing, anchor: Readonly<Vec3>, round: boolean, pipes: () => void): void {
  const X = p.x - anchor.x, Z = p.z - anchor.z, y = p.foot - anchor.y, high = highOf(p), sx = p.site.dz, sz = -p.site.dx, seed = hash(Math.round(p.x), Math.round(p.z), 131);
  // The line inside a round pole keeps it a pixel wide far off. Lines come first: a pole that falls turns them (roadside-damage.ts).
  out.line({ x: X, y: y - .3, z: Z }, { x: X, y: y + high, z: Z }, round ? .07 : .14, WOOD);
  const arm = y + high - .45; out.line({ x: X - sx * 1.15, y: arm, z: Z - sz * 1.15 }, { x: X + sx * 1.15, y: arm, z: Z + sz * 1.15 }, .055, WOOD); pipes();
  if (round) {
    const rings = [[-.8, .175], [.35, .17], [2.4, .16], [high * .55, .14], [high, .105]].map(([up, wide]) => Array.from({ length: 7 }, (_, k) => { const a = k / 7 * Math.PI * 2; return [X + Math.cos(a) * wide!, y + up!, Z + Math.sin(a) * wide!] as const; }));
    // Dark with creosote at the foot, weathered to grey above, no two sides quite alike.
    out.skin(rings, (ring, side) => { const shade = (ring < 1 ? .8 : ring < 2 ? 1.15 : 1.4) * (.86 + .28 * hash(side, Math.round(p.x), 139)); return [Math.round(WOOD[0] * shade), Math.round(WOOD[1] * shade), Math.round(WOOD[2] * shade)]; });
    for (const off of [-1.05, 0, 1.05]) out.drum(X + sx * off, y + high - (off ? .4 : 0), Z + sz * off, .045, .16, [96, 78, 66], [96, 78, 66], .01, 5, 0);
  }
  if (seed < .2) out.drum(X + sx * .42, y + high - 2.6, Z + sz * .42, .27, 1, [150, 154, 156], [150, 154, 156], .06, 7, 0);
}
/** The taller wooden pole of a line of 40 to 110 kilovolts. */
function tallPole(out: ThingBuilder, p: Standing, anchor: Readonly<Vec3>, pipes: () => void): void {
  const X = p.x - anchor.x, Z = p.z - anchor.z, y = p.foot - anchor.y, arm = y + highOf(p) - armDrop(p), sx = p.site.dz * 1.6, sz = -p.site.dx * 1.6;
  out.line({ x: X, y: y - .3, z: Z }, { x: X, y: p.top - anchor.y, z: Z }, .16, WOOD); out.line({ x: X - sx, y: arm, z: Z - sz }, { x: X + sx, y: arm, z: Z + sz }, .07, WOOD); pipes();
}
/** A steel tower on four legs. One that is lifted over a road stands on a taller body under the same arms. */
function pylon(out: ThingBuilder, p: Standing, anchor: Readonly<Vec3>): void {
  const X = p.x - anchor.x, Z = p.z - anchor.z, y = p.foot - anchor.y, high = highOf(p), usual = Math.min(46, high), sx = p.site.dz, sz = -p.site.dx, fx = -sz, fz = sx, arm = armOf(p), top = y + high; out.lineParts(true, true);
  const foot = high * .11, waist = top - usual * .38, neck = usual * .025;
  for (const [a, b] of [[1, 1], [1, -1], [-1, -1], [-1, 1]] as const) {
    const base = { x: X + (sx * a + fx * b) * foot, y: y - 1, z: Z + (sz * a + fz * b) * foot }, mid = { x: X + (sx * a + fx * b) * neck, y: waist, z: Z + (sz * a + fz * b) * neck };
    // A leg leans inward; a car meets its lowest part.
    out.solid(base.x + (mid.x - base.x) * .03, y, base.z + (mid.z - base.z) * .03, 0, .24, 3.5);
    out.line(base, mid, .13, STEEL, true); out.line(mid, { x: X, y: top, z: Z }, .1, STEEL, true);
    const [c, d] = [-b, a], other = { x: X + (sx * c + fx * d) * foot * .62, y: y + high * .24, z: Z + (sz * c + fz * d) * foot * .62 }; out.line(base, other, .06, STEEL, true); out.line({ x: X + (sx * a + fx * b) * foot * .62, y: other.y, z: Z + (sz * a + fz * b) * foot * .62 }, { x: X + (sx * c + fx * d) * foot * .3, y: y + high * .46, z: Z + (sz * c + fz * d) * foot * .3 }, .06, STEEL, true);
  }
  // The beam that carries the three wires, from tip to tip.
  out.line({ x: X - sx * arm, y: top - usual * .2, z: Z - sz * arm }, { x: X + sx * arm, y: top - usual * .2, z: Z + sz * arm }, .07, STEEL, true);
  for (const w of [-1, 1]) for (const h of p.site.kilovolts >= 200 ? [.2, .08] : [.2]) { const reach = arm * (h < .15 ? .62 : 1), tip = { x: X + sx * w * reach, y: top - usual * h, z: Z + sz * w * reach }; out.line({ x: X, y: top - usual * (h - .035), z: Z }, tip, .09, STEEL, true); out.line({ x: X, y: top - usual * (h + .02), z: Z }, tip, .09, STEEL, true); }
}
