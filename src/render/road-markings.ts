import { carriagewayLayout, oppositeCarriageway, twoWayLayout } from '../world/carriageway';
export { carriagewayLayout, type CarriagewayLayout } from '../world/carriageway';
import { ROAD_SURFACE_RISE_M } from '../world/road-surface';
import type { RoadMeshSample } from '../world/road-surface';
import { PASSING_CELL_M, type PassingZones } from '../world/passing-zones';
import type { MarkingDrape } from './marking-drape';

export interface Strip {
  positions: number[];
  indices: number[];
  uvs: number[];
}

export interface RoadMarkings {
  /** Solid yellow line on the median side. */
  center: Strip;
  /** Solid white outside line followed by the dashed white lane lines. */
  edges: Strip;
}

/**
 * Line widths of the British Columbia Manual of Standard Traffic Signs & Pavement Markings
 * (2000, chapter 7): 100 mm lines, and 200 mm edge lines on grade-separated freeways.
 */
export const LINE_WIDTH_M = .1;
export const FREEWAY_EDGE_WIDTH_M = .2;
/** Paint sits this far above the pavement surface. */
export const MARKING_LIFT_M = .015;

type MarkingOffset = (row: RoadMeshSample) => number;
/** A dashed lane line's offset, or undefined where that lane does not exist. */
type DividerOffset = (row: RoadMeshSample) => number | undefined;
export type Point = [number, number, number];
/** One cross-section of a painted line: its two edge vertices and the chainage UV. */
export interface RibbonRow { left: Point; right: Point; v: number }
/** One painted line: the median-side yellow line, the outside white edge line, or one
 * dash of a white lane line (`lane` is the divider number, counted from the median side).
 * `hov` is the wide line beside an HOV lane and the diamonds in it.
 * `mirrored` lines belong to the modelled opposite carriageway. */
export interface MarkingLine { kind: 'median' | 'edge' | 'dash' | 'hov' | 'rumble'; mirrored: boolean; lane?: number; rows: RibbonRow[]; /** The far edge line of a two-way road, which is the other direction's. */ far?: boolean; /** Drawn `later`: to be cut to the tile's own pavement once laid. */ clip?: boolean }

/** The pavement to lay paint on, or `later`: the lines come out as planned, for `layLine` to lay (in the tile worker, or a few at a time). */
export type Lay = MarkingDrape | 'later';

/** Lays one line planned for `later` on the pavement. */
export function layLine(line: MarkingLine, drape: MarkingDrape): MarkingLine[] {
  const { clip, ...rest } = line, laid = { ...rest, rows: drapeRibbon(line.rows, drape) };
  return clip ? clipToPavement(laid, drape) : [laid];
}

function edgePoint(row: RoadMeshSample, lateral: number): Point {
  const nx = Math.cos(row.heading), nz = -Math.sin(row.heading), scale = row.miterScale ?? 1;
  return [row.x + nx * lateral * scale, row.y + ROAD_SURFACE_RISE_M + MARKING_LIFT_M, row.z + nz * lateral * scale];
}

function ribbonRow(row: RoadMeshSample, offset: number, widthM = LINE_WIDTH_M): RibbonRow {
  return { left: edgePoint(row, offset - widthM / 2), right: edgePoint(row, offset + widthM / 2), v: row.chainage };
}

const mixPoint = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Cut each segment of a ribbon where either of its edges or its centre crosses a
 * pavement triangle edge, then set every vertex on the pavement. */
