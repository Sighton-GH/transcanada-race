/**
 * The race's centreline as columns of numbers, for all 5,845 km (539,569 stations) at once.
 *
 * The line of a joined route is made of every section's package: 112 MB of JSON, eased, bent together at the
 * joins and checked, which takes a fast computer eight seconds. The bake (src/race/bake.ts, npm run race:bake)
 * does that once and writes this file, 3.7 MB, which opens in a tenth of a second.
 *
 * Up to Banff every number is the very double the full loader gives. Beyond it a station is kept to 1e-9 of a
 * degree and a tenth of a millimetre, except where something has to meet it exactly (the ends of every tile and
 * section, `exactRows`), where it is the double itself.
 */
import type { FrameLike } from './drive-frame';
import type { RouteCoordinate, RoutePoint } from './route';

/** Steps the numbers beyond the exact part are kept in: 1 / unit. */
export const LINE_UNITS = { lat: 1e9, lon: 1e9, height: 1e4, chainage: 1e4, width: 1e4 } as const;
type Column = keyof typeof LINE_UNITS;
const COLUMNS = Object.keys(LINE_UNITS) as Column[];
const STRUCTURES = [undefined, 'road', 'bridge', 'tunnel', 'unknown'] as const;
interface LineHeader {
  schema: 'tcr-race-line/1';
  count: number;
  /** Stations kept as whole doubles, from the start. */
  exact: number;
  /** The first two values of each stepped column. */
  first: Record<Column, [number, number]>;
  exactRows: number;
  sources: string[];
}

/** Stations of a road line without an object for each: points are made in small blocks as they are asked for. */
const BLOCK = 32, BLOCK_SHIFT = 5, BLOCKS_KEPT = 4096;
export class RoadLine {
  readonly count: number;
  private readonly blocks = new Map<number, RoutePoint[]>();
  private blocksFrame: FrameLike | null = null;
  private last = -1;
  private lastBlock: RoutePoint[] = [];
  constructor(readonly lat: Float64Array, readonly lon: Float64Array, readonly height: Float64Array, readonly chainage: Float64Array, readonly width: Float64Array,
    private readonly source: Uint16Array, private readonly structure: Uint8Array, private readonly sources: readonly string[]) {
    this.count = chainage.length;
    if (this.count < 2 || [lat, lon, height, width, source, structure].some(column => column.length !== this.count)) throw new Error('Unsupported or empty road line');
  }
  structureOf(i: number): RouteCoordinate['structure'] { return STRUCTURES[this.structure[i]!]; }
  coordinate(i: number): RouteCoordinate {
    const structure = STRUCTURES[this.structure[i]!];
    return { lat: this.lat[i]!, lon: this.lon[i]!, height: this.height[i]!, chainage: this.chainage[i]!, width: this.width[i]!, sourceId: this.sources[this.source[i]!]!, ...(structure ? { structure } : {}) };
  }
  /** Station `i` in a frame. The blocks last used stay, so a car that goes back and forth over them costs nothing. */
  point(i: number, frame: FrameLike): RoutePoint {
    const block = i >> BLOCK_SHIFT;
    if (block === this.last && frame === this.blocksFrame) return this.lastBlock[i & (BLOCK - 1)]!;
    if (frame !== this.blocksFrame) { this.blocks.clear(); this.blocksFrame = frame; }
    let points = this.blocks.get(block);
    if (!points) {
      points = [];
      for (let k = block * BLOCK, end = Math.min(this.count, k + BLOCK); k < end; k++) { const p = this.coordinate(k); points.push({ ...p, ...frame.toLocal(p) }); }
      if (this.blocks.size >= BLOCKS_KEPT) for (const old of this.blocks.keys()) { this.blocks.delete(old); if (this.blocks.size < BLOCKS_KEPT / 2) break; }
      this.blocks.set(block, points);
    }
    this.last = block; this.lastBlock = points;
    return points[i & (BLOCK - 1)]!;
  }
  /** Every station, as the full loader's route has them. Heavy: for tests and tools. */
  points(frame: FrameLike): RoutePoint[] { return Array.from({ length: this.count }, (_, i) => { const p = this.coordinate(i); return { ...p, ...frame.toLocal(p) }; }); }
}

