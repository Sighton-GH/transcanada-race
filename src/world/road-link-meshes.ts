/**
 * Surfaces of the real ramps, crossroads and overpasses (road-links.ts) that fall in one
 * streamed tile: pavement, verges, bridge concrete and paint. A stretch between two rows belongs
 * to the tile that holds its chainage. The ground itself is shaped by corridor-ground.ts.
 */
import { vergeEnd, vergeProfile, VERGE_M } from './corridor-grading';
import type { EdgePair } from './ground-bodies';
import { MeshBuilder, frameAt, type InterchangePaint, type InterchangeTile, type InterchangeTileInput } from './interchanges';
import { groupIndex, highwaySide, LINK_CLEARANCE_M, LINK_DECK_M, LINK_LANE_M, linkPlans, linkPoint, type GroupPlan, type LinkPlan, type LinkRow, type P3 } from './road-links';
import type { WorldRoute } from './route';
import { SurfaceSampler } from './surface-sampler';

const PAINT_LIFT_M = .02, EDGE_HALF_M = .06, PARAPET_M = .85, PARAPET_WIDTH_M = .45;
/** Lane lines: 3 m of paint every 12 m; the dotted line beside an exit or entry lane: 3 m every 6 m. */
const DASH_M = 3, DASH_PERIOD_M = 12, DOTTED_PERIOD_M = 6;
/** The walls that hold the earth behind an abutment run back this far. */
const RETURN_M = 12;
const PIER_SPACING_M = 30;

const pair = (row: LinkRow, lift = 0): EdgePair => { const a = linkPoint(row, row.left, lift), b = linkPoint(row, row.right, lift); return { lx: a[0], ly: a[1], lz: a[2], rx: b[0], ry: b[1], rz: b[2] }; };

/** What the links ask of the ground: chains of cross-sections that rest on it, and bridge decks it stays clear of. */
export function linkGroundChains(plan: GroupPlan): Array<{ rows: EdgePair[]; deck: boolean; drop: number }> {
  const out: Array<{ rows: EdgePair[]; deck: boolean; drop: number }> = [];
  for (const link of plan.links) {
    let open: { rows: EdgePair[]; deck: boolean; drop: number } | null = null;
    link.rows.forEach((row, i) => {
      if (i > 0 && open && row.bridge !== open.deck) { open.rows.push(pair(row)); open = null; }
      if (!open) out.push(open = { rows: [], deck: row.bridge, drop: row.bridge ? LINK_DECK_M[link.spec.kind] + .6 : 0 });
      if (row.right - row.left > .3) open.rows.push(pair(row));
    });
  }
  return out.filter(c => c.rows.length > 1);
}

export function buildLinkTile(input: InterchangeTileInput): InterchangeTile {
  const { route, anchor } = input, [start, end] = input.interval;
  const plans = linkPlans(route, start, end);
  const road = new MeshBuilder(anchor), skirts = new MeshBuilder(anchor), structure = new MeshBuilder(anchor), paint: InterchangePaint[] = [];
  const stats = { ramps: 0, crossroads: 0, rampRows: 0 };
  const ground = input.terrain && input.terrain.positions.length >= 9 ? new SurfaceSampler([input.terrain], 32) : null;
  const sample = (x: number, z: number) => ground?.sampleHeight(x - anchor.x, z - anchor.z);
  const groundAt = (x: number, z: number) => { const h = sample(x, z) ?? sample(x + 2, z) ?? sample(x - 2, z) ?? sample(x, z + 2) ?? sample(x, z - 2); return h === undefined ? undefined : h + anchor.y; };
  for (const plan of plans) for (const link of plan.links) {
    const rows = link.rows, mine = (i: number) => { const s = (rows[i - 1]!.s + rows[i]!.s) / 2; return s >= start && s < end; };
    if (!rows.some((_, i) => i > 0 && mine(i))) continue;
    if (link.spec.kind === 'ramp') stats.ramps++; else stats.crossroads++;
    pavement(route, plan, link, mine, road, skirts, groundAt);
    bridge(route, plan, link, mine, structure, groundAt);
    paintLink(link, mine, anchor, paint);
    stats.rampRows += rows.length;
  }
  return { road: road.surface(), skirts: skirts.surface(), structure: structure.surface(), paint, stats };
}