export function drapeRibbon(rows: readonly RibbonRow[], drape: MarkingDrape): RibbonRow[] {
  const out: RibbonRow[] = [];
  for (let i = 0; i < rows.length; i++) {
    const b = rows[i]!;
    if (i > 0) {
      const a = rows[i - 1]!;
      const am = mixPoint(a.left, a.right, .5), bm = mixPoint(b.left, b.right, .5);
      const length = Math.hypot(bm[0] - am[0], bm[2] - am[2]);
      const cuts = [
        ...drape.crossings(a.left[0], a.left[2], b.left[0], b.left[2]),
        ...drape.crossings(a.right[0], a.right[2], b.right[0], b.right[2]),
        ...drape.crossings(am[0], am[2], bm[0], bm[2]),
      ].sort((x, y) => x - y);
      // Cuts closer than 2 mm add nothing visible.
      const minimum = length > 0 ? .002 / length : 1;
      let last = 0;
      for (const t of cuts) {
        if (t - last < minimum || 1 - t < minimum) continue;
        out.push({ left: mixPoint(a.left, b.left, t), right: mixPoint(a.right, b.right, t), v: a.v + (b.v - a.v) * t });
        last = t;
      }
    }
    out.push({ left: [...b.left], right: [...b.right], v: b.v });
  }
  out.forEach((row, i) => {
    // Look for the pavement towards the neighbouring row if the vertex itself misses it.
    const toward = out[i === 0 ? 1 : i - 1] ?? row;
    for (const [point, other] of [[row.left, toward.left], [row.right, toward.right]] as const) {
      const y = drape.height(point[0], point[2], other[0], other[2], point[1]);
      if (y !== undefined) point[1] = y + MARKING_LIFT_M;
    }
  });
  return out;
}

function laidRows(rows: readonly RibbonRow[], drape?: Lay): RibbonRow[] {
  return drape && drape !== 'later' ? drapeRibbon(rows, drape) : rows.map(row => ({ left: [...row.left], right: [...row.right], v: row.v }));
}

export function appendRibbon(strip: Strip, rows: readonly RibbonRow[]): void {
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!, base = strip.positions.length / 3;
    strip.positions.push(...row.left, ...row.right);
    strip.uvs.push(0, row.v, 1, row.v);
    if (i > 0) strip.indices.push(base - 2, base, base - 1, base - 1, base, base + 1);
  }
}

/** Highway 1 from Horseshoe Bay to Hope is a divided freeway. The National Road
 * Network digitizes each carriageway separately, and the route follows the one
 * carrying traffic toward Hope, so every source lane runs in the driving
 * direction. Paint it as one carriageway: a solid yellow line on the median
 * (left) side, a solid white line on the outside, and dashed white lines
 * between lanes. Widths of 9.2 m and 12.8 m become two and three lanes.
 * Broken lines are 3 m of paint and a 9 m gap (the North American 10 ft / 30 ft pattern). */
export const LANE_DASH_M = 3;
export const LANE_DASH_PERIOD_M = 12;

function lerpRow(a: RoadMeshSample, b: RoadMeshSample, t: number): RoadMeshSample {
  const mix = (x: number, y: number) => x + (y - x) * t;
  const turn = Math.atan2(Math.sin(b.heading - a.heading), Math.cos(b.heading - a.heading));
  return { ...a, chainage: mix(a.chainage, b.chainage), x: mix(a.x, b.x), y: mix(a.y, b.y), z: mix(a.z, b.z),
    width: mix(a.width, b.width), heading: a.heading + turn * t, miterScale: mix(a.miterScale ?? 1, b.miterScale ?? 1) };
}

/** The rows of a line over [from, to], cut exactly at both ends. */
function rowsOver(samples: readonly RoadMeshSample[], from: number, to: number): RoadMeshSample[] {
  const out: RoadMeshSample[] = [];
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1]!, b = samples[i]!;
    if (b.chainage <= from || a.chainage >= to) continue;
    const at = (c: number) => lerpRow(a, b, (c - a.chainage) / (b.chainage - a.chainage));
    if (!out.length) out.push(a.chainage < from ? at(from) : a);
    out.push(b.chainage > to ? at(to) : b);
  }
  return out;
}

/** BC 2019 TAC figure 650.G: a 300 mm transverse groove, 140 mm
 * longitudinal cut, repeated at 300 mm centres. This ribbon is a visual
 * representation, not a raised bump or a change to collision pavement. */
