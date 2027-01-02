import {repairStop,wakeShare} from './racing-craft';
import {haulLimit,trailerMargin,sweptLane} from './haul';
import {isRig,trailerLean} from '../vehicles/traffic-rigs';
import {turnInput,type Turn} from './turnaround';
import { fallenTrees } from './fallen-trees';
import { eastHasExtra } from '../world/lane-survey';
import type { PhysicsWorld, VehicleAgentHandle } from '../app/physics-world';
import type { RivalState, RouteMetadata } from '../race/types';
import { PreviewSteering } from './flat-out-steering';
import { CLOSURE_DRIVING, type LaneClosures } from './lane-closures';
import { addRivalHistory, finishRivalService, rivalHasRoom, rivalNitro, rivalOpenRoadMps } from './rivals';
import { getVehicleDefinition, GRAVITY, requestService, steeringAssistFactor, VEHICLE_FIXED_DT } from '../vehicles';
import { PEAK_SLIP_RATIO } from '../vehicles/dynamics';
import type { Vec3, VehicleEnvironment, VehicleInput, VehicleState } from '../vehicles';
import type { RouteProjection, WorldRoute } from '../world/route';
import { bendWindow, Coaster, crossesOver, levelBeside, needsPhysics, noWayAcross, trafficProjection, trafficRoad, twoWayGraph } from './far-traffic';
import type { NearCar } from './far-traffic';
import { BEHIND_M, drawingApart, leavingSpeedMps, leftBehind } from './traffic';
import { ROAD_SURFACE_RISE_M } from '../world/road-surface';
import { carriagewayLayout, twoWayLaneCentres } from '../world/carriageway';
import { crossSlope } from '../world/road-scenes';
import { stationSection, stationStopOffsetM } from '../world/fuel-stations';
import { isDividedLaneGraph } from './traffic';
import { CORNER_TAPER, moveSpare, rivalRoadLimitMps, styleOf } from './rival-pace';
import type { RoadShape } from './rival-pace';
import { chooseRacingLane, LANE_LOOK_S } from './rival-lanes';
import type { RacingLaneState } from './rival-lanes';

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
const angle = (n: number) => Math.atan2(Math.sin(n), Math.cos(n));

/**
 * Largest change of a body's route progress accepted in one step. Off the centreline, the
 * projection jumps where the polyline turns at a vertex (by about twice the lateral offset times
 * the tangent of half the turn). Without that allowance a body in an outer lane keeps a stale
 * progress at the first sharp vertex and steers off the road; on a straight road nothing changes.
 */
export function plausibleProgressStep(route: WorldRoute, previousM: number, lateralM: number, speedMps: number, dt = VEHICLE_FIXED_DT): number {
  const reach = Math.abs(lateralM) + 3, end = route.length;
  const turn = Math.min(1.4, Math.abs(angle(route.sample(clamp(previousM + reach, 0, end)).heading - route.sample(clamp(previousM - reach, 0, end)).heading)));
  return Math.max(.5, Math.abs(speedMps) * dt * 1.75 + .25) + (Math.abs(lateralM) + .5) * 2 * Math.tan(turn / 2);
}
const horizontalDistance = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);
type Rotation = NonNullable<VehicleState['rotation']>;
function yawRotation(q: Rotation, turn: number): Rotation {
  const s = Math.sin(turn / 2), c = Math.cos(turn / 2);
  return { x: c * q.x + s * q.z, y: c * q.y + s * q.w, z: c * q.z - s * q.x, w: c * q.w - s * q.y };
}
/** The same car nose up or down by this much more, about the right-hand axis of the way it faces. */
function gradeRotation(q: Rotation, heading: number, gradeChange: number): Rotation {
  const s = Math.sin(-gradeChange / 2), c = Math.cos(-gradeChange / 2), x = Math.cos(heading) * s, z = -Math.sin(heading) * s;
  return { x: c * q.x + x * q.w - z * q.y, y: c * q.y + z * q.x - x * q.z, z: c * q.z + z * q.w + x * q.y, w: c * q.w - x * q.x - z * q.z };
}
/** No nitro in a bend that takes more than this: the extra push breaks the driven wheels loose. */
const NITRO_BEND_G = .25;
/** On a two-way road a rival is back in the middle of its lane this many seconds before it meets anyone. */
const ONCOMING_S = 5;
/** Hardest bend or crest (g at the passing speed) a rival pulls out for. */
const PASS_BEND_G = .4;
/** Speed from which a rival steers by preview, blended in over the next 10 m/s. */
const PREVIEW_FROM_MPS = 25;
/** Most body places ordinary traffic leaves free for racers and police on their way. */
const CIVILIAN_RESERVE = 6;
/** With no more bodies than this to spare, ordinary traffic driving away from the player gives its body up once out of sight or far behind. */
const SPARE_BODIES = 8;
const nearest = (centresM: readonly number[], at: number) => centresM.reduce((best, centre, i) => Math.abs(centre - at) < Math.abs(centresM[best]! - at) ? i : best, 0);
/** Speed of a rival beside its lane that waits for room to come back in. Then: this far under the road and dropping this fast, a car has nothing left under it. */
const STRAYED_MPS = 14, FALLEN_M = 30, FALLEN_MPS = 15;
function roadRotation(heading: number, grade: number): Rotation {
  const pitch = -Math.atan(grade), s = Math.sin(pitch / 2), c = Math.cos(pitch / 2);
  return { x: Math.cos(heading / 2) * s, y: Math.sin(heading / 2) * c, z: -Math.sin(heading / 2) * s, w: Math.cos(heading / 2) * c };
}

