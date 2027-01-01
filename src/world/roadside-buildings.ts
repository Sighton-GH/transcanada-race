import { mappedDeckSides } from './directional-bridges';
import {townAt} from "./town-look";
import {outline,OutlineIndex} from "./outline.mjs";
/**
 * Buildings beside the Hope drive from mapped footprints (src/world/osm-roadside.ts):
 * OpenStreetMap, and NRCan's LiDAR-extracted footprints in West Vancouver.
 *
 * Each footprint keeps its own walls: they start 0.5 m under the lowest ground at its corners
 * and the roof top stands the building's height above that lowest ground (and at least 2.5 m
 * above the highest; 4 m for a house). What it looks like is src/world/building-shapes.ts; the
 * walls and flat top made here are the solid part. A building is left out, and counted, when it
 * would stand on the road or its verge, an interchange, next to a bridge deck, on steep or
 * missing ground. Roof shapes,
 * wall colours and heights without OSM height tags are modelled (docs/OSM-ROADSIDE.md).
 * Cars collide with these walls to the full height; an open canopy's posts and slab only.
 */
import type { Vec3 } from './geodesy';
import type { WorldRoute } from './route';
import type { SurfaceSampler } from './surface-sampler';
import type { OsmBuilding, OsmRoadside } from './osm-roadside';
import { landBetween, maximumMedianGap, oppositeAt } from './medians';
import { westboundProfile } from './westbound';
import { besideDrawnHighway, linkPavementAt } from './road-links';
import { insideInterchangeArea, interchangePlans } from './interchanges';
import { onStationGround, stationsForRoute } from './fuel-stations';
import { footprintNearHighwayStructure } from './highway-structures';
import { buildingKind, CANOPY_POST_M, canopyPosts, footprintShape, insideRing, plausibleHeightM, type BuildingKind, type FootprintShape } from './building-kinds';

export type BuildingDrop = 'no-ground' | 'slope' | 'pavement' | 'interchange' | 'deck' | 'station' | 'structure' | 'canopy';

/** A building that passed the ground checks, in the route frame (metres). */
export interface PlacedBuilding {
  region?:import("./land-classes").Region;
  frontage?:{i:number;x:number;z:number;dx:number;dz:number;length:number};
  readonly service?:string;readonly fabric?:string;
  readonly wallMaterial?:ReturnType<typeof wallMaterial>;
  readonly town?:ReturnType<typeof townAt>;
  readonly id: string;
  /** Footprint, counter-clockwise from above, x east and z north. */
  readonly ring: readonly { readonly x: number; readonly z: number }[];
  readonly baseY: number;
  readonly topY: number;
  readonly bbox: readonly [number, number, number, number];
  /** What it is drawn as (building-kinds.ts). */
  readonly kind?: BuildingKind;
  readonly shape?: FootprintShape;
  /** Ground floor, just above the highest ground under the footprint. */
  readonly floorY?: number;
  /** Unit direction from the building to the highway. */
  readonly facing?: { readonly x: number; readonly z: number };
  /** From its middle to the middle of the highway, metres. */
  readonly roadM?: number;
}

export interface BuildingMesh { positions: Float32Array; indices: Uint32Array; uvs: number[] }

/** Clearance kept between any wall and the edge of the verge, metres. */
export const BUILDING_VERGE_CLEARANCE_M = 4;
/** Ground under a footprint may vary by this much; more reads as a cliff or a cut slope. */
export const MAX_FOOTPRINT_RELIEF_M = 9;
const SINK_M = .5;
const LARGEST_CANOPY_M2 = 1400, CANOPY_COMPANY_M = 30;
/** The floor lies no higher above the lowest ground than this: uphill the slope stands against the wall, instead of the building on a blank one. */
const HIGHEST_FOOTING_M = 1.5;
/**
 * With the westbound separation added on the left, a building whose nearest wall is farther
 * than this cannot reach a carriageway's verge (+ clearance) or the 30 m band beside a bridge deck, so only the
 * interchange test can still drop it. Skipping the per-point road checks for such buildings
 * keeps placement to a few milliseconds per tile.
 */
