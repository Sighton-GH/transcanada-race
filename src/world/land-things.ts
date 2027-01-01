import {landElevationM} from './land-elevation';
import {linkPavementAt} from './road-links';
import { parkCars } from './parked-cars';
import {exposedRoots} from './rock-pieces';
import {sportsGrounds} from './sports-grounds';
import {rearYards} from './land-homes';
import {forestWork} from './forest-work';
import {groundTier} from './ground-tier';
import {mappedFurniture,crossDistance,curbHeight,pedestrianDetails,aprons,plantedMedians,sidewalkFurniture} from './street-detail';
import {townAt} from "./town-look";
import {OutlineIndex,outline,overlap} from "./outline.mjs";
import {trials} from "../trials/pack-3";
import {habitat} from "./habitat";
import {nearBuilding} from "./roadside-buildings";
import { roadsideMemorials } from './land-notices';
import { frontage, homeStyle } from './land-homes';
import { landmarkRoofs } from './land-landmarks';
import { roadsideStops } from './land-stops';
import {walkways} from "./people-paths";
import type {PostRange, WireRange} from './roadside-damage';
/**
 * What is built on the land beyond the first row: the farther buildings of towns and farms, silos and
 * tanks, power lines, street lamps, parked cars, bales and railway track. Built in the tile worker as
 * plain shapes on the tile's own ground; src/render/land-things.ts draws them with one material.
 * Places come from OpenStreetMap; the shapes, colours and what is parked where are the game's own.
 * What a car can reach of them is solid (`firm`, src/world/solid-land.ts), all but wires, wire fences and hedges.
 */
import type { Vec3 } from './geodesy';
import { LAND, STREETS, THINGS, THING_STYLE, type Region } from './land-classes';
import { landHash as hash, LAND_STEP_M, VERGE_M, type OpenCell } from './land-map';
import type { LandUse } from './land-use';
import { buildLines, walk, type HighwayPole, type LineBook, type LineSheet } from './land-wires';
import type { Clearing, LowWire, RailDeck } from './clear-of-pavement';
import { barriers, roadFences, type RoadFencePoint } from './land-barriers';
import { layStreetBridges } from './land-bridges';
import { layTracks, type RailPiece } from './land-rails';
import { placeAnimals } from './wildlife';
import type { SurfaceSampler } from './surface-sampler';
import { CAR_REACH_M } from './solid-land';

/** What the material draws on a face. */
export const FACE = { plain: 0, /** Windows of a house. */ house: 1, /** A shop or a shed: few windows, a door. */ works: 2, /** Flats and offices: rows of windows. */ flats: 3, /** The light of a street lamp. */ lamp: 4, glass: 5, /** A line drawn at least a pixel wide: wires and poles. */ line: 6, /** Rails and sleepers, across and along. */ track: 7, /** Pressed steel with upright ribs, streaked by weather: containers, freight cars, sheds. */ ribbed: 8, parked: 9 } as const;

/** The parts of ThingBuilder.lineParts: poles, their wires, and the same of what is seen from afar. */
export const LINE_PARTS: ReadonlySet<string> = new Set(['p', 'pf', 'y', 'yf']);
/** Which wires fade out before the poles that hold them do: those of wooden poles, and those of tall poles and pylons. Any other line stays. */
export const FADES = { none: 0, pole: 1, tall: 2 } as const;

/** One part of a tile, ready for the graphics card. */
type WallRecord={start:number;material:import('./roadside-damage').Surface};
export interface LandThingPart {
  readonly walls?:WallRecord[];
  readonly posts?:PostRange[];
  /** Wires that go with the poles that hold them. */
  readonly wires?: WireRange[];
  /** Vertex ranges of intentional elevated deck/tank overhangs. Their supports still need grounding. */
  readonly overhangs?: readonly {start:number;end:number}[];
  readonly key: string;
  /** Large things show to the end of the ground, small ones (cars, bales, lamps) only nearer. */
  readonly small: boolean;
  /** Wires and thin steel, which fade with distance as they do to the eye. */
  readonly fine: boolean;
  readonly positions: Float32Array;
  /** Outward normals; for FACE.line, the direction of the line. */
  readonly normals: Int8Array;
  /** Display colour, and the kind of face (FACE) in the last byte. */
  readonly colours: Uint8Array;
  /** Metres along the wall and up it, a number of the building's own, and its height; for lines -1 or 1, then half the width. */
  readonly coords: Float32Array;
  readonly indices: Uint16Array | Uint32Array;
  /** So many of the indices, the first ones, belong to things that stop a car: they are drawn near it at every graphics level. */
  readonly firm: number;
}
export interface LandThings {
  readonly parts: readonly LandThingPart[];
  /** What stops a car, THING_STRIDE numbers each, relative to the tile's anchor. */
  readonly solids: Float32Array;
  /** Heads of the street lamps, relative to the tile's anchor: x, y, z of each, then 1 for the highway's own, 0 for a street's. For whoever lights them. */
  readonly lamps: Float32Array;
  /** Cars and trucks that stand on parking lots and rest areas, PARKED_STRIDE numbers each (src/world/parked-cars.ts). */
  readonly parked?: Float32Array;
  /** Railway tracks on this tile, for the trains (src/render/land-trains.ts). */
  readonly rails: readonly RailPiece[];
  /** Animals that live here, ANIMAL_STRIDE numbers each (src/world/wildlife.ts). */
  readonly animals: Float32Array;
  readonly walks?: Float32Array;
  readonly crossings?: readonly number[];
  readonly cycles?: readonly number[];
}
export type Rgb = readonly [number, number, number];
const LARGE_PART_M = 1400, SMALL_PART_M = 800, FINE_PART_M = 2000;
/** `indices` is the list that faces go into now: `firm` or `loose`. */
interface Growing { walls?:WallRecord[]; posts?: PostRange[]; wires?: WireRange[]; overhangs?: {start:number;end:number}[]; positions: number[]; normals: number[]; colours: number[]; coords: number[]; firm: number[]; loose: number[]; indices: number[] }
const growing = (): Growing => { const loose: number[] = []; return { positions: [], normals: [], colours: [], coords: [], firm: [], loose, indices: loose }; };

