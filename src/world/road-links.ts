import { mappedDeckSides } from './directional-bridges';
import {isBurnabyLakeOverpass} from './burnaby-overpass';
import {bridgeHollows} from './link-support';
import {blockedBay,clearReturns,widenSpans} from "./bridge-return";
import {trials} from "../trials/pack-3";
import {bendProfile,fitProfile,rideCost} from "./link-profile";
/**
 * Real ramps, crossroads and overpasses: every road that leaves, joins, crosses over or passes
 * under Highway 1, along its mapped line (loops, flyovers and skewed crossings included). The
 * lines, lanes and bridges come from OpenStreetMap through scripts/road-links.mjs; this module
 * fits them to the highway as the game draws it and works out their heights.
 *
 * - The game's highway is not exactly where the real one is: one carriageway follows the
 *   National Road Network line and the other is mirrored across the median. Each mapped point
 *   moves sideways with the edge of the carriageway on its side (`fit`), fully beside the
 *   highway and not at all from FIT_REACH_M out, so ramps keep their shape and meet the pavement.
 * - A ramp's end at the highway is drawn the way BC paints it: a taper, a parallel lane and the
 *   gore. From where its mapped line leaves the through lanes it follows that line.
 * - Heights follow the land, within the grade a road or ramp can have, and clear what passes
 *   over and under (`solveHeights`).
 * Everything is worked out from the route and the data alone, so neighbouring streamed tiles
 * build matching pieces. src/world/road-link-meshes.ts makes the surfaces.
 */
import { crossSection, openingSection, undividedSection } from './carriageway';
import { oppositeAt } from './medians';
import { westboundProfile, westRise } from './westbound';
import { OPPOSITE_CROSSFALL, VERGE_M } from './corridor-grading';
import { coveredSpans, TWIN_PORTAL_TOP_M } from './highway-structures';
import { carriagewayEdge, frameAt, SHOULDER_SURFACE_RISE_M } from './interchanges';

import { roadLinkData } from './road-link-data';
import { ROAD_SURFACE_RISE_M } from './road-surface';
import type { WorldRoute } from './route';
import { TUNNEL_CROWN_M, tunnelSpans } from './tunnel-lining';
import { roadBeyond, runOn } from './road-beyond';
import { ferryLot } from './ferry-terminal';
import { servicePavement } from './service-pavement';
import { flatM } from './flat';
import type {SourceLaneTransfer} from './lane-survey';
import {ir17RoadGround} from './ir17-road-ground';

export type LinkCarriageway = 'with' | 'against';
export type LinkKind = 'ramp' | 'road' | 'path' | 'rail';
export interface RoadLinkSpec {
  median?: boolean;
  /** Source-derived highway stations of a collector lane on the same major bridge. */
  sharedDeck?: ReadonlyArray<readonly [number,number]>;
  /** Source-restricted service link, not a host for regular collector lanes. */
  restrictedAccess?:true;
  /** Dedicated mapped path on the outside of the shared bridge deck. */
  sharedDeckPath?: boolean;
  id: string;
  kind: LinkKind;
  name?: string;
  /** Lanes in total, and whether they all run from the first point to the last. */
  lanes: number;
  /** Source OSM lane counts on a shared-deck collector, by distance along the source link and way ID. */
  laneBands?: ReadonlyArray<readonly [fromM:number,toM:number,lanes:number,wayId:number]>;
  oneway: boolean;
  /** [latitude, longitude, height of the land in the route's own heights], in the direction of travel. */
  points: ReadonlyArray<readonly [number, number, number]>;
  /** Carriageway the link leaves (its first point) or joins (its last). */
  leaves?: LinkCarriageway;
  joins?: LinkCarriageway;
  /** Links its first and last points lie on. */
  /** The end at which a road meets the highway itself, at a junction on the level. */
  meets?: 'start' | 'end';
  startsOn?: string;
  endsOn?: string;
  /** Stretches on bridges, in metres along the points. */
  bridges?: ReadonlyArray<readonly [number, number]>;
  /** Order of roads that cross: a higher one passes over. */
  level: number;
  /** Exit number on the ramp's own gore sign, where it leaves the highway. */
  exit?: string;
  /** A lane, drive or back street: no lines are painted on it. */
  plain?: true;
  /** Half the width it is painted with on the ground beyond its first and last point, where the map takes it on: it narrows to that. */
  goesOn?: readonly [number, number];
  /** Length of the parallel lane beside the through lanes, where it is known. */
  parallelM?: number;
  /** Modelled transfer length anchored to connected OSM carriageway/collector nodes. */
  sourceLeaves?:SourceLaneTransfer;
  sourceJoins?:SourceLaneTransfer;
}
/** The lane width of a reconstructed collector, not the chain's median lane count. The
 * boundary distance comes from the source way; taper lengths are modelled, not surveyed. */
export function linkLaneWidthAt(spec:RoadLinkSpec,sourceU:number):number {
 const bands=spec.laneBands;if(!bands?.length)return spec.lanes*LINK_LANE_M;
 const transition=40;let lanes=bands[0]![2];
 for(let i=1;i<bands.length;i++){
  const prev=bands[i-1]!,next=bands[i]!,boundary=(prev[1]+next[0])/2;
  const half=Math.min(transition,Math.max(1,(prev[1]-prev[0])/2),Math.max(1,(next[1]-next[0])/2));
  if(sourceU<boundary-half)break;
  if(sourceU<=boundary+half){const t=Math.max(0,Math.min(1,(sourceU-boundary+half)/(2*half)));return (prev[2]+(next[2]-prev[2])*t*t*(3-2*t))*LINK_LANE_M;}
  lanes=next[2];
 }
 return lanes*LINK_LANE_M;
}
export interface RoadLinkGroup {
  id: string;
  /** Exit number as signed; empty for a crossing without ramps. */
  exit: string;
  name: string;
  /** Chainage range that holds every point of the group. */
  fromM: number;
  toM: number;
  /** Outside lane edges of the real carriageways: [chainage, left, right], lateral from the route line. Empty where the whole route's (RoadLinkData.edges) hold them. */
  edges: RoadEdges;
  links: readonly RoadLinkSpec[];
  /** Worked out when the data is built, so that nothing has to plan the whole route for them: where links pass over the highway, and room for the gore signs. */
  over?: readonly number[];
  noses?: readonly LinkNose[];
  /** Conservative source-profile horizontal pavement bounds, including path landing carry-on; null for an empty group. */
  bounds?:readonly [number,number,number,number]|null;
}
/** Room for a sign between the highway and an exit ramp: exit number, chainage, place across the road, on the other carriageway. */
export type LinkNose = readonly [exit: string, s: number, lateral: number, against: boolean];
/** The room a gore sign needs, metres: its panel for a three-figure exit and 0.6 m clear on each side. */
export const GORE_SIGN_ROOM_M = 2.7;
export type RoadEdges = ReadonlyArray<readonly [number, number, number]>;
export interface RoadLinkData { routeId: string; licence: string; source: string; groups: readonly RoadLinkGroup[];
  /** Exact station and sign metadata from this verified route and fitting profile. */
  precomputed?:{packageSha256:string;roads:string;ends:string}; /** Outside lane edges of the real highway along the whole route, as `RoadLinkGroup.edges`. */ edges?: RoadEdges }

export type P3 = [number, number, number];
/** One cross-section of a link. Offsets are from (x, z) along the right-hand normal (nx, nz) of travel. */
export interface LinkRow {
  /** Distance along the link. */
  u: number;
  x: number; z: number; nx: number; nz: number;
  /** Pavement height at the origin and its rise per metre to the right. */
  y: number; tilt: number;
  /** Pavement edges and lane edges. */
  left: number; right: number; laneLeft: number; laneRight: number;
  /** Chainage of the highway beside it. */
  s: number;
  bridge: boolean;
  /** Inside edge of a shared-deck path, protected by the adjacent road parapet. */
  sharedPathInner?:1|-1;
  /** Runs beside the through lanes: before the gore's nose, where the two pavements touch. */
  beside: boolean;
  median?: boolean;
  /** The edge lies on another road (a mouth, a merge) or on the highway: no paint and no verge. */
  hideLeft: boolean; hideRight: boolean; hideAll: boolean;
}
export interface HighwayEnd {
  median?: boolean;
  carriageway: LinkCarriageway;
  /** Chainages of the taper's start, the full-width lane's start, the gore and the nose. */
  taperM: number; parallelM: number; goreM: number; noseM: number;
  /** Full mapped mainline block including the lane transferred to this link. */
  sourceCombinedWidthM?:number;
}
export interface LinkPlan {
  spec: RoadLinkSpec;
  rows: LinkRow[];
  /** The ends at the highway; an exit's `leaves`, an entry's `joins`. */
  leaves?: HighwayEnd; joins?: HighwayEnd;
  /** Steepest grade, for reports and tests. */
  grade: number;
  fromM: number; toM: number;
}
export interface GroupPlan { spec: RoadLinkGroup; links: LinkPlan[]; fromM: number; toM: number }

export const LINK_LANE_M = 3.6;
const LEFT_SHOULDER_M = 1, RIGHT_SHOULDER_M = 2.2, ROAD_SHOULDER_M = 1.2;
const TAPER_M = 75, EXIT_LANE_M = 110, ENTRY_LANE_M = 200;
/** Gap between the highway's pavement and the ramp's where the two part. */
const NOSE_GAP_M = 2.5;
/** So far from its end a link lies on the road it joins there; anywhere else that road is one like any other. */
const HOST_END_M = 60;
const FIT_FULL_M = 70, FIT_REACH_M = 320;
const ROW_M = 5;
/** A short road may climb this steeply out from under the highway before the road that it comes up to is lowered for it. */
const DIVE_GRADE = .11;
const MAX_GRADE: Record<LinkKind, number> = { ramp: .07, road: .065, path: .1, rail: .02 };
/** Clear height over a road, and the depth of a link's own deck. */
export const LINK_CLEARANCE_M = 5.2;
export const LINK_DECK_M: Record<LinkKind, number> = { ramp: 1.3, road: 1.3, path: .8, rail: 1.8 };
/** Depth of the highway's own bridges, from its pavement to their underside. */
const HIGHWAY_DECK_M = 1.8;
/** Two pavements closer in height than this are one road surface. */
const SAME_LEVEL_M = 1.6;

export function roadLinkGroups(route: Pick<WorldRoute, 'id'>): readonly RoadLinkGroup[] { return roadLinkData(route.id)?.groups ?? []; }
export function hasRoadLinks(route: Pick<WorldRoute, 'id'>): boolean { return roadLinkGroups(route).length > 0; }
/** Actual fitted cross-section of a mapped collector on a shared bridge.
 * It uses existing link rows, not an independently shifted line. */
export function sharedCollectorRowAt(route:WorldRoute,s:number,side:1|-1):LinkRow|undefined{
 return collectorRowIn(route,s,side,linkPlans(route,s-10,s+10).flatMap(g=>g.links),true);
}
export function collectorRowIn(route:WorldRoute,s:number,side:1|-1,links:readonly Pick<LinkPlan,'spec'|'rows'>[],requireBridge:boolean):LinkRow|undefined{
 const f=frameAt(route,s);let result:LinkRow|undefined,outer=-Infinity;
 for(const link of links){
  if(link.spec.kind==='path'||!link.spec.sharedDeck?.some(([a,b])=>s>=a&&s<=b))continue;
  for(let i=1;i<link.rows.length;i++){
   const a=link.rows[i-1]!,b=link.rows[i]!;if(requireBridge&&(!a.bridge||!b.bridge)||s<Math.min(a.s,b.s)||s>Math.max(a.s,b.s)||Math.abs(a.s-b.s)<.01)continue;
   const t=(s-a.s)/(b.s-a.s),mix=(x:number,y:number)=>x+(y-x)*t;
   const x=mix(a.x,b.x),z=mix(a.z,b.z),lateral=((x-f.x)*f.nx+(z-f.z)*f.nz)*side;if(lateral<=0||lateral<=outer)continue;
   const nx=mix(a.nx,b.nx),nz=mix(a.nz,b.nz),n=Math.hypot(nx,nz)||1;
   result={...a,x,z,s,u:mix(a.u,b.u),nx:nx/n,nz:nz/n,y:mix(a.y,b.y),tilt:mix(a.tilt,b.tilt),left:mix(a.left,b.left),right:mix(a.right,b.right),laneLeft:mix(a.laneLeft,b.laneLeft),laneRight:mix(a.laneRight,b.laneRight)};
   outer=lateral;
  }
 }
 return result;
}
/** A modeled outboard cable bucket at the outer collector edge. */
export function sharedCollectorOuterPoint(route:WorldRoute,s:number,side:1|-1,offset=1.3,lift=.9):P3|undefined{
 const row=sharedCollectorRowAt(route,s,side);if(!row)return;
 const f=frameAt(route,s),out=(row.nx*f.nx+row.nz*f.nz)*side;
 return linkPoint(row,out>=0?row.right+offset:row.left-offset,lift);
}

const landed = new WeakSet<GroupPlan>();
const cache = new WeakMap<WorldRoute, Map<RoadLinkGroup, GroupPlan>>();
/** A group can be built without forcing every other group in a tile to
 * solve. Keep the same path landing and terminal-runout semantics. */
function builtLinkGroup(route:WorldRoute,group:RoadLinkGroup):GroupPlan{
 let made=cache.get(route);if(!made)cache.set(route,made=new Map());
 let result=made.get(group);if(!result){made.set(group,result=planGroup(route,group));if(group.toM>=route.length-40)runOn(route,result);}
 return result;
}
function landedLinkGroup(route:WorldRoute,group:RoadLinkGroup):GroupPlan{
 const plan=builtLinkGroup(route,group);
    if (!landed.has(plan)) {
      landed.add(plan);
      for (const path of plan.links) if (path.spec.kind === 'path') {
        // A kerb can overlap a street in a different group once its lanes
        // are widened. Look up the finished decks without recursive planning.
        for (const sign of [-1, 1]) {
          const tip = path.rows.at(sign < 0 ? 0 : -1)!;
          if (tip.hideAll || (sign < 0 ? path.spec.startsOn : path.spec.endsOn)) continue;
          const hosts = roadLinkGroups(route).filter(g => g.fromM >= 0 && g.fromM <= route.length && g.fromM < tip.s + 400 && g.toM > tip.s - 400)
            .map(g => groupIndex(builtLinkGroup(route,g)));
          const hits = (x: number, z: number, margin: number) => hosts.flatMap(h => h.at(x, z, margin, path)).filter(h => h.plan.spec.kind !== 'path');
          const here = hits(tip.x, tip.z, .3);
          // At a shallow angle just one edge of the walk reaches the kerb.
          // Leave the full landing level with it so that the cap can stay
          // under the street instead of folding back over the walkway.
          const approaches = [here, ...[tip.left, tip.right].map(o => hits(tip.x + tip.nx * o, tip.z + tip.nz * o, 0))];
          const street = approaches.flat().find(h => h.plan.spec.kind === 'road' && Math.abs(h.y - tip.y) < 2.6);
          if (street && !tip.bridge) {
            const dy = street.y + .02 - tip.y, reach = Math.min(path.rows.at(-1)!.u / 2, 38);
            if (Math.abs(dy) < .12) continue;
            for (const r of path.rows) {
              const d = Math.abs(r.u - tip.u);
              if (d < reach && !r.bridge) r.y += dy * (1 - smooth(d / reach));
            }
          } else if (tip.bridge && here.some(h => h.y < tip.y - 4)) {
            // A mapped end directly above a lower lane needs an abutment
            // beyond the far shoulder. Never put a slope across that lane.
            const extra: LinkRow[] = [];
            for (let d = ROW_M; d <= 25; d += ROW_M) {
              const x = tip.x - sign * d * tip.nz, z = tip.z + sign * d * tip.nx;
              const at = route.project(x, z, tip.s, 120);
              if (Math.abs(at.lateral) < 25) break;
              // Keep the bank outside the shoulder and its run-out. Its near
              // corner can be closer to a skew ramp than the centreline.
              const bridge = [tip.left, tip.right, 0].some(o =>
                hosts.some(h => h.near(x + tip.nx * o, z + tip.nz * o, 14).some(hit => hit.plan.spec.kind !== 'path')));
              extra.push({ ...tip, x, z, s: at.chainage, u: tip.u + sign * d, bridge });
              if (bridge) continue;
              if (sign > 0) path.rows.push(...extra);
              else { path.rows.unshift(...extra.reverse()); for (const row of path.rows) row.u += d; }
              for (const row of extra) {
                plan.fromM = Math.min(plan.fromM, path.fromM = Math.min(path.fromM, row.s));
                plan.toM = Math.max(plan.toM, path.toM = Math.max(path.toM, row.s));
              }
              indexes.delete(plan);
              break;
            }
          }
        }
      }
    }
 return plan;
}
function groupReaches(route:WorldRoute,group:RoadLinkGroup,from:number,to:number):boolean{
 return !(group.toM+400<from||group.fromM-400>to||group.fromM<0||group.fromM>route.length);
}
/** Plans of the groups that reach into [from, to] (made when first asked for). */
export function linkPlans(route:WorldRoute,from=-Infinity,to=Infinity):GroupPlan[]{
 const out:GroupPlan[]=[];
 for(const group of roadLinkGroups(route)){
  if(!groupReaches(route,group,from,to))continue;
  const plan=landedLinkGroup(route,group);
    if (plan.toM >= from && plan.fromM <= to) out.push(plan);
  }
  const beyond = to >= route.length - 1 ? roadBeyond(route) : null; if (beyond) out.push(beyond);
  const ferry = from <= 1000 ? ferryLot(route) : null; if (ferry && ferry.toM >= from) out.push(ferry);
  return out;
}

/** Outside edges of the highway as drawn: lane edge line, paved edge and verge, on one side. */
export function highwaySide(route: WorldRoute, s: number, side: 1 | -1): HighwaySide {
  let known = sides.get(route); if (!known || known.size > 40_000) sides.set(route, known = new Map());
  const key = side > 0 ? s : -1 - s; let value = known.get(key); if (!value) known.set(key, value = sideAt(route, s, side));
  return value;
}
type HighwaySide = Readonly<{ line: number; paved: number; verge: number; height: number }>;
const sides = new WeakMap<WorldRoute, Map<number, HighwaySide>>();
function sideAt(route: WorldRoute, s: number, side: 1 | -1): HighwaySide {
  const f = frameAt(route, s);
  const share = route.dividedShare(s);
  if (side > 0 && share >= 1) return carriagewayEdge(route, s, 'with', f);
  if (side < 0 && route.hasOppositeCarriageway(s)) return carriagewayEdge(route, s, 'against', f);
  // Where a two-way road opens into a divided one it is drawn with the section between the two.
  const c = route.undividedAt(s) ? undividedSection(f.width) : share < 1 ? openingSection(f.width, share) : crossSection(f.width);
  return side > 0 ? { line: c.rightEdgeM, paved: c.pavedRightM, verge: c.vergeRightM, height: f.y + ROAD_SURFACE_RISE_M }
    : { line: c.leftEdgeM, paved: c.pavedLeftM, verge: c.vergeLeftM, height: f.y + ROAD_SURFACE_RISE_M };
}
/** Corners of a junction on the level: radius of a road's and of a lane's. A built road narrows to the painted one that takes it on over GOES_ON_M. */
const CORNER_M = 9, LANE_CORNER_M = 5.5, GOES_ON_M = 22;
/** Extra rows this close together carry the corners. */
const CORNER_ROW_M = 1.4;
const smooth = (t: number) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };

interface PathPoint { x: number; z: number; ground: number; s: number; d: number; sourceU?:number }
/** Chainage and lateral offset of a point, searched near `hint`. */
function locate(route: WorldRoute, x: number, z: number, hint: number, reach: number): { s: number; d: number } {
  const p = route.project(x, z, Math.max(0, Math.min(route.length, hint)), reach);
  return { s: p.chainage, d: p.lateral };
}

