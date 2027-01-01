import { carriagewayLayout, oppositeCarriageway } from './carriageway';
import { levelAcross } from './race-vertical';
import { mirroredMedianGap } from './medians';
import { westboundAt, westboundProfile } from './westbound';
import type { WorldGroundActor } from '../ai/world-actors';
import { alignments } from './generated/alignments';
import type { GameSnapshot } from '../storage/save';
import type { VehicleState } from '../vehicles/types';
import type { ReplayData } from '../race/replay';
import type { Vec3, Quaternion, LocalFrame } from './geodesy';
import { easeLine, prepareHopeCorridor, WorldRoute } from './route';
import { HOPE_ROUTE_ID } from './highway-lanes';

const previous = new WeakMap<WorldRoute, WeakMap<LocalFrame, WorldRoute>>();

/** The road as it lay before the line was moved onto the map. Only built when an unversioned pose is read. */
export function oldRoad(route: WorldRoute, source: WorldRoute) {
  let frames=previous.get(source);
  if(!frames)previous.set(source,frames=new WeakMap());
  let old = frames.get(route.frame);
  if (!old) {
    const data = { ...source.data, points: source.data.points.map(p => ({ ...p })),
      ...(source.data.startApproach && { startApproach: source.data.startApproach.map(p=>({...p})) }) };
    if (data.id === HOPE_ROUTE_ID) prepareHopeCorridor(data, false);
    old = new WorldRoute({ ...data, points: easeLine(data).points, eased: true, origin: route.frame.origin });
    frames.set(route.frame, old);
  }
  return old;
}

function move(
  route: WorldRoute,
  progress: number,
  position: Vec3,
  pose: { heading: number; rotation?: Quaternion; angularVelocity?: Vec3; velocity?: Vec3; trailerPoses?: number[]; service?: VehicleState['service']; presentation?: { service: VehicleState['service'] } },
  player: boolean,
  version?: number,
  traffic?: WorldGroundActor | 'replay',
) {
  const section = route.sectionAt(progress);
  const spans = alignments[section.route.id] ?? [];
  const canyon = !version && section.route.id === 'hwy1-golden-banff-dev-v1';
  const changed = (s: number, tolerance: number) => (canyon && s >= 240 - tolerance && s <= 16448 + tolerance) ||
    spans.some(span => s >= span.from - tolerance && s <= span.to + tolerance);
  const local = progress - section.offsetM;
  const nearWest = traffic && [-1500, 0, 1500].some(d => westboundProfile(route.id, progress + d));
  if (!nearWest && !changed(local, player ? 0 : 1500)) return;
  const old = oldRoad(route, section.route.source);
  const projected = old.project(position.x, position.z, local, player ? 100 : 1500);
  const s = player ? local : projected.chainage;
  const a = old.sample(s), west = nearWest && westboundAt(route, section.offsetM + s);
  let b = route.sample(section.offsetM + s);
  const before = oppositeCarriageway(a.width, mirroredMedianGap(section.route.id, s));
  // Saved actors have a direction. Replays have only a pose, so use the old
  // median to identify the oncoming cars. Preserve lean and distance off lane.
  if (west && traffic && (traffic === 'replay' ? projected.lateral < before.pavedInnerM : traffic.direction < 0)) {
    const after = oppositeCarriageway(west.width);
    const lane = before.centreM - carriagewayLayout(a.width).laneCentresM[0]!;
    const slow = carriagewayLayout(west.width).laneCentresM[0]!;
    a.x += Math.cos(a.heading) * lane;
    a.z -= Math.sin(a.heading) * lane;
    a.y += lane * levelAcross(old, s, a.heading) - .02 * (before.pavedInnerM - lane);
    b = { ...b, heading: west.heading, x: west.x - Math.cos(west.heading) * slow,
      z: west.z + Math.sin(west.heading) * slow, y: west.y - .02 * slow };
    if (traffic !== 'replay') {
      traffic.laneOffsetM += after.centreM - slow - lane;
      delete traffic.laneLimitsM; // The driver recalculates limits at the next look.
    }
  } else if (!changed(s, 0) || (player && Math.abs(projected.chainage - s) > 3)) return;
  const turn = b.heading - a.heading,
    c = Math.cos(turn),
    d = Math.sin(turn);
  const x = position.x - a.x,
    z = position.z - a.z;
  position.x = b.x + x * c + z * d;
  position.z = b.z + z * c - x * d;
  position.y += b.y - a.y;
  pose.heading += turn;
  // Spin is stored in the world frame, unlike the car's local yaw rate.
  const velocity = pose.velocity;
  if (velocity) pose.velocity = { x: velocity.x * c + velocity.z * d, y: velocity.y, z: velocity.z * c - velocity.x * d };
  const spin = pose.angularVelocity;
  if (spin) pose.angularVelocity = { x: spin.x * c + spin.z * d, y: spin.y, z: spin.z * c - spin.x * d };
  // Trailer centres, joint angles and rotations are tractor-relative.
  // Their velocity and angular velocity triples, however, are world-space.
  const trailers = pose.trailerPoses;
  if (trailers) for (let k = 0; k + 16 < trailers.length; k += 17) {
    for (const i of [k + 7, k + 10]) {
      const x = trailers[i]!, z = trailers[i + 2]!;
      trailers[i] = x * c + z * d;
      trailers[i + 2] = z * c - x * d;
    }
  }
  const u = Math.cos(turn / 2), v = Math.sin(turn / 2);
  const rotate = (q: Quaternion): Quaternion => ({ x: u * q.x + v * q.z, y: u * q.y + v * q.w, z: u * q.z - v * q.x, w: u * q.w - v * q.y });
  if (pose.rotation) pose.rotation = rotate(pose.rotation);
  // The mobile support truck has an absolute drawn pose, but its gap and
  // connection are relative to this car. Move both through the same correction.
  const truck = (pose.service ?? pose.presentation?.service)?.truck;
  if (truck) {
    const tx = truck.x - a.x, tz = truck.z - a.z;
    truck.x = b.x + tx * c + tz * d;
    truck.z = b.z + tz * c - tx * d;
    truck.y += b.y - a.y;
    truck.heading += turn;
    if (truck.rotation) truck.rotation = rotate(truck.rotation);
  }
}

export function migrateCanyonSave(route: WorldRoute, save: GameSnapshot<VehicleState>) {
  for (const item of [save, save.recovery]) {
    if (!item || item.canyonVersion === 2) continue;
    move(route, item.campaign.progressM, item.vehicle.position, item.vehicle, true, item.canyonVersion);
    for (const rival of item.campaign.rivals) move(route, rival.progressM, rival.vehicle.position, rival.vehicle, false, item.canyonVersion);
    for (const actor of item.campaign.worldActors?.ground ?? []) {
      move(route, actor.progressM, actor.vehicle.position, actor.vehicle, false, item.canyonVersion, actor);
    }
    item.globalPosition = route.frame.toGlobal(item.vehicle.position);
    item.canyonVersion = 2;
  }
}

export function migrateCanyonReplay(route: WorldRoute, replay: ReplayData) {
  if (replay.canyonVersion === 2) return;
  for (const frame of replay.frames) {
    for (const car of frame.vehicles) move(route, frame.progressM, car, car, car.id === 'player', replay.canyonVersion, car.actorKind ? 'replay' : undefined);
  }
  replay.canyonVersion = 2;
}
