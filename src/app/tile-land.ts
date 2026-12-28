import {DistantPass,distantPasses} from './tile-workshop-distance';
import {refine} from '../world/refine-ground';
import {tileClocks} from './tile-workshop-timing';
import {pack4} from '../trials/pack-4';
import {trials} from '../trials/pack-3';
import {gradeLots} from '../world/lot-grade';
import { landmarkViews } from '../world/land-notices';
import { LANES } from '../world/land-sites';
import { highwaySide } from '../world/road-links';
import { levelAcross } from '../world/race-vertical';
import { touchesStop, servicePavement, shoulderLots, stripHalfWidth } from '../world/land-stops';
/** Grows the mapped land on a tile's finished ground (src/world/land-scatter.ts), clear of its road, ramps, buildings and stations. */
import type { SolidTrunk } from './tree-colliders';
import type { SurfaceMesh } from '../render/world';
import { FOLIAGE_SPECIES } from '../render/coastal-foliage';
import { vergeEdgeM, type PlacedTree } from '../render/roadside-trees';
import type { Vec3 } from '../world/geodesy';
import { onStationGround } from '../world/fuel-stations';
import { nearHighwayStructure } from '../world/highway-structures';
import { insideInterchangeArea, onInterchangePavement } from '../world/interchanges';
import { WATER_BED_M } from '../world/corridor-grading';
import { LAND, regionAt, type Region } from '../world/land-classes';
import { landHash } from '../world/land-map';
import { TREES_BY_LOOK_M, FOREST, scatterLand,scatterDistant } from '../world/land-scatter';
import { reliefNoise } from '../world/natural-ground';
import { treeKinds } from '../world/land-species';
import { buildFerryTerminal } from '../world/ferry-terminal';
import { buildThings, type ThingBuilder } from '../world/land-things';
import type { RoadFencePoint } from '../world/land-barriers';
import type { HighwayPole, LineBook, LineSheet } from '../world/land-wires';
import { HIGHWAY_LAMPS, HIGHWAY_POLES } from '../world/generated/land-cells';
import type { LandUse } from '../world/land-use';
import { insideRing } from '../world/building-kinds';
import type { OsmRoadside } from '../world/osm-roadside';
import { driveways, onDriveway } from '../world/street-detail';
import { footprintOf, nearBuilding, type PlacedBuilding } from '../world/roadside-buildings';
import { landBetween } from '../world/medians';
import { westboundAt } from '../world/westbound';
import type { WorldRoute } from '../world/route';
import { planeCoordinates, waterCrossingsFor, waterPlane } from '../world/water-crossings';
import { SurfaceSampler } from '../world/surface-sampler';
import { moveThings } from '../world/solid-land';
import { clearingBeside, lowWireBeside, railDeckBeside } from '../world/clear-of-pavement';

/** Land that no roadside tree stands on, whatever its stretch of road is planted with. */
const OPEN: ReadonlySet<number> = new Set([LAND.water, LAND.street, LAND.rail, LAND.field, LAND.pasture, LAND.vineyard, LAND.greenhouses, LAND.parking, LAND.pitch, LAND.railyard, LAND.airfield, LAND.glacier]);
/** Trees this close to the verge line the highway itself, beside whatever the land is. */
const ROADSIDE_ROW_M = 9;
/** A trunk keeps this far from mapped water. */
import { TREE_SHORE_M as SHORE_M } from '../world/land-map';
/**
 * Whether a tree may stand here. Every tree goes through this, whoever plants it: none in water, on a street or on
 * the tracks, and beyond the verge none on fields and lots.
 */
export function standsOnLand(use: LandUse | null, tree: Pick<PlacedTree, 'x' | 'z' | 'offsetM'>): boolean {
  if(use&&use.disturbance(tree.x,tree.z)>0)return false;
  if (!use) return true;
  const kind = use.at(tree.x, tree.z);
  return !(use.waterWithin(tree.x, tree.z, SHORE_M) || kind === LAND.street || kind === LAND.rail || (tree.offsetM > ROADSIDE_ROW_M && OPEN.has(kind)));
}

const BARE: ReadonlySet<number> = new Set([LAND.water, LAND.street, LAND.rail, LAND.greenhouses, LAND.parking, LAND.railyard, LAND.airfield, LAND.glacier]);
/** Whether the mapped ground is paved, ballast or water: grass grows on none of them. */
export function bareGround(use: LandUse | null): ((x: number, z: number) => boolean) | undefined { return use ? (x, z) => BARE.has(use.at(x, z)) : undefined; }

/** The plan rectangle within `reachM` of a stretch of road. */
export function boundsAlong(route: WorldRoute, [fromM, toM]: readonly [number, number], reachM: number): { x0: number; z0: number; x1: number; z1: number } {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let k = 0; k <= 40; k++) { const p = route.sample(fromM + (toM - fromM) * k / 40); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
  return { x0: x0 - reachM, x1: x1 + reachM, z0: z0 - reachM, z1: z1 + reachM };
}
/** Land use is asked this far from the road. */
export const LAND_REACH_M = 1000;