export interface RouteFollowerObstacle {
  id: string; progressM: number; laneOffsetM: number; direction: 1 | -1;
  speedMps: number; lengthM: number; widthM: number;
  /** Lane a rival is moving to, as its signals would show: nobody else takes the same gap at the same moment. */
  movingToM?: number;
  /** Part of the road that is shut (src/ai/lane-closures.ts): a driver kept in that lane stops this far back, with room to steer out again. */
  standOffM?: number;
}
export interface RouteFollowerPlan {
  selfId?:string;
  skipClosures?:boolean;
  visibilityM?:number;
  progressM: number; laneOffsetM: number; direction?: 1 | -1; targetSpeedMps: number;
  /** Traffic goes on past either end of the route instead of stopping there: onto the ferry at Horseshoe Bay, and east from Banff. */
  through?: boolean;
  endM: number; headwayS?: number; maxThrottle?: number; grip?: number;
  stopM?: number; maxAccelerationMps2?: number; obstacles?: readonly RouteFollowerObstacle[];
  /** Lateral range (positive right) the lane target may use; defaults to this carriageway's width. */
  laneLimitsM?: readonly [number, number];
  /** Lateral g planned in bends per unit tyreGrip, and its ceiling in g: min(tyreGrip * fraction, limit). Defaults .43 and .55. */
  cornerGripFraction?: number; cornerLimitG?: number;
  /** Share of the tyres' grip the brakes may always have, however hard the car is turning. */
  leastBrakeShare?: number;
  /** Braking deceleration, in g per unit road grip, assumed when planning for a bend or a stop. Default .36. */
  brakeGripFraction?: number;
  /** Speed ceiling of the plan; defaults to the stock top speed (nitro raises the car's own envelope). */
  topSpeedMps?: number;
  /** Farthest bend preview, in metres (default 220); a car near its top speed needs more to stop for a bend. */
  previewMaxM?: number;
  /**
   * Also keep each car ahead within braking reach: no faster than its speed plus what braking at this
   * deceleration (m/s²) sheds before the gap closes to 4 m. Off by default; a closing speed of 40 m/s
   * outruns the proportional gap rule, which suits rival speeds.
   */
  closingBrakeMps2?: number;
  /**
   * Also slow for the road's vertical curvature: through a dip v²·k stays under sagLimitG g (the suspension
   * bottoms out and the nose digs in beyond it) and over a crest under crestLimitG g (the wheels unload and
   * leave the road near 1 g). Off by default, which suits rival speeds.
   */
  sagLimitG?: number; crestLimitG?: number;
  /**
   * false: someone else steers (the player, with the corner assist), so the speed is planned from the road ahead only.
   * By default the speed also allows for the sharpness of this follower's own swerve back to its lane or path.
   */
  limitsForOwnSteering?: boolean;
  /** Farthest steering aim point, in metres (default 42). A longer aim steadies the car well above rival speeds. */
  lookaheadMaxM?: number;
  /** With a path: at speed it steers by how this car answers the wheel and the bends coming up, which settles where aiming at a point ahead weaves. */
  preview?: PreviewSteering;
  /** Steering damping: per rad/s of yaw-rate error (default .055) and per radian of body slip (default .2). */
  yawDampingGain?: number; slipSteerGain?: number;
  /**
   * Eases the bend limit from cornerLimitG at fromMps down to limitG at toMps and above. At very high speed pure
   * pursuit runs metres wide of its lane and heavy cars slide, so a bend needs more margin than the tyres alone.
   */
  cornerTaper?: { fromMps: number; toMps: number; limitG: number };
  /**
   * Room in metres beside the car's left and right sides (to the road edge, the centre line or a car alongside), and
   * how far it runs wide per g of lateral acceleration per m/s of speed. With it every bend is taken slowly enough that
   * running wide, k v^3 / g * widePerGMps, stays inside the room on the bend's outside. For a car travelling with the
   * route's chainage. Off by default.
   */
  bendRoom?: { leftM: number; rightM: number; widePerGMps: number };
  /**
   * Follow a path of its own instead of one lane offset (watch mode's racing line, src/ai/racing-line.ts): the
   * lateral offset it should hold at each chainage and that path's signed curvature. Bends are then planned from the
   * path's curvature, it steers for the path's offset at the aim point (with corrections that shrink with speed and
   * front slip kept inside the tyres' grip), and a car ahead only slows it where the path meets that car.
   * laneOffsetM is ignored. For a car travelling with the chainage.
   */
  path?: RouteFollowerPath;
}
export interface RouteFollowerPath {
  offsetAt(chainageM: number): number;
  curvatureAt(chainageM: number): number;
  /** Room in metres from the path to the road edge on the bend's outside, for the running-wide limit (optional). */
  outsideRoomAt?(chainageM: number, rightHand: boolean): number;
  /** Running wide of the path per g of lateral acceleration per m/s (as bendRoom.widePerGMps). */
  widePerGMps?: number;
}
export interface RouteFollowerControl {
  input: VehicleInput; targetSpeedMps: number; curvaturePerM: number; laneErrorM: number; nearestGapM: number;
}
/** True where a driver steering into a lane reaches a car in it before gentle brakes could match its speed: it has to brake now, not once it is in line behind it. */
const comesUpFast = (distanceM: number, closingMps: number, brakeMps2: number) => closingMps > 3 && distanceM < 12 + closingMps * closingMps / (2 * brakeMps2);
/** Navigation supplies steering/throttle/brake only. Motion remains the shared tire/rigid-body model. */
export function routeFollowingControl(state: VehicleState, route: WorldRoute, plan: RouteFollowerPlan): RouteFollowerControl {
  const def = getVehicleDefinition(state.definitionId), direction = plan.direction ?? 1;
  const grip = clamp(plan.grip ?? 1, .15, 1.2), speed = Math.max(0, state.speedMps);
  const here = trafficRoad(route, plan.progressM, direction);
  const path = plan.path, pathOffset = (s: number) => path!.offsetAt(clamp(s, 0, plan.endM));
  const laneAt = (offsetM: number, width: number) => plan.laneLimitsM ? clamp(offsetM, Math.min(...plan.laneLimitsM), Math.max(...plan.laneLimitsM))
    : clamp(offsetM, -width / 2 + def.widthM / 2 + .25, width / 2 - def.widthM / 2 - .25);
  const hereLateral = (state.position.x - here.x) * Math.cos(here.heading) - (state.position.z - here.z) * Math.sin(here.heading);
  // Turning out from a standstill, close behind something: the wheel goes nearly to its stop.
  const turningOut = !plan.path && speed < 3 && Math.abs(plan.laneOffsetM - hereLateral) > .8 ? 4 * clamp((3 - speed) / 1.5, 0, 1) : 0;
  const lookahead = clamp(9 + speed * .55, 9, Math.max(9, plan.lookaheadMaxM ?? 42)) - turningOut;
  const next = trafficRoad(route, clamp(plan.progressM + direction * lookahead, 0, plan.endM), direction);
  // On a path, aim past it by part of the car's own offset error, so pursuit's weak pull at a long aim point (and the
  // body slip at speed) does not leave the car a metre or more beside its path through a long bend.
  const pathAim = path ? pathOffset(plan.progressM + direction * lookahead) + clamp(pathOffset(plan.progressM) - hereLateral, -3, 3) * .3 : 0;
  const lane = path ? clamp(pathAim, -next.width / 2 + def.widthM / 2 + .1, next.width / 2 - def.widthM / 2 - .1) : laneAt(plan.laneOffsetM, next.width);
  // Past an end of the route that it drives through the road goes straight on.
  const ahead = plan.progressM + direction * lookahead, over = plan.through ? Math.min(0, ahead) + Math.max(0, ahead - route.length) : 0;
  const dx = next.x + Math.cos(next.heading) * lane + Math.sin(next.heading) * over - state.position.x;
  const dz = next.z - Math.sin(next.heading) * lane + Math.cos(next.heading) * over - state.position.z;
  const right = dx * Math.cos(state.heading) - dz * Math.sin(state.heading);
  const distanceSquared = Math.max(4, dx * dx + dz * dz);
  const lateral = (state.position.x - here.x) * Math.cos(here.heading) - (state.position.z - here.z) * Math.sin(here.heading);
  const pursuitCurvature = 2 * right / distanceSquared;
  const desiredYaw = speed * pursuitCurvature;
  // On a path at speed the damping corrections shrink with speed: their fixed limits are several times the whole
  // speed-sensitive lock at 400 km/h, where one correction could swing the car into a slide.
  const fast = path ? Math.min(1, 25 / Math.max(1, speed)) : 1;
  let steerAngle = Math.atan(def.wheelbaseM * pursuitCurvature)
    - clamp((state.yawRate - desiredYaw) * (plan.yawDampingGain ?? .055), -.08 * fast, .08 * fast)
    - clamp(Math.atan2(state.lateralSpeedMps, Math.max(6, speed)) * (plan.slipSteerGain ?? .2), -.06 * fast, .06 * fast);
  if (path && plan.preview && speed > PREVIEW_FROM_MPS) {
    const slope = (pathOffset(plan.progressM + direction * 5) - pathOffset(plan.progressM - direction * 5)) / 10, turned = angle(state.heading - here.heading) - Math.atan(slope);
    const settled = plan.preview.angle(def, state.assists.stability, speed, clamp(lateral - pathOffset(plan.progressM), -2.5, 2.5), state.lateralSpeedMps, turned, state.yawRate, m => path.curvatureAt(clamp(plan.progressM + m, 0, plan.endM)), 4);
    steerAngle += (settled - steerAngle) * clamp((speed - PREVIEW_FROM_MPS) / 10, 0, 1);
  }
  if (path && speed > 15) {
    // Never ask the front tyres for more than a share of their peak slip angle beyond the way the front axle is travelling.
    const a = def.wheelbaseM * (1 - def.frontWeightFraction), travel = Math.atan2(state.lateralSpeedMps + a * state.yawRate, speed);
    const load = Object.values(state.wheels).reduce((sum, wheel) => sum + wheel.normalLoadN, 0) || def.massKg * GRAVITY;
    const peak = clamp(PEAK_SLIP_RATIO * def.tyreGrip * load / (2 * def.corneringStiffnessNPerRad), .02, .2) * .7;
    steerAngle = clamp(steerAngle, travel - peak, travel + peak);
  }
  const steerAssist = state.assists.steering ? steeringAssistFactor(state.speedMps) : 1;
  const steer = clamp(steerAngle / (def.maxSteerRad * steerAssist), -1, 1);
  const lateralBudget = GRAVITY * grip * Math.min(def.tyreGrip * (plan.cornerGripFraction ?? .43), plan.cornerLimitG ?? .55);
  /** Fastest speed for a curvature: the lateral budget, eased down by plan.cornerTaper between its two speeds. */
  const taper = plan.cornerTaper;
  const cornerSpeedFor = (curvature: number) => {
    const plain = Math.sqrt(lateralBudget / curvature);
    if (!taper || plain <= taper.fromMps) return plain;
    // Solve k v^2 = g grip (L1 - s (v - v1)) inside the taper; L1 is cornerLimitG and the slope reaches limitG at toMps.
    const limit1 = plan.cornerLimitG ?? .55, slope = (limit1 - taper.limitG) / Math.max(1, taper.toMps - taper.fromMps);
    const b = GRAVITY * grip * slope, c = GRAVITY * grip * (limit1 + slope * taper.fromMps);
    const inside = (-b + Math.sqrt(b * b + 4 * curvature * c)) / (2 * curvature);
    return Math.min(plain, inside <= taper.toMps ? inside : Math.sqrt(GRAVITY * grip * taper.limitG / curvature));
  };
  const brakeAcceleration = Math.max(1.1, GRAVITY * grip * (plan.brakeGripFraction ?? .36));
  let target = Math.max(0, Math.min(plan.targetSpeedMps, plan.topSpeedMps ?? def.stockTopSpeedMps));
  // Wheel power against rolling and climbing resistance. Use the same cap on
  // coasting trucks and physical ones. A downhill never raises the speed limit.
  if (def.id.startsWith('traffic-') && (def.bodyStyle === 'truck' || def.lengthM > 10)) {
    const grade = Math.max(0, direction * (here.grade + next.grade) / 2);
    target = Math.min(target, .82 * def.peakPowerW / (def.massKg * 9.81 * (.014 + grade)));
  }
  let maxCurvature = Math.abs(pursuitCurvature);
  // Preview curvature over the actual stopping distance; a bend beyond the steering lookahead still requires braking.
  const preview = clamp(speed * speed / (2 * brakeAcceleration) + 35, 45, Math.max(45, plan.previewMaxM ?? 220));
  // Ordinary traffic reads bends and slopes from a table that all of it shares (far-traffic.ts).
  const table = def.id.startsWith('traffic-') && !path ? bendWindow(route, direction) : undefined;
  for (let distance = 0; distance <= preview; distance += 6) {
    const s = clamp(plan.progressM + direction * distance, 0, plan.endM);
    const known = table && s >= 5.25 && s <= plan.endM - 5.25 ? table : undefined;
    const a = known ? here : trafficRoad(route, clamp(s - 5, 0, plan.endM), direction);
    const b = known ? here : trafficRoad(route, clamp(s + 5, 0, plan.endM), direction);
    const signed = known ? known.at(s) : path ? path.curvatureAt(s) : angle(b.heading - a.heading) / Math.max(.1, Math.abs(b.chainage - a.chainage));
    const curvature = Math.abs(signed);
    maxCurvature = Math.max(maxCurvature, curvature);
    if (curvature > 1e-5) {
      let cornerSpeed = cornerSpeedFor(curvature);
      if (plan.bendRoom) {
        // An increasing heading turns right, so the bend's outside is on the left.
        const room = Math.max(.3, signed > 0 ? plan.bendRoom.leftM : plan.bendRoom.rightM);
        cornerSpeed = Math.min(cornerSpeed, Math.cbrt(room * GRAVITY / (Math.max(.005, plan.bendRoom.widePerGMps) * curvature)));
      }
      if (path?.outsideRoomAt && path.widePerGMps) {
        const room = Math.max(.3, path.outsideRoomAt(s, signed > 0));
        cornerSpeed = Math.min(cornerSpeed, Math.cbrt(room * GRAVITY / (Math.max(.002, path.widePerGMps) * curvature)));
      }
      target = Math.min(target, Math.sqrt(cornerSpeed * cornerSpeed + 2 * brakeAcceleration * Math.max(0, distance - 9)));
    }
    if (plan.sagLimitG !== undefined || plan.crestLimitG !== undefined) {
      // The change of grade per metre is the vertical curvature: positive in a dip whichever way the car travels.
      const vertical = known ? known.vertical(s) : (b.grade - a.grade) / Math.max(.1, Math.abs(b.chainage - a.chainage)), limit = vertical > 0 ? plan.sagLimitG : plan.crestLimitG;
      if (limit !== undefined && Math.abs(vertical) > 1e-5) {
        const verticalSpeed = Math.sqrt(GRAVITY * Math.max(.05, limit) / Math.abs(vertical));
        target = Math.min(target, Math.sqrt(verticalSpeed * verticalSpeed + 2 * brakeAcceleration * Math.max(0, distance - 9)));
      }
    }
  }
  // Lateral recovery must not spend the complete grip budget on acceleration.
  if (plan.limitsForOwnSteering !== false) target = Math.min(target, cornerSpeedFor(Math.max(.00001, Math.abs(pursuitCurvature))));
  const edgeGap = direction > 0 ? plan.endM - plan.progressM - .05 : plan.progressM - .05;
  if (plan.through && (direction < 0 || plan.endM >= route.length)) target = Math.min(target, leavingSpeedMps(plan.progressM, direction));
  else target = Math.min(target, Math.sqrt(2 * brakeAcceleration * Math.max(0, edgeGap)));
  if (plan.stopM !== undefined) target = Math.min(target, Math.sqrt(2 * brakeAcceleration * Math.max(0, (plan.stopM - plan.progressM) * direction - .1)));
  // The car's sideways speed across the road (positive right), from its direction of travel against the road's.
  const lateralRate = speed * Math.sin(angle(state.heading + Math.atan2(state.lateralSpeedMps, Math.max(6, speed)) - here.heading));
  let nearestGap = Infinity;
  for (const other of plan.obstacles ?? []) {
    if(other.id===plan.selfId||plan.skipClosures&&other.standOffM!==undefined)continue;
    const distance = (other.progressM - plan.progressM) * direction;
    // Before pathOffset: reading the racing line far from the car makes it solve that stretch again on every step.
    if (distance <= 0 || distance > 3000) continue;
    if(plan.visibilityM!==undefined&&other.standOffM===undefined&&distance>plan.visibilityM+(def.lengthM+other.lengthM)/2)continue;
    const clearM = (def.widthM + other.widthM) / 2 + .25;
    // On a path, a car ahead slows it only where the path reaches that car, or where the car itself is heading when it
    // gets there (it can stray from its path in a tight bend), within about a second and a half.
    const reachS = clamp((distance - (def.lengthM + other.lengthM) / 2) / Math.max(1, speed - other.speedMps * other.direction * direction), 0, 1.5);
    // So does one on its way into the path: waiting until it is there leaves too little road to slow down from race speed.
    const inPath = path ? Math.abs(other.laneOffsetM - pathOffset(other.progressM)) <= clearM || other.movingToM !== undefined && Math.abs(other.movingToM - pathOffset(other.progressM)) <= clearM
      || distance < 4 + speed * 1.5 && (Math.abs(other.laneOffsetM - lateral) <= clearM || Math.abs(other.laneOffsetM - (lateral + lateralRate * reachS)) <= clearM)
      : Math.abs(other.laneOffsetM - lateral) <= clearM || Math.abs(other.laneOffsetM - lane) <= clearM && comesUpFast(distance, speed - other.speedMps * other.direction * direction, brakeAcceleration);
    if (!inPath) continue;
    const kept = other.standOffM !== undefined && !path && Math.abs(other.laneOffsetM - lane) <= clearM ? other.standOffM : 0;
    const gap = distance - (def.lengthM + other.lengthM) / 2 - kept;
    nearestGap = Math.min(nearestGap, gap);
    const leadSpeed = other.speedMps * other.direction * direction;
    const headway = plan.headwayS ?? 1.5;
    // Behind something that stands half in its lane, or a crew at work, a driver leaves room to turn out.
    const aside = !path && Math.abs(leadSpeed) < .5 && (Math.abs(other.laneOffsetM - lateral) > 1 || other.id.startsWith('aid-')) ? def.lengthM * .7 : 0;
    const desiredGap = 3 + aside + speed * headway;
    // Pulled up close behind something that stands beside its way: it creeps on, turning out, as a driver does who has to get round it.
    const creep = !path && speed < 1.6 && Math.abs(leadSpeed) < .5 && gap > .6 && gap < desiredGap + 2 && Math.abs(other.laneOffsetM - lane) > clearM
      ? Math.min(1.4, (gap - .5) * .8) : 0;
    target = Math.min(target, Math.max(0, creep, leadSpeed + (gap - desiredGap) * .4));
    if (plan.closingBrakeMps2 !== undefined) target = Math.min(target, Math.max(0, leadSpeed) + Math.sqrt(2 * Math.max(0, plan.closingBrakeMps2) * Math.max(0, gap - (creep > 0 ? .5 : 4))));
  }
  if (Math.abs(angle((here.heading + (direction < 0 ? Math.PI : 0)) - state.heading)) > 1.25) target = Math.min(target, 3);
  if (state.destroyed) target = 0;
  const error = target - speed;
  const feedForward = (.5 * 1.225 * def.dragAreaM2 * speed * speed + def.massKg * GRAVITY * .012) * Math.max(speed, 3) / Math.max(1, def.peakPowerW);
  // A driver must leave tire force for turning. Pure speed-error throttle/brake could
  // saturate an axle longitudinally and remove all lateral authority in a tight bend.
  const frontLoad = state.wheels.frontLeft.normalLoadN + state.wheels.frontRight.normalLoadN;
  const rearLoad = state.wheels.rearLeft.normalLoadN + state.wheels.rearRight.normalLoadN;
  const estimatedMu = def.tyreGrip * grip * .8;
  const lateralDemand = def.massKg * (speed * speed * Math.abs(pursuitCurvature) + Math.abs(state.lateralSpeedMps) * 1.5);
  const frontForceBudget = Math.sqrt(Math.max(0, (frontLoad * estimatedMu) ** 2 - (lateralDemand * def.frontWeightFraction) ** 2));
  const rearForceBudget = Math.sqrt(Math.max(0, (rearLoad * estimatedMu) ** 2 - (lateralDemand * (1 - def.frontWeightFraction)) ** 2));
  const ratio = (def.gearRatios[state.gear - 1] ?? 1) * def.finalDrive * state.tuning.finalDrive;
  let fullDriveForce = Math.min(def.peakTorqueNm * ratio * .95 / def.wheelRadiusM, def.peakPowerW * .95 / Math.max(1, speed)) * state.tuning.power;
  if (def.propulsion === 'hybrid' && def.gearRatios.length === 1 && state.batteryKwh > 0) fullDriveForce = Math.max(fullDriveForce, 16000 * clamp(1 - speed / 50, 0, 1));
  const driveBudget = def.drivetrain === 'awd' ? frontForceBudget + rearForceBudget : rearForceBudget;
  const accelerationBudget = plan.maxAccelerationMps2 === undefined ? Infinity : def.massKg * Math.max(0, plan.maxAccelerationMps2) + def.massKg * GRAVITY * .012 + .5 * 1.225 * def.dragAreaM2 * speed * speed;
  const maximumThrottle = Math.min(plan.maxThrottle ?? .85, driveBudget / Math.max(1, fullDriveForce), accelerationBudget / Math.max(1, fullDriveForce));
  // Too fast for the bend already, the tyres would have nothing left for the brakes and the car would run on at the same speed.
  const least = plan.leastBrakeShare ?? 0, brakeBudget = Math.min(Math.max(frontForceBudget, frontLoad * estimatedMu * least) / state.tuning.brakeBias, Math.max(rearForceBudget, rearLoad * estimatedMu * least) / (1 - state.tuning.brakeBias));
  const maximumBrake = clamp(brakeBudget / def.maxBrakeForceN, 0, 1);
  const throttle = state.destroyed ? 0 : clamp(error * .22 + feedForward, 0, maximumThrottle);
  const brake = target < .05 && speed < .5 ? 1 : clamp(-error * .24, 0, maximumBrake);
  return { input: { throttle: brake > .02 ? 0 : throttle, brake, steer, performanceMode: true }, targetSpeedMps: target, curvaturePerM: maxCurvature, laneErrorM: lateral - (path ? pathOffset(plan.progressM) : lane), nearestGapM: nearestGap };
}