type Corner3 = readonly [number, number, number];
export class ThingBuilder {
  private readonly parts = new Map<string, Growing>();
  /** The part that the next shapes go into, by the place of the thing they belong to. */
  private at: Growing = growing();
  private fine: Growing = this.at;
  /** One batch for solid terminal objects and the ferry silhouette, even on Minimum. */
  terminal(): void { this.at = this.part('terminal', 0, 0, LARGE_PART_M); }
  /** `firm`: the shapes that follow stop a car, and `solid` says where. */
  begin(x: number, z: number, small: boolean, firm = false): void {
    this.at = this.part(small ? 's' : 'l', x, z, small ? SMALL_PART_M : LARGE_PART_M); this.fine = this.part(small ? 'sf' : 'lf', x, z, FINE_PART_M);
    for (const part of [this.at, this.fine]) part.indices = firm ? part.firm : part.loose;
  }
  /** Poles and their wires: one part of each for the whole tile, so that they show and go together (src/render/land-things.ts). `tall` for what is seen from afar. */
  lineParts(tall: boolean, firm: boolean): void {
    this.at = this.part(tall ? 'y' : 'p', 0, 0, Infinity); this.fine = this.part(tall ? 'yf' : 'pf', 0, 0, Infinity);
    for (const part of [this.at, this.fine]) part.indices = firm ? part.firm : part.loose;
  }
  private readonly solids: number[] = [];
  get solidCount(): number { return this.solids.length / 8; }
  /** What a car runs into: a post of a radius (`halfLong` 0) or a box along `angle`, from `down` under the ground to `up` above it. */
  solid(x: number, y: number, z: number, halfLong: number, halfWide: number, up: number, down = 1, angle = 0): void { this.solids.push(x, y, z, halfLong, halfWide, up, down, angle); }
  get standing(): Float32Array { return Float32Array.from(this.solids); }
  private part(kind: string, x: number, z: number, size: number): Growing {
    const key = size === Infinity ? kind : `${kind}${Math.floor(x / size)},${Math.floor(z / size)}`; let part = this.parts.get(key);
    if (!part) this.parts.set(key, part = growing()); return part;
  }
  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, rgb: Rgb, face: number, u = 0, v = 0, seed = 0, size = 0): number {
    const { positions, normals, colours, coords } = this.at, n = positions.length / 3;
    positions.push(x, y, z); normals.push(Math.round(nx * 127), Math.round(ny * 127), Math.round(nz * 127), 0); colours.push(rgb[0], rgb[1], rgb[2], face); coords.push(u, v, seed, size); return n;
  }
  /** Corners in order round the face as seen from outside, anticlockwise. */
  face(corners: readonly (readonly [number, number, number])[], rgb: Rgb, kind: number = FACE.plain, uv: readonly (readonly [number, number])[] | null = null, seed = 0, size = 0): void {
    const [a, b, c] = corners as readonly [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const n = Math.hypot(nx, ny, nz) || 1; nx /= n; ny /= n; nz /= n;
    const first = corners.map((p, k) => this.vertex(p[0], p[1], p[2], nx, ny, nz, rgb, kind, uv?.[k]?.[0] ?? 0, uv?.[k]?.[1] ?? 0, seed, size))[0]!;
    for (let k = 2; k < corners.length; k++) this.at.indices.push(first, first + k - 1, first + k);
  }
  /** A smooth skin over rings of as many points each, closed round each ring and at both ends. */
  skin(rings: readonly (readonly Corner3[])[], colour: (ring: number, side: number) => Rgb): void {
    const middle = rings.map(ring => { const m = [0, 0, 0] as [number, number, number]; for (const p of ring) for (let k = 0; k < 3; k++) m[k]! += p[k]! / ring.length; return m; }), sides = rings[0]!.length, outward = (r: number, k: number) => { const p = rings[r]![k]!, m = middle[r]!, x = p[0] - m[0], y = p[1] - m[1], z = p[2] - m[2], n = Math.hypot(x, y, z) || 1; return [x / n, y / n, z / n] as const; };
    for (let r = 1; r < rings.length; r++) for (let k = 0; k < sides; k++) {
      const m = (k + 1) % sides, rgb = colour(r - 1, k), first = ([[r - 1, k], [r, k], [r, m], [r - 1, m]] as const).map(([a, b]) => { const p = rings[a]![b]!, n = outward(a, b); return this.vertex(p[0], p[1], p[2], n[0], n[1], n[2], rgb, FACE.plain); })[0]!;
      this.at.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
    this.face([...rings[0]!].reverse(), colour(0, 0)); this.face(rings.at(-1)!, colour(rings.length - 2, 0));
  }
  private nextWall?:WallRecord['material'];
  wall(material:WallRecord['material']){this.nextWall=material;}
  /** A box standing on the ground, its long side along `angle`, sunk `sink` into a slope; walls and roof. Omit a flat cap where another face closes it. */
  box(x: number, y: number, z: number, long: number, wide: number, high: number, angle: number, wall: Rgb, roof: Rgb, kind: number, seed: number, gable = 0, sink = 2, overhang = 0, capTop = true): void {
    const c = Math.cos(angle), s = Math.sin(angle), l = long / 2, w = wide / 2, at = (a: number, b: number, h: number) => [x + a * c - b * s, y + h, z + a * s + b * c] as const, rings = [[l, -w], [l, w], [-l, w], [-l, -w]] as const;
    const material=this.nextWall;
    this.nextWall=undefined;
    let along = 0;
    for (let k = 0; k < 4; k++) {
      if(material)(this.at.walls??=[]).push({start:this.at.positions.length,material});
      const [a0, b0] = rings[k]!, [a1, b1] = rings[(k + 1) % 4]!, length = Math.hypot(a1 - a0, b1 - b0), end = k === 0 || k === 2;
      // Seen from outside, right to left is the way round.
      this.face([at(a1, b1, -sink), at(a0, b0, -sink), at(a0, b0, high), at(a1, b1, high)], wall, kind, [[along + length, -sink], [along, -sink], [along, high], [along + length, high]], seed, high);
      if (gable && end) this.face([at(a1, b1, high), at(a0, b0, high), at((a0 + a1) / 2, 0, high + gable)], wall);
      along += length;
    }
    if (!gable) { if (capTop) this.face([at(l, w, high), at(l, -w, high), at(-l, -w, high), at(-l, w, high)], roof, kind === FACE.parked ? FACE.parked : FACE.plain); return; }
    const o = overhang, drop = gable * o / w, L = l + o;
    this.face([at(L, 0, high + gable), at(L, -w - o, high - drop), at(-L, -w - o, high - drop), at(-L, 0, high + gable)], roof, kind === FACE.parked ? FACE.parked : FACE.plain);
    this.face([at(-L, 0, high + gable), at(-L, w + o, high - drop), at(L, w + o, high - drop), at(L, 0, high + gable)], roof, kind === FACE.parked ? FACE.parked : FACE.plain);
  }
  /** A standing cylinder with a low cone or a flat top. */
  drum(x: number, y: number, z: number, radius: number, high: number, wall: Rgb, top: Rgb, cap: number, sides = 10, foot = -1.5, capTop = true): void {
    for (let k = 0; k < sides; k++) {
      const a = k / sides * Math.PI * 2, b = (k + 1) / sides * Math.PI * 2, ax = Math.cos(a) * radius, az = Math.sin(a) * radius, bx = Math.cos(b) * radius, bz = Math.sin(b) * radius;
      const p = this.vertex(x + ax, y + foot, z + az, ax / radius, 0, az / radius, wall, 0); this.vertex(x + ax, y + high, z + az, ax / radius, 0, az / radius, wall, 0); this.vertex(x + bx, y + high, z + bz, bx / radius, 0, bz / radius, wall, 0); this.vertex(x + bx, y + foot, z + bz, bx / radius, 0, bz / radius, wall, 0);
      this.at.indices.push(p, p + 1, p + 2, p, p + 2, p + 3);
      if(capTop)this.face([[x + bx, y + high, z + bz], [x + ax, y + high, z + az], [x, y + high + cap, z]], top);
    }
  }
  /** A line from a to b, drawn as wide as it is or a little under a pixel, whichever is more. Fine ones then fade by as much as they were widened. */
  line(a: Vec3, b: Vec3, half: number, rgb: Rgb, fine = false, fades = 0): void {
    const solid = this.at; if (fine) this.at = this.fine;
    const n = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) || 1, dx = (b.x - a.x) / n, dy = (b.y - a.y) / n, dz = (b.z - a.z) / n;
    const p = this.vertex(a.x, a.y, a.z, dx, dy, dz, rgb, FACE.line, -1, half, fades); this.vertex(a.x, a.y, a.z, dx, dy, dz, rgb, FACE.line, 1, half, fades); this.vertex(b.x, b.y, b.z, dx, dy, dz, rgb, FACE.line, 1, half, fades); this.vertex(b.x, b.y, b.z, dx, dy, dz, rgb, FACE.line, -1, half, fades);
    this.at.indices.push(p, p + 1, p + 2, p, p + 2, p + 3); this.at = solid;
  }
  strip(rows: readonly (readonly [readonly [number, number, number], readonly [number, number, number]])[], rgb: Rgb, kind: number, us: readonly [number, number], along: readonly number[]): void {
    let last = -1;
    rows.forEach(([l, r], k) => { const n = this.vertex(l[0], l[1], l[2], 0, 1, 0, rgb, kind, us[0], along[k]!); this.vertex(r[0], r[1], r[2], 0, 1, 0, rgb, kind, us[1], along[k]!); if (last >= 0) this.at.indices.push(last, n, last + 1, last + 1, n, n + 1); last = n; });
  }
  /** Goes before the names of the poles, for the plans of two sections may use the same ones. */
  named = '';
  /** One wire hanging `sag` in the middle, tied to the poles at its ends. It fades out before they do (`FADES`). */
  wire(a: Vec3, b: Vec3, sag: number, steps: number, half: number, rgb: Rgb, ties: Pick<WireRange, 'from' | 'to' | 'fromUp' | 'toUp'>, fades: number): void {
    const start = this.fine.positions.length; let from = a;
    for (let i = 1; i <= steps; i++) { const t = i / steps, to = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t - 4 * sag * t * (1 - t), z: a.z + (b.z - a.z) * t }; this.line(from, to, half, rgb, true, fades); from = to; }
    if (ties.from || ties.to) (this.fine.wires ??= []).push({ ...ties, from: ties.from && this.named + ties.from, to: ties.to && this.named + ties.to, start, end: this.fine.positions.length });
  }
  /** What is drawn until the end is called is one wooden pole that a car can knock over. Its first line is its trunk. */
  pole(id: string): () => void { const part = this.at, start = part.positions.length; return () => { (part.posts ??= []).push({ start, end: part.positions.length, pole: this.named + id }); }; }
  post(lamp?:number,board=false){
    const part=lamp===undefined&&!board?this.fine:this.at,start=part.positions.length;
    return ()=>{if(part.positions.length>start)(part.posts??=[]).push({start,end:part.positions.length,lamp,board});};
  }
  /** Mark a raised structure that rests on separate supports, not on its outermost edges. */
  overhang(): () => void {
    const part=this.at,start=part.positions.length;
    return ()=>{if(part.positions.length>start)(part.overhangs??=[]).push({start,end:part.positions.length});};
  }
  finish(): LandThingPart[] {
    return [...this.parts].filter(([, p]) => p.firm.length + p.loose.length).map(([key, p]) => ({ key, walls:p.walls, posts: p.posts, wires: p.wires, overhangs:p.overhangs, firm: p.firm.length, small: key.startsWith('s') || key.startsWith('p'), fine: key[1] === 'f', positions: Float32Array.from(p.positions), normals: Int8Array.from(p.normals), colours: Uint8Array.from(p.colours), coords: Float32Array.from(p.coords), indices: p.positions.length / 3 <= 65535 ? Uint16Array.from([...p.firm, ...p.loose]) : Uint32Array.from([...p.firm, ...p.loose]) }));
  }
}