/** How far out a move fades: at least FIT_REACH_M, farther where it is long, so that streets are not squeezed together by more than a third. */
const reachOf = (shift: number) => Math.max(FIT_REACH_M - FIT_FULL_M, 5 * Math.abs(shift));
/**
 * How far sideways a mapped point moves: with the edge of the carriageway on its side, fully beside the highway and
 * not at all far from it. Everything taken from the map moves by this one rule (ramps and crossroads here; streets,
 * lots, houses, lamps and fences in scripts/surroundings/fit-land.ts and roadside-buildings.ts), so that all of it still fits together.
 */
export function sideShift(route: WorldRoute, e: RoadEdges, p: { s: number; d: number }): number {
  if (!e.length) return 0;
  let i = 1, j = e.length - 1; while (i < j) { const m = (i + j) >> 1; if (e[m]![0] < p.s) i = m + 1; else j = m; }
  const a = e[Math.max(0, i - 1)]!, b = e[Math.min(e.length - 1, i)]!, t = b[0] > a[0] ? Math.max(0, Math.min(1, (p.s - a[0]) / (b[0] - a[0]))) : 0;
  const left = a[1] + (b[1] - a[1]) * t, right = a[2] + (b[2] - a[2]) * t;
  const toLeft = highwaySide(route, p.s, -1).line - left, toRight = highwaySide(route, p.s, 1).line - right;
  if (p.d >= right) return toRight * (1 - smooth((p.d - right - FIT_FULL_M) / reachOf(toRight)));
  if (p.d <= left) return toLeft * (1 - smooth((left - p.d - FIT_FULL_M) / reachOf(toLeft)));
  return toLeft + (toRight - toLeft) * (p.d - left) / Math.max(1, right - left);
}
/** The same for any mapped place beside a route: where it stands beside the highway as drawn. `near` is a chainage near it. */
export function besideDrawnHighway(route: WorldRoute, x: number, z: number, near: number, reach = 900): { x: number; z: number; moved: number } {
  const edges = roadLinkData(route.id)?.edges; if (!edges?.length) return { x, z, moved: 0 };
  const at = locate(route, x, z, near, reach), moved = sideShift(route, edges, at); if (Math.abs(moved) < .05) return { x, z, moved: 0 };
  const f = frameAt(route, at.s); return { x: x + f.nx * moved, z: z + f.nz * moved, moved };
}
const fit = (route: WorldRoute, group: RoadLinkGroup, p: { s: number; d: number }) => sideShift(route, group.edges.length ? group.edges : roadLinkData(route.id)?.edges ?? [], p);

/** The link's line in the route's frame: fitted, evenly spaced and rounded. */
function pathOf(route: WorldRoute, group: RoadLinkGroup, spec: RoadLinkSpec): { points: PathPoint[]; scale: number } {
  const mid = (group.fromM + group.toM) / 2, reach = (group.toM - group.fromM) / 2 + 500;
  const raw = spec.points.map(([lat, lon, ground]) => { const p = route.frame.toLocal({ lat, lon, height: ground }); return { x: p.x, z: p.z, ground: p.y }; });
  let mapped = 0; for (let i = 1; i < raw.length; i++) mapped += flatM(raw[i]!.x - raw[i - 1]!.x, raw[i]!.z - raw[i - 1]!.z);
  const even = resample(raw, 3);
  // Mapped corners become curves; the ends stay where they are.
  const round = (passes: number) => { for (let k = 0; k < passes; k++) { const was = even.map(p => ({ ...p })); for (let i = 1; i < even.length - 1; i++) { const p = even[i]!, a = was[i - 1]!, b = was[i]!, c = was[i + 1]!; p.x = (a.x + 2 * b.x + c.x) / 4; p.z = (a.z + 2 * b.z + c.z) / 4; } } };
  round(24);
  let hint = mid;
  const points = even.map((p, i) => {
    const at = locate(route, p.x, p.z, hint, i ? 120 : reach); hint = at.s;
    const f = frameAt(route, at.s), move = fit(route, group, at);
    return { x: p.x + f.nx * move, z: p.z + f.nz * move, ground: p.ground, s: at.s, d: at.d + move,sourceU:spec.laneBands?p.u*(spec.laneBands.at(-1)![1]/Math.max(.001,mapped)):undefined };
  });
  let fitted = 0; for (let i = 1; i < points.length; i++) fitted += flatM(points[i]!.x - points[i - 1]!.x, points[i]!.z - points[i - 1]!.z);
  return { points, scale: mapped > 0 ? fitted / mapped : 1 };
}
function resample(raw: ReadonlyArray<{ x: number; z: number; ground: number }>, step: number): Array<{ x: number; z: number; ground: number; u:number }> {
  const at = [0]; for (let i = 1; i < raw.length; i++) at.push(at[i - 1]! + flatM(raw[i]!.x - raw[i - 1]!.x, raw[i]!.z - raw[i - 1]!.z));
  const total = at.at(-1)!, n = Math.max(1, Math.round(total / step)), out = [];
  for (let k = 0, i = 1; k <= n; k++) {
    const u = total * k / n; while (i < raw.length - 1 && at[i]! < u) i++;
    const a = raw[i - 1]!, b = raw[i]!, t = Math.max(0, Math.min(1, (u - at[i - 1]!) / Math.max(1e-6, at[i]! - at[i - 1]!)));
    out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, ground: a.ground + (b.ground - a.ground) * t,u });
  }
  return out;
}

/** A height the link must have, stay above or stay below over [from, to] of its length. */
export interface HeightRule { from: number; to: number; min?: number; max?: number }
/**
 * Heights along a link: the land, held inside the rules by a road that never climbs steeper than
 * `grade`, then rounded. Where the rules cannot be met at that grade it takes a steeper one.
 */
export function solveHeights(us: readonly number[], ground: readonly number[], rules: readonly HeightRule[], grade: number): { y: number[]; grade: number } {
  const n = us.length;
  for (let g = grade; ; g *= 1.12) {
    const lo = new Array<number>(n).fill(-Infinity), hi = new Array<number>(n).fill(Infinity);
    for (let i = 0; i < n; i++) for (const r of rules) {
      // A rule narrower than the spacing still holds at the nearest station.
      const half = Math.max(us[Math.min(n - 1, i + 1)]! - us[i]!, us[i]! - us[Math.max(0, i - 1)]!) / 2 + 1e-6;
      if (us[i]! < r.from - half || us[i]! > r.to + half) continue;
      if (r.min !== undefined) lo[i] = Math.max(lo[i]!, r.min);
      if (r.max !== undefined) hi[i] = Math.min(hi[i]!, r.max);
    }
    for (let i = 1; i < n; i++) { const d = g * (us[i]! - us[i - 1]!); lo[i] = Math.max(lo[i]!, lo[i - 1]! - d); hi[i] = Math.min(hi[i]!, hi[i - 1]! + d); }
    for (let i = n - 2; i >= 0; i--) { const d = g * (us[i + 1]! - us[i]!); lo[i] = Math.max(lo[i]!, lo[i + 1]! - d); hi[i] = Math.min(hi[i]!, hi[i + 1]! + d); }
    if (g < .3 && lo.some((v, i) => v > hi[i]! + .02)) continue;
    const clamp = (v: number, i: number) => lo[i]! > hi[i]! ? (lo[i]! + hi[i]!) / 2 : Math.max(lo[i]!, Math.min(hi[i]!, v));
    let y = ground.map((v, i) => clamp(v, i));
    // The land's own bumps go first (they may be steeper than a road), then the corners the rules left.
    for (let k = 0; k < 40; k++) { const was = y; y = was.map((v, i) => i === 0 || i === n - 1 ? v : clamp((was[i - 1]! + 2 * v + was[i + 1]!) / 4, i)); }
    for (let k = 0; k < 3; k++) {
      for (let i = 1; i < n; i++) { const d = g * (us[i]! - us[i - 1]!); y[i] = clamp(Math.max(y[i - 1]! - d, Math.min(y[i - 1]! + d, y[i]!)), i); }
      for (let i = n - 2; i >= 0; i--) { const d = g * (us[i + 1]! - us[i]!); y[i] = clamp(Math.max(y[i + 1]! - d, Math.min(y[i + 1]! + d, y[i]!)), i); }
    }
    for (let k = 0; k < 30; k++) { const was = y; y = was.map((v, i) => i === 0 || i === n - 1 ? v : clamp((was[i - 1]! + 2 * v + was[i + 1]!) / 4, i)); }
    let steepest = 0; for (let i = 1; i < n; i++) steepest = Math.max(steepest, Math.abs(y[i]! - y[i - 1]!) / Math.max(.1, us[i]! - us[i - 1]!));
    return { y, grade: steepest };
  }
}

/** How much the grade of a link may drop from one row to the next: more is an edge that a car flies off. The climb before it that is run out like that is at most BROW. */
const CREST = .05, BROW = .1;
/** An edge is rounded from this much on: a car takes a smaller one in its springs. */
const SHARP = .08;
/**
 * Rounds the brows of a road: where it tips over in one sharp edge, the ground past
 * the brow is raised to let it down by degrees, on either side of it, but never over what a rule
 * keeps it under. A brow stays as it was where that only moves the edge or makes the road too steep.
 */
export function roundCrests(us: readonly number[], y: readonly number[], rules: readonly HeightRule[], grade: number): { y: number[]; grade: number } {
  const n = y.length, slope = (h: readonly number[], a: number, b: number) => (h[b]! - h[a]!) / Math.max(.1, us[b]! - us[a]!);
  const edge = (h: readonly number[], i: number) => us[i]! - us[i - 1]! < 1 || us[i + 1]! - us[i]! < 1 ? 0 : slope(h, i - 1, i) - slope(h, i, i + 1);
  const steepest = (h: readonly number[]) => { let most = 0; for (let i = 1; i < n; i++) most = Math.max(most, Math.abs(slope(h, i - 1, i))); return most; };
  // How rough a stretch is: all that its edges have over CREST, the sharp ones counting most.
  const rough = (h: readonly number[], from: number, to: number) => { let sum = 0; for (let i = Math.max(1, from); i <= Math.min(n - 2, to); i++) sum += Math.max(0, edge(h, i) - CREST * 1.01) ** 2; return sum; };
  let out = [...y];
  const limit = Math.max(Math.min(.16, steepest(y)) * 1.02, grade * 1.25), brows: number[] = [];
  for (let i = 1; i < n - 1; i++) if (edge(y, i) > SHARP) brows.push(i);
  if (!brows.length) return { y: out, grade: steepest(y) };
  const held = us.map((u, i) => {
    const half = Math.max(us[Math.min(n - 1, i + 1)]! - u, u - us[Math.max(0, i - 1)]!) / 2 + 1e-6; let max = Infinity;
    for (const r of rules) if (r.max !== undefined && u >= r.from - half && u <= r.to + half) max = Math.min(max, r.max);
    return i === 0 || i === n - 1 ? y[i]! : Math.max(y[i]!, max);
  });
  for (const brow of brows.sort((a, b) => edge(y, b) - edge(y, a))) for (const step of [1, -1]) {
    if (edge(out, brow) <= CREST * 1.2) break;
    const raised = [...out]; let before = Math.min(BROW, slope(out, Math.min(brow, brow - step), Math.max(brow, brow - step)) * step), i = brow;
    for (; raised[i + step] !== undefined; i += step) {
      const far = Math.abs(us[i + step]! - us[i]!), least = Math.max(-limit * .98, before - CREST * far / ROW_M), y1 = raised[i]! + least * far;
      if (y1 <= raised[i + step]!) break;
      raised[i + step] = Math.max(raised[i + step]!, Math.min(held[i + step]!, y1)); before = least;
    }
    const from = Math.min(brow, i) - 1, to = Math.max(brow, i) + 1;
    if (steepest(raised) <= Math.max(limit, steepest(out)) && rough(raised, from, to) < rough(out, from, to) * .7) out = raised;
  }
  return { y: out, grade: steepest(out) };
}

export interface Hit { plan: LinkPlan; y: number; row: LinkRow; o: number; lane: boolean }
const NOTHING: Hit[] = [];
/** Pavement of planned links, for "what road is under this point". */
export class LinkIndex {
  private readonly cells = new Map<number, Array<readonly [LinkPlan, number]>>();
  private static key(x: number, z: number) { return (Math.floor(x / 16) + 65536) * 131072 + Math.floor(z / 16) + 65536; }
  add(plan: LinkPlan): void {
    for (let i = 1; i < plan.rows.length; i++) {
      const a = plan.rows[i - 1]!, b = plan.rows[i]!, xs = [a, b].flatMap(r => [r.x + r.nx * r.left, r.x + r.nx * r.right]), zs = [a, b].flatMap(r => [r.z + r.nz * r.left, r.z + r.nz * r.right]);
      for (let x = Math.floor(Math.min(...xs) / 16) * 16; x <= Math.max(...xs); x += 16) for (let z = Math.floor(Math.min(...zs) / 16) * 16; z <= Math.max(...zs); z += 16) {
        const k = LinkIndex.key(x, z), list = this.cells.get(k); if (list) list.push([plan, i]); else this.cells.set(k, [[plan, i]]);
      }
    }
  }
  /** Every link whose pavement (widened by `margin`) covers the point: its height there and how far inside the lanes it is. */
  at(x: number, z: number, margin = 0, skip?: LinkPlan): Hit[] {
    const cell = this.cells.get(LinkIndex.key(x, z)); if (!cell) return NOTHING;
    let out: Hit[] | null = null;
    for (const [plan, i] of cell) {
      if (plan === skip) continue; let known = false; if (out) for (const o of out) if (o.plan === plan) { known = true; break; } if (known) continue;
      const a = plan.rows[i - 1]!, b = plan.rows[i]!, hit = within(a, b, x, z, margin);
      if (hit) (out ??= []).push({ plan, row: a, y: hit.y, o: hit.o, lane: hit.lane });
    }
    return out ?? NOTHING;
  }
  /** Every link with pavement within `reach` of the point, sideways or past its end. The height is that of the row beside it. */
  near(x: number, z: number, reach: number): Hit[] {
    const found = new Map<LinkPlan, Hit>();
    for (let a = Math.floor((x - reach) / 16) * 16; a <= x + reach; a += 16) for (let b = Math.floor((z - reach) / 16) * 16; b <= z + reach; b += 16) for (const [plan, i] of this.cells.get(LinkIndex.key(a, b)) ?? []) {
      if (found.has(plan)) continue; const p = plan.rows[i - 1]!, q = plan.rows[i]!, hit = within(p, q, x, z, reach) ?? (i === 1 ? pastEnd(p, x, z, reach) : null) ?? (i === plan.rows.length - 1 ? pastEnd(q, x, z, reach) : null);
      if (hit) found.set(plan, { plan, row: p, y: hit.y, o: hit.o, lane: hit.lane });
    }
    return [...found.values()];
  }
}
/** A point off the open end of a link, no farther than `reach` from its last cross-section. */
function pastEnd(row: LinkRow, x: number, z: number, reach: number): { y: number; o: number; lane: boolean } | null {
  const o = Math.max(row.left, Math.min(row.right, (x - row.x) * row.nx + (z - row.z) * row.nz));
  return flatM(x - row.x - row.nx * o, z - row.z - row.nz * o) <= reach ? { y: row.y + row.tilt * o, o, lane: false } : null;
}
/** Where a point lies between two rows of a link, or null outside its pavement. */
function within(a: LinkRow, b: LinkRow, x: number, z: number, margin: number): { y: number; o: number; lane: boolean } | null {
  // Along: between the two cross-sections (each a line through its origin along its normal).
  const da = (x - a.x) * -a.nz + (z - a.z) * a.nx, db = (x - b.x) * -b.nz + (z - b.z) * b.nx;
  if (da < -.05 || db > .05) return null;
  const t = Math.max(0, Math.min(1, da / Math.max(1e-6, da - db))), cx = a.x + (b.x - a.x) * t, cz = a.z + (b.z - a.z) * t, nx = a.nx + (b.nx - a.nx) * t, nz = a.nz + (b.nz - a.nz) * t, l = flatM(nx, nz) || 1;
  const o = ((x - cx) * nx + (z - cz) * nz) / l, left = a.left + (b.left - a.left) * t, right = a.right + (b.right - a.right) * t;
  if (o < left - margin || o > right + margin) return null;
  return { y: a.y + (b.y - a.y) * t + (a.tilt + (b.tilt - a.tilt) * t) * o, o, lane: o > a.laneLeft + (b.laneLeft - a.laneLeft) * t && o < a.laneRight + (b.laneRight - a.laneRight) * t };
}

/** Top of the earth over a highway tunnel at a chainage, above the road in it; undefined in the open. */
export function tunnelTopAt(route: WorldRoute, s: number, margin = 0): number | undefined {
  if (coveredSpans(route).some(([a, b]) => s > a - margin && s < b + margin)) return TWIN_PORTAL_TOP_M;
  return tunnelSpans(route).some(([a, b]) => s > a - margin && s < b + margin) ? TUNNEL_CROWN_M + .9 : undefined;
}

/** Ground kept free between the highway's verge and a road that runs beside it, and beside a tunnel's walls. */
const ROOM_M = 3.5, TUNNEL_ROOM_M = 11;
/**
 * A road mapped along the highway keeps off its verge: the drawn highway is a little wider or
 * straighter than the real one, and a street under its edge would be buried in it. Moves the
 * points outward, easing in and out, and leaves `keepStart` / `keepEnd` metres at the ends alone.
 */
function makeRoom(route: WorldRoute, points: PathPoint[], half: number, keepStart: number, keepEnd: number, sharedDeck?: RoadLinkSpec['sharedDeck'], laneHalfAt?:(p:PathPoint)=>number): PathPoint[] {
  const n = points.length, us = [0], need = new Array<number>(n).fill(0);
  for (let i = 1; i < n; i++) us.push(us[i - 1]! + flatM(points[i]!.x - points[i - 1]!.x, points[i]!.z - points[i - 1]!.z));
  const total = us[n - 1]!, info = points.map((p, i) => {
    const f = frameAt(route, p.s), a = points[Math.max(0, i - 2)]!, b = points[Math.min(n - 1, i + 2)]!, l = flatM(b.x - a.x, b.z - a.z) || 1;
    const right = highwaySide(route, p.s, 1).verge, left = highwaySide(route, p.s, -1).verge;
    const shared=sharedDeck?.reduce((best,[a,b])=>Math.max(best,smooth(Math.min(p.s-a,b-p.s)/50)),0)??0;
    // Unlike a separate frontage road, a collector runs against the same
    // bridge deck separator. Keep the inner shoulder and parapet clear,
    // without inventing a wide strip of land or displacing its mapped line.
    const width=laneHalfAt?.(p)??half;
    const room=width+(tunnelTopAt(route,p.s,12)===undefined?ROOM_M:TUNNEL_ROOM_M),compact=width-RIGHT_SHOULDER_M+LEFT_SHOULDER_M+.65;
    return { f, right, left, along: Math.abs((b.x - a.x) * f.nx + (b.z - a.z) * f.nz) / l < .4, room:room+(compact-room)*shared };
  });
  for (let i = 0; i < n;) {
    const inside = (k: number) => info[k]!.along && points[k]!.d < info[k]!.right + info[k]!.room && points[k]!.d > info[k]!.left - info[k]!.room;
    if (!inside(i)) { i++; continue; }
    let j = i; while (j + 1 < n && inside(j + 1)) j++;
    const offs = points.slice(i, j + 1).map((p, k) => p.d - (info[i + k]!.right + info[i + k]!.left) / 2), side = offs.reduce((s, v) => s + v, 0) > 0 ? 1 : -1;
    // One that passes from one side to the other crosses the highway at a slant.
    if (us[j]! - us[i]! > 25 && offs.every(v => v * side > -4)) for (let k = i; k <= j; k++) {
      const c = info[k]!, want = side > 0 ? c.right + c.room - points[k]!.d : points[k]!.d - (c.left - c.room);
      need[k] = Math.max(0, want) * side;
    }
    i = j + 1;
  }
  if (!need.some(v => v)) return points;
  // Beside a tunnel there is no give: its walls are right there.
  const tight = points.some((p, i) => need[i] && tunnelTopAt(route, p.s, 12) !== undefined), rate = tight ? .4 : .16, fade = tight ? 14 : 40, eased = need.slice();
  for (let i = 1; i < n; i++) { const d = rate * (us[i]! - us[i - 1]!), v = eased[i - 1]!, m = Math.max(0, Math.abs(v) - d); if (m > Math.abs(eased[i]!)) eased[i] = Math.sign(v) * m; }
  for (let i = n - 2; i >= 0; i--) { const d = rate * (us[i + 1]! - us[i]!), v = eased[i + 1]!, m = Math.max(0, Math.abs(v) - d); if (m > Math.abs(eased[i]!)) eased[i] = Math.sign(v) * m; }
  for (let k = 0; k < 12; k++) { const was = eased.slice(); for (let i = 1; i < n - 1; i++) eased[i] = (was[i - 1]! + 2 * was[i]! + was[i + 1]!) / 4; }
  return points.map((p, i) => {
    const move = eased[i]! * smooth((us[i]! - keepStart) / fade) * smooth((total - us[i]! - keepEnd) / fade); if (Math.abs(move) < .01) return p;
    const { f } = info[i]!; return { ...p, x: p.x + f.nx * move, z: p.z + f.nz * move, d: p.d + move };
  });
}