type GroundAt = (x: number, z: number) => number | undefined;

function pavement(route: WorldRoute, plan: GroupPlan, link: LinkPlan, mine: (i: number) => boolean, road: MeshBuilder, skirts: MeshBuilder, groundAt: GroundAt): void {
  const rows = link.rows, index = groupIndex(plan), kind = link.spec.kind, concrete = kind === 'rail' || kind === 'path';
  let prev: { l: number; r: number; left: number[] | null; right: number[] | null } | null = null;
  /** A verge beside a pavement edge, unless another road or the highway is there. */
  const verge = (row: LinkRow, side: 1 | -1): number[] | null => {
    if (row.bridge || row.hideAll || (row.beside && side < 0)) return null;
    const o = side > 0 ? row.right : row.left, edge = linkPoint(row, o), out: [number, number] = [row.nx * side, row.nz * side], room = roomBeside(route, index, link, row, o, side);
    if (room < .1) return null;
    return vergeProfile(edge, out, groundAt, Math.min(VERGE_M, room)).points.map(p => skirts.vertex(p, p[0] / 600, p[2] / 600));
  };
  const join = (a: number[] | null, b: number[] | null) => { if (a && b) for (let k = 1; k < a.length; k++) { skirts.up(a[k - 1]!, b[k - 1]!, a[k]!); skirts.up(a[k]!, b[k - 1]!, b[k]!); } };
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!, needed = (i > 0 && mine(i)) || (i + 1 < rows.length && mine(i + 1));
    if (!needed || row.right - row.left < .05) { prev = null; continue; }
    const now = { l: road.vertex(linkPoint(row, row.left), row.left / 3, row.u / 3), r: road.vertex(linkPoint(row, row.right), row.right / 3, row.u / 3), left: verge(row, -1), right: verge(row, 1) };
    if (prev && mine(i)) {
      road.up(prev.l, prev.r, now.r); road.up(prev.l, now.r, now.l);
      join(prev.left, now.left); join(prev.right, now.right);
    }
    prev = now;
  }
  void concrete;
  // The verge runs round a road's open end.
  for (const [i, on, highway] of [[0, link.spec.startsOn, link.spec.leaves], [rows.length - 1, link.spec.endsOn, link.spec.joins]] as const) {
    const row = rows[i]!;
    if (on || highway || row.bridge || row.hideAll || !(i === 0 ? mine(1) : mine(i))) continue;
    const back = i === 0 ? 1 : -1, tx = -row.nz, tz = row.nx, out: [number, number] = [-tx * back, -tz * back];
    let last: number[] | null = null;
    for (const o of [row.left, (row.left + row.right) / 2, row.right]) { const c: number[] = vergeProfile(linkPoint(row, o), out, groundAt).points.map(p => skirts.vertex(p, p[0] / 600, p[2] / 600)); join(last, c); last = c; }
  }
  // At a bridge the verge ends in the ground beside the abutment.
  for (let i = 1; i < rows.length; i++) if (mine(i) && rows[i]!.bridge !== rows[i - 1]!.bridge) {
    const row = rows[i]!.bridge ? rows[i - 1]! : rows[i]!, sign = rows[i]!.bridge ? 1 : -1;
    for (const side of [-1, 1] as const) {
      const o = side > 0 ? row.right : row.left; if (roomBeside(route, index, link, row, o, side) < .1) continue;
      const points = vergeProfile(linkPoint(row, o), [row.nx * side, row.nz * side], groundAt).points;
      join(points.map(p => skirts.vertex(p, p[0] / 600, p[2] / 600)), vergeEnd(points, [-row.nz * sign, row.nx * sign], groundAt).map(p => skirts.vertex(p, p[0] / 600, p[2] / 600)));
    }
  }
}

