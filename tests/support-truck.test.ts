import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Autopilot, autopilotLanes } from '../src/ai/autopilot';
import { PhysicsWorld } from '../src/app/physics-world';
import { advanceSupportTruck, placeSupportTruck, supportTruckHud, supportTruckRoad } from '../src/app/support-truck';
import { buildFuelStations, forecourtSection } from '../src/render/fuel-stations';
import { createCarVisual } from '../src/render/car';
import { carFiller } from '../src/render/car-filler';
import { captureVehiclePresentation, replayVehicleState } from '../src/render/replay-vehicle';
import { NOZZLE, SupportTruckVisual } from '../src/render/support-truck';
import { importReplay, sampleReplay, type ReplayData, type ReplayFrame } from '../src/race/replay';
import { createWeather } from '../src/race/weather';
import { cancelService, createVehicleState, getVehicleDefinition, requestService, stepService, stepSupportTruck, SUPPORT_TRUCK, supportTruckSide, supportTruckVisible, validateVehicleState, VEHICLE_FIXED_DT as dt, VEHICLES, type VehicleState } from '../src/vehicles';
import { crossSection } from '../src/world/carriageway';
import { onStationGround, type FuelStation } from '../src/world/fuel-stations';
import { LocalFrame, geodesicDistance } from '../src/world/geodesy';
import { buildRoadStrip, buildRoadSurface, roadRows, ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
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
    // The game calls it the support truck, and calls the place a fuel stop, everywhere the player can read them.
    expect(car.service.reason).toBe(`The support truck could not reach you. Slow below ${Math.round(SUPPORT_TRUCK.topSpeedMps * 3.6)} km/h and call it again, or pull in at a fuel stop.`);
  });

  it('names the support truck and a fuel stop when the link is lost or the call gives up', () => {
    const stranded = createVehicleState('atlas-v16'); stranded.fuelL = 20;
    requestService(stranded, 'stationary');
    stepService(stranded, {}, 1);
    stepService(stranded, {}, 91);
    expect(stranded.service.phase).toBe('cancelled');
    expect(stranded.service.reason).toBe('Support unavailable. Pull in at a fuel stop or restore your checkpoint.');
    const car = createVehicleState('atlas-v16'); car.fuelL = 10;
    requestService(car, 'mobile');
    const beside = (distanceM: number) => ({ service: { partnerPresent: true, resource: 'fuel' as const, relativeSpeedMps: 0, distanceM, atStation: false } });
    stepService(car, beside(2), dt);
    expect(car.service.phase).toBe('connecting');
    stepService(car, beside(12), dt);
    expect(car.service.phase).toBe('cancelled');
    expect(car.service.reason).toBe('The support truck lost the link. Call it again when ready.');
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

/** A curving road with its own rises, dips and crossfall as the streamed road has, and the truck driven along it. */
function hillRoad(): WorldRoute {
  const origin = { lat: 49.3, lon: -123.1, height: 0 }, frame = new LocalFrame(origin), points: RouteCoordinate[] = [];
  let chainage = 0, x = 0, y = 0, z = 0, heading = 0;
  for (let i = 0; i <= 160; i++) {
    const geo = frame.toGlobal({ x, y, z });
    if (points.length) chainage += geodesicDistance(points.at(-1)!, geo);
    points.push({ ...geo, chainage, width: 14, sourceId: 'synthetic-truck-fixture' });
    // Straight, then bends of 90 m radius either way, over grades of up to 12 %.
    heading += i > 30 ? Math.sin(i / 14) * 5 / 90 : 0; x += Math.sin(heading) * 5; z += Math.cos(heading) * 5; y += Math.sin(i / 11) * .12 * 5;
  }
  return new WorldRoute({ schemaVersion: 1, id: 'synthetic-hills', title: 'Synthetic hills', fullRouteComplete: false, elevationStatus: 'synthetic test fixture', sourceIds: ['synthetic-truck-fixture'], origin, points });
}
const turn = (q: { x: number; y: number; z: number; w: number }, v: Vector3) => v.applyRotationQuaternion(new Quaternion(q.x, q.y, q.z, q.w));

describe('G28 the refuelling truck stands on the road', () => {
  it('keeps all six wheels on a road that climbs, falls, bends and leans, and moves smoothly', async () => {
    const route = hillRoad(), rows = roadRows(route), lean = rows.map((_, i) => .06 * Math.sin(i / 9)), car = createVehicleState('atlas-v16', { x: 0, y: 50, z: -40 });
    const strip = buildRoadStrip(rows, ROAD_SURFACE_RISE_M, lean), world = await PhysicsWorld.create({ positions: new Float32Array(strip.positions), indices: new Uint32Array(strip.indices) }, null, car);
    try {
      world.step({ throttle: 0, brake: 0, steer: 0 }, {}, dt);
      const ground = (x: number, z: number, y: number) => world.roadHeightAt(x, z, y);
      const worst = { gap: 0, flat: 0, turn: 0, jump: 0 }; let before: Quaternion | null = null, at: Vector3 | null = null, pitch = 0, roll = 0;
      for (let m = 20; m < route.length - 20; m += 25 * dt) {
        car.service.truck = { gapM: 0, speedMps: 25, side: -1, lateralM: -1.6, x: 0, y: 0, z: 0, heading: 0, boom: 0 };
        placeSupportTruck(car, route, m, ground);
        const t = car.service.truck, q = t.rotation!, up = turn(q, Vector3.Up()), origin = new Vector3(t.x, t.y, t.z), level = route.sample(m).y + ROAD_SURFACE_RISE_M;
        SUPPORT_TRUCK.axlesM.forEach((z, axle) => [-1, 1].forEach((side, i) => {
          const foot = origin.add(turn(q, new Vector3(side * SUPPORT_TRUCK.halfTrackM, t.wheels![axle * 2 + i]!, z))), road = ground(foot.x, foot.z, foot.y)!;
          worst.gap = Math.max(worst.gap, Math.abs(foot.y - road)); worst.flat = Math.max(worst.flat, Math.abs(level - road));
        }));
        const now = new Quaternion(q.x, q.y, q.z, q.w);
        if (before) { worst.turn = Math.max(worst.turn, 2 * Math.acos(Math.min(1, Math.abs(Quaternion.Dot(before, now))))); worst.jump = Math.max(worst.jump, Vector3.Distance(origin, at!)); }
        before = now; at = origin; pitch = Math.max(pitch, Math.abs(turn(q, Vector3.Forward()).y)); roll = Math.max(roll, Math.abs(turn(q, Vector3.Right()).y)); expect(up.y).toBeGreaterThan(.98);
      }
      // Standing level as it did before, a wheel would have been up to half a metre off this road.
      expect(worst.flat).toBeGreaterThan(.35); expect(pitch).toBeGreaterThan(.1); expect(roll).toBeGreaterThan(.05);
      expect(worst.gap).toBeLessThan(.01);
      // Between two physics steps (1/120 s at 25 m/s, 21 cm) it goes no further than that and turns less than half a degree.
      expect(worst.jump).toBeLessThan(.24); expect(worst.turn).toBeLessThan(.0087);
    } finally { world.dispose(); }
  });

  it('follows the road without a loaded surface, and over a crack in it stands as high as beside it', () => {
    const route = road({ grade: .1 }), car = createVehicleState('atlas-v16');
    car.service.truck = { gapM: 0, speedMps: 0, side: -1, lateralM: 0, x: 0, y: 0, z: 0, heading: 0, boom: 0 };
    placeSupportTruck(car, route, 1000);
    expect(turn(car.service.truck.rotation!, Vector3.Forward()).y).toBeCloseTo(Math.sin(Math.atan(.1)), 3);
    for (const hole of [undefined, -.4, .6]) { let asked = 0; placeSupportTruck(car, route, 1000, (_x, _z, y) => asked++ === 2 ? hole === undefined ? hole : y + hole : y + .15);
    expect(car.service.truck.y).toBeCloseTo(route.sample(1000).y + ROAD_SURFACE_RISE_M + .15, 2); expect(turn(car.service.truck.rotation!, Vector3.Right()).y).toBeCloseTo(0, 3); }
  });
});

describe('G28 the nozzle goes into the car', () => {
  // The player's car paints its instruments on a canvas, which Node has none of.
  beforeAll(() => { const context = new Proxy({}, { get: () => () => undefined, set: () => true }); vi.stubGlobal('OffscreenCanvas', class { constructor(readonly width: number, readonly height: number) {} getContext() { return context; } }); });
  afterAll(() => { vi.unstubAllGlobals(); });
  function serviceView(carId: string) {
    const engine = new NullEngine(), scene = new Scene(engine), visual = new SupportTruckVisual(scene), rig = createCarVisual(scene, getVehicleDefinition(carId), true);
    return { scene, visual, rig, dispose() {
      visual.dispose(); rig.dispose();
      const left = scene.meshes.length + scene.materials.length + scene.transformNodes.length;
      scene.dispose(); engine.dispose();
      return left;
    } };
  }
  /** A car and the truck beside it, drawn: the nozzle's tip and the arm against the car's own body. */
  function drawn(carId: string, side: -1 | 1, change: { gapM?: number; acrossM?: number; boom?: number; pitch?: number; damage?: number } = {}, shared?: ReturnType<typeof serviceView>) {
    const car = createVehicleState(carId), def = getVehicleDefinition(carId), view = shared ?? serviceView(carId), { scene, visual, rig } = view;
    car.position = { x: 40, y: 7 + def.cogHeightM, z: -30 }; car.heading = .6;
    const q = Quaternion.RotationYawPitchRoll(.6, change.pitch ?? 0, (change.pitch ?? 0) / 2); car.rotation = { x: q.x, y: q.y, z: q.z, w: q.w };
    if (change.damage) { car.damage.body = change.damage; car.damage.wheels.rearLeft = car.damage.wheels.rearRight = change.damage; }
    const across = side * (change.acrossM ?? SUPPORT_TRUCK.besideM), gap = change.gapM ?? 0;
    car.service = { ...car.service, phase: 'transferring', resource: def.propulsion === 'electric' ? 'electric' : 'fuel', truck: { gapM: gap, speedMps: 25, side, lateralM: 0, heading: .6, boom: change.boom ?? 1,
      x: 40 + Math.cos(.6) * across + Math.sin(.6) * gap, y: 7, z: -30 - Math.sin(.6) * across + Math.cos(.6) * gap, rotation: { x: 0, y: Math.sin(.3), z: 0, w: Math.cos(.3) } } };
    rig.root.position.set(car.position.x, car.position.y, car.position.z); rig.root.rotationQuaternion = q; rig.update(car); rig.setFiller!(side, 1);
    visual.update(car, { x: 0, y: 0, z: 0 }, 0, false);
    const toCar = Matrix.Invert(rig.root.computeWorldMatrix(true)), node = (name: string) => { const n = scene.getNodeByName(name) as TransformNode; n.computeWorldMatrix(true); return n; };
    const point = (name: string, at = Vector3.Zero()) => Vector3.TransformCoordinates(Vector3.TransformCoordinates(at, node(name).getWorldMatrix()), toCar);
    for (const name of ['service-truck-arm', 'service-truck-arm-upper', 'service-truck-arm-forearm', 'service-truck-nozzle', 'open-filler']) scene.getTransformNodesById(name).forEach(n => n.computeWorldMatrix(true));
    const filler = carFiller(def, side, car.damage), tip = point('service-truck-nozzle-tip'), wrist = point('service-truck-nozzle'), elbow = point('service-truck-arm-forearm'), shoulder = point('service-truck-arm-upper'), slide = point('service-truck-boom-arm', new Vector3(.5, 0, 0));
    const body = scene.getMeshByName('sculpted-body') as Mesh, p = body.getVerticesData(VertexBuffer.PositionKind)!, order = body.getIndices()!;
    /** The body's highest skin at a place in the car's frame. */
    const skin = (x: number, z: number) => { let top = -Infinity; for (let i = 0; i < order.length; i += 3) { const [a, b, c] = [order[i]! * 3, order[i + 1]! * 3, order[i + 2]! * 3] as const, bx = p[b]! - p[a]!, bz = p[b + 2]! - p[a + 2]!, cx = p[c]! - p[a]!, cz = p[c + 2]! - p[a + 2]!, area = bx * cz - bz * cx; if (Math.abs(area) < 1e-12) continue; const u = ((x - p[a]!) * cz - (z - p[a + 2]!) * cx) / area, v = (bx * (z - p[a + 2]!) - bz * (x - p[a]!)) / area; if (u >= 0 && v >= 0 && u + v <= 1) top = Math.max(top, p[a + 1]! + u * (p[b + 1]! - p[a + 1]!) + v * (p[c + 1]! - p[a + 1]!)); } return top; };
    /** Least room between the arm (its middle line, less its radius) and the bodywork, away from the opening itself. */
    let clear = Infinity;
    for (const [from, to, radius] of [[shoulder, elbow, .055], [elbow, wrist, .046], [wrist, Vector3.Lerp(wrist, tip, .5), .042]] as const) for (let i = 0; i <= 12; i++) { const at = Vector3.Lerp(from, to, i / 12), top = skin(at.x, at.z); if (Number.isFinite(top)) clear = Math.min(clear, at.y - top - radius); }
    const out = tip.subtract(filler.position), depth = -Vector3.Dot(out, filler.axis), aside = out.add(filler.axis.scale(depth)).length();
    const result = { depth, aside, clear, skinAtFiller: skin(filler.position.x, filler.position.z) - filler.position.y, under: skin(tip.x, tip.z) - tip.y, slideToWrist: Vector3.Distance(slide, wrist), outside: side * wrist.x - def.widthM * .3 };
    return { ...result, left: shared ? undefined : view.dispose() };
  }
  const cars = VEHICLES.map(def => def.id);
  it.each(cars.flatMap(id => [[id, -1], [id, 1]] as [string, -1 | 1][]))('of %s on side %i: %# the tip is 7 cm in, in the middle of the opening, and the arm clears the body', (id, side) => {
    // One scene for this car and side: seven changes drawn in it rather than seven scenes built and thrown away,
    // which is what ran a small machine out of memory.
    const view = serviceView(id);
    try {
      for (const change of [{}, { gapM: 3 }, { gapM: -3 }, { acrossM: 2.6 }, { acrossM: 4.2, gapM: 1.5 }, { pitch: .07 }, { damage: .7 }]) {
        const r = drawn(id, side, change, view), says = JSON.stringify({ id, side, change, r });
        expect(r.depth, says).toBeCloseTo(NOZZLE.insertedM, 3); expect(r.aside, says).toBeLessThan(.002);
        expect(Math.abs(r.skinAtFiller), says).toBeLessThan(.004); expect(r.under, says).toBeGreaterThan(.05); expect(r.clear, says).toBeGreaterThan(.03);
        expect(r.slideToWrist, says).toBeLessThan(.001); expect(r.left, says).toBeUndefined();
      }
    } finally {
      expect(view.dispose()).toBe(0);
    }
  });
  it('lines up outside the car, goes straight in, and comes straight out again', () => {
    for (const side of [-1, 1] as const) {
      // Exercise the same rig through the whole sweep, as during a drive.
      const view = serviceView('northstar-rs');
      const pose = (boom: number) => drawn('northstar-rs', side, { boom }, view);
      try {
        let deepest = -Infinity;
        for (let boom = SUPPORT_TRUCK.boomAlignedAt; boom <= 1.0001; boom += .05) { const r = pose(Math.min(1, boom)); expect(r.aside).toBeLessThan(.002); expect(r.depth).toBeGreaterThanOrEqual(deepest); deepest = r.depth; }
        expect(pose(SUPPORT_TRUCK.boomAlignedAt).depth).toBeCloseTo(-NOZZLE.lineUpM, 3);
        for (let boom = 0; boom < SUPPORT_TRUCK.boomAlignedAt; boom += .07) { const r = pose(boom); expect(r.depth, String(boom)).toBeLessThan(-NOZZLE.lineUpM * .9); expect(r.clear, String(boom)).toBeGreaterThan(.05); }
      } finally {
        expect(view.dispose()).toBe(0);
      }
    }
  });
  it('waits for the nozzle before any fuel flows, and holds beside the car until it is out', () => {
    const car = createVehicleState('atlas-v16'); car.fuelL = 10; requestService(car, 'mobile');
    let connectedGap = NaN, wasFuel = car.fuelL;
    for (let t = 0; t < 120 && car.service.deliveredL < 20; t += dt) {
      car.speedMps = 24; stepService(car, { service: stepSupportTruck(car, ROAD, dt) }, dt);
      if (car.service.phase === 'connecting' && Number.isNaN(connectedGap)) connectedGap = Math.abs(car.service.truck!.gapM);
      if (car.fuelL > wasFuel) expect(car.service.truck!.boom).toBe(1);
      wasFuel = car.fuelL;
    }
    expect(connectedGap).toBeLessThanOrEqual(SUPPORT_TRUCK.boomReachM); expect(car.service.deliveredL).toBeGreaterThanOrEqual(20);
    cancelService(car);
    let clearedAt = Infinity;
    for (let t = 0; t < 30 && car.service.truck; t += dt) { stepSupportTruck(car, ROAD, dt); const truck = car.service.truck; if (!truck) break; if (truck.boom > SUPPORT_TRUCK.boomAlignedAt / 2) expect(Math.abs(truck.gapM)).toBeLessThan(1); else clearedAt = Math.min(clearedAt, t); }
    expect(clearedAt).toBeLessThan(SUPPORT_TRUCK.boomS); expect(car.service.truck).toBeUndefined();
  });
  it('leaves the car at once when it drives away, and never pumps while the two are apart', () => {
    const car = createVehicleState('atlas-v16'); car.fuelL = 10; car.speedMps = 24; requestService(car, 'mobile');
    for (let t = 0; t < 60 && !(car.service.deliveredL > 5); t += dt) stepService(car, { service: stepSupportTruck(car, ROAD, dt) }, dt);
    // Just too fast for the truck: it falls back slowly.
    let apart = false;
    for (let t = 0; t < 40 && car.service.phase === 'transferring'; t += dt) { car.speedMps = Math.min(SUPPORT_TRUCK.topSpeedMps + .8, car.speedMps + 1.5 * dt); const fuel = car.fuelL; stepService(car, { service: stepSupportTruck(car, ROAD, dt) }, dt); const truck = car.service.truck!; if (car.service.phase === 'transferring' && Math.abs(truck.gapM) > SUPPORT_TRUCK.boomReleaseM + .1) { apart = true; expect(truck.boom).toBeLessThan(1); expect(car.fuelL).toBe(fuel); expect(supportTruckHud(car, .5)).toBe('TRUCK · HOSE CONNECTING'); } }
    expect(apart).toBe(true); expect(car.service.phase).toBe('cancelled');
  });
  it('stays the same between two frames of a replay, and draws a truck saved before it had a tilt', () => {
    const at = (timeS: number, x: number, truck: object | undefined): ReplayFrame => { const car = createVehicleState('atlas-v16', { x, y: 1, z: 0 }); return { timeS, worldUtcMs: 0, progressM: 0, events: [], weather: createWeather(1, 'summer'), vehicles: [{ id: 'player', carId: 'atlas-v16', x, y: 1, z: 0, heading: 0, speedMps: 20, steer: 0, wheelAngle: 0, damage: 0, presentation: captureVehiclePresentation({ ...car, service: { ...car.service, phase: 'transferring', truck: truck as never } }) }] }; };
    const old = { gapM: 0, speedMps: 20, side: -1, lateralM: 0, x: -3.4, y: 0, z: 0, heading: 0, boom: .5 }, data = { version: 1, datasetId: 'd', routeHash: 'h', sampleHz: 10, capacity: 10, frames: [] as ReplayFrame[] } satisfies ReplayData;
    const full = { ...old, rotation: { x: 0, y: 0, z: 0, w: 1 }, wheels: [0, 0, 0, 0, 0, 0], yawRad: 0, rolledM: .4 };
    data.frames.push(at(0, 0, full), at(.1, 2, { ...full, x: -1.4, boom: 1, rolledM: 2.4 }));
    const mid = importReplay(JSON.stringify(data), 'd', 'h'), sampled = sampleReplay(mid, .05)!.vehicles[0]!, truck = replayVehicleState(sampled).service.truck!;
    expect(truck.x - sampled.x).toBeCloseTo(-3.4, 6); expect(truck.boom).toBeCloseTo(.75, 6); expect(truck.rolledM).toBeCloseTo(1.4, 6);
    data.frames = [at(0, 0, old), at(.1, 2, { ...old, x: -1.4 })];
    const legacy = replayVehicleState(sampleReplay(importReplay(JSON.stringify(data), 'd', 'h'), .05)!.vehicles[0]!), engine = new NullEngine(), scene = new Scene(engine), visual = new SupportTruckVisual(scene);
    expect(legacy.service.truck).toMatchObject({ x: -2.4, boom: .5 }); visual.update(legacy, { x: 0, y: 0, z: 0 }, 0, false); expect(visual.root.isEnabled()).toBe(true);
    expect(validateVehicleState(legacy)).toBe(true); expect(validateVehicleState({ ...legacy, service: { ...legacy.service, truck: { ...legacy.service.truck!, rotation: { x: 0, y: 0, z: 0, w: 3 } } } })).toBe(false);
    // Shadows: the current generator holds its parts while it is out, and forgets them when it leaves.
    const casters = new Set<Mesh>(), shadow = { addShadowCaster: (m: Mesh) => casters.add(m), removeShadowCaster: (m: Mesh) => casters.delete(m) };
    visual.castShadows(shadow); expect(casters.size).toBeGreaterThan(8); delete legacy.service.truck; visual.update(legacy, { x: 0, y: 0, z: 0 }, 0, false); visual.castShadows(shadow); expect(casters.size).toBe(0);
    visual.dispose(); scene.dispose(); engine.dispose();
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
      // Lit as the road beside it is, and mid grey: as a plain material under the same sun it was pure white.
      const concrete = slab.material as PBRMaterial; expect(concrete).toBeInstanceOf(PBRMaterial); expect(concrete.albedoColor.g).toBeLessThan(.2); expect(concrete.albedoColor.g).toBeGreaterThan(.1);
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
    expect(onStationGround(route, 58500, c.vergeRightM + 10)).toBe(true);
    expect(onStationGround(route, 58500 - 120, c.vergeRightM + 1.5)).toBe(true);
    expect(onStationGround(route, 58500, -c.vergeRightM - 10)).toBe(false);
    expect(onStationGround(route, 58500, c.vergeRightM + 40)).toBe(false);
    expect(onStationGround(route, 58300, c.vergeRightM + 10)).toBe(false);
  });

  it('gives the truck the lanes of its own carriageway and the outside shoulder', () => {
    const divided = supportTruckRoad(road({ width: 11 }), 500, 1.8);
    expect(divided.leftLimitM).toBeLessThan(0); expect(divided.rightLimitM).toBeGreaterThan(crossSection(11).pavedRightM);
  });
});

describe('support truck at the limits of the loaded route',()=>{
  it('keeps an approaching truck outside the start and finish from materialising at a clamped endpoint',()=>{
    const route=road(),car=createVehicleState('atlas-v16');car.fuelL=10;
    expect(requestService(car,'mobile')).toBe(true);
    car.service.phase='approaching';
    advanceSupportTruck(car,route,0,ROAD.carLateralM,[],dt);
    const truck=car.service.truck!;
    truck.gapM=-20;truck.speedMps=0;
    const before=advanceSupportTruck(car,route,0,ROAD.carLateralM,[],dt);
    expect(truck.gapM).toBeLessThan(0);
    expect(before?.partnerPresent).toBe(false);
    expect(supportTruckVisible(car.service)).toBe(false);
    const along=advanceSupportTruck(car,route,100,ROAD.carLateralM,[],dt);
    expect(along?.partnerPresent).toBe(true);
    expect(supportTruckVisible(car.service)).toBe(true);
    truck.gapM=5;truck.speedMps=0;
    const past=advanceSupportTruck(car,route,route.length,ROAD.carLateralM,[],dt);
    expect(truck.gapM).toBeGreaterThan(0);
    expect(past?.partnerPresent).toBe(false);
    expect(supportTruckVisible(car.service)).toBe(false);
  });
});

it('removes both the real truck collider and render root when the logical truck passes an endpoint',async()=>{
 const route=road({lengthM:300}),car=createVehicleState('atlas-v16',{x:0,y:.7,z:0});car.fuelL=10;requestService(car,'mobile');car.service.phase='approaching';
 advanceSupportTruck(car,route,0,ROAD.carLateralM,[],dt);
 const truck=car.service.truck!;truck.gapM=-20;
 const world=await PhysicsWorld.create({positions:new Float32Array([-500,0,-500,500,0,-500,-500,0,500,500,0,500]),indices:new Uint32Array([0,2,1,1,2,3])},null,car);
 const engine=new NullEngine(),scene=new Scene(engine),visual=new SupportTruckVisual(scene);
 const update=(at:number)=>{placeSupportTruck(car,route,at);world.truck.update(car);visual.update(car,{x:0,y:0,z:0},0,true);};
 try{
  update(0);
  expect(world.truck.present).toBe(false);expect(visual.root.isEnabled()).toBe(false);
  expect(validateVehicleState(structuredClone(car))).toBe(true);
  const bad=structuredClone(car);Object.assign(bad.service.truck!,{outsideRoute:'true'});expect(validateVehicleState(bad)).toBe(false);
  update(100);
  expect(world.truck.present).toBe(true);expect(visual.root.isEnabled()).toBe(true);
  expect(truck).not.toHaveProperty('outsideRoute');
  truck.gapM=5;update(route.length);
  expect(world.truck.present).toBe(false);expect(visual.root.isEnabled()).toBe(false);
 }finally{visual.dispose();scene.dispose();engine.dispose();world.dispose();}
});