/** Distance beyond the verge of the nearest road of a stretch, with where that is. Fast: one pass over its stations. */
export function roadside(route: WorldRoute, fromM: number, toM: number) {
  const stations = Array.from({ length: Math.max(2, Math.ceil((toM - fromM) / 20) + 1) }, (_, k, n = Math.max(2, Math.ceil((toM - fromM) / 20) + 1)) => stationAt(route, fromM + (toM - fromM) * k / (n - 1)));
  const found: Beside = { chainage: 0, lateral: 0, beyond: Infinity };
  if(pack4.tiles!=='now'&&stations.length<1000){
    // Each 64 m square keeps all candidates within its diagonal of
    // the closest centre sample. Triangle inequality excludes the rest.
    const grid=new Map<number,Uint16Array>(),scratch=new Uint16Array(stations.length);
    return (x:number,z:number)=>{
      const i=Math.floor(x/64),j=Math.floor(z/64),key=i*1048576+j;
      let ids=grid.get(key);
      if(!ids){
        const X=i*64+32,Z=j*64+32;
        let nearest=Infinity,n=0;
        for(const p of stations)nearest=Math.min(nearest,(p.x-X)**2+(p.z-Z)**2);
        const limit=(Math.sqrt(nearest)+91)**2;
        for(let k=0;k<stations.length;k++){
          const p=stations[k];
          if((p.x-X)**2+(p.z-Z)**2<=limit)scratch[n++]=k;
        }
        ids=scratch.slice(0,n);grid.set(key,ids);
      }
      let best=Infinity,at=stations[0];
      for(let k=0;k<ids.length;k++){
        const p=stations[ids[k]],d=(p.x-x)**2+(p.z-z)**2;
        if(d<best){best=d;at=p;}
      }
      return besideStation(at,x,z,best,found);
    };
  }
  return (x: number, z: number) => {
    let best = Infinity, at = stations[0]!;
    for (const station of stations) { const d = (x - station.x) ** 2 + (z - station.z) ** 2; if (d < best) { best = d; at = station; } }
    return besideStation(at, x, z, best, found);
  };
}
type Station = ReturnType<typeof stationAt>;
interface Beside { chainage: number; lateral: number; beyond: number }
function stationAt(route: WorldRoute, s: number) {
  const p = route.sample(s);
  return { s, x: p.x, z: p.z, sin: Math.sin(p.heading), cos: Math.cos(p.heading), right: vergeEdgeM(route, s, p.width, 1), left: vergeEdgeM(route, s, p.width, -1), width: p.width, between: landBetween(route, s, p.width) };
}
function besideStation(at: Station, x: number, z: number, best: number, found: Beside): Beside {
  const dx = x - at.x, dz = z - at.z, along = dx * at.sin + dz * at.cos, lateral = dx * at.cos - dz * at.sin;
  // Off the end of the stretch the straight distance counts.
  const across = Math.sign(lateral || 1) * (Math.abs(along) > 25 ? Math.sqrt(best) : Math.abs(lateral));
  found.chainage = at.s + Math.max(-20, Math.min(20, along)); found.lateral = across; found.beyond = Math.abs(across) - (across < 0 ? at.left : at.right);
  if (at.between && across < 0 && found.beyond < 0) found.beyond = Math.max(found.beyond, Math.min(-across - at.between[0], at.between[1] + across));
  return found;
}

const ROAD_STEP_M = 20, ROAD_CELL_M = 240, ROAD_FAR_CELLS = 8;
const wholeRoads = new WeakMap<WorldRoute, (x: number, z: number) => Beside>();
/**
 * The same as `roadside`, asked of the whole route: whichever tile asks, a place gets one answer. The power lines go by it,
 * which cross from tile to tile (src/world/line-plan.ts). Beyond ROAD_FAR_CELLS cells no road counts.
 */
export function besideRoute(route: WorldRoute): (x: number, z: number) => Beside {
  let ask = wholeRoads.get(route); if (ask) return ask;
  const cells = new Map<number, number[]>(), cell = (i: number, j: number) => (i + 0x8000) * 0x10000 + j + 0x8000, n = Math.max(1, Math.ceil(route.length / ROAD_STEP_M)), xs = new Float64Array(n + 1), zs = new Float64Array(n + 1), stations = new Map<number, Station>(), found: Beside = { chainage: 0, lateral: 0, beyond: Infinity };
  for (let k = 0; k <= n; k++) { const p = route.sample(route.length * k / n), key = cell(Math.floor(p.x / ROAD_CELL_M), Math.floor(p.z / ROAD_CELL_M)), list = cells.get(key); xs[k] = p.x; zs[k] = p.z; if (list) list.push(k); else cells.set(key, [k]); }
  ask = (x, z) => {
    const i = Math.floor(x / ROAD_CELL_M), j = Math.floor(z / ROAD_CELL_M); let best = Infinity, at = -1;
    for (let r = 0; r <= ROAD_FAR_CELLS; r++) {
      // Whatever lies in this ring is at least so far away.
      if (r > 1 && best <= ((r - 1) * ROAD_CELL_M) ** 2) break;
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b += Math.abs(a) === r ? 1 : 2 * r || 1) { const list = cells.get(cell(i + a, j + b)); if (list) for (const k of list) { const d = (x - xs[k]!) ** 2 + (z - zs[k]!) ** 2; if (d < best) { best = d; at = k; } } }
    }
    if (at < 0) { found.chainage = 0; found.lateral = found.beyond = Infinity; return found; }
    let station = stations.get(at); if (!station) stations.set(at, station = stationAt(route, route.length * at / n));
    return besideStation(station, x, z, best, found);
  };
  wholeRoads.set(route, ask); return ask;
}

/**
 * Lets the mapped rivers and lakes lie in the ground: the elevation model flattens them to the height of
 * their banks. A point goes down by the share of water round it, so banks slope and tiles that meet agree.
 * The highway's own ground stays; under a bridge the river goes through.
 */
export function lowerWater(route: WorldRoute, terrain: { mesh: SurfaceMesh; anchor: Vec3 }, use: LandUse, interval: readonly [number, number]): number {
  const near = roadside(route, Math.max(0, interval[0] - 300), Math.min(route.length, interval[1] + 300)), { positions } = terrain.mesh, { anchor } = terrain; let lowered = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]! + anchor.x, z = positions[i + 2]! + anchor.z; let wet = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (use.at(x + a * 6, z + b * 6) === LAND.water) wet++;
    if (wet < 4) continue;
    const { beyond, chainage } = near(x, z), bridge = beyond < 24 && route.sample(chainage).structure === 'bridge';
    const share = (wet - 3) / 6 * (bridge ? 1 : Math.min(1, Math.max(0, (beyond - 2) / 16)));
    if (share > 0) { positions[i + 1]! -= WATER_BED_M * share; lowered++; }
  }
  gradeStops(route, terrain, use, interval, near);
  return lowered;
}