/** Free ground beside a pavement edge before the next pavement, up to a verge's width. */
function roomBeside(route: WorldRoute, index: ReturnType<typeof groupIndex>, link: LinkPlan, row: LinkRow, o: number, side: 1 | -1): number {
  const f = frameAt(route, row.s), right = highwaySide(route, row.s, 1).verge, left = highwaySide(route, row.s, -1).verge, level = Math.abs(row.y - f.y) < 2.5;
  let free = 0;
  for (const d of [.15, .6, 1.2, 1.9, VERGE_M]) {
    const x = row.x + row.nx * (o + side * d), z = row.z + row.nz * (o + side * d);
    if (index.at(x, z, 0, link).some(h => Math.abs(h.y - row.y) < 2)) break;
    const lateral = (x - f.x) * f.nx + (z - f.z) * f.nz;
    if (level && lateral < right && lateral > left) break;
    free = d;
  }
  return free;
}

/** Deck, parapets, abutments with their return walls and piers of a link's bridges. */
function bridge(route: WorldRoute, plan: GroupPlan, link: LinkPlan, mine: (i: number) => boolean, structure: MeshBuilder, groundAt: GroundAt): void {
  const rows = link.rows, deck = LINK_DECK_M[link.spec.kind], wall = link.spec.kind === 'path' ? 1.2 : PARAPET_M, index = groupIndex(plan);
  const slab = (a: LinkRow, b: LinkRow, oa: [number, number], ob: [number, number], lo: (r: LinkRow, o: number) => number, hi: (r: LinkRow, o: number) => number, skip: { top?: boolean; bottom?: boolean } = {}) => {
    const at = (r: LinkRow, o: number, y: number): P3 => [r.x + r.nx * o, y, r.z + r.nz * o], c: P3[] = [];
    for (const y of [lo, hi]) c.push(at(a, oa[0], y(a, oa[0])), at(b, ob[0], y(b, ob[0])), at(b, ob[1], y(b, ob[1])), at(a, oa[1], y(a, oa[1])));
    structure.box(c, skip);
  };
  const top = (r: LinkRow, o: number) => r.y + r.tilt * o;
  for (let i = 1; i < rows.length; i++) {
    if (!mine(i)) continue;
    const a = rows[i - 1]!, b = rows[i]!, on = a.bridge && b.bridge;
    if (on) slab(a, b, [a.left - PARAPET_WIDTH_M, a.right + PARAPET_WIDTH_M], [b.left - PARAPET_WIDTH_M, b.right + PARAPET_WIDTH_M], (r, o) => top(r, o) - deck, (r, o) => top(r, o) - .05, { top: true });
    // Return walls carry the parapet on over the earth behind the abutment.
    const near = !on && rows.some((r, k) => r.bridge && Math.abs(r.u - (a.u + b.u) / 2) < RETURN_M && k !== i && k !== i - 1);
    if (!on && !near && a.bridge === b.bridge) continue;
    for (const side of [-1, 1] as const) {
      const e = (r: LinkRow) => side > 0 ? r.right : r.left, blocked = [a, b].some(r => (r.beside && side < 0) || r.hideAll || index.at(r.x + r.nx * (e(r) + side * .3), r.z + r.nz * (e(r) + side * .3), 0, link).some(h => Math.abs(h.y - r.y) < 1.6));
      if (blocked) continue;
      const span = (r: LinkRow): [number, number] => side > 0 ? [r.right, r.right + PARAPET_WIDTH_M] : [r.left - PARAPET_WIDTH_M, r.left];
      slab(a, b, span(a), span(b), (r, o) => top(r, o) - .1, (r, o) => top(r, o) + wall, { bottom: true });
      if (!on) slab(a, b, span(a), span(b), r => Math.min(groundAt(r.x + r.nx * e(r), r.z + r.nz * e(r)) ?? r.y - 4, r.y - .2) - .7, (r, o) => top(r, o) - .1);
    }
  }
  // Abutments at each end of a bridge, piers between.
  let open = -1;
  for (let i = 0; i <= rows.length; i++) {
    const on = i < rows.length && rows[i]!.bridge;
    if (on && open < 0) open = i;
    if (on || open < 0) continue;
    const first = open, last = i - 1; open = -1;
    for (const [k, into] of [[first, 1], [last, -1]] as const) {
      const row = rows[k]!; if (k === 0 || k === rows.length - 1 || !mine(into > 0 ? k : k + 1)) continue;
      const tx = -row.nz * into, tz = row.nx * into, back: LinkRow = { ...row, x: row.x - tx * 1.2, z: row.z - tz * 1.2 };
      const foot = Math.min(...[row.left, 0, row.right].map(o => groundAt(row.x + row.nx * o + tx, row.z + row.nz * o + tz) ?? row.y - 6)) - .8;
      if (row.y - deck - foot > .4) slab(back, row, [row.left - 1, row.right + 1], [row.left - 1, row.right + 1], () => foot, (r, o) => top(r, o) - deck + .02);
    }
    const from = rows[first]!.u, to = rows[last]!.u, count = Math.floor((to - from) / PIER_SPACING_M);
    for (let n = 1; n <= count; n++) {
      const want = from + (to - from) * n / (count + 1);
      // The nearest place to the even spacing where the pier's foot misses every road below.
      const clear = (row: LinkRow) => [row.left, 0, row.right].every(o => {
        const x = row.x + row.nx * o * .8, z = row.z + row.nz * o * .8, f = frameAt(route, row.s), d = (x - f.x) * f.nx + (z - f.z) * f.nz, r = highwaySide(route, row.s, 1), l = highwaySide(route, row.s, -1);
        const median = route.hasOppositeCarriageway(row.s) && Math.abs(d - medianMiddle(route, row.s)) < .6;
        if (d < r.verge + .6 && d > l.verge - .6 && !median && f.y < row.y - 3) return false;
        return !index.at(x, z, .8, link).some(h => h.y < row.y - 3);
      });
      let best: LinkRow | null = null;
      for (let k = first + 2; k < last - 1; k++) { const r = rows[k]!; if (Math.abs(r.u - want) < PIER_SPACING_M / 2 && (!best || Math.abs(r.u - want) < Math.abs(best.u - want)) && clear(r)) best = r; }
      if (!best || !(mine(rows.indexOf(best)))) continue;
      const row = best, tx = -row.nz, tz = row.nx, half = (row.right - row.left) / 2, mid = (row.left + row.right) / 2;
      const foot = Math.min(...[-1, 0, 1].map(s => groundAt(row.x + row.nx * (mid + s * half * .7), row.z + row.nz * (mid + s * half * .7)) ?? row.y - 8)) - .6;
      if (row.y - deck - foot < LINK_CLEARANCE_M * .4) continue;
      const box = (o0: number, o1: number, t: number, y0: number, y1: number) => { const c: P3[] = []; for (const y of [y0, y1]) for (const [o, d] of [[o0, -t], [o1, -t], [o1, t], [o0, t]] as const) c.push([row.x + row.nx * o + tx * d, y, row.z + row.nz * o + tz * d]); structure.box(c); };
      const under = row.y - deck; box(mid - half * .9, mid + half * .9, .6, under - 1.1, under + .02);
      for (const o of half > 5 ? [mid - half * .6, mid + half * .6] : [mid]) box(o - .55, o + .55, .55, foot, under - 1.08);
    }
  }
}
function medianMiddle(route: WorldRoute, s: number): number { return (highwaySide(route, s, 1).verge + highwaySide(route, s, -1).verge) / 2; }