/** Generic hook for a persistent police/civilian actor with an actual supported vehicle definition.
 * This does not substitute a hypercar for an ordinary van/truck: dedicated archetypes still need their own evidence/art.
 */
export interface PhysicalRouteActor {
  sightM?:number;
  turn?: Turn;
  /** Backing up along its lane to here. */
  backToM?: number;
  id: string; kind: 'civilian' | 'police'; vehicle: VehicleState; progressM: number;
  laneOffsetM: number; direction: 1 | -1; targetSpeedMps: number;
  crew?:{hooked?:boolean}; incident?:{time:number};active: boolean; headwayS?: number; stopM?: number; maxAccelerationMps2?: number;
  /** Throttle ceiling for this driver (default .75); a responding pursuit unit uses its full power. */
  maxThrottle?: number;
  /** Lateral range of the lane target, e.g. the other carriageway or a paved shoulder; refreshed by the owner. */
  laneLimitsM?: [number, number];
  /** Bend, braking and preview planning of this driver (see RouteFollowerPlan); a responding unit drives closer to its tyres' limits. */
  cornerGripFraction?: number; cornerLimitG?: number; brakeGripFraction?: number; previewMaxM?: number;
  /** false when an external manager already integrates the far world pose. */
  transportFarPose?: boolean;
}
/** Seconds after GO in which the whole grid gets away. */
const GRID_LEAVES_S = 10;
export interface PhysicalAgentOptions {
  promotionRadiusM?: number; demotionRadiusM?: number;
  /** An actor that has been out of sight (a far integrator beyond this distance, or handed back
   * to it) becomes a Rapier body again only beyond this distance, so no car appears in view. */
  visibleRadiusM?: number;
  maxActors?: number; maxPromotionsPerTick?: number;
}
export interface PhysicalAgentContext {
  autopilot?: boolean;
  playerProgressM: number; elapsedS: number; routeMetadata: RouteMetadata; environment?: VehicleEnvironment;
  /** If provided, only promote into collision that is installed for the body's footprint. */
  /** `joining`: with some road to spare, for one that would get a body: at the very edge it would lose it again at once, in plain view. */
  hasPromotionCoverage?: (state: Readonly<VehicleState>, progressM: number, joining?: boolean) => boolean;
  /** Use the continuous road strip where a closest-segment projection can jump at a bend. */
  roadChainageAt?: (position: Vec3, projection: RouteProjection) => number | undefined;
  /** Standing start (src/race/race-start.ts): until GO every rival holds its grid slot on the brakes. */
  startHold?: boolean;
}
export interface PhysicalAgentEvent {
  id: string; kind: 'promoted' | 'demoted' | 'spawn-blocked' | 'budget-blocked' | 'projection-rejected' | 'coverage-blocked' | 'view-blocked'; elapsedS: number; progressM: number;
  /** Horizontal distance from the player when a body was added or handed back. */
  separationM?: number;
}
interface ActorBinding {
  id: string; rival?: RivalState; other?: PhysicalRouteActor; vehicle: VehicleState;
  progressM: number; laneOffsetM: number; direction: 1 | -1; active: boolean;
}
/** Traffic, not a racer, the police or a crew on its way to a crash. */
const ordinary = (b: ActorBinding) => b.other?.kind === 'civilian' && !b.id.startsWith('aid-');
interface FarPose {
  progressM: number; position: Vec3; heading: number; rotation?: Rotation; distanceM: number;
}

/** Bounded fidelity coordinator. Exactly one owner advances every actor on every fixed tick.
 * Call prepare -> PhysicsWorld.step -> finish -> stepCampaign(exclusion set) -> synchronizeFar.
 * Renderer reads `states`; save/restore uses the full VehicleState, never a reconstructed speed-only proxy.
 */