const PAVED_SQUARE_M = 12, squareKey = (x: number, z: number) => `${Math.floor(x / PAVED_SQUARE_M)},${Math.floor(z / PAVED_SQUARE_M)}`;
/** Squares of the plan that hold pavement (of ramps and side roads too) or touch one that does, about the anchor of the ground: its triangles are long, so a corner moved that near lifts the ground over it. */
function pavedSquares(pavement: { mesh: SurfaceMesh; anchor: Vec3 }, anchor: Vec3): Set<string> {
  const { positions, indices } = pavement.mesh, dx = pavement.anchor.x - anchor.x, dz = pavement.anchor.z - anchor.z, held = new Set<string>(), out = new Set<string>();
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t]! * 3, indices[t + 1]! * 3, indices[t + 2]! * 3], at = (k: number) => [positions[k]! + dx, positions[k + 2]! + dz] as const, p = at(a), q = at(b), r = at(c);
    const steps = Math.max(1, Math.ceil(Math.max(Math.hypot(q[0] - p[0], q[1] - p[1]), Math.hypot(r[0] - p[0], r[1] - p[1])) / (PAVED_SQUARE_M / 2)));
    for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps - i; j++) held.add(squareKey(p[0] + ((q[0] - p[0]) * i + (r[0] - p[0]) * j) / steps, p[1] + ((q[1] - p[1]) * i + (r[1] - p[1]) * j) / steps));
  }
  for (const square of held) { const [a, b] = square.split(',').map(Number) as [number, number]; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.add(`${a + i},${b + j}`); }
  return out;
}

/** Ground is levelled for a footprint that has more fall than this under it, metres. */
const LEVEL_FROM_M = .9;
/**
 * Levels the ground under the buildings on a slope, as their builders did: half cut, half fill, with banks
 * that run out into the hillside. The road's own ground and the edges of the tile stay as they are.
 */
export function terraceBuildings(route: WorldRoute, terrain: { mesh: SurfaceMesh; anchor: Vec3 }, osm: OsmRoadside | null | undefined, interval: readonly [number, number], pavement?: { mesh: SurfaceMesh; anchor: Vec3 }, use?: LandUse): number {
  const strict=pack4.review==='a';
  const pavedLot=(kind:number|undefined)=>kind===LAND.parking||kind===LAND.commercial||kind===LAND.industrial;
  if(strict&&use)refine(terrain,3,(x,z,d)=>d>5&&pavedLot(use.at(x,z))?.5:0,5500);
  const sampler = new SurfaceSampler([terrain.mesh], 48), { anchor } = terrain, { positions } = terrain.mesh, pads: { lot:boolean; ring: { x: number; z: number }[]; level: number; reach: number; x0: number; z0: number; x1: number; z1: number }[] = [];
  for (const building of osm?.buildingsIn(interval[0], interval[1])??[]) {
    const ring = footprintOf(route, building).map(p => ({ x: p.x - anchor.x, z: p.z - anchor.z }));
    let low = Infinity, high = -Infinity; for (const p of ring) { const y = sampler.sampleHeight(p.x, p.z); if (y === undefined) { low = NaN; break; } low = Math.min(low, y); high = Math.max(high, y); }
    if (!(high - low > LEVEL_FROM_M) || high - low > 16) continue;
    // Banks as steep as grass stands on: about one in two.
    const lot=(strict||trials.lots!=="now")&&isPavedLot(building), reach = (lot?28:3) + (high - low) * 1.1, xs = ring.map(p => p.x), zs = ring.map(p => p.z); pads.push({ lot,ring, level: (low + high) / 2, reach, x0: Math.min(...xs) - reach, x1: Math.max(...xs) + reach, z0: Math.min(...zs) - reach, z1: Math.max(...zs) + reach });
  }
  if (!pads.length&&!use) return 0;
  const lots=new Uint8Array(positions.length/3);
  const cells = new Map<string, typeof pads>(), size = 64; for (const pad of pads) for (let a = Math.floor(pad.x0 / size); a <= Math.floor(pad.x1 / size); a++) for (let b = Math.floor(pad.z0 / size); b <= Math.floor(pad.z1 / size); b++) { const list = cells.get(`${a},${b}`); if (list) list.push(pad); else cells.set(`${a},${b}`, [pad]); }
  const paved = pavement ? pavedSquares(pavement, anchor) : null;
  const near = roadside(route, Math.max(0, interval[0] - 300), Math.min(route.length, interval[1] + 300)); let moved = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]!, z = positions[i + 2]!, here = cells.get(`${Math.floor(x / size)},${Math.floor(z / size)}`); const kind=use?.at(x+anchor.x,z+anchor.z);
    const lot=pavedLot(kind);
    if(strict&&(kind===LAND.water||kind===LAND.street||kind===LAND.rail||use?.waterWithin(x+anchor.x,z+anchor.z,1.5)))continue;
    if(lot)lots[i/3]=1;
    if(!here&&!lot)continue;
    let most = 0, sum = 0, levels = 0;
    for (const pad of here??[]) { if (x < pad.x0 || x > pad.x1 || z < pad.z0 || z > pad.z1) continue; const away = insideRing(pad.ring, x, z) ? 0 : ringDistance(pad.ring, x, z), share = Math.min(1, Math.max(0, 1 - (away - (pad.lot?24:2)) / (pad.reach - (pad.lot?24:2)))); if (share > 0) { most = Math.max(most, share); sum += share * share; levels += share * share * pad.level; } }
    if (!most&&!lot) continue;
    const { beyond, chainage, lateral } = near(x + anchor.x, z + anchor.z);
    // Ramps, crossroads and fuel stations keep the ground that was graded for them.
    if (insideInterchangeArea(route, chainage, lateral, 2) || onStationGround(route, chainage, lateral, 6) || nearHighwayStructure(route, x + anchor.x, z + anchor.z, 2) || paved?.has(squareKey(x, z))) continue;
    const keep = Math.min(1, Math.max(0, (beyond - 1) / 9)) * Math.min(1, Math.max(0, Math.min(chainage - interval[0], interval[1] - chainage) / 25));
    if(lot&&keep===1)lots[i/3]=2;
    if(strict&&most&&keep===1&&here?.some(p=>p.lot&&insideRing(p.ring,x,z)))lots[i/3]=2;
    if (most&&keep > 0) { positions[i + 1]! += (levels / sum - positions[i + 1]!) * most * keep; moved++; }
  }
  if(lots.includes(1)||lots.includes(2))terrain.mesh.lotSlope=gradeLots(positions,terrain.mesh.indices,lots,strict||trials.lots==='b');
  return moved;
}
function ringDistance(ring: readonly { x: number; z: number }[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) { const a = ring[i]!, b = ring[(i + 1) % ring.length]!, dx = b.x - a.x, dz = b.z - a.z, d2 = dx * dx + dz * dz, t = d2 > 0 ? Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / d2)) : 0; best = Math.min(best, Math.hypot(x - a.x - dx * t, z - a.z - dz * t)); }
  return best;
}