export interface ThingsInput {
  interval?:readonly [number,number];
  route?: import("./route").WorldRoute;
  buildings?: readonly import('./roadside-buildings').PlacedBuilding[];
  buildingMasks?:readonly import('./roadside-buildings').BuildingFootprint[];
  routeId?: string;
  cells: readonly OpenCell[]; use: LandUse; region: Region; sampler: Pick<SurfaceSampler, 'sample' | 'sampleHeight'>; anchor: Readonly<Vec3>;
  bounds: { x0: number; z0: number; x1: number; z1: number };
  /** Distance beyond the verge of the nearest road. */
  beyondVerge(x: number, z: number): number;
  /** Distance from the middle of the highway: nothing of a parking lot shows within VERGE_M of it (land-map.ts). */
  offMiddle?(x: number, z: number): number;
  /** The way to the nearest road, as a unit vector. */
  toRoad(x: number, z: number): { x: number; z: number };
  /** On a ramp, a station or a mapped building of the first row. */
  taken(x: number, z: number): boolean;
  serviceLane?: (x: number, z: number) => boolean;
  /** Where a post may stand that the map or a rule puts here: clear of every pavement a car drives on (src/world/clear-of-pavement.ts). */
  clearing: Clearing;
  /** Whether a wire at a height above the anchor would hang in the way on a road. */
  lowWire: LowWire;
  /** The bridge that carries a railway over the highway, its top above the anchor. */
  railDeck: RailDeck;
  /** In the way of a building, a fuel station or a bridge. */
  built(x: number, z: number): boolean;
  /** The same questions asked of the whole road, not of the stretch beside this tile: two tiles that share a line get one answer. */
  plan?: { beyondVerge(x: number, z: number): number; clearing: Clearing; lowWire: LowWire };
  /** What the tiles beside this one stand and hang of the lines that cross into it. */
  lines?: { readonly book: LineBook; readonly sheet: LineSheet };
  /** On the land of the next section of the race road, which plans and draws its own. */
  past?: ((x: number, z: number) => boolean) | undefined;
  /** Places of the highway's own lamps: x and z in plan, and the way to the road. */
  highwayLamps: readonly { x: number; z: number; toRoadX: number; toRoadZ: number }[];
  /** Poles of the lines that follow the highway, in order; the first and last may belong to the tiles beside this one. */
  highwayPoles: readonly HighwayPole[];
  /** Where a fence along the highway would stand, every few metres on each side. */
  roadFence: readonly RoadFencePoint[];
  /** What stands here and nowhere else, such as the ferry terminal. */
  own?(out: ThingBuilder): void;
}
const HOUSE_WALLS: readonly Rgb[] = [[214, 208, 196], [196, 186, 168], [170, 178, 184], [226, 224, 218], [156, 142, 122], [182, 166, 146], [140, 152, 160], [204, 196, 172]], HOUSE_ROOFS: readonly Rgb[] = [[78, 74, 72], [96, 86, 76], [64, 66, 72], [110, 92, 78], [88, 90, 94], [122, 72, 58]];
const BARN_WALLS: readonly Rgb[] = [[146, 52, 44], [206, 206, 200], [150, 156, 158], [122, 86, 62], [92, 116, 98]], BARN_ROOFS: readonly Rgb[] = [[168, 172, 174], [120, 126, 128], [98, 60, 52], [142, 150, 156]];
const WORKS_WALLS: readonly Rgb[] = [[206, 204, 198], [184, 188, 190], [168, 158, 142], [150, 160, 168], [220, 216, 204]], FLAT_ROOFS: readonly Rgb[] = [[128, 126, 122], [104, 104, 106], [156, 154, 148]];
const STEEL: Rgb = [138, 142, 146], POLE: Rgb = [150, 154, 156];
/** Poles are solid this far up, as far as any car reaches. */
export const POST_UP_M = 5;
/** Small things are left out beyond this distance from the verge. */
const SMALL_REACH_M = 330;
export const STREET_LAMP_STEP_M = 48;
/** A lamp in the way moves at most this far, off a ramp of two lanes and its shoulders. */
const LAMP_REACH_M = 13;

