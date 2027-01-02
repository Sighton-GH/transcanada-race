import { SeatMotion } from '../src/vehicles/handling';
import { SupportTruckVisual } from '../src/render/support-truck';
import { RoadScenesVisual } from '../src/render/road-scenes';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { ChaseFollow } from '../src/render/chase-camera';
import { MouseLook } from '../src/render/mouse-look';
import { GameRenderer, type CameraMode } from '../src/render/renderer';
import { MENU_CAMERA, menuCameraArcRadians, solveGarageCameraPose, solveMenuCameraPose } from '../src/render/menu-camera';
import { defaultSettings } from '../src/app/settings';
import { createCampaign } from '../src/race/campaign';
import { createVehicleState, VEHICLES } from '../src/vehicles';
import { WorldRoute } from '../src/world/route';
import { readFileSync } from 'node:fs';
import { atmosphereStub } from './support/atmosphere-stub';

const fixtures: { scene: Scene; engine: NullEngine }[] = [];
function vector(input: { x: number; y: number; z: number }) { return new Vector3(input.x, input.y, input.z); }
function headingFrame(heading: number) {
  return { forward: new Vector3(Math.sin(heading), 0, Math.cos(heading)), right: new Vector3(Math.cos(heading), 0, -Math.sin(heading)) };
}
function projectPixelFraction(point: Vector3, eye: Vector3, target: Vector3) {
  const view = Matrix.LookAtLH(eye, target, Vector3.Up());
  const projection = Matrix.PerspectiveFovLH(.8, 1440 / 900, .1, 20000);
  const clip = Vector3.TransformCoordinates(point, view.multiply(projection));
  return { x: (clip.x + 1) / 2, y: (1 - clip.y) / 2, depth: clip.z };
}
function rendererFixture(reducedMotion: boolean) {
  const engine = new NullEngine({ renderWidth: 64, renderHeight: 64, textureSize: 64, deterministicLockstep: true, lockstepMaxSteps: 4 });
  const scene = new Scene(engine);
  const camera = new FreeCamera('driving-camera', new Vector3(0, 3, -8), scene);
  const orbit = new ArcRotateCamera('showroom-photo-camera', -2, 1.15, 8, new Vector3(0, 1, 0), scene);
  let attachCount = 0, detachCount = 0;
  orbit.attachControl = (() => { attachCount++; }) as typeof orbit.attachControl;
  orbit.detachControl = (() => { detachCount++; }) as typeof orbit.detachControl;
  const settings = { ...defaultSettings(), quality: 'Minimum' as const, reducedMotion };
  const root = new TransformNode('player-rig', scene);
  const sky = new Mesh('sky', scene); Object.assign(sky, { material: { emissiveColor: Color3.White() } });
  const water = new Mesh('water', scene), tree = new Mesh('tree', scene);
  const drawTrace: { mode: CameraMode; cpuMs: number; atMs: number }[] = [];
  const canvas = { getContext: vi.fn(), toBlob: vi.fn(), width: 64, height: 64 } as unknown as HTMLCanvasElement;
  const renderer = Object.create(GameRenderer.prototype) as GameRenderer;
  Object.assign(renderer, { seatMotion: new SeatMotion(),
    look: new MouseLook(), stopLook: () => undefined, chase: new ChaseFollow(), chaseOffset: Vector3.Zero(), presenter: null, sunward: new Vector3(.4, .8, .2),
    engine, scene, camera, orbit, canvas, api: 'WebGL 2', fallbackReason: '', settings, mode: 'chase',
    route: { sample: (chainage: number) => ({ x: 0, y: 0, z: chainage, lat: 49.37, lon: -123.27, height: 0, chainage, width: 8, sourceId: 'menu-camera-fixture', structure: 'road' as const, heading: 0, grade: 0 }) },
    origin: Vector3.Zero(),
    player: { root, cockpitEye: new Vector3(0, .7, 0), meshes: [], update: vi.fn(), setWeather: vi.fn(), dispose: vi.fn() },
    world: { snow: { amount: 0 }, root: new TransformNode('world', scene), water, trees: [tree], update: vi.fn(), setAmbience: vi.fn(), originMoved: vi.fn(), dispose: vi.fn() },
    weather: { update: vi.fn(), setAmbience: vi.fn(), originMoved: vi.fn(), dispose: vi.fn() }, sky,
    ...atmosphereStub(), aircraftLight: { intensity: 0 },
    supportTruck: new SupportTruckVisual(scene), roadScenes: new RoadScenesVisual(scene, null as unknown as WorldRoute),
    npc: new Map(), aircraft: new Map(), visualStates: new Map(), physicalStates: new Map(), worldActors: { ground: new Map(), helicopter: null },
    preparedActorRunId: null, preparedActorIds: new Set<string>(), preparedActorBudget: null,
    frameQueue: null, preparationAbort: new AbortController(), warming: false, profiling: false, warmupTask: null, actorCompilation: null, resizePending: false,
    captureRequested: false, replayFrame: null, drawTrace, lastLightTime: -Infinity, lastScale: 1,
    seaTime: 0, weatherRain: 0, shadow: null, observer: { disconnect: vi.fn() },
    pendingVisualUpdate: null, disposed: false, menuMotionS: 0, menuOrbitRelease: null,
  });
  const state = createVehicleState(VEHICLES[0]!, { x: 2, y: .6, z: 0 });
  const campaign = createCampaign({ carId: state.definitionId, vehicleIds: VEHICLES.map(def => def.id), seed: 12 });
  campaign.paused = true;
  fixtures.push({ scene, engine });
  return { renderer, scene, orbit, state, campaign, drawTrace, attachCount: () => attachCount, detachCount: () => detachCount };
}
afterEach(() => {
  for (const { scene, engine } of fixtures.splice(0)) { scene.dispose(); engine.dispose(); }
  vi.restoreAllMocks();
});