export class PhysicalAgentCoordinator {
  readonly options: Required<PhysicalAgentOptions>;
  readonly events: PhysicalAgentEvent[] = [];
  /** Who would be here but for the road under it, which is not loaded: crews and police first, then the nearest. */
  readonly waitingForRoad: { id: string; vehicle: VehicleState; progressM: number }[] = [];
  readonly counts = { promotions: 0, demotions: 0, rejectedSpawns: 0, deferredByBudget: 0, rejectedProjections: 0, deferredInView: 0 };
  private physical = new Map<string, VehicleState>();
  private rivalIds = new Set<string>();
  private generic = new Map<string, PhysicalRouteActor>();
  private baselines = new Map<string, FarPose>();
  private knownRivals = new Map<string, RivalState>();
  private lastEvent = new Map<string, number>();
  private pendingStepAt: number | null = null;
  /** One-way divided carriageway: every source lane runs with the player. */
  private divided = false;
  private shape: RoadShape | undefined;
  private rivalLanes = new Map<string, RacingLaneState>();
  /** Actors that have been out of sight since the last reset: they may only reappear out of sight. */
  private unseen = new Set<string>();
  private preparedObstacles: readonly RouteFollowerObstacle[] = [];
  /** Ordinary traffic that moves along its lane without a body for now (far-traffic.ts). */
  private readonly swept={aim:0,outside:0,shortfall:0};
  private readonly rigBounds:[number,number]=[0,0];
  private readonly stalled=new WeakMap<VehicleState,number>();
  private readonly coasters = new Map<string, Coaster>();
  get coasting(): number { return this.coasters.size; }
  /** Roadworks and crash scenes of this drive, from the route metadata of the last tick. */
  private closures: LaneClosures | undefined;
  get states(): ReadonlyMap<string, VehicleState> { return this.physical; }
  /** Every active actor (and the player, id 'player') as the last prepare() saw them, for another route follower. */
  get obstacles(): readonly RouteFollowerObstacle[] { return this.preparedObstacles; }
  /** Without a body since it was last out of sight: not drawn, and it can only turn up out of sight. */
  /** Whether this vehicle has a body that is led along the road instead of driven. */
  coasts(id: string): boolean { return this.coasters.has(id); }
  isUnseen(id: string): boolean { return this.unseen.has(id); }
  getPhysicalProgress(id: string): number {
    const progressM = this.knownRivals.get(id)?.progressM ?? this.generic.get(id)?.progressM;
    if (!this.physical.has(id) || progressM === undefined) throw new Error(`Missing physical actor progress: ${id}`);
    return progressM;
  }
  get physicalRivalIds(): ReadonlySet<string> { return this.rivalIds; }

  constructor(readonly physics: PhysicsWorld, readonly route: WorldRoute, options: PhysicalAgentOptions = {}) {
    this.options = { promotionRadiusM: options.promotionRadiusM ?? 900, demotionRadiusM: options.demotionRadiusM ?? 1250,
      visibleRadiusM: options.visibleRadiusM ?? 700, maxActors: options.maxActors ?? 31, maxPromotionsPerTick: options.maxPromotionsPerTick ?? 2 };
    const o = this.options;
    if (!Object.values(o).every(Number.isFinite) || o.visibleRadiusM < 0 || o.promotionRadiusM < o.visibleRadiusM + 50 || o.demotionRadiusM < o.promotionRadiusM + 50 || !Number.isInteger(o.maxActors) || o.maxActors < 1 || o.maxActors > physics.maxAgents || !Number.isInteger(o.maxPromotionsPerTick) || o.maxPromotionsPerTick < 1 || o.maxPromotionsPerTick > o.maxActors) throw new Error('Invalid physical agent fidelity budget');
  }

  registerActor(actor: PhysicalRouteActor): void {
    if (this.generic.has(actor.id) || this.knownRivals.has(actor.id) || this.physics.getAgent(actor.id)) throw new Error('Duplicate route actor ID');
    if (!Number.isFinite(actor.progressM) || !Number.isFinite(actor.targetSpeedMps) || actor.targetSpeedMps < 0 || !Number.isFinite(actor.laneOffsetM) || ![1, -1].includes(actor.direction)) throw new Error('Invalid route actor');
    this.generic.set(actor.id, actor); this.baselines.set(actor.id, this.pose(actor.vehicle, actor.progressM));
  }
  unregisterActor(id: string): VehicleState | null {
    const actor = this.generic.get(id); if (!actor) return null;
    const state = this.physics.removeAgent(id) ?? structuredClone(actor.vehicle);
    actor.vehicle = state; this.generic.delete(id); this.physical.delete(id); this.baselines.delete(id); this.unseen.delete(id); this.coasters.delete(id);
    for (const key of this.lastEvent.keys()) if (key.startsWith(`${id}:`)) this.lastEvent.delete(key);
    return state;
  }
  getPhysicalActor(id: string): VehicleAgentHandle | undefined { return this.physical.has(id) ? this.physics.getAgent(id) : undefined; }

  /** Stands a car that fell out of the world on the road where it was last seen, stopped; its damage and resources stay. */
  private backOnRoad(state: VehicleState, progressM: number, direction: 1 | -1, lane: number): void {
    delete state.hitches;delete state.trailerPoses;
    const road = trafficRoad(this.route, progressM, direction), def = getVehicleDefinition(state.definitionId), limit = Math.max(0, road.width / 2 - def.widthM);
    const lateral = direction < 0 || isRig(def.id) ? lane : clamp((state.position.x - road.x) * Math.cos(road.heading) - (state.position.z - road.z) * Math.sin(road.heading), -limit, limit);
    const height = direction < 0 ? ROAD_SURFACE_RISE_M + levelBeside(this.route, progressM, lateral, road.heading, road.width, direction) : 0;
    state.position = { x: road.x + Math.cos(road.heading) * lateral, y: road.y + height + def.cogHeightM, z: road.z - Math.sin(road.heading) * lateral };
    state.heading = angle(road.heading + (direction < 0 ? Math.PI : 0)); state.rotation = roadRotation(state.heading, road.grade * direction); state.angularVelocity = { x: 0, y: 0, z: 0 };
    state.speedMps = 0; state.lateralSpeedMps = 0; state.verticalSpeedMps = 0; state.yawRate = 0; state.accelerationMps2 = 0; state.lateralAccelerationMps2 = 0;
  }
  private pose(vehicle: VehicleState, progressM: number): FarPose {
    return { progressM, position: { ...vehicle.position }, heading: vehicle.heading, rotation: vehicle.rotation ? { ...vehicle.rotation } : undefined, distanceM: vehicle.distanceM };
  }
  private bindings(rivals: readonly RivalState[]): ActorBinding[] {
    const bindings: ActorBinding[] = [];
    const ids = new Set<string>();
    for (const rival of rivals) {
      if (ids.has(rival.id) || this.generic.has(rival.id)) throw new Error('Duplicate persistent actor ID');
      ids.add(rival.id); this.knownRivals.set(rival.id, rival);
      const sample = this.route.sample(rival.progressM), def = getVehicleDefinition(rival.carId);
      const lanes = this.travelLanes(sample.width, rival.progressM);
      const offset = lanes ? lanes[rival.lane % lanes.length]!
        : Math.max(0, Math.min(1.8, sample.width / 2 - def.widthM / 2 - .3)) * (rival.lane % 2 === 0 ? 1 : -1);
      if (!this.baselines.has(rival.id)) {
        // Initial spawn placement only. A saved/migrated physical pose is never reset to the route centerline.
        const vehicle = rival.vehicle;
        if (vehicle.elapsedS === 0 && vehicle.distanceM === 0 && !vehicle.rotation && vehicle.position.x === 0 && vehicle.position.y === 0 && vehicle.position.z === 0) {
          vehicle.position = { x: sample.x + Math.cos(sample.heading) * offset, y: sample.y + ROAD_SURFACE_RISE_M + def.cogHeightM, z: sample.z - Math.sin(sample.heading) * offset };
          vehicle.heading = sample.heading; vehicle.rotation = roadRotation(sample.heading, sample.grade);
        }
        this.baselines.set(rival.id, this.pose(vehicle, rival.progressM));
      }
      bindings.push({ id: rival.id, rival, vehicle: rival.vehicle, progressM: rival.progressM, laneOffsetM: offset, direction: 1, active: rival.status !== 'queued' });
    }
    for (const actor of this.generic.values()) bindings.push({ id: actor.id, other: actor, vehicle: actor.vehicle, progressM: actor.progressM, laneOffsetM: actor.laneOffsetM, direction: actor.direction, active: actor.active });
    return bindings;
  }
  private assign(binding: ActorBinding, state: VehicleState): void {
    binding.vehicle = state;
    if (binding.rival) binding.rival.vehicle = state;
    if (binding.other) binding.other.vehicle = state;
  }
  private event(binding: ActorBinding, kind: PhysicalAgentEvent['kind'], elapsedS: number, separationM?: number): void {
    const key = `${binding.id}:${kind}`;
    if (elapsedS - (this.lastEvent.get(key) ?? -Infinity) < 1) return;
    this.lastEvent.set(key, elapsedS);
    this.events.push({ id: binding.id, kind, elapsedS, progressM: binding.progressM, ...(separationM === undefined ? {} : { separationM }) });
    if (this.events.length > 64) this.events.shift();
  }
  /**
   * Adds Rapier bodies for far actors within the promotion radius, nearest first. An actor that
   * has been out of sight is added only outside the visible radius, never inside it: it stays
   * with the far integrator (undrawn, no collision) until it is out of view again.
   */
  /** Out of sight a rival or a police car on its way threads through traffic without a lane of its own. Coming into range right behind a slower car, it has braked for it as it would have on the road. */
  private slowForTraffic(binding: ActorBinding, bindings: readonly ActorBinding[]): void {
    const state = binding.vehicle, brake = binding.rival ? styleOf(binding.rival).closingMps2 * .8 : 3.6; let limit = Infinity;
    for (const other of bindings) {
      const gap = other.progressM - binding.progressM; if (other === binding || !other.active || other.direction !== 1 || gap <= 0 || gap > 400 || Math.abs(other.laneOffsetM - binding.laneOffsetM) > 2.6) continue;
      limit = Math.min(limit, Math.max(0, other.vehicle.speedMps) + Math.sqrt(2 * brake * Math.max(0, gap - 14)));
    }
    if (state.speedMps <= limit) return;
    const share = limit / state.speedMps; state.speedMps = limit; state.lateralSpeedMps *= share; for (const wheel of Object.values(state.wheels)) wheel.angularSpeedRad *= share;
  }
  private farBehind(at: { x: number; z: number }): boolean {
    const player = this.physics.state; return player.speedMps > 15 && (at.x - player.position.x) * Math.sin(player.heading) + (at.z - player.position.z) * Math.cos(player.heading) < -BEHIND_M;
  }
  /** Drawing apart, or left far behind and not catching up. */
  private leaving(gapM: number, relativeMps: number): boolean { return drawingApart(gapM, relativeMps) || leftBehind(gapM, this.physics.state.speedMps) && relativeMps < 3; }
  /** `joining`: whether it would be so with this one among the bodies. A car that would have to give its body up at once does not get one. */
  private outOfTraffic(binding: ActorBinding, playerProgressM: number, joining = false): boolean {
    return this.physical.size + (joining ? 1 : 0) >= this.options.maxActors - SPARE_BODIES && ordinary(binding) && this.leaving(binding.progressM - playerProgressM, binding.vehicle.speedMps * binding.direction - this.physics.state.speedMps);
  }
  private promote(bindings: readonly ActorBinding[], context: Pick<PhysicalAgentContext, 'elapsedS' | 'hasPromotionCoverage'> & { playerProgressM?: number }, limit: number): number {
    const player = this.physics.state.position, separation = (b: ActorBinding) => horizontalDistance(b.vehicle.position, player);
    // Not drawn: far beyond the view, or not yet in the race (an old save's start queue).
    for (const b of bindings) if (!this.physical.has(b.id) && (!b.active || separation(b) > this.options.visibleRadiusM)) this.unseen.add(b.id);
    let promotions = 0; this.waitingForRoad.length = 0;
    const candidates = bindings.filter(b => b.active && !this.physical.has(b.id) && separation(b) <= this.options.promotionRadiusM && !(context.playerProgressM !== undefined && this.outOfTraffic(b, context.playerProgressM, true)))
      .sort((a, b) => separation(a) - separation(b) || a.id.localeCompare(b.id));
    let expected = 0; if (candidates.length) for (const b of bindings) if (b.active && !ordinary(b) && !this.physical.has(b.id) && separation(b) < this.options.promotionRadiusM * 2) expected++;
    expected = Math.min(CIVILIAN_RESERVE, Math.floor(this.options.maxActors / 4), expected);
    for (const binding of candidates) {
      const distanceM = separation(binding);
      if (this.unseen.has(binding.id) && distanceM <= this.options.visibleRadiusM) {
        this.counts.deferredInView++; this.event(binding, 'view-blocked', context.elapsedS, distanceM); continue;
      }
      // Ordinary traffic leaves the last places to racers, police and rescue crews on their way here, who have to be there.
      if (promotions >= limit || this.physical.size >= this.options.maxActors - (ordinary(binding) ? expected : 0) || this.physics.agentCount >= this.physics.maxAgents) {
        this.counts.deferredByBudget++; this.event(binding, 'budget-blocked', context.elapsedS); continue;
      }
      if (context.hasPromotionCoverage && !context.hasPromotionCoverage(binding.vehicle, binding.progressM, true)) {
        if (binding.direction === 1) if (ordinary(binding)) this.waitingForRoad.push(binding); else this.waitingForRoad.unshift(binding);
        this.event(binding, 'coverage-blocked', context.elapsedS); continue;
      }
      this.clearOfClosure(binding);
      if (binding.rival || binding.other?.kind === 'police' && binding.direction === 1) this.slowForTraffic(binding, bindings);
      try {
        const handle = this.physics.addAgent(binding.id, binding.vehicle);
        this.assign(binding, handle.state); this.physical.set(binding.id, handle.state); this.unseen.delete(binding.id);
        if (binding.rival) this.rivalIds.add(binding.id);
        promotions++; this.counts.promotions++; this.event(binding, 'promoted', context.elapsedS, distanceM);
      } catch (error) {
        if (!(error instanceof Error) || !error.message.includes('spawn overlaps')) throw error;
        this.counts.rejectedSpawns++; this.event(binding, 'spawn-blocked', context.elapsedS);
      }
    }
    return promotions;
  }
  /**
   * Standing start: every rival on the grid becomes a Rapier body now, before the first driving
   * frame is drawn, rather than two per tick, so no car appears on the grid once the view opens.
   * Returns the number of rivals that are physical afterwards.
   */
  promoteGrid(rivals: readonly RivalState[], context: Pick<PhysicalAgentContext, 'elapsedS' | 'hasPromotionCoverage'>): number {
    if (this.pendingStepAt !== null) throw new Error('Line up the grid between fixed ticks');
    const bindings = this.bindings(rivals).filter(b => b.rival);
    this.promote(bindings, context, Infinity);
    return bindings.filter(b => this.physical.has(b.id)).length;
  }
  /** The same for the traffic a new drive finds on the road. */
  promoteTraffic(context: Pick<PhysicalAgentContext, 'elapsedS' | 'hasPromotionCoverage'>): number {
    if (this.pendingStepAt !== null) throw new Error('Put traffic on the road between fixed ticks');
    return this.promote(this.bindings([]).filter(b => b.other?.kind === 'civilian'), context, Infinity);
  }
  /** A racer that was too far off to steer round a scene joins in the lane that is open there, not among the cones or right before them. */
  /** A body that comes in standing in a shut lane is put in the open one: a rival, or ordinary traffic promoted out of the abstract layer. */
  private clearOfClosure(binding: ActorBinding): void {
    if (!this.closures || !(binding.rival || binding.other?.kind === 'civilian')) return;
    const state = binding.vehicle, at = this.projection(state, binding.progressM);
    const reachM = Math.max(40, Math.abs(state.speedMps) * 3), open = this.closures.openLaneM(at.chainage, at.lateral, reachM);
    if (open === at.lateral) return; const shift = open - at.lateral, heading = at.sample.heading;
    state.position = { x: state.position.x + Math.cos(heading) * shift, y: state.position.y + crossSlope(this.route, at.sample, heading) * shift, z: state.position.z - Math.sin(heading) * shift };
    this.baselines.set(binding.id, this.pose(state, binding.progressM));
  }
  private projection(state: VehicleState, previousM: number, direction: 1 | -1 = 1): RouteProjection {
    return trafficProjection(this.route, state, previousM, Math.max(60, Math.abs(state.speedMps) * .5), direction);
  }