export const RUMBLE_WIDTH_M=.3, RUMBLE_CUT_M=.14, RUMBLE_PERIOD_M=.3;
export function rumbleMarkingLines(samples:readonly RoadMeshSample[],spans:readonly (readonly [number,number])[],drape?:Lay,eastExtra?:(s:number)=>boolean):MarkingLine[]{
  if(samples.length<2)return [];
  const from=samples[0]!.chainage,to=samples.at(-1)!.chainage;
  return spans.filter(([a,b])=>b>from&&a<to).flatMap(([a,b])=>{
    const rows=rowsOver(samples,Math.max(a,from),Math.min(b,to));
    if(rows.length<2)return [];
    const line:MarkingLine={kind:'rumble',mirrored:false,rows:laidRows(rows.map(r=>ribbonRow(r,twoWayLayout(r.width,eastExtra?.(r.chainage)).centreLineM,RUMBLE_WIDTH_M)),drape)};
    return drape?clipToPavement(line,drape):[line];
  });
}
/** Use one repeat per 0.3 m and keep the phase at every tile boundary.
 * Subtract a whole number of repeats before uploading Float32 UVs. */
export function rumbleStrip(lines:readonly MarkingLine[]):Strip{
  const strip:Strip={positions:[],indices:[],uvs:[]};
  for(const line of lines)if(line.kind==='rumble'){
    const base=Math.floor(line.rows[0]!.v/RUMBLE_PERIOD_M);
    appendRibbon(strip,line.rows.map(r=>({left:[r.left[0],r.left[1]-.007,r.left[2]],right:[r.right[0],r.right[1]-.007,r.right[2]],v:r.v/RUMBLE_PERIOD_M-base})));
  }
  return strip;
}

/** One strip for each dash, following every mesh row inside it. Dashes stand at fixed chainages, so
 * they keep their phase round bends and across tiles, and a dash cut by a tile join meets exactly. */
function dashLines(samples: readonly RoadMeshSample[], offsets: readonly DividerOffset[], mirrored: boolean, drape?: Lay, kind: 'dash' | 'median' = 'dash'): MarkingLine[] {
  const lines: MarkingLine[] = [];
  if (!offsets.length || samples.length < 2) return lines;
  let first = 1;
  const start = samples[0]!.chainage, end = samples.at(-1)!.chainage;
  for (let k = Math.floor(start / LANE_DASH_PERIOD_M); k * LANE_DASH_PERIOD_M < end; k++) {
    const from = Math.max(start, k * LANE_DASH_PERIOD_M), to = Math.min(end, k * LANE_DASH_PERIOD_M + LANE_DASH_M);
    // Keep even a sliver next to a tile's end, so every dash is a full 3 m.
    if (to - from < 1e-6) continue;
    while (first < samples.length - 1 && samples[first]!.chainage <= from) first++;
    let last = first;
    while (last < samples.length - 1 && samples[last]!.chainage < to) last++;
    const rows = rowsOver(samples.slice(first - 1, last + 1), from, to);
    offsets.forEach((offset, lane) => {
      const at = rows.map(offset);
      if (rows.length > 1 && at.every(d => d !== undefined)) lines.push({ kind, mirrored, ...(kind === 'dash' ? { lane } : {}), rows: laidRows(rows.map((row, i) => ribbonRow(row, at[i]!)), drape) });
    });
  }
  return lines;
}

/** Where the left-most lane is an HOV lane, and whether the line beside it may be crossed (src/world/hov-lanes.ts). */
export type HovLines = (chainage: number) => 'solid' | 'broken' | undefined;
/** The line beside an HOV lane is as wide as a freeway edge line; its diamonds stand 300 m apart (modelled). */
export const HOV_LINE_WIDTH_M = .2, HOV_DIAMOND_EVERY_M = 300;
const HOV_DIAMOND_LENGTH_M = 3.6, HOV_DIAMOND_WIDTH_M = 1.1, HOV_DIAMOND_STROKE_M = .2;

