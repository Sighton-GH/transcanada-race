import {advanceHitches} from "../vehicles/traffic-rigs";
import type { VehicleState } from '../vehicles';
import { getVehicleDefinition, GRAVITY } from '../vehicles';
import { OPPOSITE_CROSSFALL } from '../world/corridor-grading';
import { oppositeAt } from '../world/medians';
import { levelAcross } from '../world/race-vertical';
import type { RouteProjection, RouteSample, WorldRoute } from '../world/route';
import { carriagewayLayout, oppositeCarriageway } from '../world/carriageway';
import { hasOwnWestbound, westboundAt, westboundProfile } from '../world/westbound';

/**
 * Ordinary traffic away from everybody moves along its lane without a body, wheels or springs, at about a thirtieth of the
 * cost. It keeps the exact height, tilt and place across the road it had, so that neither the change nor the change back shows.
 */
type Rotation = NonNullable<VehicleState['rotation']>;
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
const times = (a: Rotation, b: Rotation): Rotation => ({
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y, y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w, w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
});
const back = (q: Rotation): Rotation => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });

/** The traffic graph belongs to a package, including its short divided spans and the tapers at either end. */
export const twoWayGraph = (route: WorldRoute, s: number) => route.twoWayAt(s) || route.sectionAt(s).route.undivided;

/**
 * Keep saved lane offsets and traffic comparisons in the same short cross section, even
 * across a wide valley. Only the origin of that section moves for a westbound vehicle.
 */
export function trafficSection(route: WorldRoute, s: number, width: number) {
  const west = westboundProfile(route.id, s);
  return west ? oppositeCarriageway(west.width) : oppositeAt(route, s, width);
}

/** Height of the paved surface at an offset, relative to the traffic frame. */
export function levelBeside(route: WorldRoute, progressM: number, offsetM: number, heading: number, widthM: number, direction: 1 | -1 = 1): number {
  if (direction < 0 && hasOwnWestbound(route.id, progressM)) return offsetM * (OPPOSITE_CROSSFALL + levelAcross(route, progressM, heading));
  return offsetM * levelAcross(route, progressM, heading) - (twoWayGraph(route, progressM) ? Math.min(1, 2 * route.dividedShare(progressM)) : 1) * (route.undividedAt(progressM) ? 0 : OPPOSITE_CROSSFALL * Math.max(0, oppositeAt(route, progressM, widthM).pavedInnerM - offsetM));
}