const FAR_FROM_ROAD_M = 120;
/** The uphill wall of a building on a slope stands at least this tall, metres. */
export const MIN_UPHILL_WALL_M = 2.5;
/** The same for kinds with a pitched roof over a full storey. */
const MIN_UPHILL_HOUSE_M = 4;
const FLOOR_ABOVE_GROUND_M = .15;
/** Clearance kept between any wall and an overpass, its approach fill, a tunnel portal or a bridge tower, metres. */
export const BUILDING_STRUCTURE_CLEARANCE_M = 4;

/** Lateral distance from the centreline to the verge edge on one side (as for trees). */
function vergeEdge(route: WorldRoute, chainage: number, width: number, side: -1 | 1) {
  return side < 0 && route.hasOppositeCarriageway(chainage) ? -oppositeAt(route, chainage, width).vergeOuterM + 6 : width / 2 + 10;
}

/** A mapped building's footprint in the route's frame, moved with the streets round it to where it stands beside the highway as drawn (road-links.ts, sideShift). */
export function footprintOf(route: WorldRoute, building: OsmBuilding): { x: number; z: number }[] {
  const height = route.sample(building.chainage).height, ring = building.ring.map(p => { const q = route.frame.toLocal({ lat: p.lat, lon: p.lon, height }); return { x: q.x, z: q.z }; });
  const x = ring.reduce((n, p) => n + p.x, 0) / ring.length, z = ring.reduce((n, p) => n + p.z, 0) / ring.length, to = besideDrawnHighway(route, x, z, building.chainage, 400);
  return to.moved ? ring.map(p => ({ x: p.x + to.x - x, z: p.z + to.z - z })) : ring;
}

/** Points along a footprint's edges every few metres, corners included. */
function edgePoints(ring: readonly { x: number; z: number }[], stepM: number) {
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!, n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / stepM));
    for (let k = 0; k < n; k++) out.push({ x: a.x + (b.x - a.x) * k / n, z: a.z + (b.z - a.z) * k / n });
  }
  return out;
}

/** The final bank/water refinement can change the terrain after the
 * building footprints have protected their sites. Recheck all wall edges
 * before emitting the visible and collision foundations, leaving roof and
 * floor, mapped footprint and accepted placement unchanged. */
export function* groundBuildingFoundationSteps(buildings:readonly PlacedBuilding[],sampler:Pick<SurfaceSampler,'sampleHeight'>,anchor:Readonly<Vec3>):Generator<void,PlacedBuilding[],void>{
  const out:PlacedBuilding[]=[];
  for(const b of buildings){
    if(out.length)yield;
    let base=b.baseY;
    for(const p of edgePoints(b.ring,2)){
      const h=sampler.sampleHeight(p.x-anchor.x,p.z-anchor.z);
      if(h!==undefined)base=Math.min(base,h+anchor.y-SINK_M);
    }
    out.push(base<b.baseY?{...b,baseY:base}:b);
  }
  return out;
}
export function groundBuildingFoundations(buildings:readonly PlacedBuilding[],sampler:Pick<SurfaceSampler,'sampleHeight'>,anchor:Readonly<Vec3>){
  const steps=groundBuildingFoundationSteps(buildings,sampler,anchor);let next=steps.next();
  while(!next.done)next=steps.next();
  return next.value;
}

/** The sampled mesh ends at an interior terrain boundary. Complete only
 * small missing parts of an otherwise grounded footprint; this is
 * deterministic, regardless of which neighbouring tile loads first. */
