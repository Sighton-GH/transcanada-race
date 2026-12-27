import type { InterchangePaint } from '../world/interchanges';
import type { MarkingDrape } from './marking-drape';
import { appendRibbon, drapeRibbon, type MarkingLine, type RibbonRow, type Strip } from './road-markings';

/** A stretch of a carriageway's solid edge line replaced by interchange paint (see edgeLineBreaks). */
export interface EdgeBreak { median?: boolean; mirrored: boolean; fromM: number; toM: number }

const mix = (a: readonly number[], b: readonly number[], t: number): [number, number, number] => [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t, a[2]! + (b[2]! - a[2]!) * t];
const rowAt = (a: RibbonRow, b: RibbonRow, v: number): RibbonRow => {
  const t = (v - a.v) / (b.v - a.v);
  return { left: mix(a.left, b.left, t), right: mix(a.right, b.right, t), v };
};

/**
 * Cuts the solid edge lines (and only those) out of each break's chainage span, so the
 * dotted lane-drop line beside an auxiliary lane takes their place. Rows run with v =
 * chainage; the cut ends are interpolated exactly at the span's ends.
 */
export function breakEdgeLines(lines: readonly MarkingLine[], breaks: readonly EdgeBreak[]): MarkingLine[] {
  if (!breaks.length) return [...lines];
  return lines.flatMap(line => {
    const spans = line.kind === 'edge' || line.kind === 'median' ? breaks.filter(b => !!b.median === (line.kind === 'median') && b.mirrored === (line.mirrored || !!line.far)) : [];
    if (!spans.length || line.rows.length < 2) return [line];
    const inside = (v: number) => spans.some(s => v > s.fromM && v < s.toM);
    const pieces: MarkingLine[] = [];
    let rows: RibbonRow[] = [];
    const flush = () => { if (rows.length > 1) pieces.push({ ...line, rows }); rows = []; };
    for (let i = 1; i < line.rows.length; i++) {
      const a = line.rows[i - 1]!, b = line.rows[i]!;
      // Split the segment at every span end inside it; keep the sub-segments outside all spans.
      const cuts = spans.flatMap(s => [s.fromM, s.toM]).filter(v => v > a.v && v < b.v).sort((x, y) => x - y);
      const points = [a, ...cuts.map(v => rowAt(a, b, v)), b];
      for (let k = 1; k < points.length; k++) {
        const p = points[k - 1]!, q = points[k]!;
        if (inside((p.v + q.v) / 2)) { flush(); continue; }
        if (!rows.length) rows.push(p);
        rows.push(q);
      }
    }
    flush();
    return pieces;
  });
}

/** Draping cuts a line at every triangle edge under it; on a flat plane those cuts say nothing. Leaves out the rows within 2 mm of straight. */
export function straightened(rows: RibbonRow[]): RibbonRow[] {
  const out: RibbonRow[] = [];
  let from = 0;
  for (let i = 1; i < rows.length; i++) {
    const next = rows[i + 1], a = rows[from]!;
    const flat = next && next.v > a.v && i - from < 12 && rows.slice(from + 1, i + 1).every(r => {
      const t = (r.v - a.v) / (next.v - a.v);
      return (['left', 'right'] as const).every(side => r[side].every((n, k) => Math.abs(n - a[side][k]! - (next[side][k]! - a[side][k]!) * t) < .002));
    });
    if (!flat) { if (i === 1 || !out.length) out.push(rows[0]!); out.push(rows[i]!); from = i; } else if (!out.length) out.push(rows[0]!);
  }
  return rows.length > 1 ? out : rows;
}

/** Interchange paint draped on the tile's whole pavement (highway, ramps and crossroads), as one strip per colour. */
export function interchangeStrips(paint: readonly InterchangePaint[], drape: MarkingDrape,
  { white, yellow }: { white: Strip; yellow: Strip } = { white: { positions: [], indices: [], uvs: [] }, yellow: { positions: [], indices: [], uvs: [] } }): { white: Strip; yellow: Strip } {
  for (const line of paint) {
    const rows = drapeRibbon(line.rows.map(r => ({ left: [...r.left] as [number, number, number], right: [...r.right] as [number, number, number], v: r.v })), drape);
    appendRibbon(line.colour === 'white' ? white : yellow, straightened(rows));
  }
  return { white, yellow };
}