// Preserve the current road window even during exact projections on a taper.
const windows=new WeakMap<WorldRoute,RouteSample[]>();
const stations=new WeakMap<WorldRoute,Map<number,RouteSample>>();
function station(route:WorldRoute,s:number){
 if(s>=0&&s<=route.length&&s%2===0){
  let cells=windows.get(route);
  if(!cells)windows.set(route,cells=new Array(8192));
  const slot=(s/2)&8191,hit=cells[slot];
  if(hit?.chainage===s)return hit;
  return cells[slot]=solveRoad(route,s,-1);
 }
 let table=stations.get(route);
 if(!table) stations.set(route,table=new Map());
 let road=table.get(s);
 if(!road){
  if(table.size>=4096)table.clear();
  table.set(s,road=solveRoad(route,s,-1));
 }
 return road;
}
export function trafficRoad(route:WorldRoute,s:number,direction:1|-1):RouteSample{
 if(direction===1)return solveRoad(route,s,direction);
 return tableRoad(route,s);
}
/** By cell of two metres: the surveyed points inside it, where the slope can change. The road between two of them, or an end of the cell, is straight. */
const surveyed=new WeakMap<WorldRoute,{start:number;points:number[]}[]>();
function pointsIn(route:WorldRoute,start:number,end:number):readonly number[]{
 let cells=surveyed.get(route);if(!cells)surveyed.set(route,cells=[]);
 const slot=(start/2)&8191,known=cells[slot];
 if(known?.start===start)return known.points;
 const points:number[]=[];
 for(let i=route.stationFrom(start+1e-6);i<route.stationCount;i++){const at=route.stationAt(i);if(at>=end-1e-6)break;points.push(at);}
 cells[slot]={start,points};return points;
}
export function tableRoad(route:WorldRoute,s:number){
 let start=Math.floor(s/2)*2,end=Math.min(start+2,route.length);
 if(start===s||s<=0||s>=route.length)return station(route,s);
 for(const at of pointsIn(route,start,end)){if(at<=s)start=at;else{end=at;break;}}
 if(end-start<1e-6)return station(route,s);
 const a=station(route,start),b=station(route,end);
 // On a taper the width and the middle of the lanes change evenly too, as long as there are as many lanes.
 if(a.structure!==b.structure||a.sourceId!==b.sourceId||a.width!==b.width&&(Math.abs(oppositeCentre(a.width)-oppositeCentre(b.width))>.1||carriagewayLayout(a.width).lanes!==carriagewayLayout(b.width).lanes))return station(route,s);
 const t=(s-start)/(end-start);
 return {...a,chainage:s,heading:a.heading+turnOf(b.heading-a.heading)*t,
 x:a.x+(b.x-a.x)*t,
 y:a.y+(b.y-a.y)*t,
 z:a.z+(b.z-a.z)*t,
 lat:a.lat+(b.lat-a.lat)*t,
 lon:a.lon+(b.lon-a.lon)*t,
 height:a.height+(b.height-a.height)*t,
 width:a.width+(b.width-a.width)*t,
 grade:a.grade+(b.grade-a.grade)*t,
 };
}
function solveRoad(route: WorldRoute, s: number, direction: 1 | -1): RouteSample {
  const east = route.sample(s), west = direction < 0 && westboundAt(route, s);
  if (!west) return east;
  const { x, y, z, heading, grade, width } = west, centre = oppositeCentre(width);
  // `east` is ours alone, so it can carry the answer.
  east.width = width; east.grade = grade; east.heading = heading; east.x = x - centre * Math.cos(heading); east.z = z + centre * Math.sin(heading);
  east.y = y - centre * (OPPOSITE_CROSSFALL + levelAcross(route, s, heading));
  return east;
}
/** The middle of the opposite carriageway by width: a few widths, asked for again and again. */
const oppositeCentres = new Map<number, number>();
function oppositeCentre(widthM: number): number {
  let centre = oppositeCentres.get(widthM);
  if (centre === undefined) { if (oppositeCentres.size >= 2048) oppositeCentres.clear(); oppositeCentres.set(widthM, centre = oppositeCarriageway(widthM).centreM); }
  return centre;
}

/** Project an oncoming body onto its own tangent. A curve in the other carriageway
 * can make the closest eastbound station tens of metres away from its actual station. */
export function trafficProjection(route: WorldRoute, state: VehicleState, previous: number, radius: number, direction: 1 | -1): RouteProjection {
  const { x, z } = state.position;
  if (direction > 0 || !hasOwnWestbound(route.id, previous)) return route.project(x, z, previous, radius);
  let s = previous;
  for (let i = 0; ; i++) {
    const sample = trafficRoad(route, s, direction), dx = x - sample.x, dz = z - sample.z;
    const sin = Math.sin(sample.heading), cos = Math.cos(sample.heading), ahead = dx * sin + dz * cos;
    const next = clamp(s + ahead, Math.max(0, previous - radius), Math.min(route.length, previous + radius));
    if (i === 6 || Math.abs(next - s) < 1e-4) return { chainage: s, sample, lateral: dx * cos - dz * sin, distance: Math.hypot(dx, dz) };
    s = next;
  }
}