describe('menu editorial camera geometry (G23; no geography or GPU-pixel claim)', () => {
  it.each([0, .73, -1.92, Math.PI])('keeps a rear-left three-quarter placement and forward road view at heading %s', heading => {
    const vehiclePosition = { x: 12.5, y: 3.2, z: -8.5 };
    const roadAhead = {
      x: vehiclePosition.x + Math.sin(heading) * MENU_CAMERA.roadLookaheadM,
      y: vehiclePosition.y + .4,
      z: vehiclePosition.z + Math.cos(heading) * MENU_CAMERA.roadLookaheadM,
    };
    const pose = solveMenuCameraPose({ vehiclePosition, heading, roadAhead, arcRadians: 0 });
    const vehicle = vector(vehiclePosition), offset = pose.position.subtract(vehicle), { forward, right } = headingFrame(heading);
    expect(Vector3.Dot(offset, forward)).toBeCloseTo(-MENU_CAMERA.rearDistanceM, 5);
    expect(Vector3.Dot(offset, right)).toBeCloseTo(-MENU_CAMERA.sideDistanceM, 5);
    expect(offset.y).toBeCloseTo(MENU_CAMERA.heightAboveVehicleM, 5);
    expect(pose.target.y).toBeCloseTo(roadAhead.y + MENU_CAMERA.targetHeightM, 6);
    const view = pose.target.subtract(pose.position).normalize(), toCar = vehicle.subtract(pose.position).normalize();
    expect(Vector3.Dot(view, forward)).toBeGreaterThan(.96);
    expect(Vector3.Dot(view, toCar)).toBeGreaterThan(.9);
    expect(pose.radius).toBeGreaterThan(15); expect(pose.radius).toBeLessThan(23);
    expect(pose.beta).toBeGreaterThan(1.25); expect(pose.beta).toBeLessThan(1.5);
  });

  it('frames every production start corner at reduced-motion start and both arc extremes', () => {
    const manifest = JSON.parse(readFileSync('public/world/route-manifest.json', 'utf8')) as { route: { url: string } };
    const route = new WorldRoute(JSON.parse(readFileSync('public' + manifest.route.url, 'utf8')));
    const start = route.sample(0), roadAhead = route.sample(MENU_CAMERA.roadLookaheadM), car = VEHICLES[0]!;
    const playerRightOffset = Math.min(2.2, start.width * .23);
    const vehiclePosition = {
      x: start.x + Math.cos(start.heading) * playerRightOffset,
      y: start.y + .12 + car.cogHeightM,
      z: start.z - Math.sin(start.heading) * playerRightOffset,
    };
    const centre = vector(vehiclePosition), { forward, right } = headingFrame(start.heading);
    const groundY = vehiclePosition.y - car.cogHeightM, roofY = groundY + car.heightM;
    const corners: Vector3[] = [];
    for (const y of [groundY, roofY]) for (const longitudinal of [-car.lengthM / 2, car.lengthM / 2]) for (const lateral of [-car.widthM / 2, car.widthM / 2]) {
      const point = centre.add(forward.scale(longitudinal)).add(right.scale(lateral)); point.y = y;
      corners.push(point);
    }
    expect(corners).toHaveLength(8);
    const extremes = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minDepth: Infinity };
    for (const arcRadians of [0, -MENU_CAMERA.arcHalfAngleRadians, MENU_CAMERA.arcHalfAngleRadians]) {
      const pose = solveMenuCameraPose({ vehiclePosition, heading: start.heading, roadAhead, arcRadians });
      const projected = corners.map(corner => projectPixelFraction(corner, pose.position, pose.target));
      extremes.minX = Math.min(extremes.minX, ...projected.map(pixel => pixel.x));
      extremes.maxX = Math.max(extremes.maxX, ...projected.map(pixel => pixel.x));
      extremes.minY = Math.min(extremes.minY, ...projected.map(pixel => pixel.y));
      extremes.maxY = Math.max(extremes.maxY, ...projected.map(pixel => pixel.y));
      extremes.minDepth = Math.min(extremes.minDepth, ...projected.map(pixel => pixel.depth));
    }
    expect(extremes.minDepth).toBeGreaterThan(0);
    expect(extremes.minX).toBeGreaterThanOrEqual(.05);
    expect(extremes.maxX).toBeLessThanOrEqual(.94);
    expect(extremes.minY).toBeGreaterThanOrEqual(.05);
    expect(extremes.maxY).toBeLessThanOrEqual(.87);
  });

  it('stands the upright garage camera inside the 28 m room and frames the car above the sheet', () => {
    // showroom.ts HALF_M: the room is 28 m square, so anything past 14 m from the car is outside it.
    const HALF_M = 14, sheetTop = 300 / 844;
    const car = VEHICLES[0]!;
    const vehiclePosition = { x: 12.5, y: 3.2 + car.cogHeightM, z: -8.5 };
    const centre = vector(vehiclePosition);
    const groundY = vehiclePosition.y - car.cogHeightM, roofY = groundY + car.heightM;
    const corners: Vector3[] = [];
    for (const y of [groundY, roofY]) for (const longitudinal of [-car.lengthM / 2, car.lengthM / 2]) for (const lateral of [-car.widthM / 2, car.widthM / 2]) {
      const point = centre.add(new Vector3(lateral, 0, longitudinal)); point.y = y; corners.push(point);
    }
    for (const arcRadians of [0, -MENU_CAMERA.arcHalfAngleRadians, MENU_CAMERA.arcHalfAngleRadians]) {
      const pose = solveGarageCameraPose({ vehiclePosition, heading: 0, arcRadians });
      const eye = pose.position;
      expect(Math.hypot(eye.x - vehiclePosition.x, eye.z - vehiclePosition.z)).toBeLessThan(HALF_M);
      expect(pose.radius).toBeLessThan(Math.hypot(HALF_M, HALF_M));
      // Every corner is in front of the camera, and the car sits in the strip the sheet leaves visible.
      for (const corner of corners) expect(Vector3.Dot(corner.subtract(eye), pose.target.subtract(eye))).toBeGreaterThan(0);
      const carCentre = projectPixelFraction(centre, eye, pose.target);
      // The verified 13.2 m pose puts the car's centre at 0.1999 of the screen height. The guard is that the car stays
      // in the strip the sheet leaves visible (below the top edge, above the sheet), not the old pose's arbitrary 0.2.
      expect(carCentre.y).toBeGreaterThan(.15);
      expect(carCentre.y).toBeLessThan(sheetTop);
    }
  });

  it('keeps alpha continuous when the camera offset crosses the negative X atan2 wrap', () => {
    const vehiclePosition = { x: 0, y: .5, z: 0 }, heading = .73, arcRadians = .04;
    const initial = solveMenuCameraPose({ vehiclePosition, heading, roadAhead: { x: 0, y: 0, z: 0 }, arcRadians });
    const before = solveMenuCameraPose({ vehiclePosition, heading, roadAhead: { x: initial.position.x + 5, y: 0, z: initial.position.z - .01 }, arcRadians });
    const after = solveMenuCameraPose({ vehiclePosition, heading, roadAhead: { x: initial.position.x + 5, y: 0, z: initial.position.z + .01 }, arcRadians });
    expect(before.position.subtract(before.target).z).toBeGreaterThan(0);
    expect(after.position.subtract(after.target).z).toBeLessThan(0);
    expect(before.position.subtract(before.target).x).toBeLessThan(0);
    expect(Math.abs(before.alpha - after.alpha)).toBeLessThan(.01);
  });

  it('converts the solved target, height and radius to the same actual ArcRotateCamera position', () => {
    const engine = new NullEngine(); const scene = new Scene(engine); fixtures.push({ scene, engine });
    const vehiclePosition = { x: 2, y: .6, z: 0 }, roadAhead = { x: 0, y: .2, z: MENU_CAMERA.roadLookaheadM };
    const solved = solveMenuCameraPose({ vehiclePosition, heading: 0, roadAhead, arcRadians: 0 });
    const orbit = new ArcRotateCamera('conversion-check', solved.alpha, solved.beta, solved.radius, solved.target.clone(), scene);
    orbit.getViewMatrix();
    expect(orbit.position.x).toBeCloseTo(solved.position.x, 5);
    expect(orbit.position.y).toBeCloseTo(solved.position.y, 5);
    expect(orbit.position.z).toBeCloseTo(solved.position.z, 5);
  });

  it('bounds the slow arc and makes reduced motion exactly static', () => {
    let largest = 0;
    for (const timeS of [0, 3, 7.2, 14.28, 28.6, 57.1, 250]) {
      const arc = menuCameraArcRadians(timeS, false); largest = Math.max(largest, Math.abs(arc));
      expect(Math.abs(arc)).toBeLessThanOrEqual(MENU_CAMERA.arcHalfAngleRadians + 1e-12);
    }
    expect(largest).toBeGreaterThan(.1);
    expect(menuCameraArcRadians(0, false)).toBe(0);
    for (const timeS of [0, 8, 100]) expect(menuCameraArcRadians(timeS, true)).toBe(0);
    const baseInput = { vehiclePosition: { x: 2, y: .6, z: 0 }, heading: 0, roadAhead: { x: 0, y: 0, z: MENU_CAMERA.roadLookaheadM } };
    const base = solveMenuCameraPose({ ...baseInput, arcRadians: 0 }), swung = solveMenuCameraPose({ ...baseInput, arcRadians: MENU_CAMERA.arcHalfAngleRadians });
    const horizontalOrbitDistance = Math.hypot(MENU_CAMERA.rearDistanceM, MENU_CAMERA.sideDistanceM);
    expect(Vector3.Distance(base.position, swung.position)).toBeGreaterThan(.2);
    expect(Vector3.Distance(base.position, swung.position)).toBeLessThan(horizontalOrbitDistance * MENU_CAMERA.arcHalfAngleRadians + 1e-9);
  });
});

