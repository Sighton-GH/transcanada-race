import { beforeAll, describe, expect, it } from 'vitest';
import { HopePreviewFinish } from '../src/app/hope-preview-finish';
import { createCampaign } from '../src/race';
import { racePlaces } from '../src/race/legs';
import { createVehicleState, getVehicleDefinition } from '../src/vehicles';
import { loadRaceWorld } from '../src/world/race-world';
import { ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import type { WorldRoute } from '../src/world/route';
import { raceWorldFetch } from './support/race-world-fetch';

// G12/G14: the finish of the whole race at Banff, crossed as cars really cross it at speed.
describe('G12/G14 crossing the Banff line', () => {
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
});