/** Centre ownership does not depend on the overlapping terrain rectangle. */
export function ownsRoutePoint(route: ThingsInput['route'], interval: ThingsInput['interval'],x:number,z:number):boolean{
  if(!route||!interval)return true;
  const at=route.project(x,z).chainage,[from,to]=interval;
  return at>=from&&(at<to||to>=route.length);
}

export function buildThings(input: ThingsInput): LandThings {
  const footprints=new OutlineIndex();
  const buildingMasks=input.buildingMasks??input.buildings;
  for(const building of buildingMasks??[])footprints.add(outline(building.ring));
  const { cells, use, sampler, anchor, bounds } = input, out = new ThingBuilder(), lamps: number[] = [], mappedLamps: number[] = [], rails: RailPiece[] = [];
  const pick = <T>(list: readonly T[], u: number): T => list[Math.min(list.length - 1, Math.floor(u * list.length))]!;
  const inside = (x: number, z: number) => x >= bounds.x0 && x < bounds.x1 && z >= bounds.z0 && z < bounds.z1;
  /** Height above the anchor, only where this tile has ground: a thing stands on one tile. */
  const ground = (x: number, z: number) => sampler.sampleHeight(x - anchor.x, z - anchor.z);
  /** How far the ground under a footprint falls below its middle and rises above it: on a slope a building stands on a deeper base, and nothing drives under it. */
  const slope = (x: number, z: number, long: number, wide: number, angle: number) => {
    const y = ground(x, z)!, c = Math.cos(angle), s = Math.sin(angle); let falls = 0, rises = 0;
    // Every 3 m, for a bank or a brook can run along one wall of a long one.
    const n = Math.max(2, Math.ceil(long / 3)), m = Math.max(2, Math.ceil(wide / 3));
    for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { const a = 2 * i / n - 1, b = 2 * j / m - 1, at = ground(x + a * long / 2 * c - b * wide / 2 * s, z + a * long / 2 * s + b * wide / 2 * c); if (at !== undefined) { falls = Math.max(falls, y - at); rises = Math.max(rises, at - y); } }
    return { falls, rises };
  };
  const lamp = (x: number, y: number, z: number, high: number, tx: number, tz: number, reach: number, highway: boolean) => {
    if (input.serviceLane?.(x, z)) return;
    // Beside a bridge or a high road the head could hang into the traffic there.
    if (input.lowWire(x + tx * (reach + .5), y + high - .3, z + tz * (reach + .5))) return;
    const X = x - anchor.x, Z = z - anchor.z, top = y + high, hx = X + tx * reach, hz = Z + tz * reach; out.begin(X, Z, true, true);
    const finish = out.post(lamps.length);
    out.line({ x: X, y: y - .3, z: Z }, { x: X, y: top - .5, z: Z }, highway ? .11 : .08, POLE); out.line({ x: X, y: top - .5, z: Z }, { x: hx, y: top, z: hz }, .05, POLE);
    out.box(hx, top - .12, hz, .75, .32, .14, Math.atan2(tz, tx), [96, 98, 100], [96, 98, 100], FACE.plain, 0, 0, 0); out.box(hx, top - .2, hz, .5, .24, .08, Math.atan2(tz, tx), [255, 236, 200], [255, 236, 200], FACE.lamp, 0, 0, 0);
    finish();lamps.push(hx, top - .2, hz, highway ? 1 : 0);
  };
  /** Puts a lamp at a place, or beside the pavement that lies there. */
  const beside = (x: number, y: number, z: number, high: number, put: (x: number, y: number, z: number) => void): boolean => {
    const at = input.clearing(x, z, LAMP_REACH_M, undefined, { foot: y + anchor.y, top: y + anchor.y + high }); if (!at) return false;
    const foot = at.x === x && at.z === z ? y : ground(at.x, at.z); if (foot === undefined || (at.x !== x || at.z !== z) && input.built(at.x, at.z)) return false;
    put(at.x, foot, at.z); return true;
  };

  // Cache the terrain sample for each cluster centre. Every fragment gets its own footing.
  if(trials.slopes!=='now')for(let a=Math.ceil(bounds.x0/13);a<bounds.x1/13;a++)
    for(let b=Math.ceil(bounds.z0/13);b<bounds.z1/13;b++){
      const x=a*13+hash(a,b,90)*9,z=b*13+hash(a,b,92)*9,kind=use.at(x,z);
      if(kind!==LAND.rock&&kind!==LAND.bare&&kind!==LAND.scrub&&kind!==LAND.none)continue;
      const d=input.beyondVerge(x,z);
      if(d<12||d>150||!inside(x,z)||input.taken(x,z))continue;
      const hit=sampler.sample(x-anchor.x,z-anchor.z);
      if(!hit||!habitat(use.region(x,z)??input.region,Math.sqrt(Math.max(0,1-hit.normal.y**2)),landElevationM(input.route?.frame,x,hit.height+anchor.y,z),use.waterWithin(x,z,6)).scree)continue;
      for(let j=0;j<4;j++){
        const X=x+hash(a,b,93+j)*4,Z=z+hash(a,b,99+j)*4,Y=ground(X,Z);
        if(Y===undefined||input.taken(X,Z)||!input.clearing(X,Z,0,2)||use.at(X,Z)!==kind)continue;
        const r=.15+hash(a,b,105+j)*.6,localX=X-anchor.x,localZ=Z-anchor.z;
        out.begin(localX,localZ,true,false);
        const pale=input.region==='rockies'||input.region==='selkirk',tone=hash(a,b,j+125)*26;
        const base=pale?148:input.region==='dry-thompson'?136:102;
        const ring=(scale:number,h:number)=>Array.from({length:5},(_,k)=>{
          const angle=k*2*Math.PI/5+hash(a,b,j)*6,rr=r*scale*(.7+.45*hash(a+k,b,j+21));
          return [localX+rr*Math.cos(angle),Y+h*r,localZ+.72*rr*Math.sin(angle)] as const;
        });
        const bottom=ring(1,-.85),top=ring(.62,.48);
        for(let k=0;k<5;k++){
          const next=(k+1)%5;
          out.face([bottom[k],top[k],top[next],bottom[next]],[base+tone,base+tone-6,base+tone-(pale?5:17)]);
        }
        out.face(top.reverse(),[base+tone+12,base+tone+8,base+tone]);
      }
    }
  for (const cell of cells) {
    const ox = cell.x, oz = cell.z;
    // ---- Buildings ----------------------------------------------------------------------------
    for (const [u, v, long, wide, turn, tall, kind] of cell.data.buildings) {
      const x = ox + u * LAND_STEP_M, z = oz + v * LAND_STEP_M; if (!inside(x, z)) continue;
      if(kind>=THINGS.hydrant)continue;
      if(buildingMasks&&nearBuilding(buildingMasks,x,z,0))continue;
      const l=long*LAND_STEP_M,w=Math.max(2.5,wide*LAND_STEP_M),angle=turn/100;
      // A round tank is drawn and collided as a circle of at least 1.5m
      // radius, even when its source rectangle is smaller or elongated.
      const diameter = kind === 4 ? Math.max(3, w) : undefined;
      const y = ground(x, z); if (y === undefined || !freeOfRoads(x, z, diameter ?? l, diameter ?? w, angle, input.clearing)) continue;
      const cos=Math.cos(angle),sin=Math.sin(angle);
      const footprint=outline([[-1,-1],[-1,1],[1,1],[1,-1]].map(([a,b])=>{
        const dx=a*l/2,dz=b*w/2;
        return {x:x+dx*cos-dz*sin,z:z+dx*sin+dz*cos};
      }));
      if(footprints.hasDuplicate(footprint))continue;
      footprints.add(footprint);
      if(!ownsRoutePoint(input.route,input.interval,x,z))continue;
      // Local cell coordinates repeat every 4 km. Seed visual details from the actual map position instead,
      // with geometry and wall material still driven by the old seed (so saved collision/damage stays compatible).
      const mapU = Math.round(x / LAND_STEP_M), mapV = Math.round(z / LAND_STEP_M);
      const seed = hash(u, v, 71), materialRoof = hash(u, v, 79), look = hash(mapU, mapV, 71), colour = hash(mapU, mapV, 73), roof = hash(mapU, mapV, 79);
      const X = x - anchor.x, Z = z - anchor.z, given = tall / 10, at = use.at(x, z), firm = input.beyondVerge(x, z) < CAR_REACH_M; out.begin(X, Z, false, firm);
      const { falls, rises } = slope(x, z, l, w, angle), base = (sink: number) => Math.max(sink, falls + .6), box = (high: number) => { if (firm) out.solid(X, y, Z, l / 2, w / 2, Math.max(high, rises + 1.6), base(1.5), angle); return high; };
      const style = homeStyle(cell.data.region, colour, roof);
      const farm = kind === 2 || (kind === 0 && (at === LAND.farmyard || at === LAND.field || at === LAND.pasture) && l > 11), works = kind === 6 || (kind === 0 && (at === LAND.industrial || at === LAND.commercial || at === LAND.railyard)) || l * w > 900;
      // Assign the physical skin with the model. Palette changes and
      // subsequent lighting never change the resistance of a wall.
      if(kind!==4)out.wall(kind===3?'glass':farm?(materialRoof>.35?'metal':'shed'):
        kind===5?'concrete':works?(l*w>900?'metal':'brick'):
        l*w<45?'shed':seed<.5?'wood':seed<.84?'stucco':'brick');
      if (kind === 3) out.box(X, y, Z, l, w, box(given || 3), angle, [206, 218, 220], [214, 226, 228], FACE.glass, look, Math.min(2, w * .12), base(1.5));
      else if (kind === 4) { const high = given || Math.min(18, 5 + w); if (firm) out.solid(X, y, Z, 0, Math.max(1.5, w / 2), high, base(1.5)); out.drum(X, y, Z, Math.max(1.5, w / 2), high, pick(BARN_ROOFS, colour), [176, 180, 182], w * .12, 10, -base(1.5)); }
      else if (farm) out.box(X, y, Z, l, w, box(Math.min(given || 4 + 1.6 * seed, 9)), angle, style.barn ?? pick(BARN_WALLS, colour), pick(BARN_ROOFS, roof), materialRoof > .35 ? FACE.ribbed : FACE.plain, look, Math.min(5, w * .24), base(2), .4);
      else if (kind === 5) out.box(X, y, Z, l, w, box(given || 9 + 6 * seed), angle, pick(HOUSE_WALLS, colour), pick(FLAT_ROOFS, roof), FACE.flats, look, 0, base(3));
      else if (works) out.box(X, y, Z, l, w, box(given || (l * w > 900 ? 7.5 + 2 * seed : 5 + 1.5 * seed)), angle, pick(WORKS_WALLS, colour), pick(FLAT_ROOFS, roof), FACE.works, look, 0, base(3));
      else out.box(X, y, Z, l, w, box(Math.min(given || (l * w < 45 ? 2.5 : seed < .55 ? 3 : 5.6), 12)), angle, style.wall ?? pick(HOUSE_WALLS, colour), style.roof ?? pick(HOUSE_ROOFS, roof), l * w < 45 ? FACE.plain : FACE.house, look, Math.min(4.2, w * style.pitch), base(2.2), .5);
    }
    // ---- Single things ------------------------------------------------------------------------
    for (const [kind, u, v, tall, across, objectStyle] of cell.data.things) {
      const x = ox + u * LAND_STEP_M, z = oz + v * LAND_STEP_M; if (!inside(x, z)) continue;
      if(kind>=THINGS.hydrant)continue;
      if(buildingMasks&&nearBuilding(buildingMasks,x,z,0))continue;
      const away = input.beyondVerge(x, z), y = ground(x, z); if (y === undefined || away < (kind === THINGS.lamp ? -9 : 6) || (kind !== THINGS.lamp && input.taken(x, z))) continue;
      const X = x - anchor.x, Z = z - anchor.z, high = tall / 10, size = across / 10, seed = hash(u, v, 83);
      if (kind === THINGS.lamp && away < 7) {
        // Neighbouring tiles still need the mapped lamp location to avoid adding a fallback; only its centre owner draws it.
        if (beside(x, y, z, high || 12, (px, py, pz) => { if(!ownsRoutePoint(input.route,input.interval,x,z))return; const to = input.toRoad(px, pz); lamp(px, py, pz, high || 12, to.x, to.z, 2.6, true); })) mappedLamps.push(x, z); continue;
      }
      if (kind === THINGS.lamp) { if (away < SMALL_REACH_M && ownsRoutePoint(input.route,input.interval,x,z)) beside(x, y, z, high || 8, (px, py, pz) => { const back = Math.hypot(x - px, z - pz), a = seed * Math.PI * 2; lamp(px, py, pz, high || 8, back ? (x - px) / back : Math.cos(a), back ? (z - pz) / back : Math.sin(a), 1.4, false); }); continue; }
      // Standalone mapped industrial structures share the same centre ownership as buildings.
      if(!ownsRoutePoint(input.route,input.interval,x,z))continue;
      const radius = kind === THINGS.silo ? Math.max(1.6, Math.min(4.5, size / 2 || 2.6)) : kind === THINGS.tank ? Math.max(2, size / 2 || 6) : kind === THINGS.chimney ? Math.max(1, size / 2 || 1.6) : undefined;
      if(radius !== undefined && !input.clearing(x,z,0,radius + .3))continue;
      const firm = away < CAR_REACH_M; let foot = -1.5; const post = (radius: number, wallHeight = 12) => { foot = -Math.max(1.5, slope(x, z, radius * 2, radius * 2, 0).falls + .6); if (firm) out.solid(X, y, Z, 0, radius, wallHeight, -foot); return radius; }; out.begin(X, Z, false, firm);
      if (kind === THINGS.silo) { const wall = high || 11 + 8 * seed; out.drum(X, y, Z, post(radius!, wall), wall, seed < .5 ? [176, 180, 184] : [58, 84, 118], [206, 208, 210], 1.8, 10, foot); }
      else if (kind === THINGS.tank) {
        if(objectStyle===THING_STYLE.clarifier){
          // Exterior-only model: a low circular concrete basin rather than a
          // tall storage drum. Use the mapped diameter; wall height is not surveyed.
          const wall=high||1.05,r=post(radius!,wall),inside=Math.max(.5,r-.35),level=wall-.20,n=24;
          const concrete:Rgb=[184,182,173],surface:Rgb=[80,92,86];
          out.drum(X,y,Z,r,wall,concrete,concrete,0,n,foot,false);
          const point=(angle:number,rad:number,h:number)=>[X+Math.cos(angle)*rad,y+h,Z+Math.sin(angle)*rad] as const;
          for(let k=0;k<n;k++){
            const a=k/n*Math.PI*2,b=(k+1)/n*Math.PI*2;
            out.face([point(b,r,wall),point(a,r,wall),point(a,inside,wall),point(b,inside,wall)],concrete);
            out.face([point(a,inside,wall),point(a,inside,level),point(b,inside,level),point(b,inside,wall)],concrete);
            out.face([point(b,inside,level),point(a,inside,level),[X,y+level,Z]],surface);
          }
        }else{const wall = high || Math.min(14, 5 + size * .3); out.drum(X, y, Z, post(radius!, wall), wall, [214, 214, 208], [196, 196, 190], .6, 14, foot);}
      }
      else if (kind === THINGS.waterTower) {
        // The tank's underside closes the entire elevated cylinder. Omit
        // the stalk's coplanar top cap beneath that underside.
        out.drum(X, y, Z, post(1.6,22), 22, STEEL, STEEL, 0, 8, foot, false);
        if(firm)out.solid(X,y+22,Z,0,6,8,0);
        const elevated=out.overhang();
        out.drum(X, y + 22, Z, 6, 8, [206, 214, 218], [190, 198, 202], 3, 14, 0);
        out.face(Array.from({length:14},(_,k)=>{const a=k/14*Math.PI*2;return [X+6*Math.cos(a),y+22,Z+6*Math.sin(a)] as const;}),[190,198,202]);elevated();
      } else if (kind === THINGS.chimney) { const wall = high || 38; out.drum(X, y, Z, post(radius!, wall), wall, [168, 158, 148], [120, 112, 104], .2, 9, foot); }
      else if (kind === THINGS.mast) { const top = high || 34 + 26 * seed; post(.95); for (const [a, b] of [[0, 1], [.87, -.5], [-.87, -.5]] as const) out.line({ x: X + a * 1.1, y, z: Z + b * 1.1 }, { x: X + a * .3, y: y + top, z: Z + b * .3 }, .06, seed < .4 ? [168, 60, 52] : POLE); out.box(X, y + top - 4, Z, 1.6, 1.6, 2.4, 0, [206, 206, 204], [206, 206, 204], FACE.plain, 0, 0, 0); }
    }
  }
  exposedRoots(input,out);
  // What only makes the land richer is left out on Minimum.
  const rich=groundTier()>0;
  if(rich)forestWork(input,out);
  fillStreets(input, out, ground, slope, pick, footprints);
  // Where the map gives the highway's lamps, the game adds none of its own between them.
  for (const { x, z, toRoadX, toRoadZ } of input.highwayLamps) { let given = false; for (let k = 0; k < mappedLamps.length && !given; k += 2) given = Math.hypot(mappedLamps[k]! - x, mappedLamps[k + 1]! - z) < 75; if (given) continue; const y = ground(x, z); if (y !== undefined && !input.built(x, z)) beside(x, y, z, 12, (px, py, pz) => { lamp(px, py, pz, 12, toRoadX, toRoadZ, 2.6, true); }); }
  streetLamps(input, ground, (x, y, z, high, tx, tz) => { beside(x, y, z, high, (px, py, pz) => { lamp(px, py, pz, high, tx, tz, 1.8, false); }); });
  buildLines(input, out, ground);
  barriers(input, out, ground); roadFences(input, out, ground);
  culverts(input,out,ground);
  layTracks(input, out, ground, rails);
  layStreetBridges(input, out, ground);
  stackBales(input, out, ground);
  const parked = parkCars(input, out, ground);
  frontage(input, out);
  if(rich)rearYards(input,out);
  const crossings:number[]=[],cycles:number[]=[],walks=walkways(input,crossings,cycles);
  townWalks(input,out,ground,walks,crossings);
  mappedFurniture(input,out);
  sportsGrounds(input,out);
  if(rich){pedestrianDetails(input,out,walks,crossings);aprons(input,out);plantedMedians(input,out);}
  if (input.buildings) landmarkRoofs(input.buildings, anchor, out, input);
  if (input.route) roadsideStops(input.route, input, out, lamps, parked);
  if (input.route) roadsideMemorials(input, out);
  input.own?.(out);

  return { parts: out.finish(), solids: out.standing, lamps: Float32Array.from(lamps), parked: Float32Array.from(parked), rails, walks, crossings, cycles, animals: placeAnimals(input, ground) };
}