const SEAM_NEAR_M=25,SEAM_EXTENSION_M=20,SEAM_BASE_RESERVE_M=1.25;
export interface SeamGround {
  readonly boundaries:readonly number[];
  /** Coarse source terrain, in the section frame; it may have no sample. */
  readonly coarse?:(x:number,z:number)=>number|undefined;
}
function estimateSeamGround(
  point:{x:number;z:number},known:readonly {x:number;z:number;height:number}[],
  sampler:SurfaceSampler,anchor:Readonly<Vec3>,route:WorldRoute,chainage:number,seam:SeamGround,
):number|undefined{
  if(!seam.boundaries.some(s=>Math.abs(s-chainage)<=SEAM_NEAR_M))return;
  const projected=route.project(point.x,point.z,chainage,120);
  if(!seam.boundaries.some(s=>Math.abs(s-projected.chainage)<=SEAM_NEAR_M))return;
  const sample=(x:number,z:number)=>sampler.sample(x-anchor.x,z-anchor.z)?.height;
  const near=known.reduce<typeof known[number]|undefined>((best,p)=>!best||Math.hypot(p.x-point.x,p.z-point.z)<Math.hypot(best.x-point.x,best.z-point.z)?p:best,undefined);
  if(!near||Math.hypot(near.x-point.x,near.z-point.z)>60)return;
  // Locate the nearest grounded point on the segment towards the closest
  // known corner, then use the local slope and (when present) source DEM.
  let lo=0,hi=1;
  const dx=near.x-point.x,dz=near.z-point.z;
  for(let i=0;i<12;i++){const t=(lo+hi)/2;if(sample(point.x+dx*t,point.z+dz*t)===undefined)lo=t;else hi=t;}
  const x=point.x+dx*hi,z=point.z+dz*hi,distance=Math.hypot(x-point.x,z-point.z),edge=sample(x,z);
  if(edge===undefined||distance>SEAM_EXTENSION_M)return;
  const inward=Math.hypot(near.x-x,near.z-z),length=Math.min(2,inward);
  const inner=length>.05?sample(x+(near.x-x)*length/inward,z+(near.z-z)*length/inward):undefined;
  const slope=inner===undefined?undefined:(edge-inner)/length;
  const linear=slope!==undefined&&Math.abs(slope)<=1.5?edge+slope*distance:undefined;
  const raw=seam.coarse?.(point.x,point.z),rawEdge=seam.coarse?.(x,z);
  const coarse=raw!==undefined&&rawEdge!==undefined&&Math.abs(edge+anchor.y-rawEdge)<3?raw+edge-rawEdge:undefined;
  if(coarse!==undefined&&linear!==undefined&&Math.abs(coarse-linear)>2.5)return;
  const y=coarse??linear;
  return y!==undefined&&Number.isFinite(y)&&Math.abs(y-edge)<=Math.max(2,distance*.75+.5)?y:undefined;
}

/** A neighbouring mapped footprint is a planting/placement mask only.
 * Reserve the portion that reaches this tile; the centroid owner alone
 * may emit the building. This prevents trees or fallback houses inside a
 * restored seam building without depending on tile preparation order. */
export type BuildingFootprint=Pick<PlacedBuilding,'id'|'ring'|'bbox'>;
export function adjacentBuildingMasks(route:WorldRoute,osm:OsmRoadside,sampler:Pick<SurfaceSampler,'sampleHeight'>,anchor:Readonly<Vec3>,interval:readonly [number,number],boundaries:readonly number[]):BuildingFootprint[]{
 const masks:BuildingFootprint[]=[],seen=new Set<string>();
 for(const seam of boundaries){
  const candidates=seam===interval[0]?osm.buildingsIn(seam-SEAM_NEAR_M,seam):osm.buildingsIn(seam,seam+SEAM_NEAR_M);
  for(const b of candidates){
   if(seen.has(b.id)||b.chainage>=interval[0]&&b.chainage<interval[1])continue;seen.add(b.id);
   const ring=footprintOf(route,b);
   if(!edgePoints(ring,4).some(p=>sampler.sampleHeight(p.x-anchor.x,p.z-anchor.z)!==undefined))continue;
   const xs=ring.map(p=>p.x),zs=ring.map(p=>p.z);
   masks.push({id:b.id,ring,bbox:[Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs)]});
  }
 }
 return masks;
}

