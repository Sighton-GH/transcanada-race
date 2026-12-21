import { afterEach, describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { PhysicsWorld } from '../src/app/physics-world';
import { buildFuelStations, type StaticSolid } from '../src/render/fuel-stations';
import { createVehicleState, getVehicleDefinition, IDLE_INPUT } from '../src/vehicles';
import type { FuelStation } from '../src/world/fuel-stations';
import { geodesicDistance, LocalFrame } from '../src/world/geodesy';
import { WorldRoute, type RouteCoordinate } from '../src/world/route';

// Synthetic diagonal road (no geographic evidence), so that every station part is turned.
const origin = { lat: 49.3, lon: -122.9, height: 0 }, frame = new LocalFrame(origin), points: RouteCoordinate[] = [];
let chainage = 0;
for (let t = 0; t <= 400; t += 20) {
  const geo = frame.toGlobal({ x: t * .6, y: 0, z: t * .8 });
  if (points.length) chainage += geodesicDistance(points.at(-1)!, geo);
  points.push({ ...geo, chainage, width: 7.2, sourceId: 'synthetic-fixture' });
}
const route = new WorldRoute({ schemaVersion: 1, id: 'synthetic-station-fixture', title: 'Synthetic station', fullRouteComplete: false,
  elevationStatus: 'flat test fixture', sourceIds: ['synthetic-fixture'], origin, points });
const station: FuelStation = { id: 'fixture', chainageM: 200, exit: '', place: 'Fixture', services: ['fuel', 'electric'], status: 'modelled', evidence: 'synthetic test fixture' };
const engines: NullEngine[] = [], worlds: PhysicsWorld[] = [];
afterEach(() => { for (const e of engines.splice(0)) e.dispose(); for (const w of worlds.splice(0)) w.dispose(); });
function stationSolids() {
  const engine = new NullEngine(); engines.push(engine);
  const scene = new Scene(engine), root = new TransformNode('root', scene);
  return { scene, ...buildFuelStations(scene, route, [station], root) };
}

describe('G03/G06 roadside solids stand where they are drawn and stop a car', () => {
  it('places each solid fuel-station part on its drawn box', () => {
    const { scene, solids, dispose } = stationSolids();
    const names = solids.map(s => s.name.replace('fuel-station-fixture-', '').replace(/-.*/, ''));
    expect(names.filter(n => n === 'pump')).toHaveLength(4);
    expect(names.filter(n => n === 'column')).toHaveLength(4);
    expect(names.filter(n => n === 'charger')).toHaveLength(2);
    expect(names.filter(n => n === 'shop')).toHaveLength(1);
    expect(names.filter(n => n === 'sign')).toHaveLength(2);
    for (const solid of solids) {
      const mesh = scene.getMeshByName(solid.name)!;
      mesh.computeWorldMatrix(true);
      const box = mesh.getBoundingInfo().boundingBox, centre = box.centerWorld;
      expect(centre.x).toBeCloseTo(solid.center.x, 4); expect(centre.y).toBeCloseTo(solid.center.y, 4); expect(centre.z).toBeCloseTo(solid.center.z, 4);
      // The drawn box's corners are the solid's corners, turned to the road's heading.
      const c = Math.cos(solid.headingRad), s = Math.sin(solid.headingRad), h = solid.halfExtents;
      const corner = { x: solid.center.x + h.x * c + h.z * s, z: solid.center.z - h.x * s + h.z * c };
      expect(box.vectorsWorld.some(v => Math.hypot(v.x - corner.x, v.z - corner.z) < 1e-3), `${solid.name} corner`).toBe(true);
      expect(solid.headingRad).toBeCloseTo(Math.atan2(.6, .8), 6);
    }
    dispose();
  });

  it('stops a car driven into a canopy column and into the shop', async () => {
    const { solids } = stationSolids(), heading = Math.atan2(.6, .8), fx = Math.sin(heading), fz = Math.cos(heading);
    const drive = async (target: StaticSolid) => {
      const def = getVehicleDefinition('atlas-v16'), y = route.sample(station.chainageM).y;
      // Start 12 m short of the part on its own line along the road, at 50 km/h.
      const start = { x: target.center.x - fx * (target.halfExtents.z + 12), y: y + def.cogHeightM + .3, z: target.center.z - fz * (target.halfExtents.z + 12) };
      const car = createVehicleState(def, start); car.heading = heading; car.speedMps = 50 / 3.6;
      const ground = { positions: new Float32Array([-2000, y, -2000, 2000, y, -2000, -2000, y, 2000, 2000, y, 2000]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
      const w = await PhysicsWorld.create(ground, null, car); worlds.push(w);
      for (const solid of solids) w.addFixture(solid.center, solid.halfExtents, solid.headingRad);
      let reach = -Infinity;
      for (let n = 0; n < 480; n++) {
        w.step(w.impactCount ? IDLE_INPUT : { throttle: Math.min(1, Math.max(0, .4 * (50 / 3.6 - w.state.speedMps))), brake: 0, steer: 0 });
        reach = Math.max(reach, (w.state.position.x - target.center.x) * fx + (w.state.position.z - target.center.z) * fz);
      }
      return { w, reach };
    };
    for (const name of ['fuel-station-fixture-column-3.2--7.4', 'fuel-station-fixture-shop']) {
      const target = solids.find(s => s.name === name)!;
      expect(target, name).toBeDefined();
      const { w, reach } = await drive(target);
      expect(w.impactCount, name).toBeGreaterThan(0);
      expect(w.lastImpact?.side, name).toBe('front');
      expect(w.peakImpactDeltaVMps, name).toBeGreaterThan(8);
      expect(reach, `${name}: car centre stays short of the near face`).toBeLessThan(-target.halfExtents.z);
      expect(Math.abs(w.state.speedMps)).toBeLessThan(2);
    }
  });

  it('keeps fixtures out of the streamed floor and moves them with the origin', async () => {
    const w = await PhysicsWorld.create(null, null, createVehicleState('atlas-v16')); worlds.push(w);
    const fixture = w.addFixture({ x: 10, y: -40, z: 5 }, { x: 1, y: 2, z: 1 }, .5);
    expect(w.lowestStaticCollisionY).toBeNull();
    w.rebase({ x: 100, y: 20, z: -50 });
    const t = fixture.translation();
    expect([t.x, t.y, t.z]).toEqual([-90, -60, 55]);
    expect(() => w.addFixture({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 1 }, 0)).toThrow(/Invalid fixture/);
    w.removeFixture(fixture);
    expect(w.lowestStaticCollisionY).toBeNull();
  });
});