/** Towns let the banks of the highway grow over: a belt of trees and brush between the road and the streets, with gaps. */
const BELT_LAND: ReadonlySet<number> = new Set([LAND.none, LAND.residential, LAND.commercial, LAND.industrial, LAND.lawn, LAND.civic, LAND.scrub, LAND.grassland]);
const BELT_FROM_M = 10, BELT_TO_M = 40, BELT_SHARE: Partial<Record<Region, number>> = { 'north-shore': .85, metro: .72, valley: .34, 'valley-east': .4 };
function inBelt(region: Region, x: number, z: number): boolean { return reliefNoise(x + 5000, z - 2000, 210) < beltShare(region); }
const beltShare = (region: Region) => { const share = BELT_SHARE[region] ?? 0; return share && .3 + .4 * share; };
/** On the pavement of a ramp or crossroad, or within `margin` metres of it: the banks between the ramps are free. */
function nearRampPavement(route: WorldRoute, chainage: number, lateral: number, margin: number): boolean {
  for (const a of [0, -margin, margin]) for (const b of [0, -margin, margin]) if (onInterchangePavement(route, chainage + a, lateral + b)) return true;
  return false;
}
/** Land the map leaves blank in the mountains is forest, with clearings. */
function wildWood(region: Region, x: number, z: number): boolean { const { wild } = FOREST[region]; return wild > .3 && reliefNoise(x - 3000, z + 7000, 130) < .28 + .5 * wild; }

const isWood = (kind: number) => kind === LAND.wood || kind === LAND.coniferWood || kind === LAND.broadleafWood;
/** Whether trees fill this ground beside the road: a mapped wood, blank land in the mountains, or the grown-over banks of a town (as far as BELT_TO_M). */
export function woodedAt(use: LandUse, home: Region, x: number, z: number): 'wood' | 'belt' | null {
  const kind = use.at(x, z), region = use.region(x, z) ?? home;
  if (isWood(kind) || (kind === LAND.none && wildWood(region, x, z))) return 'wood';
  return BELT_LAND.has(kind) && inBelt(region, x, z) ? 'belt' : null;
}

/**
 * The tallest tree that may stand here: under a high bridge the woods end below its deck, as they are kept there.
 * No limit away from bridges, or where the deck lies near the ground.
 */
function treeRoomM(route: WorldRoute, chainage: number, beyond: number, groundY: number, seaY = -Infinity): number {
  if (groundY < seaY + SHORE_RISE_M) return 0;
  if (beyond > BRIDGE_SIDE_M) return Infinity;
  const road = route.sample(chainage), high = road.y - groundY;
  return road.structure === 'bridge' && high > 8 ? high - 3 : Infinity;
}
const BRIDGE_SIDE_M = 90, SHORE_RISE_M = .8, SEA_TO_M = 40_000;
/** Height of the sea at a point beside a stretch of the coast's highway, for land the map leaves blank because it is sea. */
function seaLevel(route: WorldRoute, fromM: number): ((x: number, z: number) => number) | null {
  const sea = fromM < SEA_TO_M && waterCrossingsFor(route.id).find(crossing => crossing.tone === 'sea'); if (!sea) return null;
  const plane = waterPlane(sea, route, route.frame); return (x, z) => planeCoordinates(plane, x, z).y;
}

/** Trees of the near edge of a mapped wood: one to a step, out to where the cards alone are enough. */
const WOOD_TREE_STEP_M = 9.5, WOOD_FROM_M = 13, WOOD_TO_M = 72;
/**
 * Fills the mapped woods beside the road with trees, where the stretch's own planting leaves them thin.
 * They are drawn like the other roadside trees and counted in the same budget, from Medium up, but they are never solid:
 * how a car drives must not depend on them (they stand at least ten metres beyond the verge).
 */