/** Whether a building's walls stand clear of every road: one that the drawn road runs through is left out. */
function freeOfRoads(x: number, z: number, long: number, wide: number, angle: number, clearing: Clearing): boolean {
  const c = Math.cos(angle), s = Math.sin(angle), n = Math.max(2, Math.ceil(long / 5)), m = Math.max(2, Math.ceil(wide / 5));
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { const a = (i / n - .5) * long, b = (j / m - .5) * wide; if (!clearing(x + a * c - b * s, z + a * s + b * c, 0, .3)) return false; }
  return true;
}

/** Houses that the map does not give stand this far apart along the streets of its residential land. */
const FILL_STEP_M = 21, FILL_FROM_M = 60;
/** In some towns the map has the streets and marks the land residential, but nobody has drawn the houses: these are the game's own. */
function fillStreets({ cells, use, bounds, beyondVerge, taken, clearing, anchor, route, interval }: ThingsInput, out: ThingBuilder, ground: (x: number, z: number) => number | undefined, slope: (x: number, z: number, long: number, wide: number, angle: number) => { falls: number; rises: number }, pick: <T>(list: readonly T[], u: number) => T, footprints:OutlineIndex): void {
  const G = 18, held = new Set<string>(), key = (x: number, z: number) => `${Math.floor(x / G)},${Math.floor(z / G)}`;
  const free = (x: number, z: number) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (held.has(key(x + a * G, z + b * G))) return false; return true; };
  for (const cell of cells) for (const [u, v, long, wide] of cell.data.buildings) { const x = cell.x + u * LAND_STEP_M, z = cell.z + v * LAND_STEP_M; if (long * wide < 220) { if (long * wide > 100) held.add(key(x, z)); continue; } const r = long * LAND_STEP_M / 2; for (let a = -r; a <= r; a += G / 2) for (let b = -r; b <= r; b += G / 2) held.add(key(x + a, z + b)); }
  for (const cell of cells) cell.streets.forEach((street, s) => {
    if (cell.data.streets[s]![0] !== STREETS.minor || street.x1 < bounds.x0 || street.x0 > bounds.x1 || street.z1 < bounds.z0 || street.z0 > bounds.z1) return;
    for (const p of walk(street, FILL_STEP_M, 12)) for (const side of [-1, 1]) {
      const seed = hash(Math.round(p.x), Math.round(p.z), 211 + side), off = street.half + 13 + 3 * seed, x = p.x + p.dz * side * off, z = p.z - p.dx * side * off;
      if (x < cell.x || x >= cell.x + 4096 || z < cell.z || z >= cell.z + 4096 || seed < .08 || use.at(x, z) !== LAND.residential || !free(x, z)) continue;
      if (beyondVerge(x, z) < FILL_FROM_M || taken(x, z)) continue; const y = ground(x, z); if (y === undefined) continue;
      const long = 11 + 5 * hash(Math.round(x), Math.round(z), 221), wide = 8.5 + 2.5 * seed, turn = Math.atan2(p.dz, p.dx);
      // The centre can be on free residential land while a wall crosses
      // another street or ramp. Check the actual authored footprint.
      if(!freeOfRoads(x,z,long,wide,turn,clearing))continue;
      const c=Math.cos(turn),s=Math.sin(turn);
      const footprint=outline([[-1,-1],[-1,1],[1,1],[1,-1]].map(([a,b])=>({x:x+a!*long/2*c-b!*wide/2*s,z:z+a!*long/2*s+b!*wide/2*c})));
      // A speculative infill house yields to any real mapped wall or
      // previously accepted house, even if its centre is clear.
      let overlaps=false;for(const p of footprints.candidates(footprint))if(overlap(p,footprint)>0){overlaps=true;break;}
      if(overlaps)continue;
      footprints.add(footprint);
      // Keep the same spacing decisions on neighboring tiles but give each
      // accepted house to just one interval, even when terrain bounds overlap.
      held.add(key(x, z));
      if(route&&interval){
        if(!ownsRoutePoint(route,interval,x,z))continue;
      }else if(x<bounds.x0||x>=bounds.x1||z<bounds.z0||z>=bounds.z1)continue;
      const X = x - anchor.x, Z = z - anchor.z, high = seed < .5 ? 3 : 5.7, firm = beyondVerge(x, z) < CAR_REACH_M, { falls, rises } = slope(x, z, long, wide, turn), sink = Math.max(2.5, falls + .6); out.begin(X, Z, false, firm);
      if (firm) out.solid(X, y, Z, long / 2, wide / 2, Math.max(high, rises + 1.6), sink, turn);
      out.wall('wood');
      out.box(X, y, Z, long, wide, high, turn, pick(HOUSE_WALLS, hash(Math.round(x), Math.round(z), 223)), pick(HOUSE_ROOFS, hash(Math.round(x), Math.round(z), 227)), FACE.house, seed, 2.3, sink, .5);
    }
  });
}

