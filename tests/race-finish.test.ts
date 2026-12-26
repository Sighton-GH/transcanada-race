import { beforeAll, describe, expect, it } from 'vitest';
import { HopePreviewFinish } from '../src/app/hope-preview-finish';
import { createCampaign } from '../src/race';
import { racePlaces } from '../src/race/legs';
import { createVehicleState, getVehicleDefinition, VEHICLES } from '../src/vehicles';
import { loadRaceWorld } from '../src/world/race-world';
import { ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import type { WorldRoute } from '../src/world/route';
import { raceWorldFetch } from './support/race-world-fetch';

// G12/G14: the finish of the whole race at Borden-Carleton, crossed as cars really cross it at speed.
describe('G12/G14 crossing the finish line', () => {
  let route: WorldRoute, finish: HopePreviewFinish; const def = getVehicleDefinition('atlas-v16');
  beforeAll(async () => { ({ route } = await loadRaceWorld(raceWorldFetch())); finish = HopePreviewFinish.forRace(route); }, 60_000);
  /** One tick over the line with the car's centre at an offset and height, `wheels` of them touching. */
  function cross(offsetM: number, o: { liftM?: number; grounded?: boolean; kmh?: number } = {}) {
    const mps = (o.kmh ?? 210) / 3.6, at = finish.line + .02, road = route.sample(at);
    const vehicle = createVehicleState(def, { x: road.x + offsetM * Math.cos(road.heading), y: road.y + ROAD_SURFACE_RISE_M + def.cogHeightM + (o.liftM ?? 0), z: road.z - offsetM * Math.sin(road.heading) });
    vehicle.heading = road.heading; vehicle.speedMps = mps; for (const wheel of Object.values(vehicle.wheels)) wheel.grounded = o.grounded ?? true;
    const state = createCampaign({ carId: def.id, mode: 'campaign', initialWeather: 'clear' }), last = Math.floor(finish.line / 10000) * 10000;
    const p = route.project(vehicle.position.x, vehicle.position.z, at, 100);
    Object.assign(state, { status: 'racing', elapsedS: 9000, progressM: p.chainage, validatedProgressM: p.chainage, checkpointM: Math.max(last, racePlaces().filter(place => place.startM < finish.line).at(-1)!.startM), nextCheckpointM: last + 10000 });
    finish.afterStep(state, vehicle, { ...p, chainage: p.chainage - mps / 120 }, p, new Set());
    return state;
  }
  it('counts at speed with a wheel on the shoulder or in the air over a crest', () => {
    for (const state of [cross(1.6), cross(4.1), cross(-4.1), cross(1.6, { liftM: .4, grounded: false })]) { expect(state.status).toBe('finale'); expect(state.finishTimeS).toBe(9000); }
  });
  it('does not count beside the road or high above it', () => {
    for (const state of [cross(6), cross(1.6, { liftM: 3, grounded: false })]) { expect(state.status).toBe('restart-required'); expect(state.finishTimeS).toBeNull(); }
  });
  it('is on a straight with room beyond it, so that no car is slowed before the line on a dry road', () => {
    // The old line, 205 m before the end of the road, lay behind two bends of 200 m radius in which the game itself braked: every fast car ran off the road there.
    const bearing = (m: number) => route.sample(m).heading, turn = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))) * 180 / Math.PI;
    for (let m = finish.line - 100; m <= finish.line + 100; m += 10) expect(turn(bearing(finish.line), bearing(m)), `${m - finish.line} m from the line`).toBeLessThan(4);
    for (const car of VEHICLES) for (const beforeM of [600, 200, 1]) {
      const at = finish.line - beforeM, road = route.sample(at), vehicle = createVehicleState(car, { x: road.x, y: road.y + ROAD_SURFACE_RISE_M + car.cogHeightM, z: road.z });
      vehicle.heading = road.heading; vehicle.speedMps = Math.min(120, car.boostedEnvelopeMps);
      const state = createCampaign({ carId: car.id, mode: 'campaign', initialWeather: 'clear' }); Object.assign(state, { status: 'racing', progressM: at, rivals: [] });
      const input = { throttle: 1, brake: 0, steer: 0 };
      expect(finish.beforeStep(state, vehicle, route.project(road.x, road.z, at, 100), 1, input, new Map()), `${car.id}, ${beforeM} m before the line`).toBe(input);
    }
  });
  it('stays on the passing side past the line while a slower car is still beside it', () => {
    const at = finish.line + 5, input = { throttle: 1, brake: 0, steer: 0 };
    const car = (m: number, lateral: number, kmh: number, back = false) => { const road = route.sample(m), v = createVehicleState(def, { x: road.x + lateral * Math.cos(road.heading), y: road.y + ROAD_SURFACE_RISE_M + def.cogHeightM, z: road.z - lateral * Math.sin(road.heading) }); v.heading = road.heading + (back ? Math.PI : 0); v.speedMps = kmh / 3.6; return v; };
    const steer = (...others: ReturnType<typeof car>[]) => {
      const vehicle = car(at, -3.4, 380), state = createCampaign({ carId: def.id, mode: 'campaign', initialWeather: 'clear' }); Object.assign(state, { status: 'finale', progressM: at });
      return finish.beforeStep(state, vehicle, route.project(vehicle.position.x, vehicle.position.z, at, 100), 1, input, new Map(others.map((other, i) => [`other-${i}`, other])));
    };
    const free = steer(), passing = steer(car(at + 95, 1.6, 85)), beside = steer(car(at + 1, 1.6, 85)), behind = steer(car(at - 30, 1.6, 85)), oncoming = steer(car(at + 95, 1.6, 85), car(at + 250, -3.2, 90, true));
    // With the road clear it takes the right lane; so it does for a car coming the other way.
    expect(free.steer).toBeGreaterThan(.001); expect(behind.steer).toBeCloseTo(free.steer, 6); expect(oncoming.steer).toBeGreaterThan(.001);
    for (const held of [passing, beside]) { expect(Math.abs(held.steer)).toBeLessThan(free.steer / 4); expect(held.brake).toBeGreaterThan(0); }
  });
});