  /**
   * Lane centres a rival may use, slow lane first: every lane of a divided carriageway, or this
   * direction's lanes right of the centre line on a two-way undivided road (a rival never uses the
   * opposing lane). Null on a generic two-way lane graph without an undivided route package.
   */
  private travelLanes(widthM: number, chainageM: number, lateralM?: number): readonly number[] | null {
    const shared = this.closures?.sharedLaneM(chainageM, lateralM, true); if (shared !== undefined) return [shared];
    if (this.route.twoWayAt(chainageM)) return twoWayLaneCentres(widthM, eastHasExtra(this.route, chainageM)).ours;
    return this.divided || twoWayGraph(this.route, chainageM) ? carriagewayLayout(widthM).laneCentresM : null;
  }
  /** Rivals waiting behind a stopped car for the oncoming lane to clear, and where they wait. */
  /** Only commands renewed by a nearby police unit on this tick apply. */
  readonly pullOvers = new Map<string, {offset:number;speedMps:number}>();
  private readonly rivalWaitsM = new Map<string, number>();
  /**
   * Where a rival drives across the road: the lane that lets it go fastest for the next few seconds (rival-lanes.ts), its
   * own side's slow lane when nothing is in the way. On a two-way road it may also use the oncoming lane, only to pass and
   * only with nobody coming. Decided ten times a second; it moves across at a driver's pace.
   */
  private movingToM(id: string): number | undefined { const lane = this.rivalLanes.get(id); return lane && !lane.alone && !lane.strayed ? lane.goalM : undefined; }
  private chooseRivalLane(binding: ActorBinding, state: VehicleState, targetSpeedMps: number, obstacles: readonly RouteFollowerObstacle[], elapsedS: number, hasLine: boolean): number {
    const widthM = this.route.sample(binding.progressM).width, offsetM = this.rivalLanes.get(binding.id)?.offsetM, ours = this.travelLanes(widthM, binding.progressM, offsetM)!, def = getVehicleDefinition(state.definitionId);
    // The oncoming lane next to the centre line comes after this direction's own lanes.
    const oncoming = this.route.twoWayAt(binding.progressM) && this.closures?.sharedLaneM(binding.progressM) === undefined ? twoWayLaneCentres(widthM, eastHasExtra(this.route, binding.progressM)).theirs.at(-1) : undefined;
    const centres = oncoming === undefined ? ours : [...ours, oncoming], rival = binding.rival!;
    let lane = this.rivalLanes.get(binding.id);
    if (!lane) {
      // Coming into range on the racing line, it stays on it.
      const s = this.route.sample(binding.progressM), at = (state.position.x - s.x) * Math.cos(s.heading) - (state.position.z - s.z) * Math.sin(s.heading), line = this.shape?.lineOffsetAt?.(binding.progressM);
      const usesLine = line !== undefined && Math.abs(at - line) < 1;
      const moved = this.closures && this.closures.openLaneM(binding.progressM, binding.laneOffsetM) !== binding.laneOffsetM; // It has gone round a scene already.
      this.rivalLanes.set(binding.id, lane = { index: moved ? nearest(ours, at) : rival.lane % ours.length, offsetM: usesLine || moved ? at : binding.laneOffsetM, heldUntilS: 0, decidedAtS: -1, ...(usesLine ? { line: 1, usesLine } : {}) });
    }
    // Where the road gains or loses a lane, it stays in the one it is in: the numbering starts again from the slow side.
    if (lane.own !== undefined && lane.own !== ours.length && lane.index < lane.own) lane.index = nearest(ours, lane.offsetM);
    lane.own = ours.length; lane.index = Math.min(lane.index, centres.length - 1);
    if (elapsedS < lane.decidedAtS || elapsedS - lane.decidedAtS >= LANE_LOOK_S - 1e-9) {
      lane.decidedAtS = elapsedS; this.rivalWaitsM.delete(binding.id);
      const here = this.route.sample(binding.progressM), lateralM = (state.position.x - here.x) * Math.cos(here.heading) - (state.position.z - here.z) * Math.sin(here.heading);
      const waitM = chooseRacingLane(lane, { defend:rival.traits.caution<.86, id: binding.id, progressM: binding.progressM, lateralM, speedMps: Math.max(0, state.speedMps), wantedMps: targetSpeedMps, lengthM: def.lengthM, widthM: def.widthM, elapsedS, closingMps2: styleOf(rival).closingMps2,
        lanesM: centres, own: ours.length, closed: this.closures?.shut(binding.progressM, ours.length === 1 ? ours[0] : undefined), straightFor: (m, speedMps) => {
          // Nobody pulls out where the road turns away, nor into a bend or over a crest that needs the tyres for itself.
          const bend = this.shape, bendMax = PASS_BEND_G * GRAVITY / Math.max(1, speedMps * speedMps);
          for (let d = 0; d <= m; d += 25) {
            const at = Math.min(this.route.length, binding.progressM + d);
            if (Math.abs(angle(this.route.sample(at).heading - here.heading)) > .3) return false;
            if (bend && (bend(at) > bendMax || -(bend.verticalAt?.(at) ?? 0) > bendMax)) return false;
          }
          return binding.progressM + m < this.route.length;
        } }, this.closures ? obstacles.filter(o => o.standOffM === undefined) : obstacles);
      // At the start the car ahead stands because its turn to pull away has not come yet: nobody plans a way round it.
      if (waitM !== null && elapsedS > GRID_LEAVES_S) this.rivalWaitsM.set(binding.id, waitM);
      lane.goalM = centres[lane.index];
      const seen = obstacles.find(o => o.id === binding.id); if (seen) seen.movingToM = lane.alone || lane.strayed ? undefined : lane.goalM;
    }
    if (lane.strayed) { lane.line = 0; return lane.offsetM = clamp(lane.offsetM, -widthM / 2 - .6, widthM / 2 + .6); }
    // On a two-way road the line stays in its own lane, so it is used behind others too; not while passing or coming back,
    // nor, where the road is narrow, with someone about to come by the other way, because a car cuts in a metre or more from its line in a bend.
    const onLine = hasLine && !this.closures?.covers(binding.progressM, 260) && (lane.alone || oncoming !== undefined && ours.length === 1 && lane.index === 0 && Math.abs(lane.offsetM - ours[0]!) < .3)
      && !(oncoming !== undefined && widthM < 11 && obstacles.some(o => o.direction === -1 && o.progressM > binding.progressM - 10 && o.progressM - binding.progressM < (Math.max(0, state.speedMps) + o.speedMps) * ONCOMING_S));
    lane.usesLine = onLine && (lane.usesLine || (lane.line ?? 0) >= .5);
    // The line is quicker than the lane, so it slows to what the lane allows before it leaves the line.
    // Moving across costs grip too: in a bend taken near the limit it does so slowly, or the car runs wide.
    const spare = moveSpare(state.speedMps, this.shape?.(binding.progressM + state.speedMps * .4) ?? 0);
    lane.line = clamp((lane.line ?? 0) + (onLine ? .5 : state.speedMps > targetSpeedMps + 2 ? -.35 : -1.2) * spare * VEHICLE_FIXED_DT, 0, 1);
    // Coming off the line it takes the nearest lane, from where it is.
    if (lane.alone && lane.line > .5 && ours.length > 1) { const s = this.route.sample(binding.progressM), at = (state.position.x - s.x) * Math.cos(s.heading) - (state.position.z - s.z) * Math.sin(s.heading); lane.index = nearest(ours, at); lane.offsetM = at; return at; }
    const goal = centres[lane.index]!, step = Math.min(2.6, .9 + Math.abs(state.speedMps) * .05) * spare * VEHICLE_FIXED_DT;
    lane.offsetM += Math.max(-step, Math.min(step, goal - lane.offsetM));
    return lane.offsetM;
  }