export function growWoods(route: WorldRoute, terrain: { mesh: SurfaceMesh; anchor: Vec3 }, use: LandUse, buildings: readonly PlacedBuilding[], interval: readonly [number, number], raceOffsetM: number, joins: SectionJoins = {}): PlacedTree[] {
  if (TREES_BY_LOOK_M > 0) return [];
  const near = roadside(route, Math.max(0, interval[0] - 300), Math.min(route.length, interval[1] + 300)), sampler = ownGround(route, terrain, near, joins), { anchor } = terrain, { x0, x1, z0, z1 } = boundsAlong(route, interval, WOOD_TO_M + 40), home = regionAt((interval[0] + interval[1]) / 2 + raceOffsetM);
  const sea = seaLevel(route, interval[0]), planted = new Set((terrain.mesh.trees ?? []).map(tree => `${Math.round(tree.x / 7)},${Math.round(tree.z / 7)}`)), out: PlacedTree[] = [], step = WOOD_TREE_STEP_M;
  for (let a = Math.floor(x0 / step); a <= x1 / step; a++) for (let b = Math.floor(z0 / step); b <= z1 / step; b++) {
    const x = (a + .12 + .76 * landHash(a, b, 61)) * step, z = (b + .12 + .76 * landHash(a, b, 62)) * step, kind = use.at(x, z);
    if(use.disturbance(x,z)>0)continue;
    const wood = isWood(kind), ground = woodedAt(use, home, x, z); if (!ground) continue;
    if (use.waterWithin(x, z, SHORE_M) || planted.has(`${Math.round(x / 7)},${Math.round(z / 7)}`)) continue;
    const { beyond, chainage, lateral } = near(x, z); const belt = !wood && BELT_SHARE[use.region(x, z) ?? home] !== undefined;
    if (beyond < (belt ? BELT_FROM_M : WOOD_FROM_M) || beyond > (belt ? BELT_TO_M : WOOD_TO_M)) continue;
    const at = sampler.sample(x - anchor.x, z - anchor.z); if (!at || at.normal.y < .72) continue;
    if (nearBuilding(buildings, x, z, 4) || (belt ? nearRampPavement(route, chainage, lateral, 6) : insideInterchangeArea(route, chainage, lateral, 12)) || onStationGround(route, chainage, lateral, 6) || nearHighwayStructure(route, x, z, belt ? 2 : 8)) continue;
    const { conifer, leafy, leafyShare } = treeKinds(use.region(x, z) ?? home), broad = kind === LAND.broadleafWood || (kind !== LAND.coniferWood && landHash(a, b, 63) < leafyShare), list = broad ? leafy : conifer, speciesIndex = list[Math.floor(landHash(a, b, 64) * list.length)]!, species = FOLIAGE_SPECIES[speciesIndex]!, [low, high] = species.heightM;
    const room = treeRoomM(route, chainage, beyond, at.height + anchor.y, sea?.(x, z)); if (room < 6) continue;
    out.push({ x, y: at.height + anchor.y, z, station: chainage, side: lateral < 0 ? -1 : 1, offsetM: beyond, species: species.key as PlacedTree['species'], speciesIndex, heightM: Math.min(low + (high - low) * (landHash(a, b, 65) + landHash(a, b, 66)) / 2, room * (.8 + .2 * landHash(a, b, 69))), widthScale: .88 + landHash(a, b, 67) * .26, yaw: landHash(a, b, 68) * Math.PI * 2, grown: true });
  }
  return out;
}

/** Lamps of the highway itself stand this far apart, on the outside of each carriageway. */
const HIGHWAY_LAMP_STEP_M = 56;
export function highwayLamps(route: WorldRoute, [fromM, toM]: readonly [number, number]): { x: number; z: number; toRoadX: number; toRoadZ: number }[] {
  const out: { x: number; z: number; toRoadX: number; toRoadZ: number }[] = [];
  for (const [a, b] of HIGHWAY_LAMPS[route.id] ?? []) for (let n = Math.ceil(Math.max(a, fromM) / HIGHWAY_LAMP_STEP_M); n * HIGHWAY_LAMP_STEP_M < Math.min(b, toM, route.length); n++) {
    const s = n * HIGHWAY_LAMP_STEP_M, p = route.sample(s), c = Math.cos(p.heading), sn = Math.sin(p.heading); if (p.structure === 'tunnel' || p.structure === 'bridge') continue;
    // The verge edge lies ten metres beyond the pavement; the poles stand behind the shoulder.
    const both = route.hasOppositeCarriageway(s), sides: (readonly [-1 | 1, number])[] = [[1, vergeEdgeM(route, s, p.width, 1) - 4.5]];
    const west = both && westboundAt(route, s);
    if (west) {
      // The post's foot is graded by land-things. Aim the arm across its own pavement.
      const off = west.centreM - west.vergeOuterM + 4.5, nx = Math.cos(west.heading), nz = -Math.sin(west.heading);
      if (west.structure === 'road') out.push({ x: west.x - nx * off, z: west.z - nz * off, toRoadX: nx, toRoadZ: nz });
    } else if (both || n % 2 === 0) sides.push([-1, vergeEdgeM(route, s, p.width, -1) - (both ? 1.5 : 4.5)]);
    for (const [side, off] of sides) out.push({ x: p.x + c * side * off, z: p.z - sn * side * off, toRoadX: -c * side, toRoadZ: sn * side });
  }
  return out;
}

const HIGHWAY_POLE_STEP_M = 48, HIGHWAY_POLE_GAP_M = 300;
/** The lines along the highway are planned this far past a tile, so that the next one plans the same ends. */
const LINE_PLAN_M = 900;
/** The poles of the lines that follow the highway, with one more at each end: the wires go on into the next tile. */
export function highwayPoles(route: WorldRoute, [fromM, toM]: readonly [number, number], anchor: Vec3): HighwayPole[] {
  const out: HighwayPole[] = [];
  for (const [a, b, side] of HIGHWAY_POLES[route.id] ?? []) {
    let first = true, last = -Infinity;
    for (let n = Math.max(Math.ceil(a / HIGHWAY_POLE_STEP_M), Math.floor(fromM / HIGHWAY_POLE_STEP_M) - 1); n * HIGHWAY_POLE_STEP_M < Math.min(b, toM + 2 * HIGHWAY_POLE_STEP_M, route.length); n++) {
      // A short bridge has the line go on beside it, from bank to bank.
      const s = n * HIGHWAY_POLE_STEP_M, p = route.sample(s); if (p.structure === 'tunnel' || p.structure === 'bridge' || route.hasOppositeCarriageway(s)) continue;
      first ||= s - last > HIGHWAY_POLE_GAP_M; last = s;
      const c = Math.cos(p.heading), sn = Math.sin(p.heading), off = side * (vergeEdgeM(route, s, p.width, side) - .8);
      out.push({ x: p.x + c * off, z: p.z - sn * off, roadY: p.y - anchor.y, dx: sn, dz: c, own: s >= fromM && s < toM, first }); first = false;
    }
  }
  return out;
}