/**
 * Lamps along streets: where the map marks a street lit, and, where it says nothing, along the main
 * streets of built-up land (docs/SURROUNDINGS.md). They take turns on both sides.
 */
function streetLamps({ route,interval,cells, use, bounds, beyondVerge, built }: ThingsInput, ground: (x: number, z: number) => number | undefined, lamp: (x: number, y: number, z: number, high: number, tx: number, tz: number) => void): void {
  for (const cell of cells) cell.streets.forEach((street, s) => {
    const [kind, , , , lit] = cell.data.streets[s]!; if (!lit && kind !== STREETS.major && kind !== STREETS.minor) return;
    if (street.x1 < bounds.x0 || street.x0 > bounds.x1 || street.z1 < bounds.z0 || street.z0 > bounds.z1) return;
    const location=route?.frame.toGlobal({x:street.x[0],y:0,z:street.z[0]});
    const spacing=location?townAt(location.lat,location.lon)?.lamp:undefined;
    for (const p of walk(street, (spacing??STREET_LAMP_STEP_M) * (kind === STREETS.minor ? 1.3 : 1), 14)) {
      const side = p.n & 1 ? 1 : -1, off = street.half + 1.1, x = p.x + p.dz * side * off, z = p.z - p.dx * side * off;
      if (x < cell.x || x >= cell.x + 4096 || z < cell.z || z >= cell.z + 4096) continue;
      const away = beyondVerge(x, z); if (away < 3 || away > SMALL_REACH_M) continue;
      if (!lit) { const beside = use.at(p.x + p.dz * side * (street.half + 14), p.z - p.dx * side * (street.half + 14)); if (beside !== LAND.residential && beside !== LAND.commercial && beside !== LAND.industrial && beside !== LAND.civic && beside !== LAND.parking) continue; }
      if (use.at(x + p.dz * side, z - p.dx * side) === LAND.water || built(x, z)) continue;
      const y = ground(x, z); if (y !== undefined && ownsRoutePoint(route,interval,x,z)) lamp(x, y, z, kind === STREETS.major ? 9.5 : 7.5, -p.dz * side, p.dx * side);
    }
  });
}