  /** The lane, the racing line or something between them (`share`) as a path to hold: a rival steers from the bend it is in, never past what its front tyres can do. */
  private bends: Float32Array | null = null;
  /** Curvature of the road (positive right), kept per 10 m once worked out: every rival asks for the same stretch on every step. */
  private readonly bend = (s: number): number => {
    const table = this.bends ??= new Float32Array(Math.ceil(this.route.length / 10) + 2).fill(NaN), f = clamp(s / 10, 0, table.length - 2), i = Math.floor(f);
    for (const k of [i, i + 1]) if (Number.isNaN(table[k]!)) { const a = this.route.sample(Math.max(0, k * 10 - 5)), b = this.route.sample(Math.min(this.route.length, k * 10 + 5)); table[k] = angle(b.heading - a.heading) / Math.max(.1, b.chainage - a.chainage); }
    return table[i]! + (table[i + 1]! - table[i]!) * (f - i);
  };
  private readonly previews = new Map<string, PreviewSteering>();
  private previewOf(id: string): PreviewSteering { let p = this.previews.get(id); if (!p) this.previews.set(id, p = new PreviewSteering()); return p; }
  private lanePath(offsetM: number, share: number, shape: RoadShape | undefined): RouteFollowerPath {
    const lineOffset = shape?.lineOffsetAt, lineBend = shape?.lineCurvatureAt, eased = lineOffset && lineBend ? share * share * (3 - 2 * share) : 0;
    const bend = this.bend;
    if (!eased) return { offsetAt: () => offsetM, curvatureAt: bend };
    if (eased === 1) return { offsetAt: lineOffset!, curvatureAt: lineBend! };
    return { offsetAt: s => offsetM + (lineOffset!(s) - offsetM) * eased, curvatureAt: s => { const lane = bend(s); return lane + (lineBend!(s) - lane) * eased; } };
  }

  /** Gives each civilian vehicle its body back when somebody comes near, and has those with nobody near move along their lane without one. */
  /** Things lying on the road that drivers steer round, such as a spike strip; the owner fills it before each tick. */
  readonly laid: RouteFollowerObstacle[] = [];
  private readonly hazards:NearCar[]=[];
  private readonly hazardPool:NearCar[]=[];
  private readonly playerMotion:NearCar={progressM:0,lateralM:0,speedMps:0};
  private places=new Map<string,RouteFollowerObstacle>();
  private shareOut(bindings: readonly ActorBinding[], obstacles: readonly RouteFollowerObstacle[], elapsedS: number): void {
    const place=this.places;
    place.clear();
    for(const item of obstacles)place.set(item.id,item);
    const at=place.get('player')!,player=this.playerMotion,others=this.hazards;
    player.progressM=at.progressM;player.lateralM=at.laneOffsetM;
    player.speedMps=this.physics.state.speedMps*at.direction;
    others.length=0;
    for(const b of bindings){
      if(!b.active||!this.physical.has(b.id))continue;
      // Traffic coming up to a wreck may run into it, so it counts like a racer.
      if(b.other?.kind==='civilian'&&!b.vehicle.destroyed&&!b.other.incident)continue;
      const o=place.get(b.id);if(!o)continue;
      const h=this.hazardPool[others.length]??={progressM:0,lateralM:0,speedMps:0};
      h.progressM=b.progressM;h.speedMps=b.vehicle.speedMps*b.direction;h.lateralM=o.laneOffsetM;
      others.push(h);
    }
    for (const binding of bindings) {
      const state = binding.vehicle, coaster = this.coasters.get(binding.id), here = place.get(binding.id);
      if (!binding.other || !here || !this.physical.has(binding.id)) continue;
      const crossing = !state.destroyed && crossesOver(this.route, binding.progressM, binding.direction, coaster ? Math.abs(coaster.offsetM - binding.laneOffsetM) : 0);
      if (binding.other.kind !== 'civilian' && !crossing && !coaster) continue;
      const emergency=horizontalDistance(state.position,this.physics.state.position)<(here.lengthM+at.lengthM)*.5+6;
      const near = emergency || !(crossing && noWayAcross(this.route, binding.progressM, binding.direction)) && (binding.other.kind !== 'civilian' || needsPhysics({ progressM: binding.progressM, lateralM: here.laneOffsetM, alongMps: state.speedMps * binding.direction, across: (this.divided || !this.route.undividedAt(binding.progressM)) && Math.abs(here.laneOffsetM - at.laneOffsetM) > 11, separationM: horizontalDistance(state.position, this.physics.state.position) }, player, others, !!coaster));
      const unstable=isRig(state.definitionId)&&
        (trailerLean(state.trailerPoses)>.04||Math.abs(state.verticalSpeedMps??0)>1.4);
      const fit = !unstable&&!binding.other.crew?.hooked&&!binding.other.incident&&!state.destroyed && (crossing || Math.abs(here.laneOffsetM - binding.laneOffsetM) < 1.2) && binding.progressM > 30 && binding.progressM < this.route.length - 30;
      if (coaster) { if (near || !fit) { this.coasters.delete(binding.id); this.physics.wakeAgent(binding.id); } continue; }
      // It has to stand squarely on its wheels, along the road, before it can be moved as it is.
      if (near || !fit || Math.abs(state.verticalSpeedMps ?? 0) > .12 || Math.abs(state.lateralSpeedMps) > .3 || state.speedMps < 0 || Object.values(state.wheels).some(w => !w.grounded)) continue;
      const road = trafficRoad(this.route, binding.progressM, binding.direction).heading + (binding.direction > 0 ? 0 : Math.PI); if (Math.abs(angle(state.heading - road)) > .03) continue;
      this.coasters.set(binding.id, new Coaster(state, this.route, binding.progressM, binding.direction, elapsedS + (binding.id.charCodeAt(binding.id.length - 1) % 6) / 30, roadRotation));
      this.physics.coastAgent(binding.id);
    }
  }