/** The line beside the HOV lane at `line` and the diamonds in the lane's middle at `middle`, over `samples`. */
function hovLines(samples: readonly RoadMeshSample[], hov: HovLines, line: DividerOffset, middle: MarkingOffset, mirrored: boolean, drape?: Lay): MarkingLine[] {
  const out: MarkingLine[] = [];
  if (samples.length < 2) return out;
  const start = samples[0]!.chainage, end = samples.at(-1)!.chainage;
  const ribbon = (from: number, to: number, offset: DividerOffset, width: number) => {
    const rows = rowsOver(samples, Math.max(from, start), Math.min(to, end)), at = rows.map(offset);
    if (rows.length > 1 && at.every(d => d !== undefined)) out.push({ kind: 'hov', mirrored, rows: laidRows(rows.map((row, i) => ribbonRow(row, at[i]!, width)), drape) });
  };
  // One dash period at a time, so solid and broken stretches change over where a dash starts.
  for (let k = Math.floor(start / LANE_DASH_PERIOD_M); k * LANE_DASH_PERIOD_M < end;) {
    const from = k * LANE_DASH_PERIOD_M, kind = hov(from);
    let n = k + 1;
    if (kind === 'solid') while (n * LANE_DASH_PERIOD_M < end && hov(n * LANE_DASH_PERIOD_M) === 'solid') n++;
    if (kind) ribbon(from, kind === 'solid' ? n * LANE_DASH_PERIOD_M : from + LANE_DASH_M, line, HOV_LINE_WIDTH_M);
    k = n;
  }
  const half = HOV_DIAMOND_LENGTH_M / 2, side = (HOV_DIAMOND_WIDTH_M - HOV_DIAMOND_STROKE_M) / 2;
  for (let k = Math.floor((start - half) / HOV_DIAMOND_EVERY_M); k * HOV_DIAMOND_EVERY_M - half < end; k++) {
    const c = k * HOV_DIAMOND_EVERY_M;
    if (!hov(c)) continue;
    // Four strokes: out from each tip to the sides.
    for (const s of [-1, 1]) for (const [from, to] of [[c - half, c], [c, c + half]] as const) if (to > start && from < end) ribbon(from, to, row => middle(row) + s * side * Math.max(0, 1 - Math.abs(row.chainage - c) / half), HOV_DIAMOND_STROKE_M);
  }
  return out;
}

/**
 * The painted lines of one carriageway over `samples`. `mirror`, when given, paints the
 * other direction's carriageway: every line is reflected across the lateral offset it
 * returns (the median barrier), so the yellow line lands on that carriageway's median
 * side and its lanes keep the same widths. `drape` lays the paint on those pavement
 * triangles (see marking-drape.ts); without it the paint follows the route height.
 *
 * `share` is how far a two-way road has opened into this carriageway (WorldRoute.dividedShare):
 * the yellow line leaves the centre line there and eases out to the median side.
 */
