import { loadSurfaces, type Wall } from './drive-surfaces.ts';
// Bundled for Node only. No renderer, browser, sound, traffic or frame scheduler.
import { PhysicsWorld } from '../../src/app/physics-world';
import { Autopilot } from '../../src/ai/autopilot';
import { WorldRoute, type RoutePackage } from '../../src/world/route';
import { buildRoadStrip, roadRows, ROAD_SURFACE_RISE_M } from '../../src/world/road-surface';
import { createVehicleState, getVehicleDefinition, VEHICLE_FIXED_DT } from '../../src/vehicles';
export function direction(pkg: RoutePackage, reverse: boolean) {
  if (!reverse)
    return pkg;
  const length = pkg.points.at(-1)!.chainage;
  return { ...pkg, points: pkg.points.slice().reverse().map(p => ({ ...p, chainage: length - p.chainage })) };
}
export async function measure(pkg: RoutePackage, falls: number[], reverse: boolean, speed: number, folder?: string, walls: Wall[] = []) {
  const route = new WorldRoute(direction(pkg, reverse)), car = getVehicleDefinition('northstar-rs');
  const at = route.sample(20), lane = at.width / 4;
  const state = createVehicleState(car, {
    x: at.x + Math.cos(at.heading) * lane, y: at.y + ROAD_SURFACE_RISE_M + car.cogHeightM, z: at.z - Math.sin(at.heading) * lane
  });
  state.heading = at.heading;
  state.rotation = { x: 0, y: Math.sin(at.heading / 2), z: 0, w: Math.cos(at.heading / 2) };
  const samples = roadRows(route), offset = pkg.nationalChainageOffsetMetres ?? 0;
  const bank = samples.map(q => {
    const s = reverse ? route.length - q.chainage : q.chainage;
    let l = 0, h = falls.length;
    while (l + 1 < h) {
      const k = (l + h) >> 1;
      if (pkg.points[k].chainage <= s)
        l = k;
      else
        h = k;
    }
    return falls[l] * (reverse ? -1 : 1);
  });
  const road = buildRoadStrip(samples, ROAD_SURFACE_RISE_M, bank);
  const world = await PhysicsWorld.create(folder ? null : { positions: new Float32Array(road.positions), indices: new Uint32Array(road.indices) }, null, state);
  const pilot = new Autopilot(), events: {
    km: number;
    what: string;
  }[] = [];
  let progressM = 20, ticks = 0, air = 0, outside = false, roll = 0, lastImpact = 0, peak = 0, reason = 'timeout';
  const mark = (what: string) => events.push({ km: (offset + (reverse ? route.length - progressM : progressM)) / 1000, what });
  try {
    const stream = folder ? loadSurfaces(world, route, folder, walls) : undefined;
    const budget = (120 + route.length / (speed / 3.6) * 3) / VEHICLE_FIXED_DT;
    while (ticks < budget) {
      if (progressM >= route.length - 25) {
        reason = 'finished';
        break;
      }
      stream?.(reverse ? route.length - progressM : progressM);
      const step = pilot.step(state, route, {
        progressM, endM: route.length, elapsedS: ticks * VEHICLE_FIXED_DT, obstacles: [], divided: false, grip: 1, maxMps: speed / 3.6
      });
      if (step.recover) {
        reason = 'recovery';
        mark(reason);
        break;
      }
      world.step(step.input, { grip: 1 });
      ticks++;
      const local = world.body.translation();
      if (Math.hypot(local.x, local.z) > 2048)
        world.rebase({ x: Math.round(local.x / 256) * 256, y: 0, z: Math.round(local.z / 256) * 256 });
      const p = route.project(state.position.x, state.position.z, progressM, 100);
      progressM = p.chainage;
      peak = Math.max(peak, state.speedMps * 3.6);
      const r = state.rotation;
      roll = Math.max(roll, Math.abs(Math.asin(Math.min(1, Math.max(-1, 2 * (r.x * r.y + r.w * r.z))))) * 180 / Math.PI);
      const off = Math.abs(p.lateral) + car.widthM / 2 > p.sample.width / 2;
      if (off && !outside)
        mark('edge departure');
      outside = off;
      air = Object.values(state.wheels).some(w => w.grounded) ? 0 : air + 1;
      if (air === 12 && ticks > 60)
        mark('airborne');
      if (lastImpact !== world.impactCount) {
        mark('impact');
        lastImpact = world.impactCount;
      }
      if (state.destroyed || state.position.y < p.sample.y - 3) {
        reason = 'vehicle lost';
        mark(reason);
        break;
      }
    }
    return { speed, reverse, peak, roll, reason, events, seconds: ticks * VEHICLE_FIXED_DT };
  }
  finally {
    world.dispose();
  }
}