/** Banff National Park fences the whole highway against wildlife, from the Alberta boundary on (race chainage, metres). */
export const GAME_FENCE_FROM_M = 874_994;
// A car crossing the wires must reach at least one breakable post.
const FENCE_STEP_M = 1.5, GAME_FENCE_OFF_M = 17, FARM_FENCE_OFF_M = 5;
/** Places of the fence along both sides of the highway: the game fence in Banff, and elsewhere where a farm or a town fences itself off. */
export function highwayFence(route: WorldRoute, [fromM, toM]: readonly [number, number], raceOffsetM: number): RoadFencePoint[] {
  const out: RoadFencePoint[] = [];
  for (const side of [-1, 1] as const) {
    let first = true, was = false;
    for (let n = Math.ceil(fromM / FENCE_STEP_M); n * FENCE_STEP_M <= Math.min(toM + FENCE_STEP_M, route.length); n++) {
      const s = n * FENCE_STEP_M, p = route.sample(s), game = s + raceOffsetM >= GAME_FENCE_FROM_M;
      if (p.structure === 'tunnel' || p.structure === 'bridge') { first = true; continue; }
      if (game !== was) { first = true; was = game; }
      const c = Math.cos(p.heading), sn = Math.sin(p.heading), off = side * (vergeEdgeM(route, s, p.width, side) + (game ? GAME_FENCE_OFF_M : FARM_FENCE_OFF_M));
      out.push({ x: p.x + c * off, z: p.z - sn * off, outX: c * side, outZ: -sn * side, game, first }); first = false;
    }
  }
  return out;
}

/** Own chainages where a section of the race road ends on another one, which draws its own land past there, at its own height. */
export interface SectionJoins { before?: number; after?: number }
/** The tile's ground, without what lies past a join: the other section draws its own land there, at its own height. */
function pastJoins(route: WorldRoute, near: ReturnType<typeof roadside>, joins: SectionJoins): ((x: number, z: number) => boolean) | undefined {
  const ends = ([[joins.before, -1], [joins.after, 1]] as const).flatMap(([at, sign]) => {
    if (at === undefined) return []; const p = route.sample(at); return [{ at, sign, x: p.x, z: p.z, sin: Math.sin(p.heading), cos: Math.cos(p.heading) }];
  });
  return ends.length ? (x, z) => ends.some(e => ((x - e.x) * e.sin + (z - e.z) * e.cos) * e.sign > 0 && Math.abs(near(x, z).chainage - e.at) < 200) : undefined;
}
/** The tile's ground, without what lies past a join. */
function ownGround(route: WorldRoute, { mesh, anchor }: { mesh: SurfaceMesh; anchor: Vec3 }, near: ReturnType<typeof roadside>, joins: SectionJoins): Pick<SurfaceSampler, 'sample' | 'sampleHeight'> {
  const all = new SurfaceSampler([mesh], 48), past = pastJoins(route, near, joins); if (!past) return all;
  return { sample: (x, z) => past(x + anchor.x, z + anchor.z) ? undefined : all.sample(x, z), sampleHeight: (x, z) => past(x + anchor.x, z + anchor.z) ? undefined : all.sampleHeight(x, z) };
}
type Mask = ((x: number, z: number) => boolean) | undefined;
function combinedMask(lanes: Mask, views: Mask) {
  return views && lanes ? (x: number, z: number) => views(x, z) || lanes(x, z) : views ?? lanes;
}
/** Takes away the trees that were planted past a join. */
export function clearPastJoins(route: WorldRoute, terrain: { mesh: SurfaceMesh }, trunks: SolidTrunk[], interval: readonly [number, number], joins: SectionJoins): SolidTrunk[] {
  const past = pastJoins(route, roadside(route, Math.max(0, interval[0] - 300), Math.min(route.length, interval[1] + 300)), joins);
  const bounds = boundsAlong(route, interval, LAND_REACH_M);
  const strip = combinedMask(servicePavement(route, bounds), landmarkViews(route, bounds));
  if (!past && !strip) return trunks;
  const excluded = (x: number, z: number) => past?.(x, z) || strip?.(x, z);
  terrain.mesh = { ...terrain.mesh, trees: terrain.mesh.trees?.filter(tree => !excluded(tree.x, tree.z)) }; return trunks.filter(trunk => !excluded(trunk.x, trunk.z));
}

/** On a ramp, a fuel station, a building or a structure of the highway, or within a margin of one. */
export function takenBeside(route: WorldRoute, near: ReturnType<typeof roadside>, buildings: readonly PlacedBuilding[]): (x: number, z: number, margin?: number, banks?: boolean) => boolean {
  return (x, z, margin = 6, banks = false) => {
    const { chainage, lateral } = near(x, z);
    return nearBuilding(buildings, x, z, margin) || (banks ? nearRampPavement(route, chainage, lateral, 3) : insideInterchangeArea(route, chainage, lateral, 14)) || onStationGround(route, chainage, lateral, 10) || nearHighwayStructure(route, x, z, 12);
  };
}
const aboveAnchor = (low: ReturnType<typeof lowWireBeside>, anchor: Readonly<Vec3>) => (x: number, y: number, z: number) => low(x, y + anchor.y, z);
/** What the power lines ask of the road: the same answers for every tile. */
export function wholeRoad(route: WorldRoute, anchor: Readonly<Vec3>) {
  const whole = besideRoute(route); return { beyondVerge: (x: number, z: number) => whole(x, z).beyond, clearing: clearingBeside(route, whole), lowWire: aboveAnchor(lowWireBeside(route, whole), anchor) };
}
/** The poles along the highway for the plan of a tile's lines. */
export const plannedPoles = (route: WorldRoute, [fromM, toM]: readonly [number, number], anchor: Vec3): HighwayPole[] => highwayPoles(route, [fromM - LINE_PLAN_M, toM + LINE_PLAN_M], anchor);