  prepare(rivals: readonly RivalState[], context: PhysicalAgentContext): void {
    if (this.pendingStepAt !== null) throw new Error('Physical actors already prepared; finish the fixed tick first');
    if (![context.elapsedS, context.playerProgressM, context.routeMetadata.availableLengthM].every(Number.isFinite)) throw new Error('Invalid physical agent context');
    this.divided = isDividedLaneGraph(context.routeMetadata.trafficLanes); this.closures = context.routeMetadata.laneClosures;
    const bindings = this.bindings(rivals), current = new Map(bindings.map(b => [b.id, b]));
    for (const [id] of this.physical) {
      const binding = current.get(id);
      if (!binding) throw new Error('Clear physical actors before replacing the persistent actor collection');
      const handle = this.physics.getAgent(id); if (!handle) throw new Error('Physical actor removed outside the coordinator');
      this.assign(binding, handle.state);
      const settled = Math.abs(handle.state.verticalSpeedMps ?? 0) < .5 && Object.values(handle.state.wheels).every(w => w.grounded);
      // Also hand an actor back to the far integrator before it drives off the installed road collision
      // (the streamed window holds only a few tiles), rather than letting it fall through or holding the player up.
      const separation = horizontalDistance(handle.state.position, this.physics.state.position);
      const uncovered = separation > 250 && !!context.hasPromotionCoverage && !context.hasPromotionCoverage(handle.state, binding.progressM);
      // A wreck on its roof or side never stands on its wheels again; one that lies still is handed back as it lies.
      // Ordinary traffic the player has left behind makes room for what is coming, as soon as it is out of sight.
      const away = separation > this.options.demotionRadiusM || (separation > this.options.visibleRadiusM + 40 || this.farBehind(handle.state.position)) && this.outOfTraffic(binding, context.playerProgressM) || uncovered, atRest = Math.abs(handle.state.speedMps) < .5 && Math.abs(handle.state.lateralSpeedMps) < .5 && Math.abs(handle.state.verticalSpeedMps ?? 0) < .5;
      // The road under it was unloaded, or it left the mapped ground: it would fall for the rest of the drive.
      const fallen = handle.sunk || !settled && handle.state.position.y < trafficRoad(this.route, binding.progressM, binding.direction).y - FALLEN_M && (handle.state.verticalSpeedMps ?? 0) < -FALLEN_MPS;
      let recover=false;
      if(isRig(handle.state.definitionId)&&!handle.state.destroyed){
        const rig=handle.state,q=rig.rotation;
        const stopped=Math.abs(rig.speedMps)<.35&&Math.abs(rig.verticalSpeedMps??0)<.3;
        const since=this.stalled.get(rig)??context.elapsedS;
        if(stopped)this.stalled.set(rig,since);else this.stalled.delete(rig);
        const tipped=trailerLean(rig.trailerPoses)>.55||q&&q.x*q.x+q.z*q.z>.28;
        recover=stopped&&(separation>this.options.visibleRadiusM||separation>120&&this.farBehind(rig.position)||separation>80&&context.elapsedS-since>75)&&
          context.elapsedS-since>(tipped?6:60)&&!this.closures?.covers(binding.progressM,80)&&
          !bindings.some(o=>o.id!==id&&Math.abs(o.progressM-binding.progressM)<45);
        if(recover)this.stalled.delete(rig);
      }
      if (recover||away && (settled || handle.state.destroyed && atRest) || fallen) {
        const preserved = this.physics.removeAgent(id)!; this.coasters.delete(id);
        // A rival that slid off out of sight gets back on the road there, stopped, instead of driving on beside it.
        const at = this.projection(preserved, binding.progressM, binding.direction), beside = !!binding.rival && !preserved.destroyed && Math.abs(at.lateral) > at.sample.width / 2 + 3;
        if (recover||fallen || beside) this.backOnRoad(preserved, binding.progressM, binding.direction, binding.laneOffsetM);
        this.assign(binding, preserved); this.physical.delete(id); this.rivalIds.delete(id); this.unseen.add(id);
        this.baselines.set(id, this.pose(preserved, binding.progressM)); this.counts.demotions++;
        this.event(binding, 'demoted', context.elapsedS, separation);
      }
    }
    this.promote(bindings, context, this.options.maxPromotionsPerTick);
    const playerDef = getVehicleDefinition(this.physics.state.definitionId);
    const playerProjection = this.projection(this.physics.state, context.playerProgressM);
    const obstacles: RouteFollowerObstacle[] = [
      { id: 'player', progressM: playerProjection.chainage, laneOffsetM: playerProjection.lateral,
        direction: Math.cos(angle(this.physics.state.heading - playerProjection.sample.heading)) >= 0 ? 1 : -1,
        speedMps: Math.max(0, this.physics.state.speedMps), lengthM: playerDef.lengthM, widthM: playerDef.widthM },
      ...bindings.filter(b => b.active && !b.vehicle.carriedBy).map(b => { const d = footprint(this.route, b.vehicle, b.progressM); const lateralM = this.coasters.get(b.id)?.offsetM ?? this.projection(b.vehicle, b.progressM, b.direction).lateral; return {
        id: b.id, progressM: b.progressM, laneOffsetM: lateralM, direction: b.direction, speedMps: Math.max(0, b.vehicle.speedMps), lengthM: d.lengthM, widthM: d.widthM,
        ...(b.rival ? { movingToM: this.movingToM(b.id) } : {}),
      }; }),
      ...this.laid,
      ...this.closures?.obstacles(playerProjection.chainage) ?? [],
      ...(this.physics.trees?.down?.size ? fallenTrees(this.route,playerProjection.chainage,this.physics.trees.down) : []),
      ...(this.physics.land?.down.size ? fallenTrees(this.route,playerProjection.chainage,this.physics.land.down) : []),
    ];
    this.preparedObstacles = obstacles;
    for(const o of obstacles){
      const v=o.id==='player'?this.physics.state:this.physical.get(o.id);
      if(!v||o.id!=='player'&&!this.rivalIds.has(o.id))continue;
      let share=0;
      if(v.speedMps>15)for(const leader of obstacles){
        if(leader.direction!==o.direction||leader.speedMps<15)continue;
        share=Math.max(share,wakeShare((leader.progressM-o.progressM)*o.direction,leader.laneOffsetM-o.laneOffsetM,v.speedMps));
      }
      if(share)v.draft=share;else if(v.draft!==undefined)delete v.draft;
    }
    this.shareOut(bindings, obstacles, context.elapsedS);
    const end = Math.min(context.routeMetadata.lengthM, context.routeMetadata.availableLengthM, this.route.length);
    for (const binding of bindings) {
      const coaster = this.coasters.get(binding.id);
      if (coaster) {
        const other = binding.other!;
        coaster.look(binding.vehicle, context.elapsedS, Math.min(other.maxAccelerationMps2 ?? 1.5, 2.5), () => {
          if (other.kind === "civilian" && Math.abs(binding.progressM - playerProjection.chainage) < Math.max(150,Math.abs(other.vehicle.speedMps*other.direction-this.physics.state.speedMps)*4+60))
            coaster.followDeck(binding.vehicle, (x, z, y) => this.physics.roadHeightAt(x, z, y));
          return routeFollowingControl(binding.vehicle, this.route, { progressM: binding.progressM, laneOffsetM: coaster.offsetM,
          direction: binding.direction, visibilityM:other.sightM,targetSpeedMps: other.targetSpeedMps, endM: end, through: true, grip: context.environment?.grip, headwayS: other.headwayS ?? 1.6, laneLimitsM: other.laneLimitsM, stopM: other.stopM, maxAccelerationMps2: other.maxAccelerationMps2,
          cornerGripFraction: other.cornerGripFraction, cornerLimitG: other.cornerLimitG, brakeGripFraction: other.brakeGripFraction, previewMaxM: other.previewMaxM, obstacles,selfId:binding.id }).targetSpeedMps;
        });
        continue;
      }
      if (!this.physical.has(binding.id)) { this.baselines.set(binding.id, this.pose(binding.vehicle, binding.progressM)); continue; }
      if(binding.vehicle.carriedBy)continue;
      const rival = binding.rival, state = binding.vehicle, def = getVehicleDefinition(state.definitionId);
      // The same pace as far-off rivals (rival-pace.ts), bends included; the route follower adds gaps and its own steering.
      const grip = context.environment?.grip ?? 1, shape = this.shape = context.routeMetadata.curvatureAt, style = rival ? styleOf(rival) : null;
      let target = rival ? rivalOpenRoadMps(rival, context.routeMetadata, end, grip, this.route.sample(binding.progressM).grade) : binding.other!.targetSpeedMps;
      const guarded=isRig(def.id);
      if(guarded){
        const ahead=clamp(binding.progressM+binding.direction*Math.max(12,state.speedMps*1.4),0,end);
        target=Math.min(target,haulLimit(this.route,ahead,binding.direction,def.lengthM,grip));
        if(this.closures?.covers(binding.progressM,def.lengthM+40))target=Math.min(target,11);
      }
      const lane = rival ? this.rivalLanes.get(rival.id) : undefined;
      if (rival && this.closures) target = Math.min(target, this.closures.limitMps(binding.progressM, 1, 'rival'), this.closures.queueMps(binding.progressM, state.speedMps, binding.id, obstacles, 'rival'));
      const turnM = rival && this.closures?.stopM(binding.progressM, 1, state.speedMps, lane?.offsetM ?? binding.laneOffsetM, true, obstacles.find(o => o.id === binding.id)?.laneOffsetM);
      if (rival && shape) target = Math.min(target, rivalRoadLimitMps(rival, def, shape, binding.progressM, end, grip, !lane?.usesLine));
      const repairing=rival&&repairStop(rival,VEHICLE_FIXED_DT);
      if(repairing)target=0;
      if (rival && !repairing && rival.nextServiceM !== null && Math.abs(rival.nextServiceM - rival.progressM) < .75 && Math.abs(state.speedMps) < .4 && rival.status !== 'servicing' && requestService(state, 'stationary')) {
        rival.status = 'servicing'; addRivalHistory(rival, 'service-start', 'Entered an authored stationary service point.');
      }
      if (rival && (context.startHold || rival.status === 'servicing' || rival.status === 'finished' || rival.status === 'failed')) target = 0;
      // Pulling in for fuel: leave the lanes for the shoulder beside the pumps over the last 250 m.
      const pullIn = rival && rival.nextServiceM !== null && rival.nextServiceM - binding.progressM < 250 && rival.nextServiceM - binding.progressM > -30;
      const stopSample = pullIn ? this.route.sample(rival.nextServiceM!) : null;
      const section = stationSection(this.route.twoWayAt(binding.progressM));
      const own = this.closures?.covers(binding.progressM, 40) && binding.direction > 0 ? obstacles.find(o => o.id === binding.id) : undefined, leave = own && target > 0 ? this.closures!.leave(own, obstacles, rival ? CLOSURE_DRIVING.standOffM : 0) : undefined;
      const wantedM = stopSample ? stationStopOffsetM(stopSample, def.widthM, section)
        : rival && (this.divided || twoWayGraph(this.route, binding.progressM)) ? this.chooseRivalLane(binding, state, target, obstacles, context.elapsedS, !!shape?.lineOffsetAt) : binding.laneOffsetM;
      const stop = !leave && !stopSample ? this.pullOvers.get(binding.id) : undefined;
      if (stop) target = Math.min(target, stop.speedMps);
      let laneOffsetM = leave?.laneM ?? stop?.offset ?? wantedM; if (leave) target = Math.min(target, leave.free ? CLOSURE_DRIVING.leaveMps : 0);
      if (lane?.strayed) target = Math.min(target, Math.abs(lane.offsetM) > this.route.sample(binding.progressM).width / 2 - def.widthM / 2 ? STRAYED_MPS : target * .85);
      let laneLimitsM = stop ? [0, stop.offset] as [number,number] : stopSample ? [section(stopSample.width).leftEdgeM + def.widthM / 2 + .2, section(stopSample.width).pavedRightM - def.widthM / 2 - .3] as [number, number] : binding.other?.laneLimitsM;
      if(guarded){
        const width=trafficRoad(this.route,binding.progressM,binding.direction).width;
        const edge=Math.max(0,(width-def.widthM)*.5-.2);
        // The line between the directions is off the middle of the road where one side has a lane more. A rig that is sent
        // across it, round a shut lane or a wreck, may go there: held back, it stood before the cones for good.
        const inner=this.route.twoWayAt(binding.progressM)?twoWayLaneCentres(width,eastHasExtra(this.route,binding.progressM)).centreLineM+binding.direction*(def.widthM*.5+.12):-binding.direction*edge;
        const bounds=this.rigBounds;
        bounds[0]=laneLimitsM?.[0]??(binding.direction>0?clamp(Math.min(inner,laneOffsetM),-edge,edge):-edge);
        bounds[1]=laneLimitsM?.[1]??(binding.direction>0?edge:clamp(Math.max(inner,laneOffsetM),-edge,edge));
        const a=bounds[0],b=bounds[1];
        const sweep=sweptLane(this.route,binding.progressM,binding.direction,def,state,laneOffsetM,bounds,this.swept);
        const margin=Math.min(Math.abs(b-a)*.5,trailerMargin(state.steeringAngleRad,def.wheelbaseM,def.lengthM));
        bounds[0]=Math.min(a,b)+margin;bounds[1]=Math.max(a,b)-margin;laneLimitsM=bounds;
        laneOffsetM=sweep.aim;
        if(sweep.outside>.12||sweep.shortfall>.05){
          // Leave enough steering authority to unwind the rear unit.
          bounds[0]=Math.min(a,b);bounds[1]=Math.max(a,b);
          target=Math.min(target,Math.max(3,12/(1+sweep.outside*2+sweep.shortfall)));
        }
        const q=state.rotation;
        if(q){
          const roll=Math.abs(2*(q.w*q.z+q.x*q.y));
          if(trailerLean(state.trailerPoses)>.04)target=Math.min(target,5);
          if(roll>.15)target=Math.min(target,Math.max(2,9-16*roll));
        }
      }
      const control = routeFollowingControl(state, this.route, { progressM: binding.progressM, laneOffsetM,
        visibilityM: binding.other?.kind==='civilian'?binding.other.sightM??driverSight(context.environment?.precipitation?.kind,context.environment?.precipitation?.intensity??0,binding.id.charCodeAt(binding.id.length-1)):undefined,
        direction: binding.direction, targetSpeedMps: target, endM: end, through: !rival, grip: context.environment?.grip,
        maxThrottle: style?.throttle ?? binding.other?.maxThrottle ?? .75, laneLimitsM, headwayS: style?.headwayS ?? binding.other?.headwayS ?? 1.6, closingBrakeMps2: style ? style.closingMps2 * grip : binding.other?.kind === 'police' ? 5 * grip : undefined,
        ...(style ? { leastBrakeShare: .4, cornerTaper: { ...CORNER_TAPER, limitG: style.fastCornerG } } : {}), ...(style && !stopSample && !stop ? { path: this.lanePath(laneOffsetM, leave ? 0 : lane?.line ?? 0, shape), preview: this.previewOf(state.definitionId) } : {}),
        stopM: leave ? undefined : rival && (turnM !== undefined || this.rivalWaitsM.has(rival.id)) ? Math.min(turnM ?? Infinity, this.rivalWaitsM.get(rival.id) ?? Infinity, rival.nextServiceM ?? Infinity) : rival?.nextServiceM ?? binding.other?.stopM, maxAccelerationMps2: binding.other?.maxAccelerationMps2,
        cornerGripFraction: style ? style.tyreShare + .02 : binding.other?.cornerGripFraction, cornerLimitG: style?.slowCornerG ?? binding.other?.cornerLimitG, brakeGripFraction: style?.brakeG ?? binding.other?.brakeGripFraction, previewMaxM: style ? shape ? 60 : 700 : binding.other?.previewMaxM, lookaheadMaxM: style ? 80 : undefined, obstacles,selfId:binding.id,skipClosures:!!leave });
      const service = rival?.status === 'servicing' ? { partnerPresent: true, resource: def.propulsion === 'electric' ? 'electric' as const : 'fuel' as const, relativeSpeedMps: 0, distanceM: 0, atStation: true } : undefined;
      if (rival && target > 0) control.input.nitro = rivalNitro(rival, control.targetSpeedMps, control.input.throttle ?? 0) && control.curvaturePerM * state.speedMps * state.speedMps < NITRO_BEND_G * GRAVITY;
      this.physics.setAgentInput(binding.id, binding.other?.turn ? turnInput(binding.other.turn,state.speedMps) : binding.other?.backToM !== undefined ? backUpInput(this.route, state, binding.progressM, binding.laneOffsetM, binding.other.backToM, binding.other.kind === 'civilian') : control.input, { ...context.environment, service });
    }
    this.pendingStepAt = this.physics.state.elapsedS;
  }

