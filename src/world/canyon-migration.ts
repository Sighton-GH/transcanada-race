import { alignments } from './generated/alignments';
import type { GameSnapshot } from '../storage/save';
import type { VehicleState } from '../vehicles/types';
import type { ReplayData } from '../race/replay';
import type { Vec3, Quaternion } from './geodesy';
import { WorldRoute } from './route';
import { easeCentreline } from './centreline-easing';
import { JOIN_TURN_M } from './route-sections';

const previous = new WeakMap<WorldRoute, WorldRoute>();

// Only reconstruct the old alignment when reading an unversioned canyon pose.
function oldRoad(route: WorldRoute, source: WorldRoute) {
  let old = previous.get(source);
  if (!old) {
    const data = source.data;
    const { points } = easeCentreline(data.points, data.origin, { denseStartM: JOIN_TURN_M + 10 });
    old = new WorldRoute({ ...data, points, eased: true, origin: route.data.origin });
    previous.set(source, old);
  }
  return old;
}

function move(
  route: WorldRoute,
  progress: number,
  position: Vec3,
  pose: { heading: number; rotation?: Quaternion },
  player: boolean,
  version?: number,
) {
  const section = route.sectionAt(progress);
  const spans = alignments[section.route.id] ?? [];
  const canyon = !version && section.route.id === 'hwy1-golden-banff-dev-v1';
  const changed = (s: number, tolerance: number) => (canyon && s >= 240 - tolerance && s <= 16448 + tolerance) ||
    spans.some(span => s >= span.from - tolerance && s <= span.to + tolerance);
  const local = progress - section.offsetM;
  if (!changed(local, player ? 0 : 1500)) return;
  const old = oldRoad(route, section.route.source);
  const projected = old.project(position.x, position.z, local, player ? 100 : 1500);
  const s = player ? local : projected.chainage;
  if (!changed(s, 0) || (player && Math.abs(projected.chainage - s) > 3)) return;
  const a = old.sample(s),
    b = route.sample(section.offsetM + s);
  const turn = b.heading - a.heading,
    c = Math.cos(turn),
    d = Math.sin(turn);
  const x = position.x - a.x,
    z = position.z - a.z;
  position.x = b.x + x * c + z * d;
  position.z = b.z + z * c - x * d;
  position.y += b.y - a.y;
  pose.heading += turn;
  const q = pose.rotation;
  if (q) {
    const u = Math.cos(turn / 2),
      v = Math.sin(turn / 2);
    pose.rotation = { x: u * q.x + v * q.z, y: u * q.y + v * q.w, z: u * q.z - v * q.x, w: u * q.w - v * q.y };
  }
}

export function migrateCanyonSave(route: WorldRoute, save: GameSnapshot<VehicleState>) {
  for (const item of [save, save.recovery]) {
    if (!item || item.canyonVersion === 2) continue;
    move(route, item.campaign.progressM, item.vehicle.position, item.vehicle, true, item.canyonVersion);
    item.globalPosition = route.frame.toGlobal(item.vehicle.position);
    item.canyonVersion = 2;
  }
}

export function migrateCanyonReplay(route: WorldRoute, replay: ReplayData) {
  if (replay.canyonVersion === 2) return;
  for (const frame of replay.frames) {
    for (const car of frame.vehicles) move(route, frame.progressM, car, car, car.id === 'player', replay.canyonVersion);
  }
  replay.canyonVersion = 2;
}
