import { afterEach, describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { FlatOutDriver } from '../src/ai/flat-out';
import type { RouteFollowerObstacle } from '../src/ai/physical-agents';
import { WorldRoute, type RouteCoordinate } from '../src/world/route';
import { LocalFrame, geodesicDistance } from '../src/world/geodesy';
import { ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import { createVehicleState, getVehicleDefinition, VEHICLE_FIXED_DT as dt } from '../src/vehicles';

// Synthetic road: a flat two-way road 9 m wide, the shape of a shared lane closure's one open lane.
function road(): WorldRoute {
  const origin = { lat: 49.3, lon: -123.1, height: 0 }, frame = new LocalFrame(origin), points: RouteCoordinate[] = [];
  let chainage = 0, x = 0, z = 0;
  for (let s = 0; s <= 1200; s += 10) {
    const geo = frame.toGlobal({ x, y: 0, z: s });
    if (points.length) chainage += geodesicDistance(points.at(-1)!, geo);
    points.push({ ...geo, chainage, width: 9, sourceId: 'synthetic-hold-fixture' });
    x += 0; z += 0; void z;
  }
  return new WorldRoute({ schemaVersion: 1, id: 'synthetic-hold', title: 'Synthetic shared-lane hold fixture', fullRouteComplete: false, elevationStatus: 'flat test fixture',
    sourceIds: ['synthetic-hold-fixture'], origin, points, undivided: true });
}
const flat = { positions: new Float32Array([-3000, 0, -3000, 5000, 0, -3000, -3000, 0, 7000, 5000, 0, 7000]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
const worlds: PhysicsWorld[] = [];
afterEach(() => worlds.splice(0).forEach(world => world.dispose()));
/** Flat out towards a car standing in the one open lane; `lane` set means the shared closure range covers it. */
async function run(options: { lane: boolean; clearsAtS?: number }) {
  const route = road(), def = getVehicleDefinition('northstar-rs'), sample = route.sample(40);
  const state = createVehicleState(def, { x: sample.x + Math.cos(sample.heading) * -1.85, y: sample.y + ROAD_SURFACE_RISE_M + def.cogHeightM, z: sample.z - Math.sin(sample.heading) * -1.85 });
  state.heading = sample.heading; state.speedMps = 14; state.assists.steering = false;
  const world = await PhysicsWorld.create(flat, null, state); worlds.push(world);
  const driver = new FlatOutDriver(), laneRange = options.lane ? { fromM: 150, toM: 400, offsetM: -1.85 } : undefined;
  let progressM = 40, closestM = Infinity;
  const stand: RouteFollowerObstacle = { id: 'queue', progressM: 260, laneOffsetM: -1.85, direction: 1, speedMps: 0, lengthM: 4.6, widthM: 2 };
  for (let t = 0; t < 25; t += dt) {
    if (options.clearsAtS !== undefined && t > options.clearsAtS) stand.progressM += 14 * dt;
    const step = driver.step(state, route, { progressM, endM: route.length, elapsedS: t, grip: 1, obstacles: [stand], laneRange }, -1.85);
    world.step(step.input); const p = route.project(state.position.x, state.position.z, progressM, 60); progressM = p.chainage;
    closestM = Math.min(closestM, stand.progressM - progressM - (def.lengthM + stand.lengthM) / 2);
  }
  return { progressM, speedMps: state.speedMps, closestM, impacts: world.impactCount };
}

describe('a car standing in a shared closure lane is waited behind', () => {
  it('holds short of the standing car in the one open lane and never touches it', async () => {
    const r = await run({ lane: true });
    expect(r.progressM, JSON.stringify(r)).toBeLessThan(258);
    expect(r.speedMps, JSON.stringify(r)).toBeLessThan(1.5);
    expect(r.closestM, JSON.stringify(r)).toBeGreaterThan(1);
    expect(r.impacts).toBe(0);
  }, 60_000);
  it('goes on as soon as the car ahead moves off', async () => {
    const r = await run({ lane: true, clearsAtS: 8 });
    expect(r.progressM, JSON.stringify(r)).toBeGreaterThan(330);
    expect(r.impacts).toBe(0);
  }, 60_000);
  it('goes round a standing car where there is no shared lane to hold it in', async () => {
    const r = await run({ lane: false });
    expect(r.progressM, JSON.stringify(r)).toBeGreaterThan(330);
    expect(r.impacts).toBe(0);
  }, 60_000);
});
