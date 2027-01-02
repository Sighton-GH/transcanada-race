/**
 * The corner map's data (scripts/minimap.mjs builds it; docs/MINIMAP.md): roads, municipal
 * boundaries and place names, decoded into metres on one plane so the map can draw them and
 * tell which municipality the car is in. The plane is equirectangular about the middle of the
 * map's area; drawing corrects east-west scale for the car's own latitude.
 */
import { readBoundedBytes } from '../world/bounded-bytes';
import { sha256 } from '../world/route';

export interface MapAssetDescriptor {
  url: string; sha256: string; bytes: number;
  attribution: readonly string[];
  counts: { water?: number; waterVertices?: number; roads: number; roadVertices: number; areas: number; places: number };
}
interface RawArea { id: string; name: string; kind: string; official: string; label: number[]; rings: number[][] }
interface RawMap {
  schemaVersion: 1 | 2; id: string; quantum: number; bbox: [number, number, number, number];
  roadClasses: string[]; attribution: string[]; water?: number[][]; roads: number[][]; areas: RawArea[]; places: { name: string; at: number[] }[];
}

/** Road classes in drawing order; index = class code in the asset. */
export const ROAD_CLASSES = ['street', 'collector', 'arterial', 'ramp', 'highway', 'freeway'] as const;
export type RoadClass = typeof ROAD_CLASSES[number];
export type Box = [number, number, number, number];

const M_PER_DEG_LAT = 111_132;
const M_PER_DEG_LON_EQ = 111_320;
const RAD = Math.PI / 180;

/** Equirectangular plane about (lon0, lat0), metres: x east, y north. */
export class MapPlane {
  readonly kx: number;
  constructor(readonly lon0: number, readonly lat0: number) { this.kx = M_PER_DEG_LON_EQ * Math.cos(lat0 * RAD); }
  x(lon: number): number { return (lon - this.lon0) * this.kx; }
  y(lat: number): number { return (lat - this.lat0) * M_PER_DEG_LAT; }
  lat(y: number): number { return this.lat0 + y / M_PER_DEG_LAT; }
  /** East-west stretch to apply at `lat` so distances there come out true. */
  eastScale(lat: number): number { return Math.cos(lat * RAD) / Math.cos(this.lat0 * RAD); }
}

export interface MapArea {
  id: string; name: string; kind: string; official: string;
  rings: Float32Array[]; box: Box; label: [number, number];
  /** Approximate area, square kilometres (for label priority). */
  areaKm2: number;
}
export interface MapRoad { cls: number; xy: Float32Array; box: Box }
export interface MapPlace { name: string; x: number; y: number }
/** Water (lakes, rivers and reservoirs) as closed rings in metres on the plane, drawn under the roads. */
export interface MapWater { rings: Float32Array[]; box: Box }

/** Roads binned by grid cell so a view only touches the cells it can see. */
export interface RoadCell { box: Box; byClass: MapRoad[][] }
export const ROAD_CELL_M = 4000;

export class MinimapData {
  readonly plane: MapPlane;
  readonly areas: MapArea[];
  readonly water: MapWater[];
  readonly places: MapPlace[];
  readonly cells = new Map<string, RoadCell>();
  readonly attribution: readonly string[];
  readonly roadCount: number;
  constructor(raw: RawMap) {
    if ((raw?.schemaVersion !== 1 && raw?.schemaVersion !== 2) || !Array.isArray(raw.roads) || !Array.isArray(raw.areas) || !Array.isArray(raw.places) || !(raw.quantum > 0) ||
        !Array.isArray(raw.bbox) || raw.bbox.length !== 4 || !raw.bbox.every(Number.isFinite)) throw new Error('Invalid map data');
    if (raw.roadClasses.join() !== ROAD_CLASSES.join()) throw new Error('Unknown map road classes');
    const [w, s, e, n] = raw.bbox, q = raw.quantum;
    this.plane = new MapPlane((w + e) / 2, (s + n) / 2);
    const decode = (coded: number[], skip = 0): Float32Array => {
      const out = new Float32Array((coded.length - skip) & ~1); let qx = 0, qy = 0;
      for (let i = skip, j = 0; i + 1 < coded.length; i += 2, j += 2) {
        qx += coded[i]!; qy += coded[i + 1]!;
        out[j] = this.plane.x(qx * q); out[j + 1] = this.plane.y(qy * q);
      }
      if (!out.every(Number.isFinite)) throw new Error('Invalid map coordinates');
      return out;
    };
    for (const road of raw.roads) {
      const cls = road[0]!; if (!Number.isInteger(cls) || cls < 0 || cls >= ROAD_CLASSES.length) throw new Error('Invalid map road');
      const xy = decode(road, 1), box = boxOf(xy), key = cellKey((box[0] + box[2]) / 2, (box[1] + box[3]) / 2);
      let cell = this.cells.get(key);
      if (!cell) { cell = { box: [Infinity, Infinity, -Infinity, -Infinity], byClass: ROAD_CLASSES.map(() => []) }; this.cells.set(key, cell); }
      cell.byClass[cls]!.push({ cls, xy, box }); grow(cell.box, box);
    }
    this.roadCount = raw.roads.length;
    this.areas = raw.areas.map(a => {
      const rings = a.rings.map(r => decode(r)), box = rings.reduce<Box>((b, r) => grow(b, boxOf(r)), [Infinity, Infinity, -Infinity, -Infinity]);
      const label = decode(a.label);
      const areaKm2 = Math.abs(rings.reduce((sum, r) => sum + signedArea(r), 0)) / 1e6;
      return { id: a.id, name: a.name, kind: a.kind, official: a.official, rings, box, label: [label[0]!, label[1]!], areaKm2 };
    });
    this.water = (raw.water ?? []).map(ring => { const xy = decode(ring); return { rings: [xy], box: boxOf(xy) }; });
    this.places = raw.places.map(p => { const at = decode(p.at); return { name: p.name, x: at[0]!, y: at[1]! }; });
    this.attribution = raw.attribution;
  }
  /** The municipality containing the point (metres on the plane), or null. */
  areaAt(x: number, y: number): MapArea | null {
    let best: MapArea | null = null;
    for (const area of this.areas) {
      const b = area.box; if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
      if (insideRings(area.rings, x, y) && (!best || area.areaKm2 < best.areaKm2)) best = area;
    }
    return best;
  }
  /** Road cells that overlap a box. */
  cellsIn(box: Box): RoadCell[] { const out: RoadCell[] = []; for (const cell of this.cells.values()) if (overlaps(cell.box, box)) out.push(cell); return out; }
}