export function growLand(...args:Parameters<typeof landSteps>){for(const _ of landSteps(...args)){/* synchronous caller */}}
export async function growLandPasses(...args:Parameters<typeof landSteps>){
  for(const _ of landSteps(...args)){
    await new Promise<void>(resolve=>setTimeout(resolve,0));
    args[8]?.throwIfAborted();
  }
}
function* landSteps(route: WorldRoute, terrain: { mesh: SurfaceMesh; anchor: Vec3 }, use: LandUse, buildings: readonly PlacedBuilding[], interval: readonly [number, number], raceOffsetM: number, joins: SectionJoins = {}, lines?: { readonly book: LineBook; readonly sheet: LineSheet },signal?:AbortSignal):Generator<void> {
  const near = roadside(route, Math.max(0, interval[0] - 500), Math.min(route.length, interval[1] + 500));
  const sampler = ownGround(route, terrain, near, joins), bounds = boundsAlong(route, interval, LAND_REACH_M), region = regionAt((interval[0] + interval[1]) / 2 + raceOffsetM);
  const sea = seaLevel(route, interval[0]);
  const service = servicePavement(route, bounds), views = landmarkViews(route, bounds), forest = terrain.mesh.forest;
  const excluded = combinedMask(service, views);
  if (excluded && terrain.mesh.trees) terrain.mesh.trees = terrain.mesh.trees.filter(t => !excluded(t.x, t.z));
  if (excluded && forest) {
    const clear: number[] = [];
    for (let i=0; i<forest.length; i+=5) if (!excluded(forest[i]!,forest[i+2]!)) clear.push(forest[i]!,forest[i+1]!,forest[i+2]!,forest[i+3]!,forest[i+4]!);
    terrain.mesh = { ...terrain.mesh, forest: Float32Array.from(clear) };
  }
  const free = takenBeside(route, near, buildings), taken = (x: number, z: number, margin = 6, banks = false) => !!excluded?.(x, z) || free(x, z, margin, banks);
  terrain.mesh.things = buildThings({ route, interval, routeId: route.id, ...(lines ? { lines } : {}), past: pastJoins(route, near, joins), plan: wholeRoad(route, terrain.anchor), ...(service ? { serviceLane: service } : {}), buildings, cells: use.cells, use, region, sampler, anchor: terrain.anchor, bounds, beyondVerge: (x, z) => near(x, z).beyond, taken: (x, z) => taken(x, z, 7), clearing: clearingBeside(route, near), lowWire: aboveAnchor(lowWireBeside(route, near), terrain.anchor), railDeck: (deck => (x: number, z: number) => { const d = deck(x, z); return d && { ...d, y: d.y - terrain.anchor.y }; })(railDeckBeside(route, near)), built: (x, z) => { const { chainage, lateral } = near(x, z); return nearBuilding(buildings, x, z, 2) || onStationGround(route, chainage, lateral, 4) || nearHighwayStructure(route, x, z, 2); },
    toRoad: (x, z) => { const { chainage, lateral } = near(x, z), heading = route.sample(chainage).heading, side = lateral < 0 ? 1 : -1; return { x: Math.cos(heading) * side, z: -Math.sin(heading) * side }; },
    highwayLamps: highwayLamps(route, interval), highwayPoles: plannedPoles(route, interval, terrain.anchor), roadFence: highwayFence(route, interval, raceOffsetM),
    ...(interval[0] < 1 && raceOffsetM < 1 ? { own: (out: ThingBuilder) => buildFerryTerminal(route, terrain.anchor, out) } : {}) });
  const close: number[] = [];
  const clock=signal&&tileClocks.get(signal);
  clock?.mark('furniture');
  const drive=onDriveway(driveways({use,buildings,beyondVerge:(x,z)=>near(x,z).beyond}));
  const scatter:import('../world/land-scatter').ScatterInput={
    route,
    close,
    use, region, sampler, anchor: terrain.anchor, bounds,
    beyondVerge: (x, z) => near(x, z).beyond,
    taken: (x, z) => taken(x, z) || drive(x, z),
    bushTaken: (x, z) => taken(x, z, 3, true) || drive(x, z),
    room: (x, z, groundY) => { const { chainage, beyond } = near(x, z); return treeRoomM(route, chainage, beyond, groundY, sea?.(x, z)); },
    trees: terrain.mesh.trees ?? [], cardWidthM: species => FOLIAGE_SPECIES[species]!.cardWidthM, broadleaf: species => FOLIAGE_SPECIES[species]!.kind === 'broadleaf',
  };
  if(pack4.tiles==='b'){
    const nearCards=scatterLand({...scatter,pass:'near'});
    terrain.mesh.cards=nearCards;
    clock?.mark('cards/near');
    yield;
    if(clock){
      // Terrain is later bent and moved in place. Keep an immutable source
      // for the distant sampler and let the frame hooks move only its output.
      const source={anchor:scatter.anchor,mesh:{...terrain.mesh,positions:terrain.mesh.positions.slice()}};
      const farInput={...scatter,sampler:ownGround(route,source,near,joins)};
      delete farInput.close;
      distantPasses.set(terrain.mesh.positions,new DistantPass(()=>scatterLand({...farInput,pass:'far'}),()=>scatterDistant(farInput)));
    }else{
    const far=scatterLand({...scatter,pass:'far'});
    terrain.mesh.cards=nearCards.concat(far);
    }
  }else{terrain.mesh.cards=scatterLand(scatter);clock?.mark('cards');}
  // In the section's frame, and indexed by place when the tile has been moved to where it stands (world-streaming-pilot.ts).
  const { solids } = terrain.mesh.things, { anchor } = terrain;
  terrain.mesh.solids = { close: Float32Array.from(close), things: moveThings(solids, (x, y, z) => ({ x: x + anchor.x, y: y + anchor.y, z: z + anchor.z })) };
}