function paintLink(link: LinkPlan, mine: (i: number) => boolean, anchor: Readonly<{ x: number; y: number; z: number }>, out: InterchangePaint[]): void {
  const rows = link.rows, { kind, lanes, oneway } = link.spec;
  if (kind === 'rail' || kind === 'path') return;
  /** A line at an offset per row, broken where `show` is false; `dash` gives [paint, period] in metres along the link. */
  const line = (colour: InterchangePaint['colour'], offset: (r: LinkRow) => number, show: (r: LinkRow) => boolean, half = EDGE_HALF_M, dash?: readonly [number, number]) => {
    let run: InterchangePaint['rows'] = [];
    const flush = () => { if (run.length > 1) out.push({ colour, rows: run }); run = []; };
    const put = (a: LinkRow, b: LinkRow, u: number) => {
      const t = (u - a.u) / Math.max(1e-6, b.u - a.u), at = (d: number): P3 => { const p = linkPoint(a, offset(a) + d, PAINT_LIFT_M), q = linkPoint(b, offset(b) + d, PAINT_LIFT_M); return [p[0] + (q[0] - p[0]) * t - anchor.x, p[1] + (q[1] - p[1]) * t - anchor.y, p[2] + (q[2] - p[2]) * t - anchor.z]; };
      run.push({ left: at(-half), right: at(half), v: u });
    };
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1]!, b = rows[i]!;
      if (!mine(i) || !show(a) || !show(b)) { flush(); continue; }
      if (!dash) { if (!run.length) put(a, b, a.u); put(a, b, b.u); continue; }
      for (let k = Math.floor(a.u / dash[1]); k * dash[1] < b.u; k++) {
        const from = Math.max(a.u, k * dash[1]), to = Math.min(b.u, k * dash[1] + dash[0]);
        if (to - from < .05) continue;
        if (from > a.u + 1e-6) flush();
        if (!run.length) put(a, b, from);
        put(a, b, to);
        if (to < b.u - 1e-6) flush();
      }
    }
    flush();
  };
  const seen = (r: LinkRow) => !r.hideAll;
  // Outside edge, on the right of travel.
  line('white', r => r.laneRight, r => seen(r) && !r.hideRight);
  if (oneway) {
    // Beside the through lanes the inside line is the highway's: dotted along the full-width lane,
    // then solid white from the gore, and the ramp's own yellow left edge from the nose.
    for (const end of [link.leaves, link.joins]) if (end) {
      const away = Math.sign(end.goreM - end.taperM) || 1, past = (r: LinkRow, m: number) => (r.s - m) * away;
      line('white', () => 0, r => r.beside && past(r, end.parallelM) >= 0 && past(r, end.goreM) <= 0, .1, [DASH_M, DOTTED_PERIOD_M]);
      line('white', r => r.laneLeft, r => r.beside && past(r, end.goreM) >= -.1, .1);
      gore(link, end, mine, anchor, out);
    }
    line('yellow', r => r.laneLeft, r => seen(r) && !r.hideLeft && !r.beside);
    for (let k = 1; k < lanes; k++) line('white', r => r.laneLeft + LINK_LANE_M * k, r => seen(r) && r.laneRight - r.laneLeft > LINK_LANE_M * lanes - .3, .05, [DASH_M, DASH_PERIOD_M]);
  } else {
    line('white', r => r.laneLeft, r => seen(r) && !r.hideLeft);
    const mid = lanes % 2 ? LINK_LANE_M / 2 : 0;
    for (const o of [-.12, .12]) line('yellow', () => mid + o, seen, .05);
    for (let k = 1; k < Math.ceil(lanes / 2); k++) for (const o of [mid + LINK_LANE_M * k, mid - LINK_LANE_M * k]) if (Math.abs(o) < lanes * LINK_LANE_M / 2 - 1) line('white', () => o, seen, .05, [DASH_M, DASH_PERIOD_M]);
  }
}