/** Groups the bytes of equal weight, which are alike from one station to the next. */
function planes(bytes: Uint8Array, width: number): Uint8Array {
  const out = new Uint8Array(bytes.length), n = bytes.length / width;
  for (let k = 0; k < width; k++) for (let i = 0, from = k * n; i < n; i++) out[from + i] = bytes[i * width + k]!;
  return out;
}
function unplanes(bytes: Uint8Array, width: number): ArrayBuffer {
  const out = new Uint8Array(bytes.length), n = bytes.length / width;
  for (let k = 0; k < width; k++) for (let i = 0, from = k * n; i < n; i++) out[i * width + k] = bytes[from + i]!;
  return out.buffer;
}
const bytesOf = (array: Float64Array | Uint32Array | Uint16Array | Uint8Array) => new Uint8Array(array.buffer, array.byteOffset, array.byteLength);

/** The uncompressed file: header length, header, then the columns (little-endian). `exactRows` lie at or beyond `exact`. */
export function encodeRoadLine(points: readonly RouteCoordinate[], exact: number, exactRows: readonly number[]): Uint8Array {
  const count = points.length, sources: string[] = [], known = new Map<string, number>(), parts: Uint8Array[] = [], first = {} as LineHeader['first'];
  const source = Uint16Array.from(points, p => { let i = known.get(p.sourceId); if (i === undefined) { known.set(p.sourceId, i = sources.length); sources.push(p.sourceId); } return i; });
  if (sources.length > 65535 || count - exact < 2) throw new Error('This road line does not fit the race line format');
  for (const name of COLUMNS) {
    const whole = Float64Array.from(points.slice(0, exact), p => p[name]), steps = Float64Array.from(points.slice(exact), p => Math.round(p[name] * LINE_UNITS[name])), folded = new Uint32Array(steps.length - 2);
    first[name] = [steps[0]!, steps[1]!];
    for (let i = 2; i < steps.length; i++) {
      const bend = steps[i]! - 2 * steps[i - 1]! + steps[i - 2]!;
      if (Math.abs(bend) >= 2 ** 30) throw new Error(`The road line jumps at ${points[exact + i]!.chainage} m`);
      folded[i - 2] = bend >= 0 ? bend * 2 : -bend * 2 - 1;
    }
    parts.push(planes(bytesOf(whole), 8), planes(bytesOf(folded), 4));
  }
  parts.push(planes(bytesOf(source), 2), Uint8Array.from(points, p => STRUCTURES.indexOf(p.structure)));
  parts.push(planes(bytesOf(Uint32Array.from(exactRows)), 4), ...COLUMNS.map(name => planes(bytesOf(Float64Array.from(exactRows, i => points[i]![name])), 8)));
  const header = new TextEncoder().encode(JSON.stringify({ schema: 'tcr-race-line/1', count, exact, first, exactRows: exactRows.length, sources } satisfies LineHeader));
  const out = new Uint8Array(4 + header.length + parts.reduce((sum, part) => sum + part.length, 0));
  new DataView(out.buffer).setUint32(0, header.length, true); out.set(header, 4);
  let at = 4 + header.length;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}

export function decodeRoadLine(bytes: Uint8Array): RoadLine {
  const headerLength = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + headerLength))) as LineHeader, { count, exact } = header;
  if (header.schema !== 'tcr-race-line/1') throw new Error('Unknown race line format');
  let at = 4 + headerLength;
  const take = (length: number, width: number) => { const part = bytes.subarray(at, at += length * width); if (part.length !== length * width) throw new Error('The race line is cut short'); return width === 1 ? part.slice().buffer : unplanes(part, width); };
  const columns = COLUMNS.map(name => {
    const out = new Float64Array(count), unit = LINE_UNITS[name], first = header.first[name];
    out.set(new Float64Array(take(exact, 8)));
    const folded = new Uint32Array(take(count - exact - 2, 4));
    let a = first[0], b = first[1];
    out[exact] = a / unit; out[exact + 1] = b / unit;
    for (let i = 0; i < folded.length; i++) {
      const v = folded[i]!, next = 2 * b - a + (v & 1 ? -(v + 1) / 2 : v / 2);
      a = b; b = next; out[exact + 2 + i] = next / unit;
    }
    return out;
  }) as [Float64Array, Float64Array, Float64Array, Float64Array, Float64Array];
  const source = new Uint16Array(take(count, 2)), structure = new Uint8Array(take(count, 1)), rows = new Uint32Array(take(header.exactRows, 4));
  for (const column of columns) { const values = new Float64Array(take(rows.length, 8)); for (let i = 0; i < rows.length; i++) column[rows[i]!] = values[i]!; }
  if (at !== bytes.length) throw new Error('The race line is longer than it says');
  return new RoadLine(...columns, source, structure, header.sources);
}