/** Inner shoulders are measured from the two carriageways' own centre lines. */
export function innerEdge(route: WorldRoute, s: number, direction: 1 | -1): HighwaySide {
  const f = frameAt(route, s), c = crossSection(f.width);
  if (direction === 1) return { line: c.leftEdgeM, paved: c.pavedLeftM, verge: c.vergeLeftM, height: f.y + ROAD_SURFACE_RISE_M };
  const west = westboundProfile(route.id, s, f.width), o = west ?? oppositeAt(route, s, f.width);
  const w = west ? crossSection(west.width) : c;
  return { line: o.centreM - w.leftEdgeM, paved: o.pavedInnerM, verge: o.centreM - w.vergeLeftM,
    height: f.y + SHOULDER_SURFACE_RISE_M + (west ? westRise(route, s, west) : 0) };
}

interface Draft { spec: RoadLinkSpec; path: PathPoint[]; us: number[]; scale: number; rows: LinkRow[]; leaves?: HighwayEnd; joins?: HighwayEnd; bridges: Array<[number, number]> }

/** A road may climb this steeply for its open end to lie on the land. */
const OPEN_GRADE = .15;
/** Grade at which a ramp may run down from the highway's side to a street it ends on. */
const RUN_DOWN = .12;
/** A road that meets the highway runs this far in under its edge, and none of it farther than the second. */
const UNDER_EDGE_M = 1.6, UNDER_MOST_M = 2.9;
/** Rows of a link before its heights are known. */
/** A 3m walk, 0.3m shoulder, and the shared traffic separator. The
 * route's mapped path is preserved on land; the fitted roadway is the
 * reference on the span rather than the terrain under the bridge. */
const SHARED_WALK_HALF_M=1.5,SHARED_WALK_SHOULDER_M=.3,SHARED_WALK_SEPARATOR_M=.45,SHARED_WALK_INNER_M=1.2,SHARED_WALK_OUTER_M=.35;
function sharedPathTarget(route:WorldRoute,spec:RoadLinkSpec,point:{x:number;z:number;s:number},hosts:readonly Pick<LinkPlan,'spec'|'rows'>[],requireBridge:boolean){
 if(!spec.sharedDeckPath||!spec.sharedDeck?.some(([a,b])=>point.s>=a&&point.s<=b))return;
 const f=frameAt(route,point.s),d=(point.x-f.x)*f.nx+(point.z-f.z)*f.nz,side=d>0?1:-1;
 const host=collectorRowIn(route,point.s,side,hosts,requireBridge);if(!host)return;
 const out=(host.nx*f.nx+host.nz*f.nz)*side,edge=out>0?host.right:host.left;
 const [x,y,z]=linkPoint(host,edge),outer=(x-f.x)*f.nx+(z-f.z)*f.nz;
 const target=outer+side*(SHARED_WALK_HALF_M+SHARED_WALK_INNER_M+SHARED_WALK_SEPARATOR_M);
 if(Math.abs(target-d)>18)return; // a separate winding access path, not the deck
 return {d,target,y,f,side};
}
/** On land the mapped trail can still fall inside a wider game ramp's
 * shoulder. Reserve a walkway only where the source runs along it, never
 * turn a crossing into a parallel route. Resolve the union of adjacent
 * road footprints so the path is not pushed into the next lane. */
function approachPathShift(route:WorldRoute,path:readonly PathPoint[],i:number,hosts:readonly Draft[]):{x:number;z:number}|undefined{
 const p=path[i]!,a=path[Math.max(0,i-2)]!,b=path[Math.min(path.length-1,i+2)]!,l=flatM(b.x-a.x,b.z-a.z)||1,tx=(b.x-a.x)/l,tz=(b.z-a.z)/l,f=frameAt(route,p.s),nx=f.nx,nz=f.nz;
 const pad=SHARED_WALK_HALF_M+SHARED_WALK_SHOULDER_M+.7,intervals:Array<[number,number]>=[];
 for(const host of hosts){
  if(host.spec.kind!=='road'&&host.spec.kind!=='ramp')continue;
  for(let j=1;j<host.rows.length;j++){
   const c=host.rows[j-1]!,d=host.rows[j]!;
   if(Math.abs(c.s-p.s)>45||flatM(c.x-p.x,c.z-p.z)>30||Math.abs(c.nz*tx-c.nx*tz)<.9||!within(c,d,p.x,p.z,20))continue;
   const dx=d.x-c.x,dz=d.z-c.z,t=Math.max(0,Math.min(1,((p.x-c.x)*dx+(p.z-c.z)*dz)/(dx*dx+dz*dz||1))),mix=(x:number,y:number)=>x+(y-x)*t;
   const x=mix(c.x,d.x),z=mix(c.z,d.z),rn=mix(c.nx,d.nx)*nx+mix(c.nz,d.nz)*nz,off=(x-p.x)*nx+(z-p.z)*nz;
   const left=off+rn*mix(c.left,d.left),right=off+rn*mix(c.right,d.right);
   intervals.push([Math.min(left,right)-pad,Math.max(left,right)+pad]);
  }
 }
 let lo=0,hi=0;for(let again=true;again;){again=false;for(const [a,b] of intervals)if(a<=hi&&b>=lo&&(a<lo||b>hi)){lo=Math.min(lo,a);hi=Math.max(hi,b);again=true;}}
 if(lo===0&&hi===0)return;
 const shift=p.d<0?lo:hi;
 return {x:nx*shift,z:nz*shift};
}
function fitSharedPath(route:WorldRoute,spec:RoadLinkSpec,path:PathPoint[],hosts:readonly Draft[]):PathPoint[]{
 const us=[0];for(let i=1;i<path.length;i++)us.push(us[i-1]!+flatM(path[i]!.x-path[i-1]!.x,path[i]!.z-path[i-1]!.z));
 const deck=path.map(p=>sharedPathTarget(route,spec,p,hosts,false));
 const approach=path.map((p,i)=>{const f=frameAt(route,p.s),v=approachPathShift(route,path,i,hosts);return v?v.x*f.nx+v.z*f.nz:0;});
 const minShift=(i:number)=>{
   const sign=Math.sign(path[i]!.d)||1;let reach=0;
   // Keep the same mapped side. Ease away before a widened lane starts,
   // rather than flicking across a ramp when it gets wider at the merge.
   for(let j=i;j>=0&&us[i]!-us[j]!<=100;j--)reach=Math.max(reach,approach[j]!*sign-(us[i]!-us[j]!)*.12);
   for(let j=i+1;j<path.length&&us[j]!-us[i]!<=100;j++)reach=Math.max(reach,approach[j]!*sign-(us[j]!-us[i]!)*.12);
   return sign*reach;
 };
 return path.map((p,i)=>{
   const f=frameAt(route,p.s),own=deck[i];let shift=own?own.target-own.d:minShift(i);
   if(!own){
     let nearest:number|undefined,dist=Infinity;for(const step of [-1,1])for(let j=i+step;j>=0&&j<path.length&&Math.abs(us[j]!-us[i]!)<=100;j+=step){if(!deck[j])continue;const d=Math.abs(us[j]!-us[i]!);if(d<dist){dist=d;nearest=j;}break;}
     if(nearest!==undefined){const q=deck[nearest]!,want=(q.target-q.d)*(1-smooth(dist/100));shift=p.d<0?Math.min(shift,want):Math.max(shift,want);}
   }
   return {...p,x:p.x+f.nx*shift,z:p.z+f.nz*shift,d:p.d+shift};
 });
}
function draft(route: WorldRoute, group: RoadLinkGroup, spec: RoadLinkSpec, sharedHosts:readonly Draft[]=[]): Draft | null {
  let { points: path } = pathOf(route, group, spec);
  const { scale } = pathOf(route, group, spec);
  // At a junction on the level it runs a little under the highway's edge and no farther.
  if (spec.meets) {
    if (spec.meets === 'start') path = [...path].reverse();
    const depth = (p: PathPoint) => Math.min(highwaySide(route, p.s, 1).paved - p.d, p.d - highwaySide(route, p.s, -1).paved);
    while (path.length > 3 && depth(path.at(-2)!) > 1.5) path.pop();
    // Exactly that far, however long the last stretch of it is; at a slant further, for the side that gets there last (the other is cut off below).
    const tip = path.at(-1)!, last = path.at(-2)!, [deep, out] = [depth(tip), depth(last)], f = frameAt(route, tip.s), l = flatM(tip.x - last.x, tip.z - last.z) || 1, slant = Math.abs(((tip.x - last.x) * f.tx + (tip.z - last.z) * f.tz) / l);
    const under = Math.min(6.5, UNDER_EDGE_M + (spec.lanes * LINK_LANE_M / 2 + ROAD_SHOULDER_M) * slant);
    if (deep > under && out < under) { const t = Math.max(.02, (under - out) / (deep - out)), mix = (a: number, b: number) => a + (b - a) * t; path[path.length - 1] = { x: mix(last.x, tip.x), z: mix(last.z, tip.z), ground: mix(last.ground, tip.ground), s: mix(last.s, tip.s), d: mix(last.d, tip.d) }; }
    if (spec.meets === 'start') path.reverse();
  }
  if (path.length < 3) return null;
  const half = isBurnabyLakeOverpass(spec)?2.5:spec.lanes * LINK_LANE_M / 2, isRamp = spec.kind === 'ramp';
  const halfAt=(p:PathPoint)=>spec.laneBands?linkLaneWidthAt(spec,p.sourceU??0)/2:half;
  const lead = { start: 0, end: 0 };
  const ends: { leaves?: HighwayEnd; joins?: HighwayEnd } = {};
  /** Takes the part beside the highway off the path's start and puts the painted taper, lane and gore there. Works on a path that starts at the highway. */
  const attach = (points: PathPoint[], carriageway: LinkCarriageway, parallel: number,sourceTaper?:SourceLaneTransfer,leaving=true): { points: PathPoint[]; end: HighwayEnd; added: number } => {
    const half=halfAt(points[0]!),side = carriageway === 'with' ? 1 : -1 as 1 | -1;
    const edge = spec.median ? innerEdge : highwaySide, outwardSign = spec.median ? -side : side;
    const outward = (p: PathPoint) => outwardSign * (p.d - edge(route, p.s, side).line) - half;
    const laneAtSource=sourceTaper?.[leaving?1:0],sourceSide=leaving?1:-1;
    const separate=(p:PathPoint,i:number)=>outward(p)>.25&&points.slice(i,i+12).every(q=>outward(q)>0);
    let gore=points.findIndex((p,i)=>(laneAtSource===undefined||(p.s-laneAtSource)*sourceSide>=0)&&separate(p,i));
    if(gore<0)gore=points.findIndex(separate);
    if (gore < 0) gore = Math.min(points.length - 2, 10);
    const rest = points.slice(gore), first = rest[0]!, away = Math.sign(rest[Math.min(rest.length - 1, 12)]!.s - first.s) || 1;
    // Known transfers draw one pavement block across a lane moving between
    // the mainline and the auxiliary link. Both use the same interval.
    const useSource=sourceTaper&&away===sourceSide&&laneAtSource!==undefined&&(first.s-laneAtSource)*away>=0;
    const taperLength=useSource?sourceTaper[1]-sourceTaper[0]:TAPER_M;
    if(useSource)parallel=Math.abs(first.s-laneAtSource!);
    if (spec.median && !useSource) {
      // Reserve half the gap for the other direction, including room for
      // a separator. Shorten only the parallel stretch, keeping the taper.
      for (let d = 0; d <= parallel + taperLength; d += ROW_M) {
        const s = Math.max(0, Math.min(route.length, first.s - away*d));
        const east = innerEdge(route, s, 1), west = innerEdge(route, s, -1);
        const edge = side > 0 ? east : west;
        const room = (east.paved - west.paved) / 2 - .7 + Math.abs(edge.paved-edge.line) - LEFT_SHOULDER_M;
        if (room < 2*half) parallel = Math.max(0, Math.min(parallel, d - taperLength*(1-Math.max(0,room)/(2*half))));
      }
    }
    // Nor beyond the section's own end, where its taper would be cut off square.
    parallel = Math.max(0, Math.min(parallel, (away > 0 ? first.s : route.length - first.s) - taperLength - 1));
    // No lane starts or ends inside a tunnel.
    while (parallel > 20 && tunnelTopAt(route, first.s - away * (parallel + taperLength), 15) !== undefined) parallel -= 10;
    if (tunnelTopAt(route, first.s - away * (parallel + taperLength), 5) !== undefined) buried = true;
    // Ease the first stretch out from the edge line, so the ramp lane leaves it at a shallow angle.
    const taperAt = Math.max(0, Math.min(route.length, first.s - away * (parallel + taperLength))), laneAt = first.s - away * parallel, before: PathPoint[] = [];
    for (let d = parallel + taperLength; d > .5; d -= Math.min(ROW_M, d)) {
      const s = Math.max(0, Math.min(route.length, first.s - away * d)), f = frameAt(route, s), at = edge(route, s, side).line + outwardSign * half;
      before.push({ x: f.x + f.nx * at, z: f.z + f.nz * at, ground: f.y, s, d: at,sourceU:points[0]!.sourceU });
    }
    return { points: [...before, ...rest], added: gore, end: { carriageway, median: spec.median, taperM: taperAt, parallelM: laneAt, goreM: first.s, noseM: first.s,...(useSource&&{sourceCombinedWidthM:sourceTaper[2]}) } };
  };
  let buried = false;
  if (spec.leaves) { const a = attach(path, spec.leaves, spec.parallelM ?? EXIT_LANE_M,spec.sourceLeaves,true); path = a.points; ends.leaves = a.end; lead.start = 1; }
  if (spec.joins) { const a = attach([...path].reverse(), spec.joins, spec.parallelM ?? ENTRY_LANE_M,spec.sourceJoins,false); path = a.points.reverse(); ends.joins = a.end; lead.end = 1; }
  if (buried) return null;
  if (!spec.median) path = makeRoom(route, path, half + (isRamp ? RIGHT_SHOULDER_M : spec.kind === 'road' ? ROAD_SHOULDER_M : 0),
    ends.leaves ? leadM(path, ends.leaves, true) : spec.startsOn ? 8 : spec.meets === 'start' ? 5 : -40, ends.joins ? leadM(path, ends.joins, false) : spec.endsOn ? 8 : spec.meets === 'end' ? 5 : -40,spec.sharedDeck,spec.laneBands?p=>halfAt(p)+(isRamp?RIGHT_SHOULDER_M:ROAD_SHOULDER_M):undefined);
  if(spec.sharedDeckPath){
    path=fitSharedPath(route,spec,path,sharedHosts);
    // A source-connected footpath ends on the finished centre of the
    // access path, not a few metres short after its corner/kerb fitting.
    for(const [id,step] of [[spec.startsOn,1],[spec.endsOn,-1]] as const){
      const host=sharedHosts.find(h=>h.spec.id===id&&h.spec.kind==='path');if(!host)continue;
      const k=step>0?0:path.length-1,tip=path[k]!,target=[host.path[0]!,host.path.at(-1)!].sort((a,b)=>flatM(a.x-tip.x,a.z-tip.z)-flatM(b.x-tip.x,b.z-tip.z))[0]!;
      const dx=target.x-tip.x,dz=target.z-tip.z;if(flatM(dx,dz)>8)continue;
      let u=0,prev=tip;for(let i=k;path[i];i+=step){const p=path[i]!;u+=flatM(p.x-prev.x,p.z-prev.z);prev=p;if(u>=22)break;const share=1-smooth(u/22),x=p.x+dx*share,z=p.z+dz*share,loc=locate(route,x,z,p.s,60);path[i]={...p,x,z,s:loc.s,d:loc.d};}
    }
  }
  // Even rows again; keep the chainage of each.
  const us = [0]; for (let i = 1; i < path.length; i++) us.push(us[i - 1]! + flatM(path[i]!.x - path[i - 1]!.x, path[i]!.z - path[i - 1]!.z));
  const total = us.at(-1)!, even = Math.max(2, Math.round(total / ROW_M)), rows: LinkRow[] = [], centre: PathPoint[] = [], at: number[] = [];
  const corner = spec.meets ? Math.min(total / 3, spec.plain ? LANE_CORNER_M : CORNER_M) : 0, stations = Array.from({ length: even + 1 }, (_, k) => total * k / even);
  if (corner) {
    // Rounded corners need closer rows, from the highway's edge (which lies some way in from the end) out to where they stop.
    const near = 2.5 + corner, own = Array.from({ length: Math.ceil(near / CORNER_ROW_M) + 1 }, (_, k, n = Math.ceil(near / CORNER_ROW_M)) => near * k / n), rest = stations.filter(u => u > near + 2);
    stations.splice(0, stations.length, ...own, ...rest); if (spec.meets === 'end') stations.reverse().forEach((u, i) => { stations[i] = total - u; });
  }
  const count = stations.length - 1;
  for (let k = 0, i = 1; k <= count; k++) {
    const u = stations[k]!; while (i < path.length - 1 && us[i]! < u) i++;
    const a = path[i - 1]!, b = path[i]!, t = Math.max(0, Math.min(1, (u - us[i - 1]!) / Math.max(1e-6, us[i]! - us[i - 1]!)));
    const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, p = locate(route, x, z, a.s + (b.s - a.s) * t, 60);
    centre.push({ x, z, ground: a.ground + (b.ground - a.ground) * t, s: p.s, d: p.d,sourceU:a.sourceU!==undefined&&b.sourceU!==undefined?a.sourceU+(b.sourceU-a.sourceU)*t:undefined }); at.push(u);
  }
  const surveyed=ir17RoadGround(route,spec,centre);
  if(surveyed)centre.forEach((p,k)=>{p.ground=surveyed[k]!;});
  for (let k = 0; k <= count; k++) {
    const p = centre[k]!, a = centre[Math.max(0, k - 1)]!, b = centre[Math.min(count, k + 1)]!, l = flatM(b.x - a.x, b.z - a.z) || 1, tx = (b.x - a.x) / l, tz = (b.z - a.z) / l;
    const shoulders = isRamp ? [LEFT_SHOULDER_M, RIGHT_SHOULDER_M] : spec.kind === 'road' ? [ROAD_SHOULDER_M, ROAD_SHOULDER_M] : [.3, .3];
    const w = isBurnabyLakeOverpass(spec)?2.2:spec.kind === 'path' ? (spec.sharedDeckPath?SHARED_WALK_HALF_M:1.6) : spec.kind === 'rail' ? 2.6 : halfAt(p);
    const shared=sharedPathTarget(route,spec,p,sharedHosts,false);
    if(shared&&Math.abs(shared.target-shared.d)<.65){
      const inner=(tz*shared.f.nx-tx*shared.f.nz)*shared.side>0?0:1;
      shoulders[inner]=SHARED_WALK_INNER_M;shoulders[1-inner]=SHARED_WALK_OUTER_M;
    }
    rows.push({ ...(spec.median ? { median: true } : {}), u: at[k]!, x: p.x, z: p.z, nx: tz, nz: -tx, y: p.ground, tilt: 0, left: -w - shoulders[0]!, right: w + shoulders[1]!, laneLeft: -w, laneRight: w, s: p.s, bridge: false, beside: false, hideLeft: false, hideRight: false, hideAll: false });
  }
  if (corner) for (const row of rows) {
    // Square to the highway the two corners are quarter circles; at a slant they shrink, so that neither runs out along the lanes.
    const f = frameAt(route, row.s), p = centre[rows.indexOf(row)]!, out = Math.max(p.d - highwaySide(route, p.s, 1).paved, highwaySide(route, p.s, -1).paved - p.d), square = Math.abs(row.nx * f.tx + row.nz * f.tz), radius = corner * square * square;
    if (out > radius || Math.abs(row.u - (spec.meets === 'start' ? 0 : total)) > 2 * corner + 6) continue;
    const wider = radius - Math.sqrt(Math.max(0, radius ** 2 - (radius - Math.max(0, out)) ** 2)); row.left -= wider; row.laneLeft -= wider; row.right += wider; row.laneRight += wider;
  }
  // No side of a slanted one reaches into the lanes.
  if (spec.meets) for (const row of rows) {
    if (Math.abs(row.u - (spec.meets === 'start' ? 0 : total)) > 40) continue;
    const f = frameAt(route, row.s), p = centre[rows.indexOf(row)]!, side = p.d > (highwaySide(route, p.s, 1).paved + highwaySide(route, p.s, -1).paved) / 2 ? 1 : -1, depth = (highwaySide(route, p.s, side).paved - p.d) * side, rise = -(row.nx * f.nx + row.nz * f.nz) * side; if (Math.abs(rise) < .02) continue;
    const most = (UNDER_MOST_M - depth) / rise; if (rise > 0) row.right = Math.max(row.left, Math.min(row.right, most)); else row.left = Math.min(row.right, Math.max(row.left, most));
    row.laneLeft = Math.min(row.right, Math.max(row.laneLeft, row.left)); row.laneRight = Math.max(row.laneLeft, Math.min(row.laneRight, row.right));
  }
  // Where the map takes it on beyond its last built metre it narrows to the width it is painted with on the ground there.
  for (const [k, free] of [[0, !spec.startsOn && !spec.leaves && spec.meets !== 'start'], [1, !spec.endsOn && !spec.joins && spec.meets !== 'end']] as const) if (spec.goesOn && free) for (const row of rows) {
    const share = 1 - smooth(Math.abs(row.u - (k ? total : 0)) / Math.min(GOES_ON_M, total / 2)), w = spec.goesOn[k]!; if (share <= 0) continue;
    row.left += (-w - row.left) * share; row.right += (w - row.right) * share; row.laneLeft = Math.max(row.laneLeft, row.left + .3); row.laneRight = Math.min(row.laneRight, row.right - .3);
  }
  for (const [end, atStart] of [[ends.leaves, true], [ends.joins, false]] as const) if (end) besideHighway(route, rows, centre, end, atStart, halfAt(centre[atStart?0:centre.length-1]!),spec.laneBands?halfAt:undefined);
  const bridges = (spec.bridges ?? []).map(([a, b]): [number, number] => {
    // Mapped metres to metres of the drawn line: from whichever end is not at the highway.
    const mapped = (total2(spec) || 1) * scale, off = spec.leaves ? total - mapped : 0;
    return [a * scale + off - (spec.leaves && spec.joins ? (total - mapped) / 2 : 0), b * scale + off - (spec.leaves && spec.joins ? (total - mapped) / 2 : 0)];
  });
  return { spec, path: centre, us: at, scale, rows, ...ends, bridges };
}
/** Length of a path's end that belongs to its lane beside the highway and the gore after it. */
function leadM(path: readonly PathPoint[], end: HighwayEnd, atStart: boolean): number {
  const order = atStart ? path : [...path].reverse();
  let u = 0; for (let i = 1; i < order.length; i++) { u += flatM(order[i]!.x - order[i - 1]!.x, order[i]!.z - order[i - 1]!.z); if (Math.abs(order[i]!.s - end.goreM) < 4) return u + 70; }
  return u;
}
function total2(spec: RoadLinkSpec): number { let n = 0; for (let i = 1; i < spec.points.length; i++) { const a = spec.points[i - 1]!, b = spec.points[i]!; n += flatM((b[0] - a[0]) * 111200, (b[1] - a[1]) * 111320 * Math.cos(a[0] * Math.PI / 180)); } return n; }

