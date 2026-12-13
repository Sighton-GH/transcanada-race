import { carriagewayLayout, oppositeCarriageway, twoWayLayout } from '../world/carriageway';
export { carriagewayLayout, type CarriagewayLayout } from '../world/carriageway';
import { ROAD_SURFACE_RISE_M } from '../world/road-surface';
import type { RoadMeshSample } from '../world/road-surface';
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

const MARKING_HALF_WIDTH_M = .075;
/** Paint sits this far above the pavement surface. */
export const MARKING_LIFT_M = .015;

type MarkingOffset = (row: RoadMeshSample) => number;
/** A dashed lane line's offset, or undefined where that lane does not exist. */
type DividerOffset = (row: RoadMeshSample) => number | undefined;
export type Point = [number, number, number];
/** One cross-section of a painted line: its two edge vertices and the chainage UV. */
export interface RibbonRow { left: Point; right: Point; v: number }
/** One painted line: the median-side yellow line, the outside white edge line, or one
 * dash of a white lane line (`lane` is the divider number, counted from the right).
 * `mirrored` lines belong to the modelled opposite carriageway. */
export interface MarkingLine { kind: 'median' | 'edge' | 'dash'; mirrored: boolean; lane?: number; rows: RibbonRow[] }

function edgePoint(row: RoadMeshSample, lateral: number): Point {
  const nx = Math.cos(row.heading), nz = -Math.sin(row.heading), scale = row.miterScale ?? 1;
  return [row.x + nx * lateral * scale, row.y + ROAD_SURFACE_RISE_M + MARKING_LIFT_M, row.z + nz * lateral * scale];
}

function ribbonRow(row: RoadMeshSample, offset: number): RibbonRow {
  return { left: edgePoint(row, offset - MARKING_HALF_WIDTH_M), right: edgePoint(row, offset + MARKING_HALF_WIDTH_M), v: row.chainage };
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
      const y = drape.height(point[0], point[2], other[0], other[2]);
      if (y !== undefined) point[1] = y + MARKING_LIFT_M;
    }
  });
  return out;
}

function laidRows(rows: readonly RibbonRow[], drape?: MarkingDrape): RibbonRow[] {
  return drape ? drapeRibbon(rows, drape) : rows.map(row => ({ left: [...row.left], right: [...row.right], v: row.v }));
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
 * between lanes. Widths of 9.2 m and 12.8 m become two and three lanes. */
export const LANE_DASH_M = 3;
export const LANE_DASH_PERIOD_M = 12;

function lerpRow(a: RoadMeshSample, b: RoadMeshSample, t: number): RoadMeshSample {
  const mix = (x: number, y: number) => x + (y - x) * t;
  const turn = Math.atan2(Math.sin(b.heading - a.heading), Math.cos(b.heading - a.heading));
  return { ...a, chainage: mix(a.chainage, b.chainage), x: mix(a.x, b.x), y: mix(a.y, b.y), z: mix(a.z, b.z),
    width: mix(a.width, b.width), heading: a.heading + turn * t, miterScale: mix(a.miterScale ?? 1, b.miterScale ?? 1) };
}

/** Separate quads for each dash, cut at fixed chainages so tiles join seamlessly. */
function dashLines(samples: readonly RoadMeshSample[], offsets: readonly DividerOffset[], mirrored: boolean, drape?: MarkingDrape): MarkingLine[] {
  const lines: MarkingLine[] = [];
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1]!, b = samples[i]!, span = b.chainage - a.chainage;
    if (!(span > 0)) continue;
    for (let k = Math.floor(a.chainage / LANE_DASH_PERIOD_M); k * LANE_DASH_PERIOD_M < b.chainage; k++) {
      const from = Math.max(a.chainage, k * LANE_DASH_PERIOD_M), to = Math.min(b.chainage, k * LANE_DASH_PERIOD_M + LANE_DASH_M);
      // Keep even a sliver next to a mesh row, so every dash is a full 3 m.
      if (to - from < 1e-6) continue;
      const start = lerpRow(a, b, (from - a.chainage) / span), end = lerpRow(a, b, (to - a.chainage) / span);
      offsets.forEach((offset, lane) => {
        const first = offset(start), last = offset(end);
        if (first !== undefined && last !== undefined) {
          lines.push({ kind: 'dash', mirrored, lane, rows: laidRows([ribbonRow(start, first), ribbonRow(end, last)], drape) });
        }
      });
    }
  }
  return lines;
}

/**
 * The painted lines of one carriageway over `samples`. `mirror`, when given, paints the
 * other direction's carriageway: every line is reflected across the lateral offset it
 * returns (the median barrier), so the yellow line lands on that carriageway's median
 * side and its lanes keep the same widths. `drape` lays the paint on those pavement
 * triangles (see marking-drape.ts); without it the paint follows the route height.
 */
export function markingLines(samples: readonly RoadMeshSample[], mirror?: (row: RoadMeshSample) => number, drape?: MarkingDrape): MarkingLine[] {
  const at = (offset: MarkingOffset): MarkingOffset => mirror ? row => 2 * mirror(row) - offset(row) : offset;
  const solid = (kind: 'median' | 'edge', offset: MarkingOffset): MarkingLine =>
    ({ kind, mirrored: !!mirror, rows: laidRows(samples.map(row => ribbonRow(row, offset(row))), drape) });
  const widest = samples.reduce((n, row) => Math.max(n, carriagewayLayout(row.width).dividersM.length), 0);
  // Where a lane has ended its dashed line simply stops, as at a BC lane drop. (It used to
  // be laid along the inside of the solid edge line, which thickened that line in patches.)
  const dividers: DividerOffset[] = Array.from({ length: widest }, (_, i) => row => {
    const lateral = carriagewayLayout(row.width).dividersM[i];
    return lateral === undefined ? undefined : mirror ? 2 * mirror(row) - lateral : lateral;
  });
  return [
    solid('median', at(row => carriagewayLayout(row.width).leftEdgeM)),
    solid('edge', at(row => carriagewayLayout(row.width).rightEdgeM)),
    ...dashLines(samples, dividers, !!mirror, drape),
  ];
}