export function markingLines(samples: readonly RoadMeshSample[], mirror?: (row: RoadMeshSample) => number, drape?: Lay, share?: (chainage: number) => number, hov?: HovLines): MarkingLine[] {
  // The other direction's lines run on from the two-way road's own left half where it opens.
  const across = (row: RoadMeshSample, lateral: number, twoWay: number) => { const there = 2 * mirror!(row) - lateral, opened = share ? share(row.chainage) : 1; return opened >= 1 ? there : twoWay + (there - twoWay) * opened; };
  const at = (offset: MarkingOffset, side: 'left' | 'right' = 'left'): MarkingOffset => mirror ? row => { const two = twoWayLayout(row.width); return across(row, offset(row), side === 'left' ? two.centreLineM - DOUBLE_YELLOW_GAP_M / 2 - LINE_WIDTH_M / 2 : two.leftEdgeM); } : offset;
  const solid = (kind: 'median' | 'edge', offset: MarkingOffset): MarkingLine =>
    ({ kind, mirrored: !!mirror, rows: laidRows(samples.map(row => ribbonRow(row, offset(row), FREEWAY_EDGE_WIDTH_M)), drape) });
  const widest = samples.reduce((n, row) => Math.max(n, carriagewayLayout(row.width).dividersM.length), 0);
  const layout = (row: RoadMeshSample): { left: number; right: number; dividers: number[] } => {
    const one = carriagewayLayout(row.width), opened = share && !mirror ? share(row.chainage) : 1;
    if (opened >= 1) return { left: one.leftEdgeM, right: one.rightEdgeM, dividers: one.dividersM };
    const two = twoWayLayout(row.width), mix = (a: number, b: number) => a + (b - a) * opened, left = mix(two.centreLineM + DOUBLE_YELLOW_GAP_M / 2 + LINE_WIDTH_M / 2, one.leftEdgeM);
    return { left, right: mix(two.rightEdgeM, one.rightEdgeM), dividers: one.dividersM.filter(d => d - left > 2.9) };
  };
  // Lane lines count from the median side: a new lane opens on the outside, so the through
  // lanes' lines run on and the new lane's starts where it is nearly full width.
  const dividers: DividerOffset[] = Array.from({ length: widest }, (_, i) => row => {
    const lateral = i === 0 && hov?.(Math.floor(row.chainage / LANE_DASH_PERIOD_M + 1e-6) * LANE_DASH_PERIOD_M) ? undefined : layout(row).dividers.at(-1 - i);
    if (lateral === undefined || !mirror) return lateral;
    const there = 2 * mirror(row) - lateral, edge = across(row, layout(row).right, twoWayLayout(row.width).leftEdgeM); return (share?.(row.chainage) ?? 1) >= 1 ? there : edge + 2.9 < across(row, layout(row).left, 0) - 2.9 ? edge + (there - (2 * mirror(row) - layout(row).right)) : undefined;
  });
  return [
    solid('median', at(row => layout(row).left)),
    solid('edge', at(row => layout(row).right, 'right')),
    ...dashLines(samples, dividers, !!mirror, drape),
    ...(hov ? hovLines(samples, hov, row => { const l = layout(row).dividers.at(-1); return l === undefined ? undefined : mirror ? 2 * mirror(row) - l : l; },
      at(row => { const l = layout(row); return (l.left + (l.dividers.at(-1) ?? l.right)) / 2; }), !!mirror, drape) : []),
  ];
}

/** Yellow lines go in one mesh, white edge lines then dashes in the other. */
export function markingStrips(lines: readonly MarkingLine[]): RoadMarkings {
  const center: Strip = { positions: [], indices: [], uvs: [] }, edges: Strip = { positions: [], indices: [], uvs: [] };
  for (const line of lines) if (line.kind === 'median') appendRibbon(center, line.rows);
  for (const line of lines) if (line.kind === 'edge') appendRibbon(edges, line.rows);
  for (const line of lines) if (line.kind === 'dash' || line.kind === 'hov') appendRibbon(edges, line.rows);
  return { center, edges };
}

export function buildRoadMarkings(samples: readonly RoadMeshSample[], mirror?: (row: RoadMeshSample) => number, drape?: Lay): RoadMarkings {
  return markingStrips(markingLines(samples, mirror, drape));
}

/** Rows of `rows` that lie on the modelled opposite carriageway, as maximal runs of two or
 * more. `pad` adds that many rows before and after each run (for clipping to the pavement). */
export function oppositeRuns(rows: readonly RoadMeshSample[], hasOpposite: (chainage: number) => boolean, pad = 0): RoadMeshSample[][] {
  const spans: Array<[number, number]> = [];
  let first = -1;
  rows.forEach((row, i) => {
    if (hasOpposite(row.chainage)) { if (first < 0) first = i; }
    else { if (first >= 0 && i - first > 1) spans.push([first, i - 1]); first = -1; }
  });
  if (first >= 0 && rows.length - first > 1) spans.push([first, rows.length - 1]);
  return spans.map(([a, b]) => rows.slice(Math.max(0, a - pad), Math.min(rows.length, b + pad + 1)));
}

/** The pieces of a draped line that lie on the drape's own pavement. The drape has cut the
 * line at every pavement triangle edge, the pavement's end included, so each segment lies
 * wholly on or off the pavement: test its middle. */