/** The rows beside the through lanes: square to the highway, from its paved edge outward, with the taper's narrowing lane. */
function besideHighway(route: WorldRoute, rows: LinkRow[], centre: readonly PathPoint[], end: HighwayEnd, atStart: boolean, endHalf: number, halfAt?:(p:PathPoint)=>number): void {
  const side = end.carriageway === 'with' ? 1 : -1 as 1 | -1, n = rows.length, order = Array.from({ length: n }, (_, k) => atStart ? k : n - 1 - k), away = Math.sign(end.goreM - end.taperM) || 1;
  // Keep normals pointing to the driver's right on both carriageways.
  const edgeAt = end.median ? innerEdge : highwaySide, outSign = end.median ? -side : side;
  let nose = -1;
  for (const [i, k] of order.entries()) {
    const row = rows[k]!, p = centre[k]!, f = frameAt(route, p.s), edge = edgeAt(route, p.s, side), out = outSign * (p.d - edge.line);
    const gone = (p.s - end.goreM) * away,half=gone<0?endHalf:halfAt?.(p)??endHalf;
    const paved = outSign * (edge.paved - edge.line), inside = out - half;
    if (inside - LEFT_SHOULDER_M - paved > NOSE_GAP_M || i > n * .8) { nose = i; end.noseM = p.s; break; }
    const share = Math.max(0, Math.min(1, (p.s - end.taperM) / (end.parallelM - end.taperM || 1)));
    // Explicit source transfers use the width the existing mainline actually
    // builds at this row, rather than a second, independently sampled taper.
    // A median transfer reserves half the real median gap plus its separator:
    // do not shift the whole mapped taper to accommodate a short narrow spot.
    let transferWidth=2*half*share;
    if(gone<0&&end.sourceCombinedWidthM!==undefined){
      transferWidth=Math.max(0,Math.min(2*half,end.sourceCombinedWidthM-f.width));
      if(end.median){
        const east=innerEdge(route,p.s,1),west=innerEdge(route,p.s,-1);
        const room=(east.paved-west.paved)/2-.7+Math.abs(edge.paved-edge.line)-LEFT_SHOULDER_M;
        transferWidth=Math.min(transferWidth,Math.max(0,room));
      }
    }
    // The origin moves onto the highway's edge line; offsets run outward from it.
    row.x = f.x + f.nx * edge.line; row.z = f.z + f.nz * edge.line; row.nx = f.nx * side; row.nz = f.nz * side;
    row.laneLeft = gone < 0 ? 0 : Math.max(0, inside); row.laneRight = gone < 0 ? transferWidth : Math.max(2 * half, inside + 2 * half);
    row.left = paved; row.right = Math.max(paved, row.laneRight + RIGHT_SHOULDER_M); row.beside = true; row.hideLeft = true;
    if (end.median) {
      row.median = true;
      row.hideLeft = false; row.hideRight = true;
      row.left = -Math.max(paved, row.laneRight + LEFT_SHOULDER_M); row.right = -paved;
      [row.laneLeft, row.laneRight] = [-row.laneRight, -row.laneLeft];
    }
    row.s = p.s;
  }
  // Past the nose the cross-sections turn from square to the highway to square to the ramp.
  if (nose > 0) for (let i = nose; i < Math.min(n, nose + 8); i++) {
    const row = rows[order[i]!]!, f = frameAt(route, row.s), t = smooth((i - nose + 1) / 9), nx = f.nx * side * (1 - t) + row.nx * t, nz = f.nz * side * (1 - t) + row.nz * t, l = flatM(nx, nz) || 1;
    // A tight loop can still be nearly perpendicular to the highway.
    // Keep the cross-section across its lane instead of folding the
    // outside edge back over the inside and leaving a gap for a verge.
    if ((row.nx * nx + row.nz * nz) / l < .8) {
      const sin = row.nx * nz < row.nz * nx ? -.6 : .6;
      const x = .8 * row.nx - sin * row.nz;
      row.nz = sin * row.nx + .8 * row.nz; row.nx = x;
    } else { row.nx = nx / l; row.nz = nz / l; }
  }
}

/** Spans of a link that lie across the highway, verge to verge. */
function highwayCrossings(route: WorldRoute, d: Draft): Array<{ from: number; to: number; s: number }> {
  // Median ramps terminate between the two roads. Crossing the median
  // midpoint doesn't constitute a crossing of the highway.
  if (d.spec.median) return [];
  const out: Array<{ from: number; to: number; s: number; sides: Set<number> }> = [];
  let open: typeof out[number] | null = null;
  d.path.forEach((p, k) => {
    const r = highwaySide(route, p.s, 1).verge, l = highwaySide(route, p.s, -1).verge, middle = (l + r) / 2;
    if (d.rows[k]!.beside || p.d > r + 1 || p.d < l - 1) { open = null; return; }
    if (!open) out.push(open = { from: d.us[k]!, to: d.us[k]!, s: p.s, sides: new Set() });
    open.to = d.us[k]!; open.sides.add(p.d < middle ? -1 : 1);
    if (Math.abs(p.d - middle) < 6) open.s = p.s;
  });
  // One that only brushes the verge, as a short ramp does past its nose, does not cross.
  const end = d.us.at(-1)!; return out.filter(c => c.sides.size > 1 && !(d.spec.meets === 'start' && c.from < 25) && !(d.spec.meets === 'end' && c.to > end - 25));
}

/** The highway's side where a row's pavement lies over the highway's own, or null. */
function onHighway(route: WorldRoute, row: LinkRow, inside = .05, edge: 'paved' | 'verge' = 'paved'): { height: number } | null {
  const f = frameAt(route, row.s), a = highwaySide(route, row.s, 1), b = highwaySide(route, row.s, -1), n = Math.max(2, Math.ceil((row.right - row.left) / 1.2));
  for (let k = 0; k <= n; k++) {
    const o = row.left + (row.right - row.left) * k / n, lateral = (row.x + row.nx * o - f.x) * f.nx + (row.z + row.nz * o - f.z) * f.nz;
    if (row.median && lateral < innerEdge(route, row.s, 1)[edge] + inside && lateral > innerEdge(route, row.s, -1)[edge] - inside) continue;
    if (lateral < a[edge] - inside && lateral > b[edge] + inside) return lateral > (a.paved + b.paved) / 2 ? a : b;
  }
  return null;
}
/** How far a road that meets the highway may reach in under its edge. */
const MEETS_M = 4.8;
/** How far the middle of a row lies inside the highway's paved edges; negative outside. */
function depthOnHighway(route: WorldRoute, row: LinkRow): number {
  const o = (row.left + row.right) / 2, x = row.x + row.nx * o, z = row.z + row.nz * o, f = frameAt(route, row.s), lateral = (x - f.x) * f.nx + (z - f.z) * f.nz; if (Math.abs((x - f.x) * f.tx + (z - f.z) * f.tz) > 14) return -Infinity;
  return Math.min(highwaySide(route, row.s, 1).paved - lateral, lateral - highwaySide(route, row.s, -1).paved);
}
/** Rows of a link whose pavement stands in the highway's lanes: over or under its surface with less than a vehicle's room. */
export function rowsInTheWay(route: WorldRoute, link: LinkPlan): LinkRow[] {
  // A ramp that begins or ends in the highway's lanes without being an exit or an entry has no place there.
  const last = link.rows.length - 1, stray = (row: LinkRow, i: number) => link.spec.kind === 'ramp' && (i === 0 && !link.leaves || i === last && !link.joins) && !!onHighway(route, row, 2.5) && Math.abs(row.y - onHighway(route, row, 2.5)!.height) < 2;
  const loose = (row: LinkRow, i: number) => row.y > highwaySide(route, row.s, 1).height - 5 && (i === 0 && !link.leaves && !link.spec.startsOn && link.spec.meets !== 'start' || i === last && !link.joins && !link.spec.endsOn && link.spec.meets !== 'end') && depthOnHighway(route, link.rows[i]!) > 0;
  // Only a ramp may lie at the highway's own height inside its lanes; a road that meets it stops at the edge.
  const level = (row: LinkRow) => { if (link.spec.kind === 'ramp' || row.beside || row.right - row.left < .05) return false; const on = onHighway(route, row, 1.2); if (!on || Math.abs(row.y - on.height) > 3.6 || tunnelTopAt(route, row.s) !== undefined) return false; const end = link.spec.meets === 'start' ? row.u : link.spec.meets === 'end' ? link.rows[last]!.u - row.u : Infinity; return !(end < 4 * ROW_M && depthOnHighway(route, row) < MEETS_M); };
  return link.rows.filter((row, i) => { if (stray(row, i) || loose(row, i) || level(row)) return true; if (row.beside || row.right - row.left < .05) return false;
    // A road beside a tunnel, lower than its roof, may not reach into its walls.
    const roof = tunnelTopAt(route, row.s); if (roof !== undefined) { const wall = onHighway(route, row, -2, 'verge'); return !!wall && row.y - wall.height < roof - .3; }
    const on = onHighway(route, row, .3); if (!on) return false; const h = row.y - on.height; return h > .2 && h < 4.3 || h < -.4 && h > -4.3; });
}

/** Whether the highway stands on a bridge where a link passes under it. */
export function highwayBridgeAt(route: WorldRoute, s: number): boolean { return [-6, 0, 6].some(o => { const at=Math.max(0,Math.min(route.length,s+o)), mapped=mappedDeckSides(route,at); return mapped ? mapped.east||mapped.west : route.sample(at).structure==='bridge'; }); }

/** The ground this far under the highway's deck belongs to what passes below. */
const UNDER_BRIDGE_M = 9;
const LONG_BRIDGE_M = 300, TWIN_GAP_M = 24, APPROACH_GAP_M = 9;
/** Where a road runs alongside the highway: the highway's height, the gap between them, and whether both are on a long bridge (the local lanes of the Port Mann Bridge). */
function besideDeck(route: WorldRoute, row: { x: number; z: number; s: number; left: number; right: number }, before: { x: number; z: number }, after: { x: number; z: number }): { height: number; gap: number; longBridge: boolean } | undefined {
  const f = frameAt(route, row.s), dx = after.x - before.x, dz = after.z - before.z, l = flatM(dx, dz) || 1; if (Math.abs((dx * f.tx + dz * f.tz) / l) < .985) return undefined;
  const lateral = (row.x - f.x) * f.nx + (row.z - f.z) * f.nz, side = lateral > 0 ? 1 : -1, edge = highwaySide(route, row.s, side), gap = (lateral - edge.verge) * side - (row.right - row.left) / 2;
  if (gap < -3 || gap > TWIN_GAP_M) return undefined;
  const height = edge.height - .02; if (route.sample(row.s).structure !== 'bridge') return { height, gap, longBridge: false };
  let from = row.s, to = row.s; while (to - from < LONG_BRIDGE_M && from > 0 && route.sample(from - 20).structure === 'bridge') from -= 20; while (to - from < LONG_BRIDGE_M && to < route.length && route.sample(to + 20).structure === 'bridge') to += 20;
  return { height, gap, longBridge: to - from >= LONG_BRIDGE_M };
}