/** Yellow lines go in one mesh, white edge lines then dashes in the other. */
export function markingStrips(lines: readonly MarkingLine[]): RoadMarkings {
  const center: Strip = { positions: [], indices: [], uvs: [] }, edges: Strip = { positions: [], indices: [], uvs: [] };
  for (const line of lines) if (line.kind === 'median') appendRibbon(center, line.rows);
  for (const line of lines) if (line.kind === 'edge') appendRibbon(edges, line.rows);
  for (const line of lines) if (line.kind === 'dash') appendRibbon(edges, line.rows);
  return { center, edges };
}

export function buildRoadMarkings(samples: readonly RoadMeshSample[], mirror?: (row: RoadMeshSample) => number, drape?: MarkingDrape): RoadMarkings {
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
export function clipToPavement(line: MarkingLine, drape: MarkingDrape): MarkingLine[] {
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
export function carriagewayMarkingLines(rows: readonly RoadMeshSample[], hasOpposite: (chainage: number) => boolean, drape?: MarkingDrape,
  around?: readonly RoadMeshSample[], medianGapM?: (chainage: number) => number): MarkingLine[] {
  // The median between the inside paved edges: the concrete barrier's, or a wider grass median (src/world/medians.ts).
  const mirror = (row: RoadMeshSample) => oppositeCarriageway(row.width, medianGapM?.(row.chainage)).centreM / 2;
  const opposite = drape && around
    ? oppositeRuns(around, hasOpposite, 1).flatMap(run => markingLines(run, mirror, drape)).flatMap(line => clipToPavement(line, drape))
    : oppositeRuns(rows, hasOpposite).flatMap(run => markingLines(run, mirror, drape));
  return [...markingLines(rows, undefined, drape), ...opposite];
}

/** Gap between the two lines of a double solid yellow centre line (BC no-passing paint). */
export const DOUBLE_YELLOW_GAP_M = .1;
/**
 * Paint of a two-way undivided highway (RoutePackage.undivided): a double solid yellow
 * centre line, a solid white edge line on both sides and dashed white lines between lanes
 * running the same way. Where passing is allowed is not in the source data, so the whole
 * leg is painted no-passing (modelled).
 */
export function twoWayMarkingLines(rows: readonly RoadMeshSample[], drape?: MarkingDrape): MarkingLine[] {
  const solid = (kind: 'median' | 'edge', offset: MarkingOffset): MarkingLine =>
    ({ kind, mirrored: false, rows: laidRows(rows.map(row => ribbonRow(row, offset(row))), drape) });
  const widest = rows.reduce((n, row) => Math.max(n, twoWayLayout(row.width).dividersM.length), 0);
  const dividers: DividerOffset[] = Array.from({ length: widest }, (_, i) => row => twoWayLayout(row.width).dividersM[i]);
  const half = DOUBLE_YELLOW_GAP_M / 2 + MARKING_HALF_WIDTH_M;
  return [
    solid('median', row => twoWayLayout(row.width).centreLineM - half),
    solid('median', row => twoWayLayout(row.width).centreLineM + half),
    solid('edge', row => twoWayLayout(row.width).leftEdgeM),
    solid('edge', row => twoWayLayout(row.width).rightEdgeM),
    ...dashLines(rows, dividers, false, drape),
  ];
}

/** `tileMarkingSamples` plus up to `margin` rows on each side, for the opposite
 * carriageway's lines (see carriagewayMarkingLines). */
export function tileMarkingSurround(samples: readonly RoadMeshSample[], [start, end]: readonly [number, number],
  anchor: Readonly<{ x: number; y: number; z: number }>, margin = 2): RoadMeshSample[] {
  const first = samples.findIndex(s => s.chainage === start), last = samples.findIndex(s => s.chainage === end);
  if (first < 0 || last <= first) throw new Error('Streamed markings require exact pavement stations');
  return samples.slice(Math.max(0, first - margin), Math.min(samples.length, last + margin + 1)).map(p => ({
    ...p, x: p.x - anchor.x, y: p.y - anchor.y, z: p.z - anchor.z,
  }));
}

/** Retain the shared seam row (including the original mitre) on both sides.
 * Subtract the same tile anchor as the streamed road before Float32 upload. */
export function tileMarkingSamples(samples: readonly RoadMeshSample[], [start, end]: readonly [number, number],
  anchor: Readonly<{ x: number; y: number; z: number }>): RoadMeshSample[] {
  const first = samples.findIndex(s => s.chainage === start);
  const last = samples.findIndex(s => s.chainage === end);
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

/**
 * Paint of a Highway 1 leg that is undivided except in its divided spans
 * (RoutePackage.dividedSpans): two-way paint where both directions share the roadway,
 * and this carriageway's lines plus the mirrored other direction's where it is divided.
 */
export function mixedMarkingLines(rows: readonly RoadMeshSample[], undividedAt: (chainage: number) => boolean, hasOpposite: (chainage: number) => boolean,
  drape?: MarkingDrape, around?: readonly RoadMeshSample[], medianGapM?: (chainage: number) => number): MarkingLine[] {
  return runsBy(rows, row => undividedAt(row.chainage)).flatMap(run => run.value ? twoWayMarkingLines(run.rows, drape) : carriagewayMarkingLines(run.rows, hasOpposite, drape, around, medianGapM));
}