export function clipToPavement(line: MarkingLine, drape: Lay): MarkingLine[] {
  if (drape === 'later') return [{ ...line, clip: true }];
  const pieces: MarkingLine[] = [];
  let rows: RibbonRow[] = [];
  const flush = () => { if (rows.length > 1) pieces.push({ ...line, rows }); rows = []; };
  for (let i = 1; i < line.rows.length; i++) {
    const a = line.rows[i - 1]!, b = line.rows[i]!;
    const x = (a.left[0] + a.right[0] + b.left[0] + b.right[0]) / 4, z = (a.left[2] + a.right[2] + b.left[2] + b.right[2]) / 4;
    if (drape.covers(x, z)) { if (!rows.length) rows.push(a); rows.push(b); } else flush();
  }
  flush();
  return pieces;
}

/** The rows of our road lie 12 m apart; the other direction's paint has them no further apart than this, metres. */
const WIDEST_ROW_M = 12.2;

/**
 * Both carriageways' lines over `rows`: this direction's everywhere, and the modelled
 * other direction's (mirrored across the median barrier) where the route has one.
 *
 * The opposite carriageway is built on the shoulder tile's rows, so a road tile's own
 * stretch of it does not end at the tile's seam row but up to ~6 m before or after it.
 * With a drape and `around` (the tile's rows plus a few rows each side), the opposite
 * lines are laid over `around` and kept only where they lie on this tile's own pavement,
 * so each tile paints exactly its own stretch and the pieces of neighbouring tiles meet
 * at the pavement join (rather than one tile's paint hanging past its pavement at route
 * height, up to 0.47 m in the air).
 */
export function carriagewayMarkingLines(rows: readonly RoadMeshSample[], hasOpposite: (chainage: number) => boolean, drape?: Lay,
  around?: readonly RoadMeshSample[], medianGapM?: (chainage: number) => number, share?: (chainage: number) => number, hov?: HovLines, west?: WestPaint): MarkingLine[] {
  // The median between the inside paved edges: the concrete barrier's, or a wider grass median (src/world/medians.ts).
  const mirror = (row: RoadMeshSample) => (west?.(row.chainage) ?? oppositeCarriageway(row.width, medianGapM?.(row.chainage))).centreM / 2;
  const wide = (row: RoadMeshSample) => { const p = west!(row.chainage); return p ? { ...row, width: p.width } : row; };
  // Round the outside of a bend a road of its own runs further than ours between two rows: one more between them keeps its paint in the bend.
  const outside = (row: RoadMeshSample) => edgePoint(row, 2 * mirror(row) - carriagewayLayout(row.width).rightEdgeM);
  const other = (run: readonly RoadMeshSample[]) => west ? run.map(wide).flatMap((b, i, rows) => {
    const a = rows[i - 1]; if (!a) return [b];
    const p = outside(a), q = outside(b), parts = Math.ceil(Math.hypot(q[0] - p[0], q[2] - p[2]) / WIDEST_ROW_M);
    return [...Array.from({ length: Math.max(0, parts - 1) }, (_, k) => wide(lerpRow(a, b, (k + 1) / parts))), b];
  }) : run;
  const opposite = drape && around
    ? oppositeRuns(around, hasOpposite, 1).flatMap(run => markingLines(other(run), mirror, drape, share, hov)).flatMap(line => clipToPavement(line, drape))
    : oppositeRuns(rows, hasOpposite).flatMap(run => markingLines(other(run), mirror, drape, share, hov));
  return [...markingLines(rows, undefined, drape, share, hov), ...opposite];
}

/** Gap between the two lines of a double solid yellow centre line (BC no-passing paint). */
export const DOUBLE_YELLOW_GAP_M = .1;
/**
 * Paint of a two-way undivided highway (RoutePackage.undivided): a double solid yellow
 * centre line, a solid white edge line on both sides and dashed white lines between lanes
 * running the same way. Where `zones` allows passing (modelled from sight distance, see
 * src/world/passing-zones.ts) that direction's side of the centre line is broken, and it is one
 * broken line where both may pass. Without `zones` the whole stretch is no-passing.
 */