export function planGroup(route: WorldRoute, group: RoadLinkGroup): GroupPlan {
  const rank = (s: RoadLinkSpec) => (s.restrictedAccess ? 4 : s.kind === 'road' ? 0 : s.kind === 'rail' ? 1 : s.kind === 'ramp' ? 2 : 3) * 10 - Math.min(9, s.lanes);
  const regular=group.links.filter(spec=>!spec.sharedDeckPath).map(spec=>draft(route,group,spec)).filter((d):d is Draft=>!!d);
  const shared=group.links.filter(spec=>spec.sharedDeckPath).map(spec=>draft(route,group,spec,regular)).filter((d):d is Draft=>!!d);
  const drafts=[...regular,...shared].sort((a,b)=>rank(a.spec)-rank(b.spec));
  const byId = new Map(drafts.map(d => [d.spec.id, d])), index = new LinkIndex(), done = new Map<string, LinkPlan>(), links: LinkPlan[] = [], limits = new Map<LinkPlan, HeightRule[]>();
  const crossings = pairCrossings(route, drafts);
  const solve = (d: Draft): void => {
    if (done.has(d.spec.id)) return;
    const rules: HeightRule[] = [], end = d.us.at(-1)!, kind = d.spec.kind, deck = LINK_DECK_M[kind];
    // The highway: over it, under it.
    const across = highwayCrossings(route, d);
    // Where its pavement reaches onto the highway's without crossing it, the two are one surface; a ramp off an overpass may instead start over the lanes.
    const flush: HeightRule[] = [], above: HeightRule[] = [];
    const touching = d.rows.map(row => row.beside ? null : onHighway(route, row)), crosses = (k: number) => across.some(c => d.us[k]! >= c.from - 6 && d.us[k]! <= c.to + 6);
    // A side road on the ground below a high bridge ends under it, not on its deck.
    touching.forEach((t, k) => { if (t && !d.spec.leaves && !d.spec.joins && !d.bridges.length && !crosses(k) && d.path[k]!.ground < t.height - UNDER_BRIDGE_M && highwayBridgeAt(route, d.rows[k]!.s)) { touching[k] = null; rules.push({ from: d.us[k]!, to: d.us[k]!, max: t.height - HIGHWAY_DECK_M - LINK_CLEARANCE_M }); } });
    const sides = new Set<HeightRule>();
    // A lower road also has to stay down until it has passed the full
    // pavement of a mapped shared-deck collector alongside the highway.
    // Otherwise the collector is forced into a short, artificial crest
    // even though the surrounding carriageways share the same grade.
    if(kind==='road')for(const c of crossings){
      const under=c.a===d&&c.over<0?{roadU:c.ua,collector:c.b,collectorU:c.ub}:c.b===d&&c.over>0?{roadU:c.ub,collector:c.a,collectorU:c.ua}:undefined;
      if(!under||under.collector.spec.kind!=='ramp'||!under.collector.spec.sharedDeck?.length)continue;
      const e=under.collector,k=e.rows.reduce((best,row,i)=>Math.abs(row.u-under.collectorU)<Math.abs(e.rows[best]!.u-under.collectorU)?i:best,0),row=e.rows[k]!;
      const parallel=besideDeck(route,row,e.rows[Math.max(0,k-1)]!,e.rows[Math.min(e.rows.length-1,k+1)]!);
      if(!parallel||parallel.gap>APPROACH_GAP_M)continue;
      const road=d.rows.reduce((best,r)=>Math.abs(r.u-under.roadU)<Math.abs(best.u-under.roadU)?r:best);
      const sine=Math.abs(road.nx*row.nz-road.nz*row.nx);
      const reach=Math.min(50,Math.max(9,((row.right-row.left)/2+2+(road.right-road.left)/2*Math.sqrt(Math.max(0,1-sine*sine)))/Math.max(.15,sine)));
      const heights=e.rows.filter(r=>Math.abs(r.u-under.collectorU)<reach).map(r=>{const f=frameAt(route,r.s),side=(r.x-f.x)*f.nx+(r.z-f.z)*f.nz>=0?1:-1;return highwaySide(route,r.s,side).height-.02;});
      const cap=Math.min(parallel.height,...heights)-LINK_DECK_M.ramp-LINK_CLEARANCE_M;
      rules.push({from:under.roadU-reach,to:under.roadU+reach,max:cap});
    }

    // On a long bridge the lanes beside the highway's own run at its height; a road on the ground below stays there.
    const below = (k: number) => kind !== 'ramp' && !d.bridges.length && d.path[k]!.ground < highwaySide(route, d.rows[k]!.s, 1).height - UNDER_BRIDGE_M;
    const onMappedCollector=(row:LinkRow)=>kind==='ramp'&&d.spec.sharedDeck?.some(([a,b])=>row.s>=a&&row.s<=b);
    for(const [k,row] of d.rows.entries())if(onMappedCollector(row)&&!row.beside){const f=frameAt(route,row.s),side=(row.x-f.x)*f.nx+(row.z-f.z)*f.nz>=0?1:-1,y=highwaySide(route,row.s,side).height-.02;rules.push({from:d.us[k]!,to:d.us[k]!,min:y,max:y});}
    const alongside = d.rows.map((row, k) => d.spec.sharedDeckPath || row.beside || below(k) ? undefined : besideDeck(route, row, d.rows[Math.max(0, k - 1)]!, d.rows[Math.min(d.rows.length - 1, k + 1)]!));
    if (alongside.some(a => a?.longBridge)) alongside.forEach((a, k) => { if (a && !onMappedCollector(d.rows[k]!) && (a.longBridge || a.gap < APPROACH_GAP_M)) { const rule = { from: d.us[k]!, to: d.us[k]!, min: a.height, max: a.height }; sides.add(rule); rules.push(rule); } });
    if(d.spec.sharedDeckPath){
      const hosts=[...done.values()];
      for(const [k,row] of d.rows.entries()){
        const h=sharedPathTarget(route,d.spec,row,hosts,true);if(!h||Math.abs(h.target-h.d)>.65)continue;
        const rule={from:d.us[k]!,to:d.us[k]!,min:h.y,max:h.y};sides.add(rule);rules.push(rule);
        row.sharedPathInner=(row.nx*h.f.nx+row.nz*h.f.nz)*h.side>0?-1:1;
      }
    }
    for (let i = 0; i < touching.length;) {
      if (!touching[i]) { i++; continue; }
      let j = i, crossing = false; for (; j < touching.length && touching[j]; j++) crossing ||= crosses(j);
      // The whole of a slanted crossing keeps the bridge's height.
      if (crossing) for (const c of across) { if (c.to >= d.us[i]! - 6 && c.from <= d.us[j - 1]! + 6) { c.from = Math.min(c.from, d.us[i]!); c.to = Math.max(c.to, d.us[j - 1]!); } }
      else for (let k = i; k < j; k++) {
        const u = d.us[k]!, y = touching[k]!.height - .02, roof = tunnelTopAt(route, d.rows[k]!.s);
        if (roof === undefined) { flush.push({ from: u, to: u, min: y, max: y }); above.push({ from: u, to: u, min: y + LINK_CLEARANCE_M + deck }); }
        else { rules.push({ from: u, to: u, min: y + roof + .45 }); d.bridges = d.bridges.filter(([a, b]) => u < a || u > b); }
      }
      i = j;
    }
    for (const c of across) {
      let top = -Infinity, low = Infinity;
      // A single deck can cross lanes at different heights. Clear the higher
      // inside edge above, and the lower outside edge if the link passes under.
      for (let s = c.s - 25; s <= c.s + 25; s += 5) {
        const p = route.sample(Math.max(0, Math.min(route.length, s))), y = p.y + ROAD_SURFACE_RISE_M;
        top = Math.max(top, y); low = Math.min(low, y);
        const west = westboundProfile(route.id, s, p.width);
        if (west) {
          const innerY = p.y + SHOULDER_SURFACE_RISE_M + westRise(route, s, west);
          top = Math.max(top, innerY); low = Math.min(low, innerY - OPPOSITE_CROSSFALL * (west.pavedInnerM - west.pavedOuterM));
        }
      }
      const wide = (d.rows[0]!.right - d.rows[0]!.left) / 2 + 4, roof = tunnelTopAt(route, c.s), whole = tunnelTopAt(route, c.s - wide) !== undefined && tunnelTopAt(route, c.s + wide) !== undefined;
      if (roof !== undefined && whole) {
        // Over a tunnel it lies on the earth, with no bridge.
        rules.push({ from: c.from - 4, to: c.to + 4, min: top + roof + .45 });
        d.bridges = d.bridges.filter(([a, b]) => b < c.from || a > c.to);
        continue;
      }
      const over = d.bridges.some(([a, b]) => b > c.from && a < c.to) || !highwayBridgeAt(route, c.s);
      if (over) {
        rules.push({ from: c.from - 6, to: c.to + 6, min: top + Math.max(LINK_CLEARANCE_M, (tunnelTopAt(route, c.s, wide) ?? 0) + .8) + deck }); // The deck reaches past both verges, however long the map says it is.
        const deckSpan = d.bridges.find(([a, b]) => b > c.from && a < c.to);
        if (deckSpan) { deckSpan[0] = Math.min(deckSpan[0], c.from - 8); deckSpan[1] = Math.max(deckSpan[1], c.to + 8); } else d.bridges.push([c.from - 8, c.to + 8]);
      }
      else rules.push({ from: c.from, to: c.to, max: low - HIGHWAY_DECK_M - LINK_CLEARANCE_M });
    }
    // Ends at the highway keep its own height until the nose.
    d.rows.forEach((row, k) => { if (row.beside) { const y = (row.median ? innerEdge : highwaySide)(route, row.s, (row.nx * frameAt(route, row.s).nx + row.nz * frameAt(route, row.s).nz) > 0 ? 1 : -1).height; rules.push({ from: d.us[k]!, to: d.us[k]!, min: y, max: y }); } });
    const hosted = rules.length;
    // Other roads already in place: meet them at a shared end, clear them at a crossing.
    for (const [id, u] of [[d.spec.startsOn, 0], [d.spec.endsOn, end]] as const) {
      const host = id ? done.get(id) : undefined; if (!host) continue;
      const p = d.path[u === 0 ? 0 : d.path.length - 1]!, near = nearestRow(host, p.x, p.z);
      if (near.distance < 14) rules.push({ from: u, to: u, min: near.y - .02, max: near.y - .02 });
      // It leaves the other road only where the two no longer lie side by side.
      for (let k = u === 0 ? 0 : d.rows.length - 1, step = u === 0 ? 1 : -1; k >= 0 && k < d.rows.length && Math.abs(d.us[k]! - u) < 160; k += step) {
        const row = d.rows[k]!, hit = [row.left, (row.left + row.right) / 2, row.right].map(o => index.at(row.x + row.nx * o, row.z + row.nz * o, .3).find(h => h.plan === host)).filter(h => !!h); if (row.beside || !hit.length) break;
        const y = hit.reduce((sum, h) => sum + h.y, 0) / hit.length - .02; if (Math.abs(d.us[k]! - u) > .01) rules.push({ from: d.us[k]!, to: d.us[k]!, min: y, max: y });
      }
    }
    // Where it ends on a street under the highway, or leaves the side of its bridge for one, that street's height holds and not the deck's: the run down to it is as long as it needs.
    const onHost = rules.slice(hosted), nearest = (r: HeightRule) => onHost.reduce((a, b) => Math.abs(b.from - r.from) < Math.abs(a.from - r.from) ? b : a);
    const besideIt = [...sides, ...flush], apart = (r: HeightRule) => Math.abs(nearest(r).from - r.from), off = (r: HeightRule) => Math.abs(nearest(r).min! - r.min!);
    if (onHost.length && besideIt.some(r => apart(r) < 1 && off(r) > SAME_LEVEL_M)) {
      const held = new Set(besideIt.filter(r => off(r) <= (apart(r) < 1 ? SAME_LEVEL_M : .3 + apart(r) * RUN_DOWN)));
      for (const [list, soft] of [[flush, () => true], [above, () => true], [rules, (r: HeightRule) => sides.has(r)]] as const) for (let i = list.length - 1; i >= 0; i--) { const r = list[i]!; if (soft(r) && (list === above ? off({ ...r, min: r.min! - LINK_CLEARANCE_M - deck }) > SAME_LEVEL_M && apart(r) < 1 : !held.has(r))) list.splice(i, 1); }
    }
    for (const c of crossings) {
      const mine = c.a === d ? c : c.b === d ? { a: c.b, b: c.a, ua: c.ub, ub: c.ua, over: -c.over } : null;
      if (!mine) continue;
      const other = done.get(mine.b.spec.id); if (!other) continue;
      const y = heightAt(other, mine.ub), reach = 9;
      if (mine.over > 0) rules.push({ from: mine.ua - reach, to: mine.ua + reach, min: y + LINK_CLEARANCE_M + deck });
      else rules.push({ from: mine.ua - reach, to: mine.ua + reach, max: y - LINK_DECK_M[mine.b.spec.kind] - LINK_CLEARANCE_M });
    }
    // The ramps still to come that run from here to the highway: near enough to its height for them to climb.
    const reachable: HeightRule[] = [];
    for (const e of drafts) {
      if (e === d || done.has(e.spec.id)) continue;
      const atStart = e.spec.startsOn === d.spec.id, end = atStart ? e.joins : e.spec.endsOn === d.spec.id ? e.leaves : undefined; if (!end) continue;
      const p = e.path[atStart ? 0 : e.path.length - 1]!, free = e.rows.filter(r => !r.beside).length * ROW_M, side = end.carriageway === 'with' ? 1 : -1 as 1 | -1, y = (end.median ? innerEdge : highwaySide)(route, end.noseM, side).height, give = Math.max(.3, (free - 12) * MAX_GRADE.ramp * .9);
      let best = Infinity, u = 0; d.path.forEach((q, k) => { const l = flatM(q.x - p.x, q.z - p.z); if (l < best) { best = l; u = d.us[k]!; } });
      if (best < 20) reachable.push({ from: u, to: u, min: y - give, max: y + give });
      // A connector can touch its host shoulder immediately after the
      // highway nose, long before the endpoint. The endpoint constraint
      // alone lets this shared pavement fall away in one station. Bring
      // the host within a gentle vertical-curve envelope at the first
      // shared rows; the existing solver keeps stronger crossing rules.
      // Never infer the grade of an elevated ramp or its bridge from this.
      if (kind !== 'ramp' || e.spec.kind !== 'ramp' || d.spec.level!==0 || e.spec.level!==0 || d.spec.bridges?.length || e.spec.bridges?.length) continue;
      const step=atStart?-1:1,noseIndex=atStart?e.rows.findIndex(r=>r.beside):e.rows.map(r=>r.beside).lastIndexOf(true);
      const nose=e.rows[noseIndex],prior=e.rows[noseIndex-step];
      if(!nose||!prior?.beside)continue;
      const h=(r:LinkRow)=>(r.median?innerEdge:highwaySide)(route,r.s,side).height;
      const travelGrade=(h(nose)-h(prior))/Math.abs(nose.u-prior.u);
      for(let j=noseIndex+step;e.rows[j]&&!e.rows[j]!.beside;j+=step){
        const row=e.rows[j]!,distance=Math.abs(row.u-nose.u);
        if(distance>30||row.bridge||row.hideAll)break;
        const probes=[row.left,(row.left+row.right)/2,row.right];
        for(let k=1;k<d.rows.length;k++){
          const a=d.rows[k-1]!,b=d.rows[k]!;
          if(a.beside||b.beside||a.bridge||b.bridge||Math.abs(a.s-row.s)>30)continue;
          const hit=probes.some(o=>within(a,b,row.x+row.nx*o,row.z+row.nz*o,.3));
          if(!hit)continue;
          // Allow the two pavements to differ by ordinary crossfall, and
          // widen the allowed range with vertical curvature away from the nose.
          const station=flatM(a.x-row.x,a.z-row.z)<flatM(b.x-row.x,b.z-row.z)?a:b;
          const expected=h(nose)+travelGrade*distance,margin=.15+.0015*distance*distance;
          reachable.push({from:station.u,to:station.u,min:expected-margin,max:expected+margin});
          break;
        }
      }
    }
    // The roads still to come that dive under the highway a short way from here: this one lies as low as it takes for them to climb up to it.
    if (kind === 'road') for (const e of drafts) {
      if (e === d || done.has(e.spec.id) || e.spec.kind !== 'road') continue;
      for (const [id, atStart] of [[e.spec.startsOn, true], [e.spec.endsOn, false]] as const) {
        if (id !== d.spec.id) continue;
        const total = e.us.at(-1)!, p = e.path[atStart ? 0 : e.path.length - 1]!, crossed = highwayCrossings(route, e);
        let best = Infinity, u = 0; d.path.forEach((q, k) => { const l = flatM(q.x - p.x, q.z - p.z); if (l < best) { best = l; u = d.us[k]!; } });
        if (best >= 14) continue;
        const over = (c: typeof crossed[number]) => !highwayBridgeAt(route, c.s) || e.bridges.some(([a, b]) => b > c.from && a < c.to), heights = (c: typeof crossed[number]) => [-25, 0, 25].map(o => route.sample(Math.max(0, Math.min(route.length, c.s + o))).y + ROAD_SURFACE_RISE_M), free = (c: typeof crossed[number]) => atStart ? c.from : total - c.to;
        const next = crossed.reduce<typeof crossed[number] | undefined>((a, b) => !a || free(b) < free(a) ? b : a, undefined); if (!next) continue;
        if (!over(next)) reachable.push({ from: u, to: u, max: Math.min(...heights(next)) - HIGHWAY_DECK_M - LINK_CLEARANCE_M + Math.max(1, (free(next) - 8) * DIVE_GRADE) });
        // And as high as it takes for one that comes down from its bridge: the deck reaches 6 m past the verge, and the two lie side by side for some 20 m.
        else reachable.push({ from: u, to: u, min: Math.max(...heights(next)) + LINK_CLEARANCE_M + LINK_DECK_M.road - Math.max(1, (free(next) - 26) * DIVE_GRADE) });
      }
    }
    // Two roads that share pavement without one bridging the other are one surface there.
    // Two ramps that run into the same street side by side keep together on a slightly steeper last stretch too.
    let together = false;
    const shared: HeightRule[] = [], bridged = (id: string, u: number) => crossings.some(c => (c.a === d && c.b.spec.id === id && Math.abs(c.ua - u) < 24) || (c.b === d && c.a.spec.id === id && Math.abs(c.ub - u) < 24));
    d.rows.forEach((row, k) => {
      const wide = row.right - row.left; if (row.beside || wide < 3) return;
      for (const o of [row.left + .5, (row.left + row.right) / 2, row.right - .5]) for (const h of index.at(row.x + row.nx * o, row.z + row.nz * o)) {
        const u = d.us[k]!; if (h.plan.spec.id === d.spec.startsOn && u < HOST_END_M || h.plan.spec.id === d.spec.endsOn && u > end - HOST_END_M || h.plan.spec.kind === 'path' || h.plan.spec.kind === 'rail' || kind === 'path' || kind === 'rail' || alongside[k]?.longBridge && !h.row.bridge) continue;
        // One that begins or ends here meets this road, whatever crosses near by.
        if (bridged(h.plan.spec.id, u) && Math.min(h.row.u, h.plan.rows.at(-1)!.u - h.row.u) > 8) continue;
        together ||= kind === 'ramp' && h.plan.spec.kind === 'ramp' && !!d.spec.endsOn && h.plan.spec.endsOn === d.spec.endsOn;
        if (!shared.some(r => r.from === u)) shared.push({ from: u, to: u, min: h.y - .02, max: h.y - .02 });
      }
    });
    if (shared.length) {
      const plain = solveHeights(d.us, d.path.map(p => p.ground + .25), [...rules, ...flush, ...reachable], MAX_GRADE[kind]), joined = solveHeights(d.us, d.path.map(p => p.ground + .25), [...rules, ...flush, ...reachable, ...shared], MAX_GRADE[kind]);
      if (joined.grade <= Math.max(MAX_GRADE[kind] * (kind === 'road' ? 1.52 : together ? 1.7 : 1.42), plain.grade * 1.1)) rules.push(...shared);
      // Too far above the road it meets to come down to it: the map left out a short bridge there.
      else if (kind === 'ramp' && shared.every(r => plain.y[d.us.indexOf(r.from)]! > r.min! + SAME_LEVEL_M)) {
        const over = shared.map(r => ({ from: r.from - 6, to: r.to + 6, min: r.min! + LINK_CLEARANCE_M + deck }));
        if (solveHeights(d.us, d.path.map(p => p.ground + .25), [...rules, ...flush, ...reachable, ...over], MAX_GRADE[kind]).grade <= Math.max(MAX_GRADE[kind] * 1.42, plain.grade * 1.1)) { rules.push(...over); d.bridges.push([shared[0]!.from - 8, shared.at(-1)!.from + 8]); }
      }
    }
    // One that meets the highway where a ramp of another junction runs between the two comes up to the highway's edge all the same.
    if (d.spec.meets) {
      const k = d.spec.meets === 'start' ? 0 : d.rows.length - 1, u = d.us[k]!, row = d.rows[k]!, f = frameAt(route, row.s), edge = highwaySide(route, row.s, (row.x - f.x) * f.nx + (row.z - f.z) * f.nz > 0 ? 1 : -1);
      if (!d.bridges.length && ![...rules, ...flush, ...shared].some(r => r.min !== undefined && Math.abs(r.from - u) < 12) && Math.abs(d.path[k]!.ground - edge.height) < 5) rules.push({ from: u, to: u, min: edge.height - .02, max: edge.height - .02 });
    }
    // One that goes on as another, or parts into two, before a road that both end on is drawn: they share the height where they part.
    for (const [u, k, free] of [[0, 0, !done.has(d.spec.startsOn ?? '') && !d.leaves], [end, d.rows.length - 1, !done.has(d.spec.endsOn ?? '') && !d.joins]] as const) {
      if (!free || kind !== 'ramp' || shared.some(r => Math.abs(r.from - u) < 8)) continue; const row = d.rows[k]!, middle = (r: LinkRow) => { const o = (r.left + r.right) / 2; return [r.x + r.nx * o, r.z + r.nz * o] as const; }, [x, z] = middle(row);
      const tip = [...done.values()].filter(p => p.spec.kind === 'ramp').flatMap(p => [p.rows[0]!, p.rows.at(-1)!]).find(r => { const [a, b] = middle(r); return !r.beside && flatM(a - x, b - z) < 14; });
      if (tip) rules.push({ from: u, to: u, min: tip.y - .02, max: tip.y - .02 });
    }
    const ground = d.path.map(p => p.ground + .25);
    let beside = flush, solved = solveHeights(d.us, ground, [...rules, ...flush, ...reachable], MAX_GRADE[kind]);
    if (flush.length && !d.spec.meets && solved.grade > MAX_GRADE[kind] * 1.4) { const high = solveHeights(d.us, ground, [...rules, ...above, ...reachable], MAX_GRADE[kind]); if (high.grade < solved.grade * .8) { solved = high; beside = above; } }
    if (reachable.length && solved.grade > MAX_GRADE[kind] * 1.4) { const plain = solveHeights(d.us, ground, [...rules, ...beside], MAX_GRADE[kind]); if (plain.grade < solved.grade * .8) solved = plain; }
    // Where the map takes it on over the land it comes down on it, or up to it, somewhat steeper than it would if it must.
    const open: HeightRule[] = [];
    if (d.spec.kind !== 'rail') for (const [k, free] of [[0, !d.spec.startsOn && !d.leaves && d.spec.meets !== 'start'], [d.us.length - 1, !d.spec.endsOn && !d.joins && d.spec.meets !== 'end']] as const) {
      const u = d.us[k]!; if (!free) continue;
      // Cut off on another road that the map has it join a little farther on: it ends at that road's height, not on the land beside it.
      const row = d.rows[k]!, over = [0, row.left * .7, row.right * .7].flatMap(o => index.at(row.x + row.nx * o, row.z + row.nz * o)).filter(h => h.plan.spec.kind === 'road' || h.plan.spec.kind === 'ramp');
      if (over.length) { const y = over.reduce((n, h) => n + h.y, 0) / over.length - .02; if (Math.abs(solved.y[k]! - y) < 4) open.push({ from: u, to: u, min: y, max: y }); continue; }
      if (drafts.some(e => e !== d && !done.has(e.spec.id) && e.spec.kind !== 'path' && e.spec.kind !== 'rail' && e.rows.some(r => flatM(r.x - row.x, r.z - row.z) < 7))) continue;
      if (!d.bridges.some(([a, b]) => u > a - 1 && u < b + 1) && Math.abs(solved.y[k]! - ground[k]!) > .15) open.push({ from: u, to: u, min: ground[k]! - .15, max: ground[k]! + .05 });
    }
    if (open.length) { const down = solveHeights(d.us, ground, [...rules, ...beside, ...reachable, ...open], MAX_GRADE[kind]); if (down.grade <= Math.max(OPEN_GRADE, solved.grade * 1.05)) { solved = down; rules.push(...open); } }
    // A loop whose end lies against its own side is one surface there, at whichever height keeps it gentlest.
    if (kind === 'road') for (const from of [0, d.us.length - 1]) {
      const pairs: Array<readonly [number, number]> = [];
      for (let k = from, step = from ? -1 : 1; k >= 0 && k < d.rows.length && Math.abs(d.us[k]! - d.us[from]!) < 60; k += step) {
        const row = d.rows[k]!; let best = -1, near = Infinity;
        d.rows.forEach((r, j) => { const m = flatM(r.x - row.x, r.z - row.z); if (Math.abs(d.us[j]! - d.us[k]!) > 60 && m < near && m < (row.right - row.left + r.right - r.left) / 2 + .3) { near = m; best = j; } });
        if (best < 0) break; pairs.push([k, best]);
      }
      if (!pairs.some(([k, j]) => Math.abs(solved.y[k]! - solved.y[j]!) > .1) || pairs.some(([k, j]) => Math.abs(solved.y[k]! - solved.y[j]!) > (closed(d) ? 9 : 4))) continue;
      const tries = [0, .25, .5, .75, 1].map(t => { const level = pairs.flatMap(([k, j]): HeightRule[] => { const y = solved.y[k]! + (solved.y[j]! - solved.y[k]!) * t; return [k, j].map(i => ({ from: d.us[i]!, to: d.us[i]!, min: y - .02, max: y + .02 })); }); return { level, made: solveHeights(d.us, ground, [...rules, ...beside, ...reachable, ...level], MAX_GRADE[kind]) }; });
      const best = tries.reduce((a, b) => b.made.grade < a.made.grade ? b : a);
      if (best.made.grade <= Math.max(OPEN_GRADE, solved.grade * 1.05)) { solved = best.made; rules.push(...best.level); }
    }
    // The outside of a skew ramp can hang over a lower street without
    // its centreline crossing that street. Give its slab the same clearance
    // as a mapped bridge, provided the approaches still fit.
    if (kind === 'ramp') {
      const spans: HeightRule[] = [];
      d.rows.forEach((row, k) => {
        if (row.beside || row.right - row.left < 1) return;
        for (const o of [row.left, row.right]) for (const hit of index.at(row.x + row.nx * o, row.z + row.nz * o, .4)) {
          if (hit.plan.spec.kind !== 'road' || hit.plan.spec.id === d.spec.startsOn || hit.plan.spec.id === d.spec.endsOn) continue;
          const gap = solved.y[k]! - hit.y;
          if (gap > 2.6 && gap < deck + 3.2) spans.push({ from: row.u - 3, to: row.u + 3, min: hit.y + LINK_CLEARANCE_M + deck });
        }
      });
      if (spans.length) {
        const raised = solveHeights(d.us, ground, [...rules, ...beside, ...reachable, ...spans], MAX_GRADE[kind]);
        if (raised.grade <= Math.max(.12, solved.grade)) { solved = raised; rules.push(...spans); }
      }
    }
    if (beside.length) {
      const from = beside[0]!.from, to = beside.at(-1)!.to;
      if (beside === above) d.bridges.push([from - 8, to + 8]); else d.bridges = d.bridges.filter(([a, b]) => beside.every(r => r.from < a || r.from > b));
    }
    d.rows.forEach((row, k) => {
      row.y = solved.y[k]!;
      row.bridge = d.bridges.some(([a, b]) => row.u >= a - .01 && row.u <= b + .01);
      if (row.beside) row.tilt = row.median ? .01 : -.01;
      if (row.beside) row.y -= row.tilt * (row.median ? row.right : row.left); // the edge height is that of the paved edge
    });
    if (d.spec.meets) lieAlong(route, d.rows, d.spec.meets);
    const ss = d.rows.map(r => r.s), plan: LinkPlan = { spec: d.spec, rows: d.rows, ...(d.leaves ? { leaves: d.leaves } : {}), ...(d.joins ? { joins: d.joins } : {}), grade: solved.grade, fromM: Math.min(...ss), toM: Math.max(...ss) };
    meet(route, plan, index);
    done.set(d.spec.id, plan); if(!d.spec.sharedDeckPath)index.add(plan); links.push(plan); limits.set(plan, [...rules, ...beside]);
  };
  // Roads first, then ramps after the roads they end on.
  const visit = (d: Draft, stack: Set<Draft>) => {
    if (done.has(d.spec.id) || stack.has(d)) return;
    stack.add(d);
    for (const id of [d.spec.startsOn, d.spec.endsOn]) { const host = id ? byId.get(id) : undefined; if (host && rank(host.spec) <= rank(d.spec)) visit(host, stack); }
    solve(d); stack.delete(d);
  };
  for (const d of drafts) visit(d, new Set());
  // Two roads can end on each other, one at either end: the one that was drawn first comes up or down to the other at its own end.
  for (const plan of links) if (plan.spec.kind === 'road' && !plan.spec.meets) for (const step of [1, -1]) {
    const { rows } = plan, first = step > 0 ? 0 : rows.length - 1, row = rows[first]!, middle = (r: LinkRow) => (r.left + r.right) / 2;
    if (row.beside || row.bridge || row.hideAll) continue;
    const hit = index.at(row.x + row.nx * middle(row), row.z + row.nz * middle(row), 0, plan).find(h => h.plan.spec.kind === 'road'), dy = hit ? hit.y - .025 - row.y - row.tilt * middle(row) : 0;
    if (!hit || Math.abs(dy) < .06 || Math.abs(dy) > 2.6) continue;
    let free = 0; for (let i = first + step; rows[i] && !rows[i]!.beside && !rows[i]!.bridge; i += step) { const r = rows[i]!; if ([r.left, middle(r), r.right].some(o => index.at(r.x + r.nx * o, r.z + r.nz * o, .4, plan).some(h => h.plan !== hit.plan))) break; free = Math.abs(r.u - row.u); }
    const reach = Math.min(free, Math.max(20, Math.abs(dy) / .04)); if (reach < Math.abs(dy) / .1) continue;
    for (const r of rows) r.y += dy * (1 - smooth(Math.abs(r.u - row.u) / reach));
  }
  // A side road that leaves the highway and comes back to it is mapped as two, each from its own mouth: where they part both take the height that keeps them gentlest.
  for (const a of links) for (const b of links) {
    if (a.spec.kind !== 'road' || b.spec.kind !== 'road' || a.spec.meets !== 'start' || b.spec.meets !== 'end') continue;
    const p = a.rows.at(-1)!, q = b.rows[0]!, dy = q.y - p.y; if (flatM(p.x - q.x, p.z - q.z) > 10 || Math.abs(dy) < .06) continue;
    // As far as the row that the highway holds.
    const held = (plan: LinkPlan, at: number) => Math.max(5, Math.min(...limits.get(plan)!.filter(r => r.min !== undefined && Math.abs(r.from - at) > 5).map(r => Math.abs(r.from - at)), plan.rows.at(-1)!.u) - 1);
    const ra = held(a, p.u), rb = held(b, q.u), moved = (rows: readonly LinkRow[], at: number, by: number, reach: number) => rows.map(r => r.y + by * (1 - smooth(Math.abs(r.u - at) / reach)));
    const steepest = (rows: readonly LinkRow[], ys: readonly number[]) => ys.reduce((most, y, i) => i ? Math.max(most, Math.abs(y - ys[i - 1]!) / Math.max(1, rows[i]!.u - rows[i - 1]!.u)) : 0, 0);
    let best: { most: number; ya: number[]; yb: number[] } | undefined;
    for (let t = 0; t <= 1.001; t += .1) { const ya = moved(a.rows, p.u, dy * t, ra), yb = moved(b.rows, q.u, dy * (t - 1), rb), most = Math.max(steepest(a.rows, ya), steepest(b.rows, yb)); if (!best || most < best.most - 1e-3) best = { most, ya, yb }; }
    a.rows.forEach((r, i) => { r.y = best!.ya[i]!; }); b.rows.forEach((r, i) => { r.y = best!.yb[i]!; });
    for (const plan of [a, b]) (plan as { grade: number }).grade = Math.max(plan.grade, best!.most);
    limits.get(a)!.push({ from: p.u, to: p.u, min: p.y, max: p.y }); limits.get(b)!.push({ from: q.u, to: q.u, min: q.y, max: q.y });
  }
  // Brows are rounded once all heights are known, away from every other road, so that no other road moves with them.
  for (const plan of links) {
    if (plan.spec.kind === 'rail') continue;
    const { rows } = plan, own = rows.map(row => row.y), alone = rows.map(row => !row.beside && !row.hideAll && !onHighway(route, row, -1) && ![row.left - 1, (row.left + row.right) / 2, row.right + 1].some(o => index.at(row.x + row.nx * o, row.z + row.nz * o, .5, plan).some(hit => Math.abs(hit.y - row.y) < 6.5)));
    const round = roundCrests(rows.map(row => row.u), own, [...limits.get(plan)!, ...rows.flatMap((row, i): HeightRule[] => alone[i] ? [] : [{ from: row.u, to: row.u, max: row.y }])], MAX_GRADE[plan.spec.kind]);
    rows.forEach((row, i) => { row.y = round.y[i]!; }); (plan as { grade: number }).grade = Math.max(plan.grade, round.grade);
    // A ramp may follow the edge of its host for several rows. The wide
    // shoulder buffer above can hold even the first independent row still.
    // At the end of that overlap check the actual pavement on both sides.
    if (plan.spec.kind !== 'ramp' || !(plan.spec.startsOn || plan.spec.endsOn)) continue;
    const abrupt = rows.some((r, i) => {
      const a = rows[i - 1], b = rows[i + 1];
      return a && b && r.u - a.u >= 1 && b.u - r.u >= 1
        && (r.y - a.y) / (r.u - a.u) - (b.y - r.y) / (b.u - r.u) > .1;
    });
    if (abrupt) {
      const free = rows.map((r, i) => !r.bridge && (alone[i] || !r.beside && !r.hideAll && !onHighway(route, r, -1)
        && ![r.left, (r.left + r.right) / 2, r.right].some(o => index.at(r.x + r.nx * o, r.z + r.nz * o, .3, plan).length)));
      const held = rows.flatMap((r, i): HeightRule[] => free[i] ? [] : [{ from: r.u, to: r.u, max: r.y }]);
      const eased = roundCrests(rows.map(r => r.u), round.y, [...limits.get(plan)!, ...held], .12);
      rows.forEach((r, i) => { r.y = eased.y[i]!; });
      (plan as { grade: number }).grade = Math.max(plan.grade, eased.grade);
    }
  }
  // A clearance constraint can force a steep ramp. Ease the first
  // change of grade out of the parallel lane over the next few rows.
  for (const { spec, rows } of links) if (spec.kind === 'ramp') {
    const height = (r: LinkRow) => r.y + r.tilt * r.laneLeft;
    for (let k = 1; k < rows.length; k++) {
      const a = rows[k - 1]!, b = rows[k]!;
      if (a.beside === b.beside) continue;
      const step = a.beside ? 1 : -1, start = a.beside ? k : k - 1;
      const nose = a.beside ? a : b, free = rows[start]!;
      const rise = height(free) - height(nose), limit = .1 * Math.abs(free.u - nose.u);
      if (Math.abs(rise) <= limit) continue;
      const dy = Math.sign(rise) * limit - rise;
      for (let i = start; rows[i] && !rows[i]!.beside; i += step) {
        const r = rows[i]!, t = Math.abs(r.u - free.u) / 24;
        if (t >= 1 || r.hideAll) break;
        r.y += dy * (1 - smooth(t));
      }
    }
  }
  // If raising either approach would meet another surface, cut the
  // crest itself where the crossing rules leave room. Each move brings
  // both adjacent grades towards their weighted average. Keep the ends,
  // common pavement and bridge clearances fixed.
  for (const plan of links) {
    if (plan.spec.kind !== 'road' && plan.spec.kind !== 'ramp') continue;
    const { rows } = plan, low = new Map<LinkRow, number>();
    for (let pass = 0; pass < 8; pass++) {
      let moved = false;
      for (let i = 1; i + 1 < rows.length; i++) {
        const a = rows[i - 1]!, b = rows[i]!, c = rows[i + 1]!;
        const before = b.u - a.u, after = c.u - b.u;
        if (b.beside || b.hideAll || before < 1 || after < 1) continue;
        const change = (b.y - a.y) / before - (c.y - b.y) / after;
        if (change < .07) continue;
        if (!low.has(b)) {
          let floor = b.y - .24;
          // At a level junction only lower pavement standing proud of the
          // other road. Keep the full underside of elevated crossings.
          if (b.bridge || onHighway(route, b, -1)) floor = b.y;
          for (const o of [b.left, (b.left + b.right) / 2, b.right]) {
            for (const h of index.at(b.x + b.nx * o, b.z + b.nz * o, .3, plan)) {
              const gap = b.y + o * b.tilt - h.y;
              if (gap > -1.5 && gap < 6.5) floor = Math.max(floor, b.y - (gap > 1.5 ? 0 : gap + .025));
            }
          }
          low.set(b, floor);
        }
        const drop = Math.min(b.y - low.get(b)!, (change - CREST) / (1 / before + 1 / after));
        if (drop > .001) { b.y -= drop; moved = true; }
      }
      if (!moved) break;
    }
  }
  const moved = new Set<LinkPlan>();
  // A one-way loop can return to its own first cross-section. The
  // spatial index intentionally returns only one hit per road, so walk
  // its remote segments directly and match their grade across the overlap.
  for (const loop of links) {
    const { spec, rows } = loop;
    if (spec.kind !== 'road' || !spec.oneway || spec.meets) continue;
    for (const tip of [rows[0]!, rows.at(-1)!]) {
      if (tip.bridge || tip.hideAll) continue;
      for (let i = 1; i < rows.length; i++) {
        const a = rows[i - 1]!, b = rows[i]!;
        if (Math.abs(a.u - tip.u) < 60 || flatM(a.x - tip.x, a.z - tip.z) > 18) continue;
        const host = within(a, b, tip.x, tip.z, .1);
        if (!host || Math.abs(host.y - tip.y) > 1.5) continue;
        // The next junction already shares this road's original grade.
        // Return to it before either edge touches the joining pavement.
        let reach = 45;
        moved.add(loop);
        for (const r of rows) {
          const d = Math.abs(r.u - tip.u);
          if (d <= ROW_M || d >= reach) continue;
          if (r.bridge || [r.left, 0, r.right].some(o => index.at(r.x + r.nx * o, r.z + r.nz * o, .1, loop)
            .some(h => h.plan.spec.kind === 'road' && Math.abs(h.y - r.y) < SAME_LEVEL_M))) reach = d;
        }
        for (const r of rows) {
          const d = Math.abs(r.u - tip.u);
          if (d >= reach || r.bridge) continue;
          const target = within(a, b, r.x, r.z, 4)?.y ?? host.y;
          r.y += (target - r.y) * (1 - smooth(Math.max(0, d - ROW_M) / (reach - ROW_M)));
        }
        break;
      }
    }
  }
  for (const plan of links) {
    if (plan.spec.kind === 'path' || plan.spec.kind === 'rail' || plan.spec.meets) continue;
    const { rows } = plan, middle = (r: LinkRow) => (r.left + r.right) / 2, over = (r: LinkRow, margin: number) => index.at(r.x + r.nx * middle(r), r.z + r.nz * middle(r), margin, plan);
    for (const [id, first, step] of [[plan.spec.startsOn, 0, 1], [plan.spec.endsOn, rows.length - 1, -1]] as const) {
      const host = links.find(h => h !== plan && h.spec.id === id); if (!host) continue;
      // A roundabout can have been levelled after the ramps that begin or end on it were laid: those come along, and run out to their own height.
      const end = rows[first]!, lies = over(end, .1).find(h => h.plan === host);
      if (moved.has(host) && lies && Math.abs(lies.y - .025 - end.y - end.tilt * middle(end)) > .25) meet(route, plan, index, [host]);
      // A straight line from below up to a steep road's edge ends in a ledge: the last row before it is as high as that edge, but no higher than the row on it.
      let k = first; while (rows[k] && over(rows[k]!, .1).some(h => h.plan === host)) k += step;
      const row = rows[k]; if (k === first || !row || row.beside || row.bridge) continue;
      const o = middle(row), edge = index.near(row.x + row.nx * o, row.z + row.nz * o, ROW_M).find(h => h.plan === host), on = rows[k - step]!, dy = edge ? Math.min(edge.y - .025, on.y + on.tilt * middle(on)) - row.y - row.tilt * o : 0; if (plan.spec.kind !== 'ramp' || dy < .38 || dy > 1) continue;
      // Only on pavement of its own: another road on the way has been levelled with it already. One that begins or ends on it follows.
      const follows = (g: LinkPlan) => (g.spec.startsOn === plan.spec.id || g.spec.endsOn === plan.spec.id) && links.indexOf(g) > links.indexOf(plan);
      let reach = 0; for (let i = k; rows[i] && !rows[i]!.beside && !rows[i]!.bridge && over(rows[i]!, .3).every(h => h.plan === host || follows(h.plan)); i += step) reach = Math.abs(rows[i]!.u - row.u);
      reach = Math.min(40, reach); if (reach < 25) continue;
      for (let i = k; rows[i]; i += step) { const share = 1 - smooth(Math.abs(rows[i]!.u - row.u) / reach); if (share <= 0) break; rows[i]!.y += dy * share; }
    }
  }
  // Every part that lies over another road is a deck, so that no wall or abutment stands in the road below; and so is a
  // lane beside the highway's own bridge: without one it was a sheet in the air, with nothing under it.
  for (const plan of links) {
    const beside = plan.rows.map(row => row.beside && !row.hideAll && row.right - row.left > .3 && route.sample(row.s).structure === 'bridge');
    // One row alone is no deck yet: a sliver where the lane begins.
    plan.rows.forEach((row, i) => { if (beside[i] && (i > 0 && (beside[i - 1] || plan.rows[i - 1]!.bridge) || beside[i + 1] || plan.rows[i + 1]?.bridge)) row.bridge = true; });
    const { rows } = plan, under = (row: LinkRow) => [row.left - .4, (row.left + row.right) / 2, row.right + .4].some(o => index.at(row.x + row.nx * o, row.z + row.nz * o, .3, plan).some(h => h.y < row.y - 2.6 && !(h.row.beside && tunnelTopAt(route, row.s) !== undefined)));
    const reach = rows.map((row, i) => !row.hideAll && row.right - row.left > .05 && [row, rows[i - 1], rows[i + 1]].some(r => r && r.beside === row.beside && under(r)));
    rows.forEach((row, i) => { if (reach[i]) row.bridge = true; });
    if(trials.ends==="a")widenSpans(rows);
    if(trials.ends==='c'||trials.ends==='d')clearReturns(rows,i=>{
      const probe=(k:number,t:number)=>{
        const a=rows[i],b=rows[k],lerp=(x:number,y:number)=>x+(y-x)*t;
        const r=t===0?a:{
          x:lerp(a.x,b.x),y:lerp(a.y,b.y),z:lerp(a.z,b.z),s:lerp(a.s,b.s),
          nx:lerp(a.nx,b.nx),nz:lerp(a.nz,b.nz),
          left:lerp(a.left,b.left),right:lerp(a.right,b.right),
        };
        const f=frameAt(route,r.s);
        const l=highwaySide(route,r.s,-1),h=highwaySide(route,r.s,1);
        const samples=Math.ceil(r.right-r.left+2);
        for(let j=0;j<=samples;j++){
          const o=r.left-1+(r.right-r.left+2)*j/samples;
          const x=r.x+r.nx*o,z=r.z+r.nz*o,d=(x-f.x)*f.nx+(z-f.z)*f.nz;
          if(d>l.verge-.6&&d<h.verge+.6&&f.y<r.y-3)return true;
          if(index.at(x,z,1,plan).some(hit=>hit.y<r.y-LINK_DECK_M[plan.spec.kind]))return true;
        }
        return false;
      };
      return trials.ends==='d'?blockedBay(rows,i,probe):probe(i,0);
    });
  }
  // Edge lines of a road stop at the mouths of the roads that end on it.
  for (const plan of links) for (const row of plan.rows) for (const side of ['left', 'right'] as const) {
    const o = side === 'left' ? row.laneLeft : row.laneRight, x = row.x + row.nx * o, z = row.z + row.nz * o, y = row.y + row.tilt * o;
    if (index.at(x, z, 0, plan).some(hit => Math.abs(hit.y - y) < SAME_LEVEL_M && (hit.lane || rank(hit.plan.spec) < rank(plan.spec)))) { if (side === 'left') row.hideLeft = true; else row.hideRight = true; }
  }
  if(trials.roads!=='now'){
    const removed=new Set<string>();
    for(const plan of links){
      const {rows,spec}=plan, before=rows.map(r=>r.y);
      if(spec.kind==='rail')continue;
      if(spec.kind==='path')continue;
      const last=rows.at(-1)!.u, draft=byId.get(spec.id)!;
      const bounds=trials.roads==='e'||trials.roads==='f'?rows.map(r=>{
        let low=-Infinity,high=Infinity;
        for(const rule of limits.get(plan)!)if(r.u>=rule.from-.1&&r.u<=rule.to+.1){
          low=Math.max(low,rule.min??-Infinity);
          high=Math.min(high,rule.max??Infinity);
        }
        return {low,high};
      }):undefined;
      // Where it touches another road or ramp, both keep the height they agreed on.
      const met=trials.roads==='g'?rows.map(r=>[r.left,0,r.right].flatMap(d=>index.at(r.x+r.nx*d,r.z+r.nz*d,1,plan).map(h=>h.y))):undefined;
      const touches=met?.map((heights,i)=>heights.some(y=>Math.abs(y-rows[i]!.y)<3));
      const fixed=rows.map((r,i)=>{
        if(touches?.[i])return true;
        const mouth=spec.meets==='start'?r.u:spec.meets==='end'?last-r.u:Infinity;
        if(mouth<=8 && !r.bridge && !r.beside){
          const tip=rows[spec.meets==='start'?0:rows.length-1];
          r.y=tip.y+(route.sample(r.s).y-route.sample(tip.s).y);
          return true;
        }
        return !!(r.beside||r.bridge||r.hideAll||i===0&&spec.startsOn||i===rows.length-1&&spec.endsOn||
          !bounds&&limits.get(plan)!.some(rule=>r.u>=rule.from-.1&&r.u<=rule.to+.1)||
          index.at(r.x,r.z,1,plan).some(h=>Math.abs(h.y-r.y)<3));
      });
      // Pin the first full station after a parallel acceleration lane.
      // Its height follows the carriageway tangent, including descending ramps.
      for(const step of [1,-1]){
        let i=step===1?0:rows.length-1;
        if(!rows[i].beside)continue;
        while(rows[i+step]?.beside)i+=step;
        const start=rows[i],before=rows[i-step];
        if(!before)continue;
        const grade=(start.y-before.y)/(start.u-before.u||1);
        for(let k=i+step;rows[k]&&Math.abs(rows[k].u-start.u)<=9;k+=step){
          if(fixed[k])break;
          rows[k].y=start.y+grade*(rows[k].u-start.u);
          fixed[k]=true;
        }
      }
      const target=rows.map((r,i)=>draft.path[i]!.ground+.25);
      if(trials.roads==="b")rows.forEach((r,i)=>{
        let sum=0,total=0;
        for(let j=i;j>=0&&r.u-rows[j].u<54;j--){const w=Math.exp(-(((r.u-rows[j].u)/18)**2));sum+=w*draft.path[j].ground;total+=w;}
        for(let j=i+1;j<rows.length&&rows[j].u-r.u<54;j++){const w=Math.exp(-(((r.u-rows[j].u)/18)**2));sum+=w*draft.path[j].ground;total+=w;}
        target[i]=sum/total+.25;
      });
      if(trials.roads==='d'||trials.roads==='g'||bounds){
        // Minimise bending first, with a weak earthwork penalty, before
        // projection. Use actual station spacing at the ends and corners.
        const source=target.slice();
        for(let pass=0;pass<40;pass++){
          for(let j=1;j<rows.length-1;j++){
            const k=pass%2?rows.length-1-j:j;
            if(fixed[k]){target[k]=rows[k].y;continue;}
            const t=(rows[k].u-rows[k-1].u)/(rows[k+1].u-rows[k-1].u);
            target[k]=.96*((1-t)*target[k-1]+t*target[k+1])+.04*source[k];
          }
        }
      }
      const y=trials.roads==='g'?easiestProfile(rows,before,target,fixed,[...limits.get(plan)!,...crossingRules(rows,met!)],touches!):fitProfile(rows,target,fixed,trials.roads,bounds)??fitProfile(rows,rows.map(r=>r.y),fixed,trials.roads==="f"?"f":"c",bounds);
      if(!y){removed.add(spec.id);console.warn(route.id,spec.id,'Infeasible profile or iteration limit');continue;}
      plan.grade=0;
      rows.forEach((r,i)=>{r.y=y[i];if(i)plan.grade=Math.max(plan.grade,Math.abs((r.y-y[i-1])/(r.u-rows[i-1].u)));});
    }
    for(let changed=true;changed;){
      changed=false;
      for(const {spec} of links)if(!removed.has(spec.id)&&(removed.has(spec.startsOn??'')||removed.has(spec.endsOn??''))){
        removed.add(spec.id);changed=true;console.warn(route.id,spec.id,'Missing host');
      }
    }
    for(let i=links.length-1;i>=0;i--)if(removed.has(links[i].spec.id))links.splice(i,1);
  }
  for(const p of links)if(p.spec.kind==="road"||p.spec.kind==="ramp")
    bridgeHollows(p.rows,byId.get(p.spec.id)!.path.map(q=>q.ground),row=>onHighwayBank(route,row)||crossesService(route,row));
  for(const p of links)if(p.spec.kind==='path'&&p.spec.bridges?.some(([a,b])=>b-a<=2*ROW_M+1))completeShortFootbridge(p.rows,byId.get(p.spec.id)!.bridges);
  return { spec: group, links, fromM: Math.min(group.fromM, ...links.map(l => l.fromM)), toM: Math.max(group.toM, ...links.map(l => l.toM)) };
}