const BALE_STEP_M = 19, MOST_BALES = 140;
/** Bales on the mown hay fields, near the road only. */
function stackBales({ use, bounds, beyondVerge, clearing, anchor, route, interval }: ThingsInput, out: ThingBuilder, ground: (x: number, z: number) => number | undefined): void {
  let bales = 0;
  for (let a = Math.floor(bounds.x0 / BALE_STEP_M); a <= bounds.x1 / BALE_STEP_M && bales < MOST_BALES; a++) for (let b = Math.floor(bounds.z0 / BALE_STEP_M); b <= bounds.z1 / BALE_STEP_M && bales < MOST_BALES; b++) {
    const x = (a + .2 + .6 * hash(a, b, 101)) * BALE_STEP_M, z = (b + .2 + .6 * hash(a, b, 103)) * BALE_STEP_M, field = use.field(x, z); if (field?.crop !== 'cut-hay' || field.edgeM < 9 || hash(field.id, 105) < .4 || hash(a, b, 107) > .55) continue;
    const away = beyondVerge(x, z); if (away < 12 || away > SMALL_REACH_M || !clearing(x, z, 0, 1.5)) continue; const y = ground(x, z); if (y === undefined) continue;
    if(!ownsRoutePoint(route,interval,x,z))continue;
    const turn = field.bearing + (hash(a, b, 109) - .5) * .5; bales++; out.begin(x - anchor.x, z - anchor.z, true, true); out.solid(x - anchor.x, y, z - anchor.z, .66, .62, 1.4, .3, turn); bale(out, x - anchor.x, y, z - anchor.z, turn, hash(field.id, 111) < .5 ? [232, 234, 230] : [178, 158, 104]);
  }
}
/** A round bale lying on its side. */
function bale(out: ThingBuilder, x: number, y: number, z: number, angle: number, rgb: Rgb): void {
  const c = Math.cos(angle), s = Math.sin(angle), R = .72, W = .62, sides = 8, at = (t: number, w: number): [number, number, number] => [x + c * Math.cos(t) * R - s * w, y + R * .94 + Math.sin(t) * R, z + s * Math.cos(t) * R + c * w], end: [number, number, number][] = [], other: [number, number, number][] = [], face: Rgb = [rgb[0] * .88, rgb[1] * .86, rgb[2] * .8];
  for (let k = 0; k < sides; k++) { const a = k / sides * Math.PI * 2, b = (k + 1) / sides * Math.PI * 2; out.face([at(a, -W), at(a, W), at(b, W), at(b, -W)], rgb); end.push(at(-a, W)); other.push(at(a, -W)); }
  out.face(end, face); out.face(other, face);
}
// Terminate narrow mapped streams at the edge of the protected bank.
function culverts(input:ThingsInput,out:ThingBuilder,ground:(x:number,z:number)=>number|undefined){
  const done=new Set<string>();
  let extra=8;
  const sideRoad=(x:number,z:number)=>{
    if(!input.route||!input.interval||input.beyondVerge(x,z)<8)return false;
    const [lo,hi]=input.interval,station=input.route.project(x,z,(lo+hi)/2,(hi-lo)/2+250).chainage;
    return linkPavementAt(input.route,x,z,station,2).some(h=>!h.row.bridge&&h.plan.spec.kind!=='rail'&&h.plan.spec.kind!=='path');
  };
  for(const cell of input.cells)for(const line of cell.brooks){
    if(line.half>4)continue;
    let before;
    for(const q of walk(line,3,0)){
      const open=input.beyondVerge(q.x,q.z)>=8&&!sideRoad(q.x,q.z);
      const prev=before;before={...q,open};
      if(!prev||prev.open===open)continue;
      const p=open?q:prev,sign=open?1:-1,dx=q.dx*sign,dz=q.dz*sign;
      const inside=open?prev:q,side=input.beyondVerge(inside.x,inside.z)>=8;
      if(side&&(extra<=0||input.past?.(p.x,p.z)||input.serviceLane?.(p.x,p.z)))continue;
      const y=ground(p.x,p.z);
      if(y===undefined||input.built(p.x,p.z)||!input.clearing(p.x,p.z,0,2))continue;
      const key=Math.round(p.x/5)+','+Math.round(p.z/5);
      if(done.has(key)||!ownsRoutePoint(input.route,input.interval,p.x,p.z))continue;
      if(side){
        const under=ground(p.x-2*dx,p.z-2*dz);
        if(under===undefined||under<y+Math.min(1.15,line.half*.55)*1.56+.1)continue;
        extra--;
      }
      done.add(key);
      const x=p.x-input.anchor.x,z=p.z-input.anchor.z,r=Math.min(1.15,line.half*.55);
      // A solid culvert must be visible at all graphics settings.
      out.begin(x,z,true,true);
      // The mouth stands out of the bank: a car hits it.
      out.solid(x-dx,y,z-dz,1.1,r,r*1.6,1,Math.atan2(dz,dx));
      const at=(k:number,t:number,rad:number)=>{
        const angle=k*Math.PI/8,d=Math.cos(angle)*rad;
        return [x+t*dx-d*dz,y+r*.56+Math.sin(angle)*rad,z+t*dz+d*dx] as const;
      };
      for(let i=0;i<16;i++){
        const j=i+1;
        out.face([at(i,0,r),at(j,0,r),at(j,-2,r),at(i,-2,r)],[128,127,119]);
        out.face([at(i,0,r),at(i,0,.78*r),at(j,0,.78*r),at(j,0,r)],[162,162,154]);
        out.face([at(i,0,.78*r),at(i,-.6,.78*r),at(j,-.6,.78*r),at(j,0,.78*r)],[71,72,70]);
      }
      {
        // The pipe lies level, so on a slope it soon comes out of the ground: it ends while it is still covered.
        let run=0;
        while(run<60&&(side?sideRoad(p.x-dx*(run+1),p.z-dz*(run+1)):input.beyondVerge(p.x-dx*(run+1),p.z-dz*(run+1))<8)&&(ground(p.x-dx*(run+1),p.z-dz*(run+1))??-Infinity)>y+r*1.56+.1)run++;
        if(run<2){out.face(Array.from({length:16},(_,k)=>at(15-k,-.6,.78*r)),[29,34,34]);continue;}
        for(let k=0;k<16;k++){
          out.face([at(k,-.6,.78*r),at(k,-run,.78*r),at(k+1,-run,.78*r),at(k+1,-.6,.78*r)],[48,51,49]);
          out.face([at(k,-2,r),at(k+1,-2,r),at(k+1,-run,r),at(k,-run,r)],[95,94,87]);
        }
      }
    }
  }
}
/** Street furniture shares its spacing with the first row of mapped shops.
 * The terrain sample and clearance are checked on both kerbs, at each bay. */