export interface TileBuildingOptions {
  route: WorldRoute;
  osm: OsmRoadside;
  sampler: SurfaceSampler;
  anchor: Readonly<Vec3>;
  interval: readonly [number, number];
  drops?: Partial<Record<BuildingDrop, number>>;
  seamGround?:SeamGround;
}

/** The buildings of one streamed tile (centroid chainage inside its interval) that pass the checks. */
export function placeTileBuildings(options: TileBuildingOptions): PlacedBuilding[] {
  const steps = tileBuildingSteps(options);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/**
 * placeTileBuildings one footprint at a time: yields after each mapped footprint, so the
 * streaming pilot can hand the frame back between them (a metro tile holds several hundred).
 */
export function* tileBuildingSteps(options: TileBuildingOptions): Generator<void, PlacedBuilding[], void> {
  const { route, osm, sampler, anchor, interval } = options, out: PlacedBuilding[] = [];
  const drop = (rule: BuildingDrop) => { if (options.drops) options.drops[rule] = (options.drops[rule] ?? 0) + 1; };
  let first = true;
  const seen=new OutlineIndex();
  const owned=new Set(Array.from(osm.buildingsIn(interval[0],interval[1]),b=>b.id));
  const westReach = maximumMedianGap(route.id);
  for(const building of osm.buildingsIn(interval[0]-500,interval[1])){
    if (!first) yield;
    first = false;
    const ring = footprintOf(route, building);
    const boundary=outline(ring);
    if(seen.hasDuplicate(boundary))continue;
    seen.add(boundary);if(!owned.has(building.id))continue;
    let low = Infinity, high = -Infinity, missing = false, extended=false;
    // Only buildings near an interior boundary need an extra corner list.
    // The ordinary placement path retains its early no-ground exit.
    const seam=options.seamGround?.boundaries.some(s=>Math.abs(s-building.chainage)<=SEAM_NEAR_M)?options.seamGround:undefined;
    const known=seam?[] as {x:number;z:number;height:number}[]:undefined,absent=seam?[] as {x:number;z:number}[]:undefined;
    for (const p of ring) {
      const hit = sampler.sample(p.x - anchor.x, p.z - anchor.z);
      if (!hit) {if(!absent){missing=true;break;}absent.push(p);continue;}
      known?.push({...p,height:hit.height});
      low = Math.min(low, hit.height); high = Math.max(high, hit.height);
    }
    if(absent?.length){
      if(!seam||!known?.length){drop('no-ground');continue;}
      for(const p of absent){
        const h=estimateSeamGround(p,known,sampler,anchor,route,building.chainage,seam);
        if(h===undefined){missing=true;break;}
        low=Math.min(low,h);high=Math.max(high,h);extended=true;
      }
    }
    if (missing) { drop('no-ground'); continue; }
    if (high - low > MAX_FOOTPRINT_RELIEF_M) { drop('slope'); continue; }
    let rule: BuildingDrop | null = null;
    let cx = 0, cz = 0;
    for (const p of ring) { cx += p.x; cz += p.z; }
    cx /= ring.length; cz /= ring.length;
    const radius = Math.max(...ring.map(p => Math.hypot(p.x - cx, p.z - cz)));
    const centre = route.project(cx, cz, building.chainage, 400);
    const far = centre.distance - radius > FAR_FROM_ROAD_M + (centre.lateral < 0 ? westReach : 0);
    const nearInterchange = interchangePlans(route).some(plan => centre.chainage + radius + 20 > plan.fromM && centre.chainage - radius - 20 < plan.toM);
    // A modelled fuel stop's forecourt, canopy and shop keep their ground.
    if (stationsForRoute(route.id).some(st => Math.abs(st.chainageM - centre.chainage) < radius + 170)
      && [centre, ...edgePoints(ring, 4).map(p => route.project(p.x, p.z, centre.chainage, radius + 60))].some(p => onStationGround(route, p.chainage, p.lateral, 2))) { drop('station'); continue; }
    if (!far || nearInterchange) for (const p of edgePoints(ring, 4)) {
      const nearest = route.project(p.x, p.z, centre.chainage, radius + 60), side = nearest.lateral < 0 ? -1 : 1;
      if (far) { if (insideInterchangeArea(route, nearest.chainage, nearest.lateral, 8)) { rule = 'interchange'; break; } continue; }
      const reach = vergeEdge(route, nearest.chainage, nearest.sample.width, side);
      // Where the two mapped roads are truly separated, the land between
      // their verges is not pavement. Keep the same clearance to both roads
      // and the larger buffer beside a bridge deck on either carriageway.
      const gap = side < 0 ? landBetween(route, nearest.chainage, nearest.sample.width) : undefined;
      const checked=mappedDeckSides(route,nearest.chainage),bridge = checked?checked.east||checked.west:nearest.sample.structure === 'bridge' || !!gap && westboundProfile(route.id, nearest.chainage, nearest.sample.width)?.structure === 'bridge';
      const margin = bridge ? 30 : BUILDING_VERGE_CLEARANCE_M;
      const inClearGap = !!gap && -nearest.lateral >= gap[0] + margin && -nearest.lateral <= gap[1] - margin;
      if (!inClearGap && nearest.distance < reach + BUILDING_VERGE_CLEARANCE_M) { rule = 'pavement'; break; }
      if (insideInterchangeArea(route, nearest.chainage, nearest.lateral, 8)) { rule = 'interchange'; break; }
      if (!inClearGap && (nearest.sample.structure === 'bridge'||!!checked?.west) && nearest.distance < reach + 30) { rule = 'deck'; break; }
    }
    // Nor on a mapped ramp or crossroad.
    if (!rule && edgePoints(ring, 4).some(p => linkPavementAt(route, p.x, p.z, centre.chainage, 2).length)) rule = 'interchange';
    if (rule) { drop(rule); continue; }
    // Overpasses and their approach fills, tunnel portals and bridge towers (src/world/highway-structures.ts).
    if (footprintNearHighwayStructure(route, [{ x: cx, z: cz }, ...edgePoints(ring, 3)], { x: cx, z: cz, chainage: centre.chainage, distance: centre.distance }, radius, BUILDING_STRUCTURE_CLEARANCE_M)) { drop('structure'); continue; }
    const xs = ring.map(p => p.x), zs = ring.map(p => p.z), shape = footprintShape(ring), kind = buildingKind(building, shape);
    // A roof over a whole block (a station or a mall mapped as one roof) would hang over everything as one sheet.
    if (kind === 'canopy' && shape.areaM2 > LARGEST_CANOPY_M2) { drop('canopy'); continue; }
    // Heights are measured from the lowest ground (NRCan LiDAR extrema, OSM height tags); on a
    // slope the uphill wall is shorter, but never below MIN_UPHILL_WALL_M.
    const uphill = kind === 'house' || kind === 'townhouse' || kind === 'apartment' ? MIN_UPHILL_HOUSE_M : MIN_UPHILL_WALL_M;
    const road = route.sample(centre.chainage), dx = road.x - cx, dz = road.z - cz, distance = Math.hypot(dx, dz) || 1;
    const town=townAt(building.ring[0].lat,building.ring[0].lon,undefined,centre.distance);
    const heightFactor=town&&building.modelledHeight&&["apartment","hotel","office","retail"].includes(kind)?town.height:1;
    out.push({ service:building.service,fabric:building.fabric,wallMaterial:wallMaterial(kind,building.fabric),town,id: building.id, ring, baseY: low + anchor.y - SINK_M - (extended?SEAM_BASE_RESERVE_M:0), topY: Math.max(low + heightFactor*plausibleHeightM(building, kind, shape), high + uphill) + anchor.y,
      bbox: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)], kind, shape, floorY: Math.min(high + FLOOR_ABOVE_GROUND_M, low + HIGHEST_FOOTING_M) + anchor.y, facing: { x: dx / distance, z: dz / distance }, roadM: distance });
  }
  // A roof on posts belongs to something: one that stands by itself in the grass is left out.
  return out.filter(b => {
    if (b.kind !== 'canopy') return true;
    const [x0, z0, x1, z1] = b.bbox, near = out.some(o => o !== b && o.kind !== 'canopy' && o.bbox[0] < x1 + CANOPY_COMPANY_M && o.bbox[2] > x0 - CANOPY_COMPANY_M && o.bbox[1] < z1 + CANOPY_COMPANY_M && o.bbox[3] > z0 - CANOPY_COMPANY_M);
    if (!near) drop('canopy');
    return near;
  });
}