/** How near the player (m along the road) and how soon to be met (s) a vehicle needs its full physics: on the player's own road, and across a median. */
const OWN = { aheadM: 200, behindM: 120, meetS: 2 }, ACROSS = { aheadM: 80, behindM: 60, meetS: .8 };
/** It gets its body back at once, but gives it up only this much farther out. */
const SPARE = 1.2;
/** How far past the end of a divided stretch it may still be on its way into its lane, metres. A drift of its lane elsewhere, as beside a passing lane, is no crossing. */
const COMES_OUT_M = [20, 60, 100, 150, 200];
/** Whether the way across there has no road to stand on: a tunnel on the way has no bore drawn for it. Such a vehicle goes without a body. */
export function noWayAcross(route: WorldRoute, progressM: number, direction: 1 | -1): boolean {
  if (direction > 0 || !twoWayGraph(route, progressM) || route.dividedShare(progressM) <= 0) return false;
  return ![0, 40].every(m => route.hasOppositeCarriageway(Math.max(0, progressM - m)) || route.undividedAt(Math.max(0, progressM - m)));
}
/** An oncoming vehicle where a two-way road opens into a divided one, or within 40 m of there, or not yet in its lane beyond: it moves over faster than for a change of lane. */
export function crossesOver(route: WorldRoute, progressM: number, direction: 1 | -1, asideM: number): boolean {
  if (direction > 0 || !twoWayGraph(route, progressM)) return false;
  const share = route.dividedShare(progressM); if (noWayAcross(route, progressM, direction)) return true;
  return share > 0 && (share < 1 || asideM > .4) || share === 0 && (asideM > .4 && COMES_OUT_M.some(m => route.dividedShare(Math.min(route.length, progressM + m)) > 0) || route.dividedShare(Math.max(0, progressM - 40)) > 0) || share === 1 && route.dividedShare(Math.max(0, progressM - 40)) < 1;
}
export interface NearCar { progressM: number; lateralM: number; speedMps: number }
/** True if the player, or a racer or police car on its road, is or soon will be near enough to touch it or look closely. */
export function needsPhysics(car: { progressM: number; lateralM: number; alongMps: number; across: boolean; separationM: number }, player: NearCar, others: readonly NearCar[], coasting: boolean): boolean {
  const share = coasting ? 1 : SPARE, gap = car.progressM - player.progressM, near = car.across ? ACROSS : OWN;
  if (car.separationM < (gap > 0 ? near.aheadM : near.behindM) * share) return true;
  const closing = gap > 0 ? player.speedMps - car.alongMps : car.alongMps - player.speedMps;
  if (closing > 0 && Math.abs(gap) < closing * near.meetS * share) return true;
  for (const other of others) {
    const away = car.progressM - other.progressM, approach = away > 0 ? other.speedMps - car.alongMps : car.alongMps - other.speedMps;
    if (Math.abs(car.lateralM - other.lateralM) < 9 && Math.abs(away) < (35 + Math.max(0, approach) * 1.5) * share) return true;
  }
  return false;
}

/** The road as a wheel follows it: its direction and slope turn over this far on either side (m) instead of in one step at each surveyed point. */
const EASE_M = 8;
interface Road { x: number; y: number; z: number; width: number; heading: number; grade: number; /** Its direction's change per metre, positive to the right. */ bend: number; scale?: number }
const turnOf = (n: number) => Math.atan2(Math.sin(n), Math.cos(n));
function easedRoad(route: WorldRoute, progressM: number, direction: 1 | -1): Road {
  const at = trafficRoad(route, progressM, direction), from = Math.max(0, progressM - EASE_M), to = Math.min(route.length, progressM + EASE_M), a = trafficRoad(route, from, direction), b = trafficRoad(route, to, direction), far = Math.max(1e-6, to - from);
  const run = Math.max(1e-6, Math.hypot(b.x - a.x, b.z - a.z)), road: Road = { x: at.x, y: at.y, z: at.z, width: at.width, heading: Math.atan2(b.x - a.x, b.z - a.z), grade: (b.y - a.y) / run, bend: turnOf(b.heading - a.heading) / far };
  // The other direction's own road is longer or shorter than ours beside it.
  return direction < 0 && hasOwnWestbound(route.id, progressM) ? { ...road, scale: run / far } : road;
}