function townWalks(input:ThingsInput,out:ThingBuilder,ground:(x:number,z:number)=>number|undefined,walks:Float32Array,crossings:number[]){
  if(!input.route)return;
  const {anchor,use,route}=input;
  for(const cell of input.cells)for(let i=0;i<cell.streets.length;i++){
    const street=cell.streets[i]!,rank=cell.data.streets[i]![0];
    if(street.half<2||street.half>9)continue;
    if(street.x1<input.bounds.x0||street.z1<input.bounds.z0||street.x0>input.bounds.x1||street.z0>input.bounds.z1)continue;
    for(const side of [-1,1]){
      let last:readonly [readonly [number,number,number],readonly [number,number,number]]|undefined;
      for(const p of walk(street,4,0)){
        const old=last;last=undefined;
        if(p.x<cell.x||p.z<cell.z||p.x>=cell.x+4096||p.z>=cell.z+4096||!Number.isFinite(p.dx))continue;
        const y=ground(p.x,p.z);
        if(y===undefined||input.beyondVerge(p.x,p.z)>155)continue;
        const place=route.frame.toGlobal({x:p.x,y:y+anchor.y,z:p.z}),town=townAt(place.lat,place.lon);
        if(!town)continue;
        const dx=p.dz*side,dz=-p.dx*side,far=street.half+7;
        const kind=use.at(p.x+dx*far,p.z+dz*far);
        if(kind!==LAND.commercial&&kind!==LAND.residential&&kind!==LAND.civic&&kind!==LAND.parking)continue;
        const corner=(d:number)=>{
          const x=p.x+dx*(street.half+d),z=p.z+dz*(street.half+d),h=ground(x,z);
          if(h===undefined||Math.abs(h-y)>.55||input.built(x,z)||use.waterWithin(x,z,1)||!input.clearing(x,z,0,1))return;
          const height=curbHeight(crossDistance(walks,crossings,x-anchor.x,z-anchor.z));
          return [x-anchor.x,h+height,z-anchor.z] as const;
        };
        const a=corner(.12),b=corner(town.walk);
        if(!a||!b)continue;
        last=[a,b];
        if(!old||Math.abs(old[0][1]-a[1])>.45||Math.hypot(old[1][0]-b[0],old[1][2]-b[2])>5.5)continue;
        // The aisles of a parking lot have bays on both sides, no sidewalk.
        if(kind!==LAND.parking||rank!==STREETS.service){
          out.begin(a[0],a[2],true);
          const face=[old[0],a,b,old[1]];
          out.face(side>0?face:face.reverse(),[163,160,149]);
          if(groundTier()>0){
            const [u,v,w]=old[0],curb=[old[0],a,[a[0],a[1]-.19,a[2]] as const,[u,v-.19,w] as const];
            out.face(side>0?curb.reverse():curb,[139,136,128]);
          }
        }
        if(groundTier()>0&&kind!==LAND.parking&&rank<=STREETS.minor)sidewalkFurniture(input,out,b,p.n,Math.atan2(p.dz,p.dx),rank===STREETS.major,walks,crossings);
        if(kind===LAND.parking&&p.n%2===0){
          const end=corner(town.walk+4.6);
          if(end&&use.at(end[0]+anchor.x,end[2]+anchor.z)===LAND.parking&&(input.offMiddle?.(end[0]+anchor.x,end[2]+anchor.z)??Infinity)>VERGE_M+1&&(input.offMiddle?.(p.x,p.z)??Infinity)>VERGE_M+1)
            out.line({x:b[0],y:b[1],z:b[2]},{x:end[0],y:end[1],z:end[2]},.045,[205,203,178]);
        }
      }
    }
  }
}