/** Diagonal stripes in the painted gore, every 9 m, between the edge line and the ramp lane. */
function gore(link: LinkPlan, end: { goreM: number; noseM: number; taperM: number }, mine: (i: number) => boolean, anchor: Readonly<{ x: number; y: number; z: number }>, out: InterchangePaint[]): void {
  const rows = link.rows, away = Math.sign(end.goreM - end.taperM) || 1;
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1]!, b = rows[i]!, m = Math.floor(Math.abs(b.s - end.goreM) / 9);
    if (!mine(i) || !a.beside || !b.beside || (a.s - end.goreM) * away < 0 || (b.s - end.goreM) * away < 0 || Math.min(a.laneLeft, b.laneLeft) < 1 || m === Math.floor(Math.abs(a.s - end.goreM) / 9)) continue;
    const p = linkPoint(a, .3, PAINT_LIFT_M), q = linkPoint(b, b.laneLeft - .3, PAINT_LIFT_M), dx = q[0] - p[0], dz = q[2] - p[2], l = Math.hypot(dx, dz) || 1, nx = dz / l * .2, nz = -dx / l * .2;
    const at = (c: P3, s: number): P3 => [c[0] + nx * s - anchor.x, c[1] - anchor.y, c[2] + nz * s - anchor.z];
    out.push({ colour: 'white', rows: [{ left: at(p, -1), right: at(p, 1), v: 0 }, { left: at(q, -1), right: at(q, 1), v: l }] });
  }
}
