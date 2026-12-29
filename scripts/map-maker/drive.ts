import { WorldStreamingPilot } from '../../src/app/world-streaming-pilot';
import { PhysicsWorld } from '../../src/app/physics-world';
import { Autopilot } from '../../src/ai/autopilot';
import type { RaceWorld } from '../../src/world/race-world';
import type { WorldRoute } from '../../src/world/route';
import { ROAD_SURFACE_RISE_M } from '../../src/world/road-surface';
import { bankAt } from '../../src/world/styles/bank';
import { createVehicleState, getVehicleDefinition, VEHICLE_FIXED_DT } from '../../src/vehicles';
import { pilotSections } from '../map-mesh';
export interface Drive {
  speed: number;
  reverse: boolean;
  peak: number;
  /** The most the car leans, and the most it leans more than the road does. */
  roll: number;
  reason: string;
  events: { km: number; what: string }[];
  seconds: number;
}
const turned = (heading: number) => heading > 0 ? heading - Math.PI : heading + Math.PI;
/** The same road for a driver who comes from its far end. */
export function backwards(route: WorldRoute): WorldRoute {
  const length = route.length, sample = (s: number) => {
    const p = route.sample(length - s);
    return { ...p, chainage: length - p.chainage, heading: turned(p.heading), grade: -p.grade };
  };
  const project: WorldRoute['project'] = (x, z, hint, radius) => {
    const p = route.project(x, z, hint == null ? hint : length - hint, radius), at = sample(length - p.chainage);
    return { ...p, chainage: length - p.chainage, lateral: -p.lateral, sample: at };
  };
  return Object.create(route, { sample: { value: sample }, project: { value: project } });
}
/**
 * A car drives the finished road by itself, on what the game itself builds and holds solid: pavement, ground, ramps, side
 * roads, bridges, rails, houses and trees. No picture, sound or other traffic.
 */
export async function drive(race: RaceWorld, speed: number, reverse: boolean): Promise<Drive> {
  const base = race.route, route = reverse ? backwards(base) : base, car = getVehicleDefinition('northstar-rs');
  const at = route.sample(20), lane = at.width / 4;
  const state = createVehicleState(car, { x: at.x + Math.cos(at.heading) * lane, y: at.y + ROAD_SURFACE_RISE_M + car.cogHeightM, z: at.z - Math.sin(at.heading) * lane });
  state.heading = at.heading;
  state.rotation = { x: 0, y: Math.sin(at.heading / 2), z: 0, w: Math.cos(at.heading / 2) };
  const world = await PhysicsWorld.create(null, null, state), stop = new AbortController();
  const nothing = { useStreamedSurfaces() {}, installStreamedSurface: () => () => undefined } as unknown as Parameters<typeof WorldStreamingPilot.install>[4];
  const { waterLevelLocal } = race.terrain;
  const stream = await WorldStreamingPilot.install(base, race.manifest.route.sha256, race.manifest.terrain!.sha256, world, nothing, stop.signal, undefined, 'handoff', undefined, { waterLevelLocal, ground: (x, z) => race.terrain.sampleHeight(x, z) }, undefined, pilotSections(race));
  const pilot = new Autopilot(), events: Drive['events'] = [];
  let progressM = 20, asked = -Infinity, ticks = 0, air = 0, outside = false, roll = 0, hits = 0, peak = 0, reason = 'timeout';
  const here = () => reverse ? base.length - progressM : progressM, mark = (what: string) => events.push({ km: Math.round(here()) / 1000, what });
  /** The ground from a little behind the car to well ahead of it. */
  const cover = async () => {
    const s = here(), span = (v: number) => Math.min(base.length, Math.max(0, v));
    const ready = await stream.prepareCoverage({ chainage: s, velocityMps: 0, latencySeconds: 0, brakingDecelerationMps2: 6, actorSpans: [{ startChainage: span(s - 300), endChainage: span(s + 300) }] });
    if (!ready.ready)
      throw Error('No ground at km ' + (s / 1000).toFixed(2));
  };
  try {
    const budget = (120 + base.length / (speed / 3.6) * 3) / VEHICLE_FIXED_DT;
    while (ticks < budget) {
      if (progressM >= base.length - 25) {
        reason = 'finished';
        break;
      }
      if (progressM > asked + 100) {
        asked = progressM;
        await cover();
      }
      const step = pilot.step(state, route, { progressM, endM: base.length, elapsedS: ticks * VEHICLE_FIXED_DT, obstacles: [], divided: false, grip: 1, maxMps: speed / 3.6 });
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
      const r = state.rotation, lean = Math.asin(Math.min(1, Math.max(-1, 2 * (r.x * r.y + r.w * r.z)))) * 180 / Math.PI;
      roll = Math.max(roll, Math.abs(lean));
      const off = Math.abs(p.lateral) + car.widthM / 2 > p.sample.width / 2;
      if (off && !outside)
        mark('edge departure');
      outside = off;
      air = Object.values(state.wheels).some(w => w.grounded) ? 0 : air + 1;
      if (air === 12 && ticks > 60)
        mark('airborne');
      if (hits !== world.impactCount) {
        mark('impact');
        hits = world.impactCount;
      }
      if (state.destroyed || state.position.y < p.sample.y - 3 - Math.abs(p.lateral * bankAt(here(), 2))) {
        reason = 'vehicle lost';
        mark(reason);
        break;
      }
    }
    return { speed, reverse, peak: Math.round(peak), roll: Math.round(roll * 10) / 10, reason, events, seconds: Math.round(ticks * VEHICLE_FIXED_DT) };
  }
  finally {
    stream.dispose();
    world.dispose();
  }
}