/** Seconds between two looks at the road and traffic ahead; hardest braking on the way (m/s2). */
const LOOK_S = .1, BRAKE = 6;
/** Most it moves across for each metre along, and how fast it swings its nose to do so (rad/s): a slow car turns no more sharply than a fast one. */
const SIDE_SHARE = .25, SWING = .16;
export function blendRoad(out:Road,a:Road,b:Road,t:number){
 const u=1-t;
 out.x=a.x*u+b.x*t;out.y=a.y*u+b.y*t;out.z=a.z*u+b.z*t;
 out.grade=a.grade*u+b.grade*t;out.width=a.width*u+b.width*t;
 out.heading=a.heading+turnOf(b.heading-a.heading)*t;
 out.bend=a.bend*u+b.bend*t;
 out.scale=(a.scale??1)*u+(b.scale??1)*t;
 return out;
}
export class Coaster {
  private startAt=NaN;
  private endAt=NaN;
  private startRoad?:Road;
  private endRoad?:Road;
  private readonly between:Road={x:0,y:0,z:0,grade:0,width:0,heading:0,bend:0};
  private glide(speed:number){
    const s=this.progressM,dir=this.direction;
    if(!this.endRoad||(s-this.endAt)*dir>0){
      this.startAt=this.endRoad?this.endAt:s;
      this.startRoad=this.endRoad??easedRoad(this.route,s,dir);
      this.endAt=clamp(this.startAt+dir*Math.max(.25,(speed+.5)/(this.stretchM*10)),0,this.route.length);
      // Where the road is surveyed its slope can change, so no stretch runs across such a point: cut short there it keeps the exact height.
      const next=dir>0?this.route.stationFrom(this.startAt+1e-6):this.route.stationFrom(this.startAt-1e-6)-1;
      if(next>=0&&next<this.route.stationCount){const at=this.route.stationAt(next);if((at-this.endAt)*dir<0)this.endAt=at;}
      this.endRoad=easedRoad(this.route,this.endAt,dir);
      if((s-this.endAt)*dir>0){
        this.endAt=s;this.endRoad=easedRoad(this.route,s,dir);
      }
    }
    if(this.endAt===this.startAt)return this.endRoad;
    return blendRoad(this.between,this.startRoad!,this.endRoad,(s-this.startAt)/(this.endAt-this.startAt));
  }
  private lateralM = 0;
  private heightM: number;
  private tilt: Rotation;
  private rollLeft = 0;
  private liftLeft = 0;
  /** Bring distant cars onto the installed surface before the suspension takes
   * over. The simplified route profile can differ from the streamed road. */
  followDeck(state: VehicleState, surface: (x: number, z: number, y: number) => number | undefined): void {
    const { x, y, z } = state.position, def = getVehicleDefinition(state.definitionId);
    const h = y - def.cogHeightM, dx = Math.cos(state.heading) * def.trackM / 2, dz = -Math.sin(state.heading) * def.trackM / 2;
    const a = surface(x - dx, z - dz, h), b = surface(x + dx, z + dz, h);
    if (a === undefined || b === undefined || Math.abs(b - a) > .18 * def.trackM) return;
    const q = this.tilt;
    const roll = Math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.z * q.z + q.x * q.x));
    this.rollLeft = Math.atan((b - a) / def.trackM) - roll;
    this.liftLeft = (a + b) / 2 - h;
  }
  private accelerationMps2 = 0;
  private sideMps = 0;
  private stretchM: number;
  private lookAtS: number;
  constructor(state: VehicleState, private readonly route: WorldRoute, private progressM: number, private readonly direction: 1 | -1, elapsedS: number, private readonly road: (heading: number, grade: number) => Rotation) {
    // Its place along and across the eased road, so that it starts from exactly where it is.
    let at = easedRoad(route, this.progressM, direction);
    for (let i = 0; i < 6; i++) {
      const dx = state.position.x - at.x, dz = state.position.z - at.z, cos = Math.cos(at.heading), sin = Math.sin(at.heading), aheadM = dx * sin + dz * cos;
      this.lateralM = dx * cos - dz * sin; if (Math.abs(aheadM) < 1e-4) break;
      this.progressM = clamp(this.progressM + aheadM / this.stretch(at), 0, route.length); at = easedRoad(route, this.progressM, direction);
    }
    this.heightM = state.position.y - at.y - levelBeside(route, this.progressM, this.lateralM, at.heading, at.width, this.direction);
    this.tilt = times(back(this.roadAt(at)), state.rotation ?? this.roadAt(at));
    this.stretchM = this.stretch(at); this.lookAtS = elapsedS;
  }
  private roadAt(at: { heading: number; grade: number }): Rotation { return this.road(at.heading + (this.direction > 0 ? 0 : Math.PI), at.grade * this.direction); }
  /** Metres its lane runs for a metre of road: less on the inside of a bend, more on the outside. */
  private stretch(at: Road): number { return clamp((at.scale ?? 1) - at.bend * this.lateralM, .5, 2); }
  get offsetM(): number { return this.lateralM; }
  /** Asks for the speed to aim at a few times a second (`target`), as the driver of a car with a body would have it. */
  look(state: VehicleState, elapsedS: number, mostMps2: number, target: () => number): void {
    if (elapsedS < this.lookAtS) return;
    this.lookAtS = elapsedS + LOOK_S;
    const electric = getVehicleDefinition(state.definitionId).propulsion === 'electric';
    const powered = electric ? state.batteryKwh > 0 : state.fuelL > 0;
    this.accelerationMps2 = clamp((target() - state.speedMps) / .8, -BRAKE, powered ? mostMps2 : -.3);
  }
  /** `crossing`: on its way between a two-way road and its own carriageway beyond the median, which takes it 11 m across in 100 m. */
  move(state: VehicleState, laneOffsetM: number, dt: number, crossing = false): number {
    const v = Math.max(0, state.speedMps + this.accelerationMps2 * dt), most = Math.min(crossing ? 5 : 1.1, SIDE_SHARE * v), push = Math.min(crossing ? 5 : .8, SWING * v) * dt, wish = clamp((laneOffsetM - this.lateralM) * (crossing ? 2 : .8), -most, most) * Math.min(1, v / 8);
    this.sideMps += clamp(wish - this.sideMps, -push, push);
    this.sideMps = clamp(this.sideMps, -SIDE_SHARE * v, SIDE_SHARE * v);
    this.lateralM += this.sideMps * dt; this.progressM = clamp(this.progressM + v * dt * this.direction / this.stretchM, 0, this.route.length);
    const at = this.glide(v), cos = Math.cos(at.heading), sin = Math.sin(at.heading), yaw = v > 1 ? Math.atan(this.sideMps * this.direction / v) / 2 : 0;
    this.stretchM = this.stretch(at);
    if (Math.abs(this.rollLeft) > 1e-6) {
      const roll = clamp(this.rollLeft, -.07 * dt, .07 * dt);
      this.tilt = times(this.tilt, { x: 0, y: 0, z: Math.sin(roll / 2), w: Math.cos(roll / 2) });
      this.rollLeft -= roll;
    }
    const lift = clamp(this.liftLeft, -.5 * dt, .5 * dt);
    this.heightM += lift; this.liftLeft -= lift;
    const old = state.heading, turned = times({ x: 0, y: Math.sin(yaw), z: 0, w: Math.cos(yaw) }, times(this.roadAt(at), this.tilt)), q = turned;
    const pos=state.position;
    pos.x=at.x+cos*this.lateralM;
    pos.y=at.y+levelBeside(this.route,this.progressM,this.lateralM,at.heading,at.width,this.direction)+this.heightM;
    pos.z=at.z-sin*this.lateralM;
    state.rotation = q; state.heading = Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
    const turn = state.heading - old; state.yawRate += (Math.atan2(Math.sin(turn), Math.cos(turn)) / dt - state.yawRate) * Math.min(1, dt * 4);
    const omega=state.angularVelocity??={x:0,y:0,z:0};
    omega.x=0;omega.y=state.yawRate;omega.z=0;
    state.speedMps = v; state.lateralSpeedMps = 0; state.verticalSpeedMps = 0; state.accelerationMps2 = this.accelerationMps2; state.lateralAccelerationMps2 = 0;
    const def = getVehicleDefinition(state.definitionId), spin = v / def.wheelRadiusM;
    // Once a route driver moves the combination, absolute velocities from
    // the last physical frame are obsolete. Keep the live articulation.
    if(state.trailerPoses)delete state.trailerPoses;
    advanceHitches(def,state,dt);
    // Fuel for the work of holding or gaining speed on this slope, by the same efficiencies as with full physics (dynamics.ts).
    const pull = Math.max(0, .5 * 1.225 * def.dragAreaM2 * v * v + def.massKg * (GRAVITY * (.012 + at.grade * this.direction) + this.accelerationMps2));
    if (def.propulsion === 'electric') {
      // This simplified motion does not resolve individual brake/regen forces.
      // Account for positive wheel work and accessories in the actual energy store.
      const drawn = Math.min(state.batteryKwh, (pull * v / .95 / .93 + 800) * dt / 3_600_000);
      state.batteryKwh -= drawn; state.energyUsedKwh += drawn;
    } else {
      const burnt = Math.min(state.fuelL, (pull * v / .91 / .32 / 34_000_000 + .00055) * dt);
      state.fuelL -= burnt; state.fuelUsedL += burnt;
    }
    for (const wheel of Object.values(state.wheels)) { wheel.angularSpeedRad = spin; wheel.angleRad = (wheel.angleRad + spin * dt) % (Math.PI * 2); wheel.slipRatio = 0; wheel.slipAngleRad = 0; }
    state.steeringAngleRad = def.lengthM > 12 || def.id==='traffic-bike'
      ? clamp(Math.atan(at.bend * this.direction * def.wheelbaseM),-def.maxSteerRad,def.maxSteerRad) : 0; state.distanceM += v * dt; state.elapsedS += dt;
    return this.progressM;
  }
}