/** Preserve the explicit source boundaries of a footbridge that has too few
 * stations for a suspended slab. Split the already fitted path (including its
 * height) rather than re-solving the neighbouring roads or lengthening it. */
function completeShortFootbridge(rows:LinkRow[],bridges:readonly (readonly [number,number])[]):void{
  for(const [from,to] of bridges){
    if(from<=0||to>=rows.at(-1)!.u||to-from>2*ROW_M+1||to<=from||rows.filter(r=>r.bridge&&r.u>=from-.01&&r.u<=to+.01).length>=2)continue;
    for(const u of [from,to]){
      const near=rows.findIndex(r=>Math.abs(r.u-u)<.01);
      if(near>=0){rows[near]!.bridge=true;continue;}
      const i=rows.findIndex(r=>r.u>u);if(i<1)continue;
      const a=rows[i-1]!,b=rows[i]!,f=(u-a.u)/(b.u-a.u),mix=(x:number,y:number)=>x+(y-x)*f;
      if(a.hideAll||b.hideAll||a.beside||b.beside)continue; // not an isolated footpath
      const nx=mix(a.nx,b.nx),nz=mix(a.nz,b.nz);
      rows.splice(i,0,{u,x:mix(a.x,b.x),z:mix(a.z,b.z),y:mix(a.y,b.y),nx,nz,tilt:mix(a.tilt,b.tilt),left:mix(a.left,b.left),right:mix(a.right,b.right),laneLeft:mix(a.laneLeft,b.laneLeft),laneRight:mix(a.laneRight,b.laneRight),s:mix(a.s,b.s),bridge:true,beside:false,hideLeft:a.hideLeft&&b.hideLeft,hideRight:a.hideRight&&b.hideRight,hideAll:false});
    }
  }
}