describe('menu camera ownership and draw lifecycle', () => {
  it('uses bounded menu motion, restores photo/replay orbit state on exit, and records menu/photo draws separately', () => {
    const h = rendererFixture(false);
    h.renderer.setCamera('photo');
    h.orbit.alpha = .74; h.orbit.beta = 1.18; h.orbit.radius = 15.5; h.orbit.target.set(8, 2, -4);
    h.renderer.setCamera('menu');
    expect(h.scene.activeCamera).toBe(h.orbit);
    expect(h.attachCount()).toBe(1);
    h.renderer.update(h.state, h.campaign, 0);
    const baseAlpha = h.orbit.alpha, baseRadius = h.orbit.radius;
    for (let frame = 0; frame < 100; frame++) h.renderer.update(h.state, h.campaign, .1);
    expect(Math.abs(h.orbit.alpha - baseAlpha)).toBeGreaterThan(.01);
    expect(Math.abs(h.orbit.alpha - baseAlpha)).toBeLessThan(.35);
    expect(Math.abs(h.orbit.radius - baseRadius)).toBeLessThan(.8);
    expect(h.orbit.radius).toBeGreaterThan(15); expect(h.orbit.radius).toBeLessThan(23);
    expect(h.orbit.target.x).toBeCloseTo(0, 5);
    expect(h.orbit.target.z).toBeCloseTo(MENU_CAMERA.roadLookaheadM, 5);
    h.renderer.setCamera('menu');
    h.renderer.update(h.state, h.campaign, .1);
    expect(h.attachCount()).toBe(1);
    expect(h.renderer.render(16)).toBe(true);
    expect(h.drawTrace.at(-1)?.mode).toBe('menu');
    h.renderer.setCamera('photo');
    expect(h.orbit.alpha).toBeCloseTo(.74, 6);
    expect(h.orbit.beta).toBeCloseTo(1.18, 6);
    expect(h.orbit.radius).toBeCloseTo(15.5, 6);
    expect(h.orbit.target.x).toBeCloseTo(8, 6);
    expect(h.orbit.target.y).toBeCloseTo(2, 6);
    expect(h.orbit.target.z).toBeCloseTo(-4, 6);
    expect(h.attachCount()).toBe(2);
    h.renderer.update(h.state, h.campaign, 1 / 60);
    expect(h.orbit.alpha).toBeCloseTo(.74, 6);
    expect(h.orbit.radius).toBeCloseTo(15.5, 6);
    expect(h.orbit.target.x).toBeCloseTo(h.state.position.x, 5);
    expect(h.orbit.target.y).toBeCloseTo(h.state.position.y + .2, 5);
    expect(h.renderer.render(16)).toBe(true);
    expect(h.drawTrace.at(-1)?.mode).toBe('photo');
  });

  it('keeps the reduced-motion menu composition static across repeated updates and draws', () => {
    const h = rendererFixture(true);
    h.renderer.setCamera('menu');
    h.renderer.update(h.state, h.campaign, .1);
    const alpha = h.orbit.alpha, beta = h.orbit.beta, radius = h.orbit.radius, target = h.orbit.target.clone();
    for (let frame = 0; frame < 20; frame++) h.renderer.update(h.state, h.campaign, .1);
    expect(h.orbit.alpha).toBeCloseTo(alpha, 10);
    expect(h.orbit.beta).toBeCloseTo(beta, 10);
    expect(h.orbit.radius).toBeCloseTo(radius, 10);
    expect(h.orbit.target.x).toBeCloseTo(target.x, 10);
    expect(h.orbit.target.y).toBeCloseTo(target.y, 10);
    expect(h.orbit.target.z).toBeCloseTo(target.z, 10);
    expect(h.renderer.render(16)).toBe(true);
    expect(h.drawTrace.at(-1)?.mode).toBe('menu');
  });
});