function edgeDistance(ring: readonly { x: number; z: number }[], x: number, z: number) {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!, dx = b.x - a.x, dz = b.z - a.z, d2 = dx * dx + dz * dz;
    const t = d2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / d2)) : 0;
    best = Math.min(best, Math.hypot(x - a.x - dx * t, z - a.z - dz * t));
  }
  return best;
}

const GRID_M = 32;
const buildingGrids = new WeakMap<readonly BuildingFootprint[], Map<string, BuildingFootprint[]>>();
/** Buildings by 32 m grid cell of their bounding box, built once per tile's list. */
function gridOf(buildings: readonly BuildingFootprint[]) {
  let grid = buildingGrids.get(buildings);
  if (grid) return grid;
  grid = new Map();
  for (const b of buildings) {
    const [x0, z0, x1, z1] = b.bbox;
    for (let x = Math.floor(x0 / GRID_M); x <= Math.floor(x1 / GRID_M); x++) for (let z = Math.floor(z0 / GRID_M); z <= Math.floor(z1 / GRID_M); z++) {
      const key = `${x},${z}`; let list = grid.get(key); if (!list) grid.set(key, list = []); list.push(b);
    }
  }
  buildingGrids.set(buildings, grid);
  return grid;
}

/** Whether a point is inside a building or within `marginM` (up to 32 m) of its walls (keeps trees out of houses). */
export function nearBuilding(buildings: readonly BuildingFootprint[], x: number, z: number, marginM: number): boolean {
  if (!buildings.length) return false;
  const grid = gridOf(buildings), seen = new Set<BuildingFootprint>();
  for (let gx = Math.floor((x - marginM) / GRID_M); gx <= Math.floor((x + marginM) / GRID_M); gx++) for (let gz = Math.floor((z - marginM) / GRID_M); gz <= Math.floor((z + marginM) / GRID_M); gz++) {
    for (const b of grid.get(`${gx},${gz}`) ?? []) {
      if (seen.has(b)) continue; seen.add(b);
      const [x0, z0, x1, z1] = b.bbox;
      if (x < x0 - marginM || x > x1 + marginM || z < z0 - marginM || z > z1 + marginM) continue;
      if (insideRing(b.ring, x, z) || edgeDistance(b.ring, x, z) < marginM) return true;
    }
  }
  return false;
}