/** The highway's own bank and what stands on it reach this far from its pavement, metres. */
const HIGHWAY_BANK_M = 12;
function onHighwayBank(route: WorldRoute, row: LinkRow): boolean {
  const f = frameAt(route, row.s), right = highwaySide(route, row.s, 1).paved, left = highwaySide(route, row.s, -1).paved;
  const at = [row.left, row.right].map(o => (row.x + row.nx * o - f.x) * f.nx + (row.z + row.nz * o - f.z) * f.nz);
  return Math.min(...at) < right + HIGHWAY_BANK_M && Math.max(...at) > left - HIGHWAY_BANK_M;
}
/** Whether the service lane of a stop leaves the road here, or runs so near that the side of a deck would stand in it. */
function crossesService(route: WorldRoute, row: LinkRow): boolean {
  const ends = [row.left - 4, row.left, 0, row.right, row.right + 4].map(o => [row.x + row.nx * o, row.z + row.nz * o] as const), xs = ends.map(p => p[0]), zs = ends.map(p => p[1]);
  const service = servicePavement(route, { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) }, 1);
  return !!service && ends.some(([x, z]) => service(x, z));
}

/** The mouth of a road that meets the highway is as wide as twenty metres: it rises and falls along the highway as that does, and is level across again some way out. */
function lieAlong(route: WorldRoute, rows: LinkRow[], meets: 'start' | 'end'): void {
  const end = rows.at(-1)!.u;
  for (const row of rows) {
    const from = meets === 'start' ? row.u : end - row.u, share = 1 - smooth((from - 8) / 18); if (share <= 0 || row.right - row.left < .3) continue;
    const f = frameAt(route, row.s), along = row.nx * f.tx + row.nz * f.tz, near = (s: number) => route.sample(Math.max(0, Math.min(route.length, s))).y;
    const tilt = (near(row.s + along * row.right) - near(row.s + along * row.left)) / (row.right - row.left) * share; row.tilt += tilt;
  }
}

/** Lays a link's pavement just under the roads it runs onto; under `hosts` alone when they moved afterwards. */
function meet(route: WorldRoute, plan: LinkPlan, index: LinkIndex, hosts?: readonly LinkPlan[]): void {
  const middle = (row: LinkRow) => row.y + row.tilt * (row.left + row.right) / 2, own = plan.rows.map(middle), met = new Set<number>();
  for (const [k, row] of plan.rows.entries()) {
    const probe = (o: number) => index.at(row.x + row.nx * o, row.z + row.nz * o, .4, plan).filter(h => (!hosts || hosts.includes(h.plan)) && Math.abs(h.y - (row.y + row.tilt * o)) < SAME_LEVEL_M);
    let l: Hit | undefined = probe(row.left)[0], r: Hit | undefined = probe(row.right)[0]; const c = probe((row.left + row.right) / 2)[0];
    if (!l && !r && !c) continue;
    // A lane beside the highway stays at the highway's edge, whatever street runs into it.
    if (row.beside && [l, r].some((h, side) => h && h.plan.spec.kind === 'road' && Math.abs(h.y - row.y - row.tilt * (side ? row.right : row.left)) > .1)) continue;
    // Between two roads at different heights it keeps to the nearer one: no pavement leans from the one to the other.
    if (l && r && l.plan !== r.plan && Math.abs(r.y - l.y) > .12 * (row.right - row.left)) { if (Math.abs(l.y - row.y - row.tilt * row.left) <= Math.abs(r.y - row.y - row.tilt * row.right)) r = undefined; else l = undefined; }
    met.add(k);
    if (l && r && row.right - row.left > .05) { row.hideAll = true; row.tilt = (r.y - l.y) / (row.right - row.left); row.y = l.y - row.tilt * row.left - .025; }
    else {
      if (c) {
        // Onto the road it starts or ends on it comes up as well as down: that road would lie over its last metres.
        const slope = row.tilt, y = c.y - slope * (row.left + row.right) / 2 - .025, host = c.plan.spec.id === plan.spec.startsOn && row.u < 25 || c.plan.spec.id === plan.spec.endsOn && row.u > plan.rows.at(-1)!.u - 25;
        row.y = host ? y : Math.min(row.y, y);
      }
      // Half on the other road: that side takes its height, the other keeps its own.
      const on = l ?? r, width = row.right - row.left;
      if (on && !row.beside && width > 2) { const o = l ? row.left : row.right, far = l ? row.right : row.left, keep = row.y + row.tilt * far, tilt = Math.max(-.12, Math.min(.12, (on.y - .025 - keep) / (o - far))); row.tilt = tilt; row.y = on.y - .025 - tilt * o; }
    }
  }
  // So does the height: no step where the two pavements part.
  const rows = plan.rows, RUN_M = 14, RUN_OUT = hosts ? .03 : .04;
  const shift = rows.map(() => 0);
  for (const k of met) {
    const off = middle(rows[k]!) - own[k]!; if (rows[k]!.beside || Math.abs(off) < .25) continue;
    for (const step of [-1, 1]) for (let i = k + step; rows[i] && !met.has(i) && !rows[i]!.beside; i += step) {
      const left = Math.abs(off) - RUN_OUT * Math.abs(rows[i]!.u - rows[k]!.u); if (left <= 0) break;
      if (left > Math.abs(shift[i]!)) shift[i] = Math.sign(off) * left;
    }
  }
  rows.forEach((row, i) => { row.y += shift[i]!; });
  // The slope across that it took from the other road runs out over the next metres.
  rows.forEach((row, k) => {
    if (row.beside || !row.hideAll && !(met.has(k) && Math.abs(row.tilt) > .06)) return;
    for (const step of [-1, 1]) for (let i = k + step; rows[i] && !rows[i]!.hideAll && !rows[i]!.beside && Math.abs(rows[i]!.u - row.u) < RUN_M; i += step) {
      const next = rows[i]!, share = 1 - Math.abs(next.u - row.u) / RUN_M, o = (next.left + next.right) / 2, y = next.y + next.tilt * o; if (next.tilt !== 0) continue;
      next.tilt = row.tilt * share; next.y = y - next.tilt * o;
    }
  });
  void route;
}

function nearestRow(plan: LinkPlan, x: number, z: number): { y: number; distance: number } {
  let best = Infinity, y = 0;
  for (let i = 1; i < plan.rows.length; i++) {
    const a = plan.rows[i - 1]!, b = plan.rows[i]!, dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1))), d = flatM(x - a.x - dx * t, z - a.z - dz * t);
    if (d < best) { best = d; y = a.y + (b.y - a.y) * t; }
  }
  return { y, distance: best };
}
export function heightAt(plan: LinkPlan, u: number): number {
  const r = plan.rows; let i = 1; while (i < r.length - 1 && r[i]!.u < u) i++;
  const a = r[i - 1]!, b = r[i]!, t = Math.max(0, Math.min(1, (u - a.u) / Math.max(1e-6, b.u - a.u)));
  return a.y + (b.y - a.y) * t;
}

/** Whether `a` runs along `b` all the way from a crossing at `ua` to one of its ends: the two are still parting or already joining. */
const PARTING_M = 200, SIDE_BY_SIDE_M = 8;
function partsFrom(a: Draft, b: Draft, ua: number): boolean {
  const end = a.us.at(-1)!, beside = (k: number) => { const p = a.path[k]!; return b.path.some(q => flatM(q.x - p.x, q.z - p.z) < SIDE_BY_SIDE_M); };
  return [0, end].some(u => Math.abs(ua - u) < PARTING_M && a.path.every((_, k) => u ? a.us[k]! < ua || beside(k) : a.us[k]! > ua || beside(k)));
}

/** Whether `a` starts or ends on `b` within a road's width of `u`. */
/** A roundabout: its line comes back to its first point. */
function closed(d: Draft): boolean { const a = d.path[0]!, b = d.path.at(-1)!; return d.spec.oneway && flatM(a.x - b.x, a.z - b.z) < 3; }
function joinsAt(a: Draft, b: Draft, u: number): boolean { return (a.spec.startsOn === b.spec.id && u < 25) || (a.spec.endsOn === b.spec.id && u > a.us.at(-1)! - 25); }
interface Crossing { a: Draft; b: Draft; ua: number; ub: number; /** 1: a passes over b. */ over: number }
/** Places where two links of a group cross without meeting. */
type Box = readonly [number, number, number, number];
const boxOf = (p: ReadonlyArray<{ x: number; z: number }>): Box => p.reduce<Box>((b, q) => [Math.min(b[0], q.x), Math.max(b[1], q.x), Math.min(b[2], q.z), Math.max(b[3], q.z)], [Infinity, -Infinity, Infinity, -Infinity]);
const apart = (a: Box, b: Box) => a[0] > b[1] || b[0] > a[1] || a[2] > b[3] || b[2] > a[3];
function pairCrossings(route: WorldRoute, drafts: readonly Draft[]): Crossing[] {
  const out: Crossing[] = [], boxes = drafts.map(d => boxOf(d.path)), xs = drafts.map(d => Float64Array.from(d.path, q => q.x)), zs = drafts.map(d => Float64Array.from(d.path, q => q.z));
  // A layer tag often covers an entire divided road, even where its
  // bridge ended hundreds of metres ago. At a shared junction the second
  // carriageway is reached at grade too, unless a deck actually crosses.
  const byId = new Map(drafts.map(d => [d.spec.id, d.spec]));
  const acrossJunction = (a: Draft, b: Draft, u: number) => {
    const id = u < 30 ? a.spec.startsOn : u > a.us.at(-1)! - 30 ? a.spec.endsOn : undefined;
    const host = id && byId.get(id);
    return host && host.kind === 'road' && b.spec.kind === 'road' && host.oneway && b.spec.oneway &&
      host.name && host.name === b.spec.name && host.level === b.spec.level;
  };
  // A road that ends a few metres past a street, with its own mapped bridge far behind it, has that bridge's layer tag and no deck here.
  const levelElsewhere = (a: Draft, b: Draft, u: number) => a.spec.kind === 'road' && b.spec.kind === 'road' && a.spec.level > b.spec.level && !!a.spec.bridges?.length && Math.min(u, a.us.at(-1)! - u) < 30 && a.bridges.every(([x, y]) => u < x - 60 || u > y + 60);
  /** Longest step of each path. */
  const longest = drafts.map(d => Math.max(.5, ...d.path.map((q, i) => i ? flatM(q.x - d.path[i - 1]!.x, q.z - d.path[i - 1]!.z) : 0)) + 1e-6);
  for (let i = 0; i < drafts.length; i++) for (let j = i + 1; j < drafts.length; j++) {
    const a = drafts[i]!, b = drafts[j]!, p = a.path, q = b.path; if (apart(boxes[i]!, boxes[j]!)) continue;
    const box = boxes[j]!, px = xs[i]!, pz = zs[i]!, qx = xs[j]!, qz = zs[j]!; for (let k = 1; k < p.length; k++) if (px[k - 1]! > box[0] - 14 && px[k - 1]! < box[1] + 14 && pz[k - 1]! > box[2] - 14 && pz[k - 1]! < box[3] + 14) for (let m = 1; m < q.length; m++) {
      // A far point tells how many of the next ones are far as well.
      const dx = px[k - 1]! - qx[m - 1]!, dz = pz[k - 1]! - qz[m - 1]!; if (dx > 14 || dx < -14 || dz > 14 || dz < -14) { m += Math.floor((Math.max(Math.abs(dx), Math.abs(dz)) - 14) / longest[j]!); continue; }
      const p0 = p[k - 1]!, p1 = p[k]!, q0 = q[m - 1]!, q1 = q[m]!;
      const rx = p1.x - p0.x, rz = p1.z - p0.z, sx = q1.x - q0.x, sz = q1.z - q0.z, den = rx * sz - rz * sx;
      if (Math.abs(den) < 1e-6) continue;
      const t = ((q0.x - p0.x) * sz - (q0.z - p0.z) * sx) / den, v = ((q0.x - p0.x) * rz - (q0.z - p0.z) * rx) / den;
      if (t < 0 || t > 1 || v < 0 || v > 1) continue;
      const ua = a.us[k - 1]! + (a.us[k]! - a.us[k - 1]!) * t, ub = b.us[m - 1]! + (b.us[m]! - b.us[m - 1]!) * v;
      // One that ends on the other meets it there; its line may run a little past the other's middle.
      if (joinsAt(a, b, ua) || joinsAt(b, a, ub)) continue;
      // Where both begin or end they share that point.
      if (Math.min(ua, a.us.at(-1)! - ua) < 10 && Math.min(ub, b.us.at(-1)! - ub) < 10) continue;
      // Two that part or join at a shallow angle weave over each other close to that point: one pavement, no bridge.
      if (Math.abs(den) < .3 * Math.hypot(rx, rz) * Math.hypot(sx, sz) && (partsFrom(a, b, ua) || partsFrom(b, a, ub))) continue;
      // Two that end side by side on the same third road cross in its junction.
      const host = (d: Draft, u: number) => u < 14 ? d.spec.startsOn : u > d.us.at(-1)! - 14 ? d.spec.endsOn : undefined; if (host(a, ua) && host(a, ua) === host(b, ub)) continue;
      // An entry lane that runs into the next exit lane is one more lane beside the highway.
      if (a.rows[k]!.beside && b.rows[m]!.beside) continue;
      const onA = a.bridges.some(([x, y]) => ua > x - 6 && ua < y + 6), onB = b.bridges.some(([x, y]) => ub > x - 6 && ub < y + 6);
      // Neither on a bridge: they meet at grade.
      if (!onA && !onB && (a.spec.level === b.spec.level || acrossJunction(a, b, ua) || acrossJunction(b, a, ub) || levelElsewhere(a, b, ua) || levelElsewhere(b, a, ub))) continue;
      // A lane beside the highway is part of it: the other passes over or under both.
      const laneA = a.rows[k]!.beside, laneB = b.rows[m]!.beside;
      if (laneA || laneB) { const under = !(laneA ? onB : onA) && highwayBridgeAt(route, (laneA ? a.rows[k]! : b.rows[m]!).s); out.push({ a, b, ua, ub, over: laneA === under ? 1 : -1 }); continue; }
      out.push({ a, b, ua, ub, over: onA && !onB ? 1 : onB && !onA ? -1 : Math.sign(a.spec.level - b.spec.level) || 1 });
    }
  }
  return out;
}