export function twoWayMarkingLines(rows: readonly RoadMeshSample[], drape?: Lay, zones?: PassingZones, eastExtra?: (s: number) => boolean): MarkingLine[] {
  const solid = (kind: 'median' | 'edge', offset: MarkingOffset): MarkingLine =>
    ({ kind, mirrored: false, rows: laidRows(rows.map(row => ribbonRow(row, offset(row))), drape) });
  const widest = rows.reduce((n, row) => Math.max(n, twoWayLayout(row.width, eastExtra?.(row.chainage)).dividersM.length), 0);
  const dividers: DividerOffset[] = Array.from({ length: widest }, (_, i) => row => twoWayLayout(row.width, eastExtra?.(row.chainage)).dividersM[i]);
  const half = DOUBLE_YELLOW_GAP_M / 2 + LINE_WIDTH_M / 2, centre = (row: RoadMeshSample) => twoWayLayout(row.width, eastExtra?.(row.chainage)).centreLineM;
  return [
    ...(zones ? centreLines(rows, zones, centre, half, drape) : [solid('median', row => centre(row) - half), solid('median', row => centre(row) + half)]),
    { ...solid('edge', row => twoWayLayout(row.width, eastExtra?.(row.chainage)).leftEdgeM), far: true },
    solid('edge', row => twoWayLayout(row.width, eastExtra?.(row.chainage)).rightEdgeM),
    ...dashLines(rows, dividers, false, drape),
  ];
}

/** The yellow centre line in stretches: double solid, solid beside broken, or one broken line. */
function centreLines(rows: readonly RoadMeshSample[], zones: PassingZones, centre: MarkingOffset, half: number, drape?: Lay): MarkingLine[] {
  const lines: MarkingLine[] = [];
  if (rows.length < 2) return lines;
  const end = rows.at(-1)!.chainage, cell = (c: number) => (Math.floor(c / PASSING_CELL_M + 1e-6) + 1) * PASSING_CELL_M;
  for (let from = rows[0]!.chainage; from < end - 1e-6;) {
    const ours = zones.ours(from), theirs = zones.theirs(from);
    let to = cell(from);
    while (to < end && zones.ours(to) === ours && zones.theirs(to) === theirs) to += PASSING_CELL_M;
    const piece = rowsOver(rows, from, Math.min(to, end));
    if (piece.length > 1) for (const side of ours || theirs ? [-1, 1] : [0]) {
      const offset = (row: RoadMeshSample) => centre(row) + side * half;
      if (side === 1 ? ours : side === -1 ? theirs : false) lines.push({ kind: 'median', mirrored: false, rows: laidRows(piece.map(row => ribbonRow(row, offset(row))), drape) });
      else lines.push(...dashLines(piece, [offset], false, drape, 'median'));
    }
    from = to;
  }
  return lines;
}

/** Index of the row exactly at a chainage (rows run in order of chainage), or -1. */
function stationAt(samples: readonly RoadMeshSample[], chainage: number): number {
  let low = 0, high = samples.length - 1;
  while (low < high) { const mid = (low + high) >> 1; if (samples[mid]!.chainage < chainage) low = mid + 1; else high = mid; }
  return samples[low]?.chainage === chainage ? low : -1;
}

/** `tileMarkingSamples` plus up to `margin` rows on each side, for the opposite
 * carriageway's lines (see carriagewayMarkingLines). */
export function tileMarkingSurround(samples: readonly RoadMeshSample[], [start, end]: readonly [number, number],
  anchor: Readonly<{ x: number; y: number; z: number }>, margin = 2): RoadMeshSample[] {
  const first = stationAt(samples, start), last = stationAt(samples, end);
  if (first < 0 || last <= first) throw new Error('Streamed markings require exact pavement stations');
  return samples.slice(Math.max(0, first - margin), Math.min(samples.length, last + margin + 1)).map(p => ({
    ...p, x: p.x - anchor.x, y: p.y - anchor.y, z: p.z - anchor.z,
  }));
}

/** Retain the shared seam row (including the original mitre) on both sides.
 * Subtract the same tile anchor as the streamed road before Float32 upload. */