/** The bend preview reads two bearings six metres farther on at each step.
 * Use half-metre stations for this speed estimate only. The steering target,
 * grade, tyre contact and obstacle checks still use the exact position.
 * Keep each direction separate and evict old stations on long drives. */
const previewRoads = new WeakMap<WorldRoute, [RouteSample[], RouteSample[]]>();
type Reader=(s:number)=>RouteSample;
const readers=new WeakMap<WorldRoute,Partial<Record<1|-1,Reader>>>();
export function trafficPreview(route: WorldRoute, direction: 1 | -1):Reader {
  let cached=readers.get(route);
  if(!cached)readers.set(route,cached={});
  const existing=cached[direction];
  if(existing)return existing;
  let pair = previewRoads.get(route);
  if (!pair) {
    pair = [[], []];
    previewRoads.set(route, pair);
  }
  const samples = pair[direction === 1 ? 0 : 1];
  return cached[direction]=(s: number) => {
    const station = Math.round(s * 2), slot = station & 16383;
    const point = samples[slot];
    if (point && point.chainage === station / 2) return point;
    return samples[slot] = trafficRoad(route, station / 2, direction);
  };
}

// Half-metre knots match the follower's existing preview. Keep signed bend,
// not target speed, as tyre grip and payload still belong to this driver.
export class BendWindow{
 private tags=new Float64Array(16384).fill(NaN);
 private bends=new Float64Array(16384);
 private grades=new Float64Array(16384);
 vertical(s:number){
  const k=Math.round(s*2),slot=k&16383;
  if(this.tags[slot]!==k)this.at(s);
  return this.grades[slot];
 }
 private sample;
 constructor(route:WorldRoute,dir:1|-1){this.sample=trafficPreview(route,dir)}
 at(s:number){
  const k=Math.round(s*2),slot=k&16383;
  if(this.tags[slot]!==k){
   const a=this.sample(k*.5-5),b=this.sample(k*.5+5);
   this.bends[slot]=turnOf(b.heading-a.heading)/Math.max(.1,Math.abs(b.chainage-a.chainage));
   this.grades[slot]=(b.grade-a.grade)/Math.max(.1,Math.abs(b.chainage-a.chainage));
   this.tags[slot]=k;
  }
  return this.bends[slot];
 }
}
const previews=new WeakMap<WorldRoute,[BendWindow,BendWindow]>();
export function bendWindow(route:WorldRoute,direction:1|-1){
 let pair=previews.get(route);
 if(!pair)previews.set(route,pair=[new BendWindow(route,1),new BendWindow(route,-1)]);
 return pair[direction===1?0:1];
}