/** Shape the ground under service lanes against the local highway grade.
 * Never move a highway vertex or grade a stream bank, ramp or station. */
function gradeStops(
  route: WorldRoute,
  terrain: { mesh: SurfaceMesh; anchor: Vec3 },
  use: LandUse,
  interval: readonly [number, number],
  near: ReturnType<typeof roadside>,
) {
  const {
    anchor,
    mesh: { positions },
  } = terrain;
  const bounds = boundsAlong(route, interval, 650);
  const work = new Map<number, number>();
  for (const id of shoulderLots) {
    const path = LANES[id]!;
    const local = ([lat, lon, height]: number[]) => route.frame.toLocal({ lat: lat!, lon: lon!, height: height! });
    const first = local(path[0]!);
    if (!touchesStop(path.map(local),bounds,22)) continue;
    let a = first;
    for (const point of path.slice(1)) {
      const b = local(point),
        dx = b.x - a.x,
        dz = b.z - a.z,
        len = dx * dx + dz * dz;
      for (let i = 0; i < positions.length; i += 3) {
        const x = positions[i]! + anchor.x - a.x,
          z = positions[i + 2]! + anchor.z - a.z;
        if (Math.abs(x) > Math.abs(dx) + 22 || Math.abs(z) > Math.abs(dz) + 22) continue;
        const t = Math.max(0, Math.min(1, (x * dx + z * dz) / len)),
          r = Math.hypot(x - t * dx, z - t * dz);
        if (r < 22) work.set(i, Math.min(work.get(i) ?? Infinity, r));
      }
      a = b;
    }
  }
  for (const [i, r] of work) {
    const x = positions[i]! + anchor.x,
      z = positions[i + 2]! + anchor.z;
    const { chainage: s, lateral } = near(x, z);
    if (
      s < 0 ||
      s > route.length ||
      use.waterWithin(x, z, 3) ||
      onInterchangePavement(route, s, lateral) ||
      onStationGround(route, s, lateral, 5)
    )
      continue;
    const road = route.sample(s);
    if (road.structure === 'bridge' || road.structure === 'tunnel') continue;
    const side = lateral < 0 ? -1 : 1;
    const edge = highwaySide(route, s, side);
    const offset = (lateral - edge.verge) * side;
    if (offset < 0.25) continue;
    const w = Math.min(1, (22 - r) / 8);
    const y = road.y + levelAcross(route, s, road.heading) * lateral - anchor.y - 0.08;
    positions[i + 1]! += (y - positions[i + 1]!) * w;
  }
}

/** Break only outside guardrails where a mapped service strip meets the
 * shoulder. The highway generator still owns the taper and solid end caps.
 * A strip that stays tangent to the shoulder needs clearance along that run. */
export function stopOpenings(route: WorldRoute, bounds: ReturnType<typeof boundsAlong>) {
  const spans: { side: 0 | 1; fromM: number; toM: number }[] = [];
  for (const [id, side] of [
    [299549073, -1],
    [584166717, 1],
  ] as const) {
    const points = LANES[id]!;
    const local = ([lat, lon, height]: number[]) => route.frame.toLocal({ lat: lat!, lon: lon!, height: height! });
    let a = local(points[0]!);
    if (!touchesStop(points.map(local),bounds,stripHalfWidth(id)+1)) continue;
    const margin = stripHalfWidth(id) + 1;
    for (const point of points.slice(1)) {
      const b = local(point),
        dx = b.x - a.x,
        dz = b.z - a.z,
        steps = Math.ceil(Math.hypot(dx, dz) / 2);
      for (let i = 0; i < steps; i++) {
        const q = route.project(a.x + (dx * i) / steps, a.z + (dz * i) / steps);
        if (q.lateral * side <= 0) continue;
        if (
          q.distance > 45 ||
          q.sample.structure === 'bridge' ||
          q.sample.structure === 'tunnel' ||
          (side < 0 && route.hasOppositeCarriageway(q.chainage))
        )
          continue;
        const edge = highwaySide(route, q.chainage, side);
        if (Math.abs(q.lateral - edge.verge) > margin) continue;
        // The barrier nose projects 4 m beyond the last intact row.
        const fromM = Math.max(0, q.chainage - 6),
          toM = Math.min(route.length, q.chainage + 6);
        if (
          [fromM, toM].some((s) => {
            const { structure } = route.sample(s);
            return structure === 'bridge' || structure === 'tunnel';
          })
        )
          continue;
        const previous = spans.at(-1);
        if (previous && previous.side === (side > 0 ? 1 : 0) && previous.toM >= fromM && previous.fromM <= toM) {
          previous.fromM = Math.min(previous.fromM, fromM);
          previous.toM = Math.max(previous.toM, toM);
        } else spans.push({ side: side > 0 ? 1 : 0, fromM, toM });
      }
      a = b;
    }
  }
  return spans;
}

export function isPavedLot(b:{land?:string;use?:string}){
  return /^(commercial|industrial|parking|retail|warehouse|supermarket|mall|shop)$/.test(b.land??'')||
    /^(commercial|industrial|parking|retail|warehouse|supermarket|mall|shop)$/.test(b.use??'');
}