export function tileMarkingSamples(samples: readonly RoadMeshSample[], [start, end]: readonly [number, number],
  anchor: Readonly<{ x: number; y: number; z: number }>): RoadMeshSample[] {
  const first = stationAt(samples, start), last = stationAt(samples, end);
  if (first < 0 || last <= first) throw new Error('Streamed markings require exact pavement stations');
  return samples.slice(start === 0 ? 0 : first, last + 1).map(p => ({
    ...p, x: p.x - anchor.x, y: p.y - anchor.y, z: p.z - anchor.z,
  }));
}

/** Maximal runs of rows on which `test` holds or fails; neighbouring runs share their boundary row so the paint meets. */
export function runsBy(rows: readonly RoadMeshSample[], test: (row: RoadMeshSample) => boolean): Array<{ value: boolean; rows: RoadMeshSample[] }> {
  const runs: Array<{ value: boolean; rows: RoadMeshSample[] }> = [];
  rows.forEach((row, i) => {
    const value = test(row), last = runs.at(-1);
    if (last && last.value === value) last.rows.push(row);
    else runs.push({ value, rows: i > 0 ? [rows[i - 1]!, row] : [row] });
  });
  return runs.filter(run => run.rows.length > 1);
}

/** The other direction's lines are laid a row past either end of their run; on the two-way road there they would lie beside its own. */
function within(line: MarkingLine, from: number, to: number): MarkingLine[] {
  return runsOf(line.rows, (a, b) => (a.v + b.v) / 2 > from && (a.v + b.v) / 2 < to).map(rows => ({ ...line, rows }));
}
function runsOf(rows: readonly RibbonRow[], keep: (a: RibbonRow, b: RibbonRow) => boolean): RibbonRow[][] {
  const out: RibbonRow[][] = [];
  for (let i = 1, open = false; i < rows.length; i++) { const on = keep(rows[i - 1]!, rows[i]!); if (on) { if (!open) out.push([rows[i - 1]!]); out.at(-1)!.push(rows[i]!); } open = on; }
  return out;
}

/**
 * Paint of a Highway 1 leg that is undivided except in its divided spans
 * (RoutePackage.dividedSpans): two-way paint where both directions share the roadway,
 * and this carriageway's lines plus the mirrored other direction's where it is divided.
 */
export function mixedMarkingLines(rows: readonly RoadMeshSample[], undividedAt: (chainage: number) => boolean, hasOpposite: (chainage: number) => boolean,
  drape?: Lay, around?: readonly RoadMeshSample[], medianGapM?: (chainage: number) => number, share?: (chainage: number) => number, zones?: PassingZones, hov?: HovLines, eastExtra?: (s: number) => boolean, west?: WestPaint): MarkingLine[] {
  return runsBy(rows, row => undividedAt(row.chainage)).flatMap((run, k, all) => run.value ? twoWayMarkingLines(run.rows, drape, zones, eastExtra)
    : carriagewayMarkingLines(run.rows, hasOpposite, drape, around, medianGapM, share, hov, west).flatMap(line => line.mirrored ? within(line, k > 0 ? run.rows[0]!.chainage : -Infinity, k < all.length - 1 ? run.rows.at(-1)!.chainage : Infinity) : [line]));
}

/** Lines are drawn on a ribbon this many times their width, faded out by the paint texture
 * (src/render/paint-texture.ts), so a far line thins smoothly instead of breaking up. */
export const PAINT_FEATHER = 2;
/** Widens a strip of vertex pairs for the paint texture, and counts its v from a nearby
 * chainage so float32 texture coordinates stay fine at 900 km. */
export function featherStrip(strip: Strip): Strip {
  const p = strip.positions, positions = new Array<number>(p.length), grow = (PAINT_FEATHER - 1) / 2;
  for (let i = 0; i + 5 < p.length; i += 6) for (let k = 0; k < 3; k++) {
    const l = p[i + k]!, r = p[i + 3 + k]!, d = (r - l) * grow;
    positions[i + k] = l - d; positions[i + 3 + k] = r + d;
  }
  const from = Math.floor((strip.uvs[1] ?? 0) / 48) * 48;
  return { positions, indices: strip.indices, uvs: strip.uvs.map((u, i) => i % 2 ? u - from : u) };
}

type WestPaint = (s: number) => { width: number; centreM: number } | undefined;
