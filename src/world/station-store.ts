import type { RouteCoordinate, RoutePoint } from './route';

/**
 * The stations of a road's line, packed: eight numbers, one source name and one kind of structure
 * each, 67 bytes where the two objects of the plain form take some 580. The race has about 290,000
 * of them (every section as published and as eased, and the joined line), and both the page and its
 * tile worker hold all, so the plain form cost 170 MB in each.
 */
const LAT = 0, LON = 1, HEIGHT = 2, CHAINAGE = 3, WIDTH = 4, X = 5, Y = 6, Z = 7;
/** Numbers of one station in `StationStore.numbers`; the offsets of those that hot loops read. */
export const STATION = 8, STATION_LAT = LAT, STATION_LON = LON, STATION_HEIGHT = HEIGHT, STATION_CHAINAGE = CHAINAGE, STATION_WIDTH = WIDTH, STATION_X = X, STATION_Y = Y, STATION_Z = Z;
const STRUCTURES: ReadonlyArray<RouteCoordinate['structure']> = [undefined, 'road', 'bridge', 'tunnel', 'unknown'];

export class StationStore {
  readonly count: number;
  readonly numbers: Float64Array;
  private readonly sources: Uint16Array | Uint32Array;
  private readonly structures: Uint8Array;
  private readonly names: string[] = [];
  constructor(points: readonly RouteCoordinate[]) {
    const n = this.count = points.length, numbers = this.numbers = new Float64Array(n * STATION), index = new Map<string, number>();
    this.sources = new Uint32Array(n); this.structures = new Uint8Array(n);
    points.forEach((p, i) => {
      numbers.set([p.lat, p.lon, p.height, p.chainage, p.width], i * STATION);
      let name = index.get(p.sourceId); if (name === undefined) { index.set(p.sourceId, name = this.names.length); this.names.push(p.sourceId); }
      this.sources[i] = name; this.structures[i] = Math.max(0, STRUCTURES.indexOf(p.structure));
    });
    if (this.names.length < 65_536) this.sources = Uint16Array.from(this.sources);
  }
  /** Works out every station's place in a local frame. */
  locate(toLocal: (p: { lat: number; lon: number; height: number }) => { x: number; y: number; z: number }): void {
    const n = this.numbers;
    for (let k = 0; k < n.length; k += STATION) { const at = toLocal({ lat: n[k + LAT]!, lon: n[k + LON]!, height: n[k + HEIGHT]! }); n[k + X] = at.x; n[k + Y] = at.y; n[k + Z] = at.z; }
  }
  /** How many stations lie before a chainage (`including`: or at it), among the first `count`. */
  before(chainage: number, count: number, including: boolean): number {
    const n = this.numbers; let low = 0, high = count;
    if (including) while (low < high) { const mid = (low + high) >>> 1; if (n[mid * STATION + CHAINAGE]! <= chainage) low = mid + 1; else high = mid; }
    else while (low < high) { const mid = (low + high) >>> 1; if (n[mid * STATION + CHAINAGE]! < chainage) low = mid + 1; else high = mid; }
    return low;
  }
  sourceId(i: number): string { return this.names[this.sources[i]!]!; }
  structure(i: number): RouteCoordinate['structure'] { return STRUCTURES[this.structures[i]!]; }
  setWidth(i: number, width: number): void { this.numbers[i * STATION + WIDTH] = width; }
  /** One station as the package has it. */
  coordinate(i: number): RouteCoordinate {
    const n = this.numbers, k = i * STATION, structure = this.structure(i);
    return { lat: n[k + LAT]!, lon: n[k + LON]!, height: n[k + HEIGHT]!, chainage: n[k + CHAINAGE]!, width: n[k + WIDTH]!, sourceId: this.sourceId(i), ...(structure ? { structure } : {}) };
  }
  /** The same with its place in the local frame. */
  point(i: number): RoutePoint { const n = this.numbers, k = i * STATION; return { ...this.coordinate(i), x: n[k + X]!, y: n[k + Y]!, z: n[k + Z]! }; }
}

/** A list that is made when it is asked for and let go when nobody holds it. */
export function madeOnDemand<T extends object>(make: () => T): () => T {
  let held: WeakRef<T> | undefined;
  return () => { let value = held?.deref(); if (!value) held = new WeakRef(value = make()); return value; };
}