  finish(rivals: readonly RivalState[], context: PhysicalAgentContext): void {
    if (this.pendingStepAt === null || Math.abs(this.physics.state.elapsedS - this.pendingStepAt - VEHICLE_FIXED_DT) > 1e-7) throw new Error('Finish requires exactly one shared 120 Hz physics step');
    for (const binding of this.bindings(rivals)) {
      const handle = this.getPhysicalActor(binding.id); if (!handle) continue;
      this.assign(binding, handle.state);
      const coaster = this.coasters.get(binding.id);
      if (coaster) { binding.other!.progressM = coaster.move(handle.state, binding.laneOffsetM, VEHICLE_FIXED_DT, crossesOver(this.route, binding.progressM, binding.direction, Math.abs(coaster.offsetM - binding.laneOffsetM))); continue; }
      const projection = this.projection(handle.state, binding.progressM, binding.direction);
      // Progress is measured from the traversed physical path, never assigned to move the rigid body.
      if (binding.rival) {
        const rival = binding.rival, def = getVehicleDefinition(handle.state.definitionId);
        const station = context.roadChainageAt?.(handle.state.position, projection) ?? projection.chainage;
        const candidate = clamp(station, 0, Math.min(context.routeMetadata.availableLengthM, this.route.length));
        const plausibleAdvance = plausibleProgressStep(this.route, rival.progressM, projection.lateral, handle.state.speedMps);
        if (Math.abs(candidate - rival.progressM) <= plausibleAdvance) rival.progressM = candidate;
        else { this.counts.rejectedProjections++; this.event(binding, 'projection-rejected', context.elapsedS); }
        rival.speedMps = handle.state.speedMps;
        rival.energy = def.propulsion === 'electric' ? handle.state.batteryKwh / def.batteryCapacityKwh : handle.state.fuelL / def.fuelCapacityL;
        rival.energyUsed = def.propulsion === 'electric' ? handle.state.energyUsedKwh / def.batteryCapacityKwh : handle.state.fuelUsedL / def.fuelCapacityL;
        rival.damage = handle.state.damage.structure; rival.nitro = handle.state.nitro;
        finishRivalService(rival);
      }
      if (binding.other) binding.other.progressM = projection.chainage;
    }
    this.pendingStepAt = null;
  }

  /** Transport an unseen far integrator's complete pose along the geographic route.
   * Keeps lateral offset, collision damage, local velocity, pitch/roll and all resource state.
   * No body transform is written; a zero-progress migration preserves the exact saved pose.
   */
  synchronizeFar(rivals: readonly RivalState[]): void {
    if (this.pendingStepAt !== null) throw new Error('Cannot update far state during a physical tick');
    for (const binding of this.bindings(rivals)) {
      if (this.physical.has(binding.id)) continue;
      const before = this.baselines.get(binding.id)!;
      const state = binding.vehicle;
      if (binding.other?.transportFarPose !== false && Math.abs(binding.progressM - before.progressM) > 1e-8) {
        const old = trafficRoad(this.route, before.progressM, binding.direction), next = trafficRoad(this.route, binding.progressM, binding.direction);
        const routeTurn = angle(next.heading - old.heading);
        const oldRight = { x: Math.cos(old.heading), z: -Math.sin(old.heading) };
        let lateral = (state.position.x - old.x) * oldRight.x + (state.position.z - old.z) * oldRight.z, straighten = 0;
        if (binding.rival) {
          // Nobody steers a rival that is out of sight: without this, one that was a degree askew when it left the view was
          // 17 m beside the road a kilometre later, and came back into view there. It lines up with its lane, or
          // the racing line with nobody near, as a driver would.
          const share = 1 - Math.exp(-Math.abs(binding.progressM - before.progressM) / 60);
          lateral += (this.farOffsetM(binding, rivals) - lateral) * share; straighten = -angle(state.heading - old.heading) * share;
          state.lateralSpeedMps *= 1 - share; state.yawRate *= 1 - share;
        }
        const forwardOffset = (before.position.x - old.x) * Math.sin(old.heading) + (before.position.z - old.z) * Math.cos(old.heading);
        state.position = { x: next.x + Math.cos(next.heading) * lateral + Math.sin(next.heading) * forwardOffset,
          y: next.y + before.position.y - old.y, z: next.z - Math.sin(next.heading) * lateral + Math.cos(next.heading) * forwardOffset };
        const heading = angle(state.heading + routeTurn + straighten);
        // The road's slope has changed too: a car that kept its old pitch met the road nose first when it became a body again.
        const along = Math.cos(angle(heading - next.heading));
        state.rotation = gradeRotation(yawRotation(before.rotation ?? roadRotation(before.heading, old.grade), angle(heading - before.heading)), heading, along * (Math.atan(next.grade) - Math.atan(old.grade)));
        state.heading = heading;
      }
      this.baselines.set(binding.id, this.pose(state, binding.progressM));
    }
  }

  private farOffsetM(binding: ActorBinding, rivals: readonly RivalState[]): number {
    const line = this.shape?.lineOffsetAt, wanted = line && rivalHasRoom(binding.rival!, rivals) ? line(binding.progressM) : binding.laneOffsetM;
    return this.closures?.openLaneM(binding.progressM, wanted, 260) ?? wanted; // Out of sight too it goes round what is shut.
  }

  /** Copy the authoritative near state before a snapshot without demoting or moving it. */
  synchronize(rivals: readonly RivalState[]): void {
    for (const binding of this.bindings(rivals)) {
      const handle = this.getPhysicalActor(binding.id); if (handle) this.assign(binding, handle.state);
    }
  }
  /** Explicit campaign/checkpoint replacement only; preserve every managed state before releasing bodies. */
  clear(rivals: readonly RivalState[] = [...this.knownRivals.values()]): void {
    // Teardown must also work after prepare or a failed physics tick. It does not
    // manufacture a completed tick or save it as a recovery checkpoint.
    this.pendingStepAt = null;
    const current = new Map([...this.knownRivals, ...rivals.map(rival => [rival.id, rival] as const)]);
    for (const id of this.physical.keys()) {
      const state = this.physics.removeAgent(id);
      if (!state) continue;
      const rival = current.get(id), actor = this.generic.get(id);
      if (rival) rival.vehicle = state;
      if (actor) actor.vehicle = state;
    }
    this.preparedObstacles = [];
    this.physical.clear(); this.rivalIds.clear(); this.rivalLanes.clear(); this.rivalWaitsM.clear(); this.pullOvers.clear(); this.baselines.clear(); this.knownRivals.clear(); this.generic.clear(); this.lastEvent.clear(); this.unseen.clear();
  }
}

export function driverSight(kind:string|undefined,intensity:number,seed:number){
 const clear=260+(seed%9)*8;
 const low=kind==='fog'?40:kind==='snow'?58:kind==='rain'?95:clear;
 return clear+(low-clear)*clamp(intensity,0,1);
}

/** Room a vehicle takes up along and across the road: one that stands crosswise, after a crash or at a blockade, is as wide as it is long. */
export function footprint(route: WorldRoute, vehicle: VehicleState, progressM: number): { lengthM: number; widthM: number } {
  const def = getVehicleDefinition(vehicle.definitionId); if (Math.abs(vehicle.speedMps) > 3) return def;
  const turn = vehicle.heading - route.sample(progressM).heading, along = Math.abs(Math.cos(turn)), across = Math.abs(Math.sin(turn)); if (across < .12) return def;
  return { lengthM: def.lengthM * along + def.widthM * across, widthM: def.widthM * along + def.lengthM * across };
}
/** Reverse gear, back along the lane at a walking to jogging pace, stopping at `toM`. The steering turns the tail, so it works the other way round. */
export function backUpInput(route: WorldRoute, state: VehicleState, progressM: number, laneOffsetM: number, toM: number, turning = false): VehicleInput {
  const road = route.sample(progressM), lateral = (state.position.x - road.x) * Math.cos(road.heading) - (state.position.z - road.z) * Math.sin(road.heading);
  const back = -state.speedMps, left = progressM - toM, wanted = Math.min(8.5, Math.sqrt(2 * 1.2 * Math.max(0, left)));
  // `turning`: a driver who has to get out past something in front swings the nose round on the way back.
  const off = angle(state.heading - road.heading), aim = lateral > laneOffsetM ? -.42 : .42;
  const steer = turning && Math.abs(lateral - laneOffsetM) > .7 ? clamp((off - aim) * 6, -1, 1) : clamp(2.2 * (off - clamp((lateral - laneOffsetM) * .09, -.14, .14)), -1, 1);
  return back > wanted + .4 || left < .3 || state.speedMps > .3 ? { throttle: 0, brake: .7, steer, reverse: true } : { throttle: clamp((wanted - back) * .6, 0, .8), brake: 0, steer, reverse: true };
}