const cellKey = (x: number, y: number) => `${Math.floor(x / ROAD_CELL_M)},${Math.floor(y / ROAD_CELL_M)}`;
export function boxOf(xy: Float32Array | readonly number[]): Box {
  const b: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 1 < xy.length; i += 2) { const x = xy[i]!, y = xy[i + 1]!; if (x < b[0]) b[0] = x; if (x > b[2]) b[2] = x; if (y < b[1]) b[1] = y; if (y > b[3]) b[3] = y; }
  return b;
}
function grow(b: Box, o: Box): Box { b[0] = Math.min(b[0], o[0]); b[1] = Math.min(b[1], o[1]); b[2] = Math.max(b[2], o[2]); b[3] = Math.max(b[3], o[3]); return b; }
export const overlaps = (a: Box, b: Box) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
function signedArea(r: Float32Array): number { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += (r[j]! + r[i]!) * (r[j + 1]! - r[i + 1]!); return a / 2; }
/** Even-odd test over every ring (outer rings and holes alike). */
export function insideRings(rings: readonly Float32Array[], x: number, y: number): boolean {
  let inside = false;
  for (const r of rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i]!, yi = r[i + 1]!, xj = r[j]!, yj = r[j + 1]!;
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Loads and verifies the packaged map (src/ui/generated/highway-1-map.ts names it). */
export async function loadMinimapData({ url, bytes, sha256: sum }: MapAssetDescriptor, fetcher: typeof fetch = fetch): Promise<MinimapData> {
  // Not fetchVerifiedJson: that takes world packages only, and the map lies beside them, under /map/.
  if (!/^\/map\/[a-z0-9-]+\.json$/.test(url)) throw new Error('Invalid map address');
  const answer = await fetcher(url); if (!answer.ok || !answer.body) throw new Error(`Map data unavailable (${answer.status})`);
  const data = await readBoundedBytes(answer.body, bytes); if (await sha256(data.buffer) !== sum) throw new Error('Map data does not match its published sum');
  return new MinimapData(JSON.parse(new TextDecoder().decode(data)) as RawMap);
}

/**
 * Decides when to show "Entering <municipality>". The car must stay inside a new municipality
 * for `settleS` of race time first (so a road along a boundary does not flicker), the first fix
 * and any jump (a restored checkpoint, a new stage) only set the current place, and the same
 * name is not announced twice in a row, nor again within `repeatS`.
 */
export class PlaceTracker {
  current: MapArea | null = null;
  private fixed = false;
  private candidate: MapArea | null = null;
  private candidateSince = 0;
  private last: { x: number; y: number; t: number } | null = null;
  private readonly announced = new Map<string, number>();
  private lastName: string | null = null;
  constructor(private readonly settleS = 1, private readonly repeatS = 120, private readonly jumpM = 2000) {}
  reset(): void { this.fixed = false; this.current = this.candidate = null; this.last = null; this.lastName = null; }
  /** Call with the car's position on the map plane and race time; returns a municipality to announce. */
  update(data: MinimapData, x: number, y: number, timeS: number): MapArea | null {
    const area = data.areaAt(x, y), last = this.last;
    this.last = { x, y, t: timeS };
    if (!this.fixed || !last || timeS < last.t || Math.hypot(x - last.x, y - last.y) > this.jumpM) {
      this.fixed = true; this.current = this.candidate = area; this.candidateSince = timeS; this.lastName = area?.name ?? null; return null;
    }
    if (area?.id === this.current?.id) { this.candidate = this.current; return null; }
    if (area?.id !== this.candidate?.id) { this.candidate = area; this.candidateSince = timeS; return null; }
    if (timeS - this.candidateSince < this.settleS) return null;
    this.current = area;
    if (!area) return null;
    // Keyed by name: the City and the District of North Vancouver interleave along Highway 1.
    const before = this.announced.get(area.name);
    if (area.name === this.lastName || (before !== undefined && timeS - before < this.repeatS)) return null;
    this.announced.set(area.name, timeS); this.lastName = area.name;
    return area;
  }
}

/** The kind line of an entering sign: "City", "District", "Township", "Village"... */
export function areaKindLabel(area: Pick<MapArea, 'kind'>): string {
  return area.kind === 'District Municipality' ? 'District' : area.kind;
}