/** Triangles of a simple polygon by ear clipping (counter-clockwise input). Indices into the ring. */
export function triangulateFootprint(ring: readonly { x: number; z: number }[]): number[] {
  const n = ring.length, left = Array.from({ length: n }, (_, i) => i), out: number[] = [];
  const cross = (a: number, b: number, c: number) => {
    const p = ring[a]!, q = ring[b]!, r = ring[c]!;
    return (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
  };
  const inTriangle = (p: { x: number; z: number }, a: number, b: number, c: number) => {
    const A = ring[a]!, B = ring[b]!, C = ring[c]!;
    const d1 = (p.x - B.x) * (A.z - B.z) - (A.x - B.x) * (p.z - B.z), d2 = (p.x - C.x) * (B.z - C.z) - (B.x - C.x) * (p.z - C.z), d3 = (p.x - A.x) * (C.z - A.z) - (C.x - A.x) * (p.z - A.z);
    return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
  };
  let guard = n * n + 10;
  while (left.length > 3 && guard-- > 0) {
    let clipped = false;
    for (let i = 0; i < left.length; i++) {
      const a = left[(i + left.length - 1) % left.length]!, b = left[i]!, c = left[(i + 1) % left.length]!;
      if (cross(a, b, c) <= 1e-9) continue;
      if (left.some(k => k !== a && k !== b && k !== c && inTriangle(ring[k]!, a, b, c))) continue;
      out.push(a, b, c); left.splice(i, 1); clipped = true; break;
    }
    if (!clipped) break;
  }
  if (left.length === 3) out.push(left[0]!, left[1]!, left[2]!);
  else if (left.length > 3) for (let i = 1; i < left.length - 1; i++) out.push(left[0]!, left[i]!, left[i + 1]!); // degenerate rest: a fan
  return out;
}

/** The solid walls and flat tops of placed buildings, relative to `anchor`. */
export function buildingMeshes(buildings: readonly PlacedBuilding[], anchor: Readonly<Vec3>): { walls: BuildingMesh; roofs: BuildingMesh } {
  const wp: number[] = [], wi: number[] = [], rp: number[] = [], ri: number[] = [];
  const walls = (ring: readonly { x: number; z: number }[], y0: number, y1: number) => {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!, c = ring[(i + 1) % ring.length]!, base = wp.length / 3;
      const ax = a.x - anchor.x, az = a.z - anchor.z, cx = c.x - anchor.x, cz = c.z - anchor.z;
      wp.push(ax, y0, az, cx, y0, cz, cx, y1, cz, ax, y1, az);
      wi.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  };
  for (const b of buildings) {
    const y0 = b.baseY - anchor.y, y1 = b.topY - anchor.y;
    if (b.kind === 'canopy') {
      const s = b.shape ?? footprintShape(b.ring), r = CANOPY_POST_M;
      for (const p of canopyPosts(b.ring, s)) walls([[-r, -r], [r, -r], [r, r], [-r, r]].map(([l, q]) => ({ x: p.x + s.ux * l! - s.uz * q!, z: p.z + s.uz * l! + s.ux * q! })), y0, y1);
    } else walls(b.ring, y0, y1);
    const base = rp.length / 3;
    for (const p of b.ring) rp.push(p.x - anchor.x, y1, p.z - anchor.z);
    for (const k of triangulateFootprint(b.ring)) ri.push(base + k);
  }
  return {
    walls: { positions: new Float32Array(wp), indices: new Uint32Array(wi), uvs: new Array<number>(wp.length / 3 * 2).fill(0) },
    roofs: { positions: new Float32Array(rp), indices: new Uint32Array(ri), uvs: new Array<number>(rp.length / 3 * 2).fill(0) },
  };
}

export function wallMaterial(kind:BuildingKind,fabric?:string):'wood'|'metal'|'concrete'|'glass'|'brick'{
  for(const token of fabric?.toLowerCase().split(/[;,|/]/)??[])switch(token.replace(/[^a-z]/g,'')){
    case 'clapboard':case 'woodenshingles':case 'woodcladding':case 'log':return 'wood';
    case 'claybrick':case 'brickveneer':case 'redbrick':return 'brick';
    case 'curtainwall':case 'glasspanels':return 'glass';
    case 'aluminum':case 'corrugatedmetal':case 'metalpanels':case 'galvanizedsteel':return 'metal';
    case 'concreteblocks':case 'precastconcrete':case 'cinderblock':return 'concrete';
    case 'wood':case 'timber':case 'woodpanels':case 'logs':return 'wood';
    case 'brick':case 'bricks':case 'masonry':return 'brick';
    case 'glass':case 'glazing':return 'glass';
    case 'aluminium':case 'steel':case 'metal':case 'sheetmetal':return 'metal';
    case 'concrete':case 'cementblock':case 'reinforcedconcrete':return 'concrete';
  }
  switch(kind){
    case 'greenhouse':case 'office':return 'glass';
    case 'house':case 'barn':case 'shed':case 'mobile':case 'townhouse':return 'wood';
    case 'warehouse':case 'farmshed':case 'tank':case 'canopy':case 'garage':return 'metal';
    case 'retail':case 'church':case 'civic':case 'motel':return 'brick';
    default:return 'concrete';
  }
}