/** The point at offset `o` of a row. */
export function linkPoint(row: LinkRow, o: number, lift = 0): P3 { return [row.x + row.nx * o, row.y + row.tilt * o + lift, row.z + row.nz * o]; }

const indexes = new WeakMap<GroupPlan, LinkIndex>();
/** Pavement of a group's links. */
export function groupIndex(plan: GroupPlan): LinkIndex {
  let index = indexes.get(plan);
  if (!index) { indexes.set(plan, index = new LinkIndex()); for (const link of plan.links) index.add(link); }
  return index;
}

/** True where a link's pavement lies (route coordinates), widened by `margin`. */
export function onLinkPavement(route: WorldRoute, chainage: number, lateral: number, margin = 0): boolean {
  if (!hasRoadLinks(route)) return false;
  const f = frameAt(route, chainage), x = f.x + f.nx * lateral, z = f.z + f.nz * lateral;
  return linkPavementAt(route, x, z, chainage, margin).length > 0;
}
interface PlacedIndex { index: LinkIndex; minX: number; maxX: number; minZ: number; maxZ: number }
interface LazyIndex { group:RoadLinkGroup; minX:number;maxX:number;minZ:number;maxZ:number; resolved?:PlacedIndex|null }
type NearIndex=PlacedIndex|LazyIndex;
const placed = new WeakMap<GroupPlan, PlacedIndex>(), nearby = new WeakMap<WorldRoute, Map<number, NearIndex[]>>();
const NEAR_STEP_M = 100;
function boundsOfLinks(plan:GroupPlan):readonly [number,number,number,number]|null{
 let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
 for(const link of plan.links)for(const r of link.rows)for(const o of [r.left,r.right]){
  const x=r.x+r.nx*o,z=r.z+r.nz*o;minX=Math.min(minX,x);maxX=Math.max(maxX,x);minZ=Math.min(minZ,z);maxZ=Math.max(maxZ,z);
 }
 return minX===Infinity?null:[minX,maxX,minZ,maxZ];
}
/** Path end landing may extend the source draft by up to 25m. The
 * prefilter is deliberately loose and never replaces the precise index. */
export function sourceRoadBounds(plan:GroupPlan):RoadLinkGroup['bounds']{
 const bounds=boundsOfLinks(plan);return bounds?[Math.floor(bounds[0])-30,Math.ceil(bounds[1])+30,Math.floor(bounds[2])-30,Math.ceil(bounds[3])+30]:null;
}
function placedIndex(plan:GroupPlan):PlacedIndex{
 let at=placed.get(plan);if(!at){const b=boundsOfLinks(plan)??[Infinity,-Infinity,Infinity,-Infinity];at={index:groupIndex(plan),minX:b[0],maxX:b[1],minZ:b[2],maxZ:b[3]};placed.set(plan,at);}return at;
}
/** Same station window as linkPlans; use generated conservative XY bounds
 * to defer solving unrelated road groups until a query can hit them. */
function indexesNear(route:WorldRoute,chainage:number):NearIndex[]{
 let byStep=nearby.get(route);if(!byStep)nearby.set(route,byStep=new Map());
 const k=Math.floor(chainage/NEAR_STEP_M);let list=byStep.get(k);
 if(!list){
  const from=k*NEAR_STEP_M-700,to=(k+1)*NEAR_STEP_M+700;
  const groups=roadLinkGroups(route).filter(g=>groupReaches(route,g,from,to));
  // Ferry and terminal roads are runtime-only. A terminal group may also
  // run on past its precomputed draft, so retain the original eager path.
  if(canUseRoadPlaces(route)&&from>1000&&to<route.length-1&&groups.every(g=>g.bounds!==undefined&&g.toM<route.length-40)){
   list=groups.flatMap(group=>group.bounds?[{group,minX:group.bounds[0],maxX:group.bounds[1],minZ:group.bounds[2],maxZ:group.bounds[3]}]:[]);
  }else list=linkPlans(route,from,to).map(placedIndex);
  byStep.set(k,list);
 }
 return list;
}
/** Links whose pavement covers a point near a chainage. */
const WIDE_MARGIN_M = 2.5;
export function linkPavementAt(route: WorldRoute, x: number, z: number, chainage: number, margin = 0): readonly Hit[] {
  let out: Hit[] | null = null;
  for (const entry of indexesNear(route, chainage)) {
    if(x<entry.minX-margin||x>entry.maxX+margin||z<entry.minZ-margin||z>entry.maxZ+margin)continue;
    let at:PlacedIndex|null;
    if('group' in entry){
      if(entry.resolved===undefined){const p=landedLinkGroup(route,entry.group),k=Math.floor(chainage/NEAR_STEP_M);entry.resolved=p.toM>=k*NEAR_STEP_M-700&&p.fromM<=(k+1)*NEAR_STEP_M+700?placedIndex(p):null;}
      at=entry.resolved;
    }else at=entry;
    if(!at||x<at.minX-margin||x>at.maxX+margin||z<at.minZ-margin||z>at.maxZ+margin)continue;
    const {index}=at;
    if (margin <= 0) { const hits = index.at(x, z); if (hits.length) out = out ? [...out, ...hits] : [...hits]; continue; }
    // Farther than a pavement is wide, looking at a few points round this one could miss the pavement between them.
    if (margin > WIDE_MARGIN_M) { const hits = index.near(x, z, margin); if (hits.length) out = out ? [...out, ...hits] : hits; continue; }
    // The index holds each cell the pavement touches: look at the cells the margin reaches too.
    const seen: LinkPlan[] = [];
    for (let a = -margin; a <= margin + 1e-6; a += Math.min(16, margin)) for (let b = -margin; b <= margin + 1e-6; b += Math.min(16, margin)) for (const hit of index.at(x + a, z + b)) if (!seen.includes(hit.plan)) { seen.push(hit.plan); (out ??= []).push(hit); }
  }
  return out ?? NOTHING;
}

/**
 * Chainage spans where a carriageway's own verge and guardrail give way to a link beside it
 * (side 1: the route's right, 0: its left), from the start of the taper until the link's own
 * verge has room of its own, and where a side road meets the highway.
 */
export function linkOpenings(route: WorldRoute, from: number, to: number): Array<{ side: 0 | 1; fromM: number; toM: number }> {
  const out: Array<{ side: 0 | 1; fromM: number; toM: number }> = [];
  for (const plan of linkPlans(route, from, to)) for (const link of plan.links) for (const side of [1, -1] as const) {
    let span: { side: 0 | 1; fromM: number; toM: number } | null = null;
    for (const row of link.rows) {
      const f = frameAt(route, row.s), edge = highwaySide(route, row.s, side), y = edge.height;
      const near = [row.left, row.right].map(o => side * ((row.x + row.nx * o - f.x) * f.nx + (row.z + row.nz * o - f.z) * f.nz)), inner = Math.min(...near), outer = Math.max(...near), verge = side * edge.verge;
      const beside = inner < verge + VERGE_M + 1 && outer > verge - .5 && Math.abs(row.y - y) < 2;
      if (!beside) { span = null; continue; }
      if (!span) out.push(span = { side: side > 0 ? 1 : 0, fromM: row.s - 4, toM: row.s + 4 });
      span.fromM = Math.min(span.fromM, row.s - 4); span.toM = Math.max(span.toM, row.s + 4);
    }
  }
  return out;
}

/** How far below a pavement edge another road has to be for a wall to hold the edge over it. */
export const WALL_DROP_M = .7;
/** Height of a lower road whose pavement reaches under the slope beside the highway's edge, or undefined. */
export function lowerRoadBeside(route: WorldRoute, s: number, side: 1 | -1): number | undefined {
  if (!hasRoadLinks(route) || route.sample(s).structure === 'bridge') return undefined;
  const f = frameAt(route, s), edge = highwaySide(route, s, side);
  let low: number | undefined;
  for (const d of [-.4, .5, 1.5, VERGE_M + .2, 5, 7.5, 10]) {
    // Farther out only a road too low for a slope to reach in that distance.
    const at = edge.verge + side * d, drop = d > VERGE_M + .3 ? 2 + d * .5 : WALL_DROP_M;
    for (const hit of linkPavementAt(route, f.x + f.nx * at, f.z + f.nz * at, s)) if (hit.y < edge.height - drop && hit.y > edge.height - 16 && !hit.row.bridge) low = Math.min(low ?? Infinity, hit.y);
  }
  return low;
}

/** Where the solid edge line gives way to the dotted line beside an exit lane (taper to gore) or a merge (nose to the end of its taper). */
export function linkEdgeBreaks(route: WorldRoute, from: number, to: number): Array<{ mirrored: boolean; fromM: number; toM: number }> {
  return linkPlans(route, from, to).flatMap(plan => plan.links.flatMap(link => [
    ...[link.leaves, link.joins].filter((e): e is HighwayEnd => !!e)
      .map(e => { const end = e === link.joins ? e.noseM : e.goreM; return { ...(e.median ? { median: true } : {}), mirrored: e.carriageway === 'against', fromM: Math.min(e.taperM, end), toM: Math.max(e.taperM, end) }; }),
    // Nor does it run across the mouth of a road that meets the highway on the level.
    ...(link.spec.meets ? [mouthOf(route, link)] : []),
  ]));
}
function mouthOf(route: WorldRoute, link: LinkPlan): { mirrored: boolean; fromM: number; toM: number } {
  const row = link.rows[link.spec.meets === 'start' ? 0 : link.rows.length - 1]!, f = frameAt(route, row.s), across = Math.max(.35, Math.abs(row.nx * f.nz - row.nz * f.nx));
  const half = (row.laneRight - row.laneLeft) / 2 / across + MOUTH_ROUND_M;
  return { mirrored: (row.x - f.x) * f.nx + (row.z - f.z) * f.nz < 0, fromM: row.s - half, toM: row.s + half };
}
/** The corners of a junction: the edge line stops this much before the side road's lanes. */
const MOUTH_ROUND_M = 1.5;


/** Route-wide metadata is generated on the same verified prepared route
 * as runtime. Unverified/synthetic routes, alternate trial geometry and
 * stale unmarked extracts must still compute their actual plans. */
function canUseRoadPlaces(route:WorldRoute):boolean{
 const built=roadLinkData(route.id)?.precomputed;
 return !!built&&built.packageSha256===route.verifiedPackageSha&&built.roads===trials.roads&&built.ends===trials.ends;
}
/** Chainages where a link passes over the highway. */
export function linkCrossingsOver(route: WorldRoute): number[] { const use=canUseRoadPlaces(route);return roadLinkGroups(route).flatMap(group => (use?group.over:undefined) ?? planned(route, group).flatMap(plan => crossingsOver(route, plan))); }
/** Where a gore sign fits between the highway and each exit ramp, past the nose. */
export function linkNoses(route: WorldRoute): LinkNose[] { const use=canUseRoadPlaces(route);return roadLinkGroups(route).flatMap(group => (use?group.noses:undefined) ?? planned(route, group).flatMap(plan => gorePlaces(route, plan))); }
const planned = (route: WorldRoute, group: RoadLinkGroup) => linkPlans(route, group.fromM, group.toM).filter(plan => plan.spec === group);

export function crossingsOver(route: WorldRoute, plan: GroupPlan): number[] {
  const out: number[] = [];
  for (const link of plan.links) {
    let best: LinkRow | null = null, off = Infinity;
    for (const row of link.rows) {
      const f = frameAt(route, row.s), d = Math.abs((row.x - f.x) * f.nx + (row.z - f.z) * f.nz - (highwaySide(route, row.s, 1).verge + highwaySide(route, row.s, -1).verge) / 2);
      if (!row.beside && row.bridge && row.y > f.y + 3 && d < 9 && d < off) { best = row; off = d; }
    }
    if (best) out.push(best.s);
  }
  return out;
}
export function gorePlaces(route: WorldRoute, plan: GroupPlan): LinkNose[] {
  const out: LinkNose[] = [];
  for (const link of plan.links) {
    const end = link.leaves, exit = link.spec.exit ?? plan.spec.exit;
    if (!end || !exit) continue;
    const side = end.carriageway === 'with' ? 1 : -1, toward = end.median ? -side : side;
    for (const row of link.rows) {
      if (row.beside || (row.s - end.noseM) * side < 0) continue;
      const f = frameAt(route, row.s), offset = end.median ? row.right : row.left,
        inner = toward * ((row.x + row.nx * offset - f.x) * f.nx + (row.z + row.nz * offset - f.z) * f.nz),
        paved = toward * (end.median ? innerEdge : highwaySide)(route, row.s, side).paved;
      if (inner - paved < GORE_SIGN_ROOM_M) continue;
      out.push([exit, row.s, toward * (inner + paved) / 2, side < 0]);
      break;
    }
  }
  return out;
}

/** Check both shoulders on the final alignment. The taper moves the road
 * centre, so testing only the original OSM polyline misses the first rows. */
export function medianConflict(route:WorldRoute,link:LinkPlan){
  const end=link.leaves??link.joins;
  if(!link.spec.median||!end)return;
  const side=end.carriageway==='with'?1:-1;
  for(let i=1;i<link.rows.length;i++){
    const a=link.rows[i-1],b=link.rows[i];
    const n=Math.max(1,Math.ceil((b.u-a.u)/2));
    for(let j=0;j<=n;j++){
      const t=j/n,s=a.s+(b.s-a.s)*t;
      if(!route.hasOppositeCarriageway(s))return {s,reason:'no opposing carriageway geometry'};
      const f=frameAt(route,s),opposite=innerEdge(route,s,side===1?-1:1);
      for(const e of ['left','right'] as const){
        const p=linkPoint(a,a[e]),q=linkPoint(b,b[e]);
        const x=p[0]+(q[0]-p[0])*t,z=p[2]+(q[2]-p[2])*t;
        const gap=side*((x-f.x)*f.nx+(z-f.z)*f.nz-opposite.paved);
        if(gap<.7)return {s,reason:'opposing shoulder clearance '+gap.toFixed(2)+' m'};
      }
    }
  }
}

/** The room a road leaves to every other one it passes over or under: no less than a truck needs, or what it had. */
function crossingRules(rows: readonly LinkRow[], met: readonly number[][]): { from: number; to: number; min?: number; max?: number }[] {
  const room = LINK_CLEARANCE_M + LINK_DECK_M.road;
  return rows.flatMap((r, i) => met[i]!.filter(y => Math.abs(y - r.y) >= 3)
    .map(y => y > r.y ? { from: r.u - 8, to: r.u + 8, max: y - room } : { from: r.u - 8, to: r.u + 8, min: y + room }));
}

/** A station that only the levelling of a mouth holds: past the first few metres, on plain ground. */
function free(rows: readonly LinkRow[], i: number): boolean { const r = rows[i]!; return !r.bridge && !r.beside && !r.hideAll && Math.min(r.u, rows.at(-1)!.u - r.u) > 4; }

/** The best ride a road can have between its fixed heights and clearances. The profile it had is one of the candidates, so no road gets worse and none is dropped. */
function easiestProfile(rows: readonly LinkRow[], before: readonly number[], target: readonly number[], fixed: readonly boolean[], rules: readonly { from: number; to: number; min?: number; max?: number }[], touches: readonly boolean[]): number[] {
  const ruled = (r: LinkRow) => rules.filter(rule => r.u >= rule.from - .1 && r.u <= rule.to + .1);
  // A deck may rise a little to round off its ends; it never drops towards what it crosses.
  const pinned = rows.map((r, i) => touches[i]! || fixed[i]! && !(r.bridge && !r.beside && !r.hideAll && i > 0 && i < rows.length - 1) && !(ruled(r).length && !r.beside && !r.hideAll && i > 0 && i < rows.length - 1));
  const bounds = rows.map((r, i) => {
    let low = r.bridge ? r.y : -Infinity, high = r.bridge ? r.y + 1.5 : Infinity;
    if (!pinned[i]) for (const rule of ruled(r)) { low = Math.max(low, Math.min(r.y, rule.min ?? -Infinity)); high = Math.min(high, Math.max(r.y, rule.max ?? Infinity)); }
    return low > high ? { low: r.y, high: r.y } : { low, high };
  });
  const cost = (y: readonly number[]) => rideCost(rows.map((r, i) => ({ u: r.u, y: y[i]! })), target);
  const levelled = rows.map(r => r.y);
  let best = [...before], least = cost(before);
  const offer = (y: number[]) => { const c = cost(y); if (c < least) { least = c; best = y; } };
  offer(levelled);
  // Good enough already: nothing leaves the ground, no slope or bend past the limits.
  if (least < .02 * 5) return best;
  // Once from the levelled mouths, and once from the heights as they were, in case levelling made the kink.
  for (const heights of [levelled, before]) {
    const from = rows.map((r, i) => ({ u: r.u, y: heights[i]! })), held = heights === before ? pinned.map((p, i) => p && (touches[i]! || !free(rows, i))) : pinned;
    for (const aim of [target, heights]) for (const stiff of [1e3, 1e4, 1e5, 1e6, 1e7]) offer(bendProfile(from, aim, held, bounds, stiff));
  }
  return best;
}
