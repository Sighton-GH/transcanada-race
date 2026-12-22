import { afterEach, describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Autopilot, autopilotLanes } from '../src/ai/autopilot';
import { PhysicsWorld } from '../src/app/physics-world';
import { advanceSupportTruck, supportTruckHud, supportTruckRoad } from '../src/app/support-truck';
import { buildFuelStations, forecourtSection } from '../src/render/fuel-stations';
import { SupportTruckVisual } from '../src/render/support-truck';
import { cancelService, createVehicleState, getVehicleDefinition, requestService, stepService, stepSupportTruck, SUPPORT_TRUCK, supportTruckSide, validateVehicleState, VEHICLE_FIXED_DT as dt, type VehicleState } from '../src/vehicles';
import { crossSection } from '../src/world/carriageway';
import { onStationGround, type FuelStation } from '../src/world/fuel-stations';
import { LocalFrame, geodesicDistance } from '../src/world/geodesy';
import { buildRoadSurface, ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import { WorldRoute, type RouteCoordinate } from '../src/world/route';

// G07/G28 (D16, D33, D40): the mobile service's refuelling truck, the autopilot using it, and the fuel stop
// drawn on a grade. Synthetic roads are test geometry only (no geographic evidence).
function road(options: { lengthM?: number; width?: number; grade?: number; id?: string } = {}): WorldRoute {
  const origin = { lat: 49.3, lon: -123.1, height: 0 }, frame = new LocalFrame(origin), points: RouteCoordinate[] = [];
  let chainage = 0;
  for (let s = 0; s <= (options.lengthM ?? 9000); s += 10) {
    const geo = frame.toGlobal({ x: s * .6, y: s * (options.grade ?? 0), z: s * .8 });
    if (points.length) chainage += geodesicDistance(points.at(-1)!, geo);
    points.push({ ...geo, chainage, width: options.width ?? 11, sourceId: 'synthetic-truck-fixture' });
  }
  return new WorldRoute({ schemaVersion: 1, id: options.id ?? 'synthetic-truck', title: 'Synthetic truck fixture', fullRouteComplete: false, elevationStatus: 'synthetic test fixture',
    sourceIds: ['synthetic-truck-fixture'], origin, points });
}
const ROAD = { carLateralM: 1.8, leftLimitM: -5.5, rightLimitM: 7 };
const fraction = (car: VehicleState) => car.fuelL / getVehicleDefinition(car.definitionId).fuelCapacityL;

/** The car held at a speed (no physics), the truck and the service stepped as the game does. */
function runService(car: VehicleState, seconds: number, speedAt: (t: number) => number, road = ROAD) {
  const seen = new Set<string>();
  let minGap = Infinity, beside = 0;
  for (let t = 0; t < seconds; t += dt) {
    car.speedMps = speedAt(t);
    const partner = stepSupportTruck(car, road, dt);
    stepService(car, car.service.mode === 'mobile' && ['approaching', 'connecting', 'transferring'].includes(car.service.phase) ? { service: partner } : {}, dt);
    seen.add(car.service.phase);
    const truck = car.service.truck;
    if (truck && car.service.phase === 'transferring') { minGap = Math.min(minGap, Math.abs(truck.lateralM - road.carLateralM)); beside = Math.max(beside, Math.abs(truck.gapM)); }
  }
  return { seen, minGap, beside };
}

describe('G28 the refuelling truck (fictional mobile service)', () => {
  it('joins from behind, pulls up on the car\'s left, refuels it on the move to full and drops back', () => {
    const car = createVehicleState('atlas-v16'); car.fuelL = 10;
    expect(requestService(car, 'mobile')).toBe(true);
    const { seen, minGap, beside } = runService(car, 120, () => 24);
    expect([...seen]).toEqual(expect.arrayContaining(['approaching', 'connecting', 'transferring', 'complete']));
    expect(car.service.phase).toBe('complete');
    expect(fraction(car)).toBeGreaterThan(.999); expect(car.fuelL).toBeLessThanOrEqual(getVehicleDefinition('atlas-v16').fuelCapacityL);
    expect(car.service.deliveredL).toBeGreaterThan(80);
    // Beside the car, never into it, on its left (the filler side) while the fuel flows.
    expect(minGap).toBeGreaterThan(getVehicleDefinition('atlas-v16').widthM / 2 + SUPPORT_TRUCK.widthM / 2);
    expect(beside).toBeLessThan(7.5);
    // After the fill it has dropped back out of sight and gone.
    expect(car.service.truck).toBeUndefined();
  });

  it('cannot reach a car faster than it: the HUD asks to slow down, and the call gives up after 90 s', () => {
    const car = createVehicleState('atlas-v16'); car.fuelL = 20;
    requestService(car, 'mobile');
    runService(car, 1, () => 45);
    expect(supportTruckHud(car, fraction(car))).toBe(`TRUCK · SLOW TO ${Math.round(SUPPORT_TRUCK.adviseSpeedMps * 3.6)} KM/H`);
    runService(car, 95, () => 45);
    expect(car.service.phase).toBe('cancelled'); expect(car.fuelL).toBe(20);
    expect(car.service.reason).toMatch(/could not reach you/);
  });

  it('loses the link when the car pulls away mid-transfer, then can be called again after the cooldown', () => {
    const car = createVehicleState('atlas-v16'); car.fuelL = 10;
    requestService(car, 'mobile');
    let pulledAwayAt = Infinity;
    for (let t = 0; t < 80 && car.service.phase !== 'cancelled'; t += dt) {
      if (car.service.phase === 'transferring' && pulledAwayAt === Infinity && car.service.deliveredL > 5) pulledAwayAt = t;
      car.speedMps = t > pulledAwayAt ? Math.min(45, 24 + (t - pulledAwayAt) * 5) : 24;
      stepService(car, { service: stepSupportTruck(car, ROAD, dt) }, dt);
    }
    expect(car.service.phase).toBe('cancelled'); expect(car.service.reason).toMatch(/could not keep up/);
    const delivered = car.fuelL;
    expect(delivered).toBeGreaterThan(14); expect(requestService(car, 'mobile')).toBe(false);
    runService(car, 6, () => 24);
    expect(requestService(car, 'mobile')).toBe(true);
  });

  it('cancels when the driver presses the key again, and the truck drops back', () => {
    const car = createVehicleState('atlas-v16'); car.fuelL = 10;
    requestService(car, 'mobile'); runService(car, 15, () => 24);
    expect(car.service.truck).toBeDefined();
    cancelService(car, 'Cancelled by driver'); runService(car, 60, () => 24);
    expect(car.service.phase).toBe('cancelled'); expect(car.service.truck).toBeUndefined(); expect(car.fuelL).toBe(10);
  });

  it('holds back behind traffic in its lane instead of driving through it', () => {
    const car = createVehicleState('atlas-v16'); car.fuelL = 10;
    requestService(car, 'mobile');
    // A slow car keeps level with the player in the lane to its left for 40 s.
    const busy = { ...ROAD, others: [{ gapM: 2, lateralM: ROAD.carLateralM - SUPPORT_TRUCK.besideM, speedMps: 24, lengthM: 4.6, widthM: 2 }] };
    let closest = Infinity;
    for (let t = 0; t < 40; t += dt) {
      car.speedMps = 24; const partner = stepSupportTruck(car, busy, dt); stepService(car, { service: partner }, dt);
      const truck = car.service.truck;
      if (truck && truck.gapM > -SUPPORT_TRUCK.joinBehindM + 1) closest = Math.min(closest, 2 - truck.gapM - (SUPPORT_TRUCK.lengthM + 4.6) / 2);
    }
    expect(closest).toBeGreaterThan(4);
    expect(car.service.phase).toBe('approaching');
  });

  it('picks the right side where the car leaves no room on its left, and never runs into the car on a narrow road', () => {
    expect(supportTruckSide({ carLateralM: -3, leftLimitM: -5.5, rightLimitM: 7 }, 2)).toBe(1);
    expect(supportTruckSide(ROAD, 2)).toBe(-1);
    const car = createVehicleState('atlas-v16'); car.fuelL = 10; requestService(car, 'mobile');
    const narrow = { carLateralM: 1.8, leftLimitM: .2, rightLimitM: 4.2 };
    runService(car, 40, () => 24, narrow);
    expect(Math.abs(car.service.truck!.lateralM - 1.8)).toBeGreaterThan(1 + SUPPORT_TRUCK.widthM / 2);
  });

  it('keeps the truck through save validation, and rejects a broken one', () => {
    const car = createVehicleState('atlas-v16'); car.fuelL = 10; requestService(car, 'mobile'); runService(car, 20, () => 24);
    const saved = JSON.parse(JSON.stringify(car)) as VehicleState;
    expect(validateVehicleState(saved)).toBe(true); expect(saved.service.truck?.side).toBe(-1);
    expect(validateVehicleState({ ...saved, service: { ...saved.service, truck: { ...saved.service.truck!, boom: 3 } } })).toBe(false);
    expect(validateVehicleState({ ...saved, service: { ...saved.service, truck: { ...saved.service.truck!, side: 0 as never } } })).toBe(false);
  });

  it('puts the truck on the road beside the car and draws the boom reaching it while linked', () => {
    const route = road(), car = createVehicleState('atlas-v16'); car.fuelL = 10;
    const s = route.sample(1000), lane = crossSection(11).laneCentresM[0]!;
    car.position = { x: s.x + Math.cos(s.heading) * lane, y: s.y + .5, z: s.z - Math.sin(s.heading) * lane }; car.heading = s.heading;
    requestService(car, 'mobile');
    for (let t = 0; t < 30 && car.service.phase !== 'transferring'; t += dt) { car.speedMps = 24; const partner = advanceSupportTruck(car, route, 1000, lane, [], dt); stepService(car, { service: partner }, dt); }
    for (let t = 0; t < 2; t += dt) { const partner = advanceSupportTruck(car, route, 1000, lane, [], dt); stepService(car, { service: partner }, dt); }
    const truck = car.service.truck!;
    expect(car.service.phase).toBe('transferring'); expect(truck.boom).toBe(1);
    const p = route.project(truck.x, truck.z, 1000, 50);
    expect(p.lateral).toBeCloseTo(truck.lateralM, 3); expect(p.lateral).toBeLessThan(lane); expect(truck.y).toBeCloseTo(p.sample.y + ROAD_SURFACE_RISE_M, 3);
    const engine = new NullEngine(), scene = new Scene(engine), visual = new SupportTruckVisual(scene);
    try {
      visual.update(car, { x: 0, y: 0, z: 0 }, 1, false);
      expect(visual.root.isEnabled()).toBe(true);
      const arm = scene.getMeshByName('service-truck-boom-arm')!; arm.computeWorldMatrix(true);
      // The arm's far end reaches the car's near side.
      const tip = Vector3.TransformCoordinates(new Vector3(.5, 0, 0), arm.getWorldMatrix());
      const across = (tip.x - car.position.x) * Math.cos(s.heading) - (tip.z - car.position.z) * Math.sin(s.heading);
      expect(across).toBeLessThan(-getVehicleDefinition('atlas-v16').widthM / 2 + .4); expect(across).toBeGreaterThan(-getVehicleDefinition('atlas-v16').widthM / 2 - .4);
      expect(scene.getMeshByName('service-truck-transfer-glow')!.isEnabled()).toBe(true);
    } finally { visual.dispose(); scene.dispose(); engine.dispose(); }
  });
});

describe('G08/G28 the autopilot refuels from the truck on the move (actual Rapier, synthetic divided road)', () => {
  const worlds: PhysicsWorld[] = [];
  afterEach(() => worlds.splice(0).forEach(world => world.dispose()));
  const station: FuelStation = { id: 'test-stop', chainageM: 6000, exit: '', place: 'Test Stop', services: ['fuel', 'electric'], status: 'modelled', evidence: 'test fixture' };
  it.each(['atlas-v16', 'aurora-e'])('calls the truck when %s runs low, holds the truck\'s pace in the slow lane and never stops', async id => {
    const route = road({ width: 9.2 }), lanes = autopilotLanes(route, 400, true), def = getVehicleDefinition(id);
    const surface = buildRoadSurface(road({ width: 2 * crossSection(9.2).pavedRightM + 1 }));
    const s = route.sample(300), state = createVehicleState(def, { x: s.x + Math.cos(s.heading) * lanes[1]!.offsetM, y: s.y + def.cogHeightM + ROAD_SURFACE_RISE_M, z: s.z - Math.sin(s.heading) * lanes[1]!.offsetM });
    state.heading = s.heading;
    if (def.propulsion === 'electric') state.batteryKwh = def.batteryCapacityKwh * .12; else state.fuelL = def.fuelCapacityL * .12;
    const world = await PhysicsWorld.create(surface, null, state); worlds.push(world);
    const pilot = new Autopilot();
    let progressM = 300, calledAtM: number | null = null, minSpeedWhileLinked = Infinity, maxSpeedWhileLinked = 0, lateralLinked = 0, stopped = false;
    const phases = new Set<string>(), notices: string[] = [];
    for (let tick = 0; tick < 120 * 240 && progressM < 8800 && !state.destroyed; tick++) {
      const elapsedS = tick * dt, p = route.project(state.position.x, state.position.z, progressM, 50);
      const step = pilot.step(state, route, { progressM, endM: route.length, elapsedS, obstacles: [], divided: true, stations: [station], supportTruck: true });
      if (step.notice) notices.push(step.notice);
      if (step.serviceRequest && requestService(state, step.serviceRequest) && calledAtM === null) calledAtM = progressM;
      if (step.pit === 'stopped') stopped = true;
      const partner = advanceSupportTruck(state, route, p.chainage, p.lateral, [], dt);
      const active = ['requested', 'approaching', 'connecting', 'transferring'].includes(state.service.phase);
      world.step(step.input, active ? { service: state.service.mode === 'mobile' ? partner : { partnerPresent: false, resource: state.service.resource, relativeSpeedMps: 0, distanceM: 0, atStation: false } } : {});
      phases.add(`${state.service.mode}:${state.service.phase}`);
      if (state.service.phase === 'transferring') { minSpeedWhileLinked = Math.min(minSpeedWhileLinked, state.speedMps); maxSpeedWhileLinked = Math.max(maxSpeedWhileLinked, state.speedMps); lateralLinked = p.lateral; }
      progressM = route.project(state.position.x, state.position.z, progressM, 50).chainage;
      if (state.service.phase === 'complete' && progressM > (calledAtM ?? Infinity) + 200 && state.speedMps > 40) break;
    }
    const left = def.propulsion === 'electric' ? state.batteryKwh / def.batteryCapacityKwh : state.fuelL / def.fuelCapacityL;
    const run = { calledAtM, phases: [...phases], minSpeedWhileLinked, maxSpeedWhileLinked, left, progressM, impacts: world.impactCount, notices };
    expect(state.destroyed, JSON.stringify(run)).toBe(false); expect(world.impactCount).toBe(0);
    expect(calledAtM, JSON.stringify(run)).not.toBeNull();
    expect(run.phases).toEqual(expect.arrayContaining(['mobile:connecting', 'mobile:transferring', 'mobile:complete']));
    expect(left).toBeGreaterThan(.97); expect(stopped).toBe(false);
    // On the move at about the truck's pace, in the slow lane, with the truck on its left.
    expect(minSpeedWhileLinked).toBeGreaterThan(SUPPORT_TRUCK.adviseSpeedMps - 4); expect(maxSpeedWhileLinked).toBeLessThan(SUPPORT_TRUCK.topSpeedMps);
    expect(Math.abs(lateralLinked - lanes[0]!.offsetM)).toBeLessThan(.6);
    expect(notices.some(n => /calls the (refuelling|charging) truck/.test(n))).toBe(true);
    // Back up to pace afterwards.
    expect(state.speedMps).toBeGreaterThan(40);
  }, 120_000);

  it('goes back to stopping at a station after the truck has failed twice', async () => {
    const route = road({ width: 9.2 }), state = createVehicleState('atlas-v16'), pilot = new Autopilot();
    state.fuelL = 9;
    const s = route.sample(3000); state.position = { x: s.x, y: s.y + 1, z: s.z }; state.heading = s.heading; state.speedMps = 25;
    const context = { progressM: 3000, endM: route.length, elapsedS: 0, obstacles: [], divided: true, stations: [station], supportTruck: true };
    for (let failure = 0; failure < 2; failure++) {
      let asked = false;
      for (let t = 0; t < 10 && !asked; t += dt) { context.elapsedS += dt; asked = pilot.step(state, route, context).serviceRequest === 'mobile'; }
      expect(asked).toBe(true);
      requestService(state, 'mobile'); pilot.step(state, route, context);
      state.service.phase = 'transferring'; pilot.step(state, route, context);
      cancelService(state, 'The service truck lost the link.'); pilot.step(state, route, context);
      state.service.cooldownS = 0;
    }
    expect(pilot.pit.truckUsable()).toBe(false);
    let planned = null as string | null;
    for (let t = 0; t < 1 && !planned; t += dt) { context.elapsedS += dt; planned = pilot.step(state, route, context).pitStationId; }
    expect(planned).toBe('test-stop');
  });
});

describe('G03/G28 fuel stops sit on their road', () => {
  const station: FuelStation = { id: 'slope', chainageM: 1500, exit: '', place: 'Slope', services: ['fuel'], status: 'modelled', evidence: 'test fixture' };
  it('lays the forecourt along a 5% grade at road height and tilts the islands and canopy with it', () => {
    const route = road({ grade: .05, lengthM: 3000, width: 9.2 }), engine = new NullEngine(), scene = new Scene(engine), root = new TransformNode('root', scene);
    try {
      const built = buildFuelStations(scene, route, [station], root);
      for (const dz of [-37, -20, 0, 20, 37]) {
        const r = route.sample(1500 + dz), row = forecourtSection(route, false, 1500 + dz);
        expect(row.inner.y).toBeCloseTo(r.y + ROAD_SURFACE_RISE_M + .03, 4);
        expect(route.project(row.inner.x, row.inner.z, 1500 + dz, 20).lateral).toBeCloseTo(crossSection(9.2).pavedRightM, 2);
      }
      const slab = scene.getMeshByName('fuel-station-slope-forecourt')!;
      slab.computeWorldMatrix(true);
      const box = slab.getBoundingInfo().boundingBox;
      expect(box.maximumWorld.y - box.minimumWorld.y).toBeGreaterThan(3.5);
      // An island's far end is higher than its near end by the grade over its 16 m.
      const island = scene.getMeshByName('fuel-station-slope-island-3.2')!;
      const m = island.computeWorldMatrix(true), ahead = Vector3.TransformCoordinates(new Vector3(0, 0, 8), m), behind = Vector3.TransformCoordinates(new Vector3(0, 0, -8), m);
      expect(ahead.y - behind.y).toBeCloseTo(16 * .05 / Math.hypot(1, .05) * Math.hypot(1, .05), 1);
      // Electric-only parts are left out of a fuel-only stop; the sign stands at its own place on the road.
      expect(scene.getMeshByName('fuel-station-slope-charger--14')).toBeNull();
      const post = built.solids.find(solid => solid.name === 'fuel-station-slope-sign-post-1')!, sign = route.project(post.center.x, post.center.z, 1380, 30);
      expect(sign.chainage).toBeCloseTo(1380, 0); expect(post.center.y - 2.1 - ROAD_SURFACE_RISE_M).toBeCloseTo(route.sample(1380).y, 1);
      built.dispose();
    } finally { scene.dispose(); engine.dispose(); }
  });

  it('keeps roadside trees and buildings off a station\'s ground only', () => {
    const route = { id: 'nrn-bc-hope-offline-v1', undivided: false, sample: () => ({ width: 9.2 }) };
    const c = crossSection(9.2);
    expect(onStationGround(route, 58000, c.vergeRightM + 10)).toBe(true);
    expect(onStationGround(route, 58000 - 120, c.vergeRightM + 1.5)).toBe(true);
    expect(onStationGround(route, 58000, -c.vergeRightM - 10)).toBe(false);
    expect(onStationGround(route, 58000, c.vergeRightM + 40)).toBe(false);
    expect(onStationGround(route, 58300, c.vergeRightM + 10)).toBe(false);
  });

  it('gives the truck the lanes of its own carriageway and the outside shoulder', () => {
    const divided = supportTruckRoad(road({ width: 11 }), 500, 1.8);
    expect(divided.leftLimitM).toBeLessThan(0); expect(divided.rightLimitM).toBeGreaterThan(crossSection(11).pavedRightM);
  });
});
