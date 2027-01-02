import { SeatMotion } from '../src/vehicles/handling';
import {drawLoadedMaterials} from '../src/render/prepare-passes';
import { SupportTruckVisual } from '../src/render/support-truck';
import { RoadScenesVisual } from '../src/render/road-scenes';
import type { WorldRoute } from '../src/world/route';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { MirrorTexture } from '@babylonjs/core/Materials/Textures/mirrorTexture';
import { CockpitMirrors, mirrorDimming } from '../src/render/cockpit-mirrors';
import { createCarVisual, type CarMirrorSurface } from '../src/render/car';
import { ChaseFollow } from '../src/render/chase-camera';
import { MouseLook } from '../src/render/mouse-look';
import { GameRenderer } from '../src/render/renderer';
import { ArrivalFrameGate } from '../src/ui/photo-options';
import { EyeAdaptation } from '../src/render/look/exposure';
import { defaultSettings } from '../src/app/settings';
import { createCampaign } from '../src/race/campaign';
import {skyUtcMs} from '../src/race/drive-look';
import {localClock,RouteClockCache} from '../src/world/time-zones';
import { createVehicleState, VEHICLES } from '../src/vehicles';
import { bladesFrom } from '../src/render/look/mirror-grass';
import { atmosphereStub } from './support/atmosphere-stub';

const fixtures: Array<{ scene: Scene; engine: NullEngine }> = [];

function fixture() {
  const engine = new NullEngine({ renderWidth: 128, renderHeight: 128, textureSize: 128, deterministicLockstep: true, lockstepMaxSteps: 4 });
  const context = { fillStyle: '', font: '', fillRect() {}, fillText() {}, clearRect() {} };
  engine.createCanvas = (width, height) => ({ width, height, getContext: () => context, remove() {} }) as unknown as ReturnType<NullEngine['createCanvas']>;
  const scene = new Scene(engine);
  fixtures.push({ scene, engine });
  return scene;
}

afterEach(() => {
  for (const { scene, engine } of fixtures.splice(0)) {
    scene.dispose();
    engine.dispose();
  }
});

interface TestMirror {
  mesh: Mesh;
  material: PBRMaterial;
  surface: CarMirrorSurface;
}

function makeMirror(scene: Scene, parent: TransformNode, name: string, normal = new Vector3(0, 0, -1), up = Vector3.Up()): TestMirror {
  const material = new PBRMaterial(`${name}-material`, scene);
  material.metallic = 1;
  material.roughness = .04;
  const mesh = MeshBuilder.CreatePlane(name, { width: .2, height: .07 }, scene);
  mesh.material = material;
  mesh.parent = parent;
  return { mesh, material, surface: { mesh, normal, up } };
}

function worldMatrix(node: TransformNode): Matrix {
  if (node.parent instanceof TransformNode) worldMatrix(node.parent);
  return node.computeWorldMatrix(true);
}

function expectVectorClose(actual: Vector3, expected: Vector3, epsilon = .0001): void {
  expect(Vector3.Distance(actual, expected), `expected [${actual.toString()}] to be near [${expected.toString()}]`).toBeLessThan(epsilon);
}

function rendererFixture() {
  const scene = fixture();
  const engine = scene.getEngine() as NullEngine;
  const camera = new FreeCamera('driving-camera', new Vector3(0, 1, -2), scene);
  const orbit = new ArcRotateCamera('showroom-photo-camera', -2, 1.15, 8, Vector3.Zero(), scene);
  scene.activeCamera = camera;
  const root = new TransformNode('player-rig', scene);
  const mirror = makeMirror(scene, root, 'renderer-rear-view-mirror');
  mirror.mesh.position.set(0, 1, .5);
  const playerUpdate = vi.fn();
  const playerSetWeather = vi.fn(),playerSetLights=vi.fn();
  const playerDispose = vi.fn();
  const player = {
    root, wheels: [], paint: null, lamps: null, cockpitEye: new Vector3(0, .7, .1), meshes: [], mirrorSurfaces: [mirror.surface],
    update: playerUpdate, setWeather: playerSetWeather, setLights:playerSetLights,dispose: playerDispose,
  };
  const sky = MeshBuilder.CreateBox('sky-fixture', { size: .1 }, scene);
  sky.material = new StandardMaterial('sky-material', scene);
  const worldUpdate = vi.fn();
  const weatherUpdate = vi.fn();
  const draw = vi.fn();
  let admitted = false;
  const frameQueue = {
    canSubmit: vi.fn(() => admitted), submittedFrame: vi.fn(), clear: vi.fn(), diagnostics: vi.fn(() => ({ inFlight: 0 })),
  };
  const renderer = Object.create(GameRenderer.prototype) as GameRenderer;
  Object.assign(renderer, { seatMotion: new SeatMotion(),panelClock:new RouteClockCache(),panelTime:'--:--',
    arrival:new ArrivalFrameGate(),people:{update:vi.fn(),recordedCrews:()=>new Map(),dispose:vi.fn()},
    look: new MouseLook(), stopLook: () => undefined, chase: new ChaseFollow(), chaseOffset: Vector3.Zero(), presenter: null, sunward: new Vector3(.4, .8, .2),
    engine, scene, camera, orbit, canvas: { toBlob: vi.fn(), removeEventListener: vi.fn() }, api: 'WebGL 2', fallbackReason: '',
    settings: { ...defaultSettings(), quality: 'Minimum' }, mode: 'cockpit', route: { undividedAt:()=>false, sample: () => ({ lat: 49.37, lon: -123.27, x: 0, y: 0, z: 0, width:8, heading:0,height:0,structure:'road' }) }, origin: Vector3.Zero(),
    player,
    world: { snow: { amount: 0 }, root: new TransformNode('world', scene), water: MeshBuilder.CreateBox('water-fixture', { size: .1 }, scene), trees: [], update: worldUpdate, setAmbience: vi.fn(), dispose: vi.fn() },
    weather: { update: weatherUpdate, dispose: vi.fn(), count: 0 }, sky,
    ...atmosphereStub(), eye:new EyeAdaptation(), aircraftLight: { intensity: 0 },
    supportTruck: new SupportTruckVisual(scene), roadScenes: new RoadScenesVisual(scene, null as unknown as WorldRoute),
    npc: new Map(), aircraft: new Map(), visualStates: new Map(), physicalStates: new Map(), worldActors: { ground: new Map(), helicopter: null },
    preparedActorRunId: null, preparedActorIds: new Set<string>(), preparedActorBudget: null,
    frameQueue, preparationAbort: new AbortController(), warming: false, profiling: false, warmupTask: null, actorCompilation: null, resizePending: false,
    captureRequested: false, replayFrame: null, drawTrace: [], lastLightTime: -Infinity, lastScale: 1,
    seaTime: 0, weatherRain: 0, shadow: null, observer: { disconnect: vi.fn() }, drawFrame: draw, prewarmActors: vi.fn(async () => undefined),
    mirrors: null, pendingVisualUpdate: null, disposed: false, reflectionSize: 32, menuMotionS: 0, menuOrbitRelease: null,
  });
  const state = createVehicleState(VEHICLES[0]!);
  const campaign = createCampaign({ carId: state.definitionId, vehicleIds: VEHICLES.map(def => def.id), seed: 12 });
  campaign.paused = true;
  return {
    renderer, scene, engine, camera, root, mirror, state, campaign, playerUpdate, playerSetWeather, playerSetLights,playerDispose, worldUpdate, weatherUpdate, draw, frameQueue,
    admit(value: boolean) { admitted = value; },
  };
}

describe('cockpit planar mirrors', () => {
  it('points every mirror of every car from the driver to the road behind', () => {
    const scene = fixture();
    for (const def of VEHICLES) {
      const car = createCarVisual(scene, def, true); worldMatrix(car.root);
      expect(car.mirrorSurfaces!.length, def.id).toBeGreaterThanOrEqual(2);
      for (const { mesh, normal } of car.mirrorSurfaces!) {
        const at = Vector3.TransformCoordinates(Vector3.Zero(), worldMatrix(mesh)), look = at.subtract(car.cockpitEye).normalize(), seen = look.subtract(normal.scale(2 * Vector3.Dot(look, normal)));
        // Level behind, or a few degrees down, and never more than 8 degrees to a side.
        expect(seen.z, def.id + mesh.name).toBeLessThan(-.98); expect(seen.y).toBeLessThan(.01); expect(seen.y).toBeGreaterThan(-.06);
        const facing = Vector3.TransformNormal(new Vector3(0, 0, -1), worldMatrix(mesh)).normalize(); expectVectorClose(facing, normal, .001);
      }
      car.dispose();
    }
  });

  it('restores original reflection ownership and releases resources after normal and partial construction', () => {
    const scene = fixture();
    const root = new TransformNode('player-rig', scene);
    const good = makeMirror(scene, root, 'rear-view-mirror');
    const badMesh = MeshBuilder.CreatePlane('materialless-mirror', { width: .2, height: .07 }, scene);
    badMesh.parent = root;
    const rendererCount = scene.objectRenderers.length;

    expect(() => new CockpitMirrors(scene, [good.surface, { mesh: badMesh, normal: new Vector3(0, 0, -1), up: Vector3.Up() }], root)).toThrow(/reflectionTexture/);
    expect(good.material.reflectionTexture).toBeNull();
    expect(scene.objectRenderers).toHaveLength(rendererCount);
    expect(scene.textures.some(texture => texture.name.startsWith('cockpit-mirror-'))).toBe(false);

    const original = new DynamicTexture('original-reflection', { width: 4, height: 4 }, scene, false);
    good.material.reflectionTexture = original;
    const mirrors = new CockpitMirrors(scene, [good.surface], root);
    const live = good.material.reflectionTexture;
    expect(live).toBeInstanceOf(MirrorTexture);
    expect(good.mesh.material).toBe(good.material);
    expect(scene.objectRenderers).toHaveLength(rendererCount + 1);

    mirrors.dispose();
    expect(good.material.reflectionTexture).toBe(original);
    expect(good.mesh.material).toBe(good.material);
    expect(scene.objectRenderers).toHaveLength(rendererCount);
    expect(scene.textures).toContain(original);
    expect(scene.textures).not.toContain(live);
    expect(scene.textures.some(texture => texture.name.startsWith('cockpit-mirror-'))).toBe(false);
    mirrors.dispose();
  });

  it('updates the optical plane for translation, rotation and floating-origin rebasing without reapplying mesh rotation', () => {
    const scene = fixture();
    const root = new TransformNode('player-rig', scene);
    root.position.set(1200, -12, 4300);
    root.rotationQuaternion = Quaternion.RotationYawPitchRoll(.63, -.18, .09);
    const meshRotation = Matrix.RotationYawPitchRoll(.35, .12, -.08);
    const localNormal = Vector3.TransformNormal(new Vector3(0, 0, -1), meshRotation).normalize();
    const localUp = Vector3.TransformNormal(new Vector3(0, 1, 0), meshRotation).normalize();
    const mirror = makeMirror(scene, root, 'side-mirror', localNormal, localUp);
    mirror.mesh.position.set(.45, .9, .2);
    mirror.mesh.rotation.set(.12, .35, -.08);
    const mirrors = new CockpitMirrors(scene, [mirror.surface], root);
    const texture = mirror.material.reflectionTexture as MirrorTexture;

    const assertCurrentPlane = () => {
      const meshWorld = worldMatrix(mirror.mesh);
      const center = Vector3.TransformCoordinates(Vector3.Zero(), meshWorld);
      const expectedNormal = Vector3.TransformNormal(localNormal, worldMatrix(root)).normalize();
      const eye = center.add(expectedNormal.scale(2.5));
      mirrors.update(eye, 128);
      expectVectorClose(texture.mirrorPlane.normal, expectedNormal.scale(-1));
      expect(texture.mirrorPlane.signedDistanceTo(center)).toBeCloseTo(0, 5);
      expect(texture.mirrorPlane.signedDistanceTo(eye)).toBeLessThan(0);
      expect(texture.mirrorPlane.signedDistanceTo(center.add(expectedNormal.scale(3)))).toBeLessThan(0);
      expect(texture.mirrorPlane.signedDistanceTo(center.subtract(expectedNormal.scale(3)))).toBeGreaterThan(0);
      return { center, expectedNormal, eye };
    };

    assertCurrentPlane();
    root.position.set(-240, 5, 1200);
    root.rotationQuaternion = Quaternion.RotationYawPitchRoll(-.8, .22, .14);
    assertCurrentPlane();
    expect(texture.getRenderWidth()).toBe(128);
    expect(texture.getRenderHeight()).toBe(128);

    const center = Vector3.TransformCoordinates(Vector3.Zero(), worldMatrix(mirror.mesh));
    const normal = Vector3.TransformNormal(localNormal, worldMatrix(root)).normalize();
    const eye = center.add(normal.scale(2));
    mirrors.update(eye, 4096);
    expect(texture.getRenderWidth()).toBe(1024);
    mirrors.update(eye, -3);
    expect(texture.getRenderWidth()).toBe(16);
    mirrors.dispose();
  });

  it('reflects from the supplied driving eye and builds a live render list with optical feedback exclusions', () => {
    const scene = fixture();
    const root = new TransformNode('player-rig', scene);
    const first = makeMirror(scene, root, 'rear-view-mirror');
    const second = makeMirror(scene, root, 'left-mirror');
    second.mesh.position.x = -1;
    first.mesh.position.set(0, 1.1, .3);
    const ownBody = MeshBuilder.CreateBox('own-body', { size: .5 }, scene);
    ownBody.parent = root;
    const target = MeshBuilder.CreateBox('rival-vehicle', { size: 1 }, scene);
    target.position.set(.5, .8, -5);
    const forwardMarker = MeshBuilder.CreateBox('forward-marker', { size: .5 }, scene);
    forwardMarker.position.set(0, .8, 5);
    const feedbackMaterial = new PBRMaterial('feedback-material', scene);
    const feedback = MeshBuilder.CreateBox('feedback-mirror', { size: .4 }, scene);
    feedback.material = feedbackMaterial;

    const mirrors = new CockpitMirrors(scene, [first.surface, second.surface], root);
    const center = Vector3.TransformCoordinates(Vector3.Zero(), worldMatrix(first.mesh));
    const normal = Vector3.TransformNormal(first.surface.normal, worldMatrix(root)).normalize();
    const eye = center.add(normal.scale(2));
    mirrors.update(eye, 64);
    const texture = first.material.reflectionTexture as MirrorTexture;
    feedbackMaterial.reflectionTexture = texture;

    const camera = new FreeCamera('driving-camera', eye.add(new Vector3(.17, .04, -.11)), scene);
    camera.setTarget(center);
    scene.activeCamera = camera;
    const outsideView = MeshBuilder.CreateBox('outside-reflection-frustum', { size: .25 }, scene);
    outsideView.position.set(100, 1.1, -5);
    const betweenPlaneAndVirtualEye = MeshBuilder.CreateBox('on-discarded-side-of-mirror', { size: .2 }, scene);
    betweenPlaneAndVirtualEye.position.set(0, 1.1, .85);
    const crossesPlane = MeshBuilder.CreateBox('intersects-mirror-plane', { size: .4 }, scene);
    crossesPlane.position.set(0, 1.1, .35);
    const sky = MeshBuilder.CreateBox('infinite-sky', { size: .2 }, scene);
    sky.position.set(100, 1.1, -5);
    sky.infiniteDistance = true;
    // The driving loop updates the mirrors before every frame; that is when new meshes join the lists.
    mirrors.update(eye, 64);
    const select = texture.getCustomRenderList!;
    const inActualPass = new Set<AbstractMesh>();
    texture.getCustomRenderList = (...args) => {
      const visible = select(...args)!;
      for (const mesh of visible) inActualPass.add(mesh);
      return visible;
    };
    let mirroredEye: Vector3 | null = null;
    let reflectedView: Matrix | null = null;
    let rearDistance = 0;
    let eyeDistance = 0;
    let forwardDistance = 0;
    let shadowsInside: boolean | null = null;
    texture.onBeforeRenderObservable.add(() => {
      shadowsInside = scene.shadowsEnabled;
      mirroredEye = scene._mirroredCameraPosition?.clone() ?? null;
      reflectedView = scene.getViewMatrix().clone();
      rearDistance = texture.mirrorPlane.signedDistanceTo(target.position);
      eyeDistance = texture.mirrorPlane.signedDistanceTo(eye);
      forwardDistance = texture.mirrorPlane.signedDistanceTo(forwardMarker.position);
    });
    expect(scene.shadowsEnabled).toBe(true);
    const dirty = vi.spyOn(scene, 'markAllMaterialsAsDirty');
    texture.render();
    texture.render();
    expect(dirty).not.toHaveBeenCalled();

    // With shadows and its cutting plane the mirror's picture would ask for more than a WebGPU card passes on, and stay black.
    expect(shadowsInside).toBe(false);
    expect(scene.shadowsEnabled).toBe(true);
    expect(inActualPass).toContain(target);
    expect(inActualPass).toContain(crossesPlane);
    expect(inActualPass).toContain(sky);
    expect(inActualPass).not.toContain(outsideView);
    expect(inActualPass).not.toContain(betweenPlaneAndVirtualEye);
    expect(inActualPass).not.toContain(ownBody);
    expect(inActualPass).not.toContain(feedback);

    const list = texture.renderList ?? [];
    expect(list).toContain(target);
    expect(list).toContain(forwardMarker);
    expect(list).not.toContain(ownBody);
    expect(list).not.toContain(first.mesh);
    expect(list).not.toContain(second.mesh);
    expect(list).not.toContain(feedback);
    expect(rearDistance).toBeLessThan(0);
    expect(eyeDistance).toBeLessThan(0);
    expect(forwardDistance).toBeGreaterThan(0);
    expect(mirroredEye).not.toBeNull();
    expect(reflectedView).not.toBeNull();

    const expectedEye = Vector3.TransformCoordinates(eye, Matrix.Reflection(texture.mirrorPlane));
    expectVectorClose(mirroredEye!, expectedEye);
    const eyeInReflectedView = Vector3.TransformCoordinates(mirroredEye!, reflectedView!);
    expect(eyeInReflectedView.length()).toBeLessThan(.0001);
    mirrors.dispose();
  });

  it('spends its whole picture on the part of the screen the mirror covers, and finds every point of the glass in it', () => {
    const scene = fixture(), root = new TransformNode('player-rig', scene), mirror = makeMirror(scene, root, 'rear-view-mirror');
    mirror.mesh.position.set(.05, 1.08, .6);
    const camera = new FreeCamera('driving-camera', new Vector3(0, 1, 0), scene); camera.setTarget(new Vector3(0, 1, 5)); scene.activeCamera = camera;
    scene.setTransformMatrix(camera.getViewMatrix(true), camera.getProjectionMatrix(true));
    const mirrors = new CockpitMirrors(scene, [mirror.surface], root), texture = mirror.material.reflectionTexture as MirrorTexture;
    mirrors.update(camera.position, 512); texture.render();
    mirrors.update(camera.position, 512);
    // The mirror is 20 x 7 cm 60 cm away: two fifths of the view across, so far fewer pixels than the screen, and as wide as it is.
    expect(texture.getRenderWidth()).toBeLessThanOrEqual(64);
    const lookup = texture.getReflectionTextureMatrix(), view = camera.getViewMatrix(), at = (x: number, y: number) => {
      const p = Vector3.TransformCoordinates(Vector3.TransformCoordinates(new Vector3(x, y, 0), worldMatrix(mirror.mesh)), view), m = lookup.m;
      const q = [0, 1, 2].map(k => p.x * m[k]! + p.y * m[4 + k]! + p.z * m[8 + k]! + m[12 + k]!); return [q[0]! / q[2]!, q[1]! / q[2]!] as const;
    };
    const [u0, v0] = at(-.1, -.035), [u1, v1] = at(.1, .035);
    for (const value of [u0, v0, u1, v1]) { expect(value).toBeGreaterThanOrEqual(0); expect(value).toBeLessThanOrEqual(1); }
    expect(Math.abs(u1 - u0)).toBeGreaterThan(.9); expect(Math.abs(v1 - v0)).toBeGreaterThan(.9);
    mirrors.dispose();
  });

  it('G16 draws one of two visible mirrors per steady frame and never reuses a picture twice', () => {
    const scene = fixture(), root = new TransformNode('player', scene);
    const camera = new FreeCamera('driver', Vector3.Zero(), scene);
    scene.activeCamera = camera;
    const panes = [-.15, 5, .15].map((x, i) => {
      const pane = makeMirror(scene, root, 'mirror-' + i);
      pane.mesh.position.set(x, 0, 1);
      return pane;
    });
    const mirrors = new CockpitMirrors(scene, panes.map(pane => pane.surface), root);
    const passes: number[] = [];
    panes.forEach(({ material }, index) => {
      (material.reflectionTexture as MirrorTexture).onAfterRenderObservable.add(() => passes.push(index));
    });
    const frame = (size = 128) => {
      // Keep the eye in the car at 400 km/h on a 144 Hz display.
      root.position.z += 400 / 3.6 / 144;
      camera.position.z = root.position.z;
      mirrors.update(camera.position, size);
      scene.render();
      return passes.splice(0);
    };
    expect(frame()).toEqual([0, 2]);
    frame(); // Fit each texture to its first crop.
    for (let i = 0; i < 5; i++) {
      const first = frame(), second = frame();
      expect(first).toHaveLength(1);
      expect(second).toHaveLength(1);
      expect([...first, ...second].sort()).toEqual([0, 2]);
    }
    // After a hitch both are drawn again, and turns are taken once frames are quick.
    const took = vi.spyOn(scene.getEngine(), 'getDeltaTime').mockReturnValue(180);
    expect(frame()).toEqual([0, 2]);
    expect(frame()).toEqual([0, 2]);
    took.mockReturnValue(7);
    expect(frame()).toHaveLength(1);
    took.mockRestore();
    camera.rotation.y = .04;
    expect(frame()).toEqual([0, 2]);
    expect(frame(16)).toEqual([0, 2]);
    mirrors.suspend();
    expect(frame(16)).toEqual([0, 2]);
    panes[2]!.mesh.setEnabled(false);
    frame(16);
    expect(frame(16)).toEqual([0]);
    expect(frame(16)).toEqual([0]);
    panes[2]!.mesh.setEnabled(true);
    expect(frame(16)).toContain(2);
    mirrors.dispose();
  });

  it('reuses current transforms and LOD without dropping traffic outside the forward view', () => {
    const scene = fixture(), root = new TransformNode('player', scene);
    const camera = new FreeCamera('driver', Vector3.Zero(), scene);
    scene.activeCamera = camera;
    const pane = makeMirror(scene, root, 'rear');
    pane.mesh.position.z = 1;
    const police = MeshBuilder.CreateBox('police', { size: 1 }, scene);
    const detail = MeshBuilder.CreateBox('detail', { size: 1 }, scene);
    police.position.z = detail.position.z = -20;
    detail.addLODLevel(10, null);
    const mirrors = new CockpitMirrors(scene, [pane.surface], root);
    const texture = pane.material.reflectionTexture as MirrorTexture;
    const select = texture.getCustomRenderList!, compute = vi.spyOn(police, 'computeWorldMatrix');
    const check = vi.spyOn(detail, 'isInFrustum');
    let selected: AbstractMesh[] = [];
    texture.getCustomRenderList = (...args) => {
      compute.mockClear();
      check.mockClear();
      selected = select(...args)!;
      expect(compute).not.toHaveBeenCalled();
      expect(check).not.toHaveBeenCalled();
      return selected;
    };
    mirrors.update(camera.position, 128);
    scene.render();
    expect(selected).toContain(police);
    expect(selected).not.toContain(detail);
    police.position.x = 100;
    mirrors.update(camera.position, 128);
    scene.render();
    expect(selected).not.toContain(police);
    mirrors.dispose();
  });

  it('G16 shares eligibility for two panes, but checks each crop and refreshes standalone renders', () => {
    const scene = fixture(), root = new TransformNode('player', scene);
    const camera = new FreeCamera('driver', Vector3.Zero(), scene);
    scene.activeCamera = camera;
    const panes = [-.15, .15].map((x, index) => {
      const pane = makeMirror(scene, root, 'pane-' + index);
      pane.mesh.position.set(x, 0, 1);
      return pane;
    });
    const far = MeshBuilder.CreateBox('far-layer', { size: 10 }, scene);
    far.layerMask = 0x20000000;
    far.position.z = -20;
    const range = MeshBuilder.CreateBox('small-detail', { size: 10 }, scene);
    range.layerMask = far.layerMask;
    range.position.z = -20;
    range.addLODLevel(10, null);
    range.freezeWorldMatrix();
    const occluder = MeshBuilder.CreateBox('land-depth', { size: 10 }, scene);
    occluder.metadata = { farOccluder: true };
    const mirrors = new CockpitMirrors(scene, panes.map(pane => pane.surface), root);
    const enabled = vi.spyOn(far, 'isEnabled'), clipped = vi.spyOn(far, 'isInFrustum');
    const cropped = vi.spyOn(range, 'isInFrustum');
    const passes: boolean[] = [];
    let checked = 0, frusta = 0, ranged = 0;
    const textures = panes.map(({ material }) => {
      const texture = material.reflectionTexture as MirrorTexture;
      const select = texture.getCustomRenderList!;
      texture.getCustomRenderList = (...args) => {
        enabled.mockClear(); clipped.mockClear(); cropped.mockClear();
        const list = select(...args)!;
        checked += enabled.mock.calls.length;
        frusta += clipped.mock.calls.length;
        ranged += cropped.mock.calls.length;
        passes.push(list.includes(far));
        return list;
      };
      return texture;
    });
    mirrors.update(camera.position, 128);
    scene.render();
    expect(passes).toEqual([true, true]);
    expect(checked).toBe(1);
    expect(frusta).toBe(2);
    expect(ranged).toBe(0);
    expect(textures[0]!.renderList).not.toContain(occluder);
    far.position.x = 200;
    textures[0]!.render();
    far.position.x = 0;
    textures[0]!.render();
    expect(passes.slice(-2)).toEqual([false, true]);
    mirrors.dispose();
  });

  it('leaves out a shape that only casts a shadow, as the trees have one: in the mirror it stood as a white tree', () => {
    const scene = fixture(), root = new TransformNode('player', scene), camera = new FreeCamera('driver', Vector3.Zero(), scene);
    scene.activeCamera = camera;
    const pane = makeMirror(scene, root, 'pane'), tree = MeshBuilder.CreateBox('tree', { size: 10 }, scene), caster = MeshBuilder.CreateBox('forest-shadows', { size: 10 }, scene);
    pane.mesh.position.z = 1; tree.position.z = caster.position.z = -20; caster.visibility = 0;
    const mirrors = new CockpitMirrors(scene, [pane.surface], root), texture = pane.material.reflectionTexture as MirrorTexture, select = texture.getCustomRenderList!;
    let drawn: readonly unknown[] = []; texture.getCustomRenderList = (...args) => drawn = [...select(...args)!];
    mirrors.update(camera.position, 128); scene.render();
    expect(drawn).toContain(tree); expect(drawn).not.toContain(caster);
    mirrors.dispose();
  });

  it('leaves the blades of grass out, and says so while it draws, so that the cards stand in their place', () => {
    const scene = fixture(), root = new TransformNode('player', scene), camera = new FreeCamera('driver', Vector3.Zero(), scene);
    scene.activeCamera = camera;
    const pane = makeMirror(scene, root, 'pane'), cards = MeshBuilder.CreateBox('verge-grass', { size: 10 }, scene), blades = MeshBuilder.CreateBox('verge-blades', { size: 10 }, scene);
    pane.mesh.position.z = 1; cards.position.z = blades.position.z = -20; blades.metadata = { notInMirrors: true };
    const mirrors = new CockpitMirrors(scene, [pane.surface], root), texture = pane.material.reflectionTexture as MirrorTexture, select = texture.getCustomRenderList!;
    let drawn: readonly unknown[] = [], during = -1; texture.getCustomRenderList = (...args) => { during = bladesFrom(scene, 58); return drawn = [...select(...args)!]; };
    mirrors.update(camera.position, 128); scene.render();
    expect(drawn).toContain(cards); expect(drawn).not.toContain(blades);
    expect(during).toBe(0); expect(bladesFrom(scene, 58)).toBe(58);
    mirrors.dispose();
  });

  it('keeps nearby lights and distant silhouettes while rejecting subpixel roadside detail', () => {
    const scene = fixture(), root = new TransformNode('player', scene);
    const camera = new FreeCamera('driver', Vector3.Zero(), scene);
    camera.maxZ = 20000;
    scene.activeCamera = camera;
    const pane = makeMirror(scene, root, 'rear');
    pane.mesh.position.z = 1;
    const distant = MeshBuilder.CreateBox('bollard', { size: .1 }, scene);
    const building = MeshBuilder.CreateBox('building', { size: 50 }, scene);
    const lamp = MeshBuilder.CreateBox('police lamp', { size: .01 }, scene);
    distant.position.z = building.position.z = -5000;
    lamp.position.z = -400;
    const mirrors = new CockpitMirrors(scene, [pane.surface], root);
    const texture = pane.material.reflectionTexture as MirrorTexture;
    const select = texture.getCustomRenderList!;
    let selected: AbstractMesh[] = [];
    texture.getCustomRenderList = (...args) => selected = select(...args)!;
    mirrors.update(camera.position, 128);
    scene.render();
    expect(selected).toContain(building);
    expect(selected).toContain(lamp);
    expect(selected).not.toContain(distant);
    distant.alwaysSelectAsActiveMesh = true;
    mirrors.update(camera.position, 128);
    scene.render();
    expect(selected).toContain(distant);
    mirrors.dispose();
  });

  it('dims at night, so that the lamps of a car behind do not fill the glass, and not by day', () => {
    expect(mirrorDimming(1.02)).toBe(1); expect(mirrorDimming(2)).toBe(1);
    expect(mirrorDimming(9.5)).toBeLessThan(.4); expect(mirrorDimming(9.5)).toBeGreaterThan(.25);
    for (let e = 1; e < 9.5; e += .5) expect(mirrorDimming(e + .5)).toBeLessThanOrEqual(mirrorDimming(e));
    expect(mirrorDimming(NaN)).toBe(1);
  });

  it('creates the real texture only when a cockpit frame is admitted, at the renderer resolution floor', () => {
    const h = rendererFixture();
    const internals = h.renderer as unknown as { mirrors: CockpitMirrors | null };
    h.renderer.update(h.state, h.campaign, 1 / 60);
    expect(h.renderer.render(16)).toBe(false);
    expect(h.mirror.material.reflectionTexture).toBeNull();
    expect(h.scene.textures.some(texture => texture.name.startsWith('cockpit-mirror-'))).toBe(false);
    expect(h.playerUpdate).not.toHaveBeenCalled();
    expect(h.draw).not.toHaveBeenCalled();
    expect(h.playerSetLights).not.toHaveBeenCalled();

    h.admit(true);
    expect(h.renderer.render(32)).toBe(true);
    const texture = h.mirror.material.reflectionTexture;
    expect(texture).toBeInstanceOf(MirrorTexture);
    expect((texture as MirrorTexture).getRenderWidth()).toBe(128);
    expect((texture as MirrorTexture).getRenderHeight()).toBe(128);
    expect(h.scene.textures).toContain(texture);
    expect(internals.mirrors).toBeInstanceOf(CockpitMirrors);
    expect(h.playerUpdate).toHaveBeenCalledOnce();
    expect(h.draw).toHaveBeenCalledOnce();
    expect(h.playerSetLights).toHaveBeenCalledWith(expect.objectContaining({clock:localClock(skyUtcMs(h.campaign),-123.27).text}));
    expect(h.frameQueue.submittedFrame).toHaveBeenCalledOnce();
  });

  it.each(['chase', 'menu'] as const)('does not create or draw mirror textures in %s mode', mode => {
    const h = rendererFixture();
    h.admit(true);
    h.renderer.setCamera(mode);
    h.renderer.update(h.state, h.campaign, 1 / 60);
    expect(h.renderer.render(16)).toBe(true);
    expect(h.mirror.material.reflectionTexture).toBeNull();
    expect(h.scene.textures.some(texture => texture.name.startsWith('cockpit-mirror-'))).toBe(false);
    expect((h.renderer as unknown as { mirrors: CockpitMirrors | null }).mirrors).toBeNull();
  });

  it('restores mirror ownership on exit and reuses the sleeping target on re-entry', () => {
    const h = rendererFixture();
    h.admit(true);
    h.renderer.update(h.state, h.campaign, 1 / 60);
    expect(h.renderer.render(16)).toBe(true);
    const texture = h.mirror.material.reflectionTexture;
    expect(texture).toBeInstanceOf(MirrorTexture);

    h.renderer.setCamera('chase');
    expect(h.mirror.material.reflectionTexture).toBeNull();
    expect((texture as MirrorTexture)._shouldRender()).toBe(false);
    h.renderer.setCamera('cockpit');
    h.renderer.update(h.state, h.campaign, 1 / 60);
    expect(h.renderer.render(16)).toBe(true);
    expect(h.mirror.material.reflectionTexture).toBe(texture);
    h.renderer.setCamera('menu');
    expect(h.scene.textures).not.toContain(texture);
    expect((h.renderer as unknown as { mirrors: CockpitMirrors | null }).mirrors).toBeNull();
  });

  it('releases mirrors before player disposal during renderer disposal', () => {
    const h = rendererFixture();
    h.admit(true);
    h.renderer.update(h.state, h.campaign, 1 / 60);
    expect(h.renderer.render(16)).toBe(true);
    expect(h.mirror.material.reflectionTexture).toBeInstanceOf(MirrorTexture);
    let reflectionWhenPlayerDisposed: unknown = 'not-disposed';
    h.playerDispose.mockImplementation(() => {
      reflectionWhenPlayerDisposed = h.mirror.material.reflectionTexture;
    });

    h.renderer.dispose();
    const fixtureIndex = fixtures.findIndex(candidate => candidate.scene === h.scene);
    if (fixtureIndex >= 0) fixtures.splice(fixtureIndex, 1);
    expect(reflectionWhenPlayerDisposed).toBeNull();
    expect(h.playerDispose).toHaveBeenCalledOnce();
    expect((h.renderer as unknown as { mirrors: CockpitMirrors | null }).mirrors).toBeNull();
  });
});

it('prepares one mesh per loaded material and the pooled crash variants, then restores culling on failure',()=>{
 const scene=fixture(),material=new StandardMaterial('offscreen',scene);
 const first=MeshBuilder.CreateBox('first',{},scene),second=MeshBuilder.CreateBox('second',{},scene);
 first.material=second.material=material;
 const source=MeshBuilder.CreateBox('spark',{},scene);
 source.material=new StandardMaterial('spark',scene);source.metadata={crashEffect:'spark'};source.setEnabled(false);
 const spark=source.createInstance('one');spark.setEnabled(false);
 const spare=source.createInstance('two');spare.setEnabled(false);
 expect(()=>drawLoadedMaterials(scene.meshes,()=>{
  expect(first.alwaysSelectAsActiveMesh).toBe(true);
  expect(second.alwaysSelectAsActiveMesh).toBe(false);
  expect(spark.isEnabled()).toBe(true);
  expect(spare.isEnabled()).toBe(false);
  throw new Error('draw interrupted');
 })).toThrow('draw interrupted');
 expect(first.alwaysSelectAsActiveMesh).toBe(false);
 expect(spark.isEnabled()).toBe(false);
});

it('clips only the discarded Minimum WebGL passes and restores the camera even if preparation fails',()=>{
 const {renderer,engine,scene,camera,root,mirror,draw}=rendererFixture();
 renderer.setCamera('chase');
 const position=camera.position.clone(),rotation=camera.rotation.clone(),active=scene.activeCamera;
 const mirrors=new CockpitMirrors(scene,[mirror.surface],root);
 const clip=vi.spyOn(engine,'enableScissor').mockImplementation(()=>{}),restore=vi.spyOn(engine,'disableScissor').mockImplementation(()=>{});
 draw.mockImplementationOnce(()=>{throw new Error('interrupted');});
 expect(()=>Reflect.get(renderer,'drawCockpitPasses').call(renderer,mirrors,128)).toThrow('interrupted');
 expect(clip).toHaveBeenCalledWith(0,0,1,1);expect(restore).toHaveBeenCalledOnce();
 expectVectorClose(camera.position,position);expectVectorClose(camera.rotation,rotation);
 expect(scene.activeCamera).toBe(active);expect(mirror.material.reflectionTexture).toBeNull();
 mirrors.dispose();
});

it('G16 prioritises the centre over tiny side panes and refreshes both after a subtle head turn or suspension',()=>{
 const scene=fixture(),root=new TransformNode('car',scene);
 const camera=scene.activeCamera=new FreeCamera('driver',Vector3.Zero(),scene);
 const side=makeMirror(scene,root,'side-mirror-surface'),middle=makeMirror(scene,root,'rear-view-mirror');
 side.mesh.position.set(-.15,0,1);middle.mesh.position.set(.15,0,1);
 const mirrors=new CockpitMirrors(scene,[side.surface,middle.surface],root);
 const counts=[0,0];
 for(const [i,pane] of [side,middle].entries()){
  (pane.material.reflectionTexture as MirrorTexture).onAfterRenderObservable.add(()=>{counts[i]=counts[i]!+1;});
 }
 const frame=()=>{mirrors.update(camera.position,128);scene.render();};
 frame();frame();frame();counts.fill(0);
 for(let i=0;i<4;i++)frame();
 expect(counts).toEqual([2,4]);
 for(let i=0;i<2;i++){camera.rotation.y+=.0001;frame();}
 expect(counts).toEqual([4,6]);
 for(let i=0;i<2;i++){mirrors.suspend();frame();}
 expect(counts).toEqual([6,8]);
 mirrors.dispose();
});

it('warms distinct vertex pulling and attribute layouts even for a single material',()=>{
 const scene=fixture(),material=new StandardMaterial('shared',scene);
 const meshes=['ordinary','wide','coloured','duplicate'].map(name=>{
  const mesh=MeshBuilder.CreateBox(name,{},scene);mesh.material=material;return mesh;
 });
 const wide=meshes[1]!,coloured=meshes[2]!;
 wide.setIndices(new Uint32Array(wide.getIndices()!));
 // NullEngine does not infer the GPU buffer format from the typed array.
 wide.geometry!.getIndexBuffer()!.is32Bits=true;
 coloured.setVerticesData('color',new Float32Array(coloured.getTotalVertices()*4).fill(1));
 expect(wide.geometry!.getIndexBuffer()!.is32Bits).toBe(true);
 drawLoadedMaterials(meshes,()=>{
  expect(meshes.map(mesh=>mesh.alwaysSelectAsActiveMesh)).toEqual([true,true,true,false]);
 });
 expect(meshes.every(mesh=>!mesh.alwaysSelectAsActiveMesh)).toBe(true);
});

it('prepares wet windscreen glass before rain and returns it to the dry state',async()=>{
 const {WindscreenRain}=await import('../src/render/look/windscreen-rain');
 const scene=fixture(),glass=new WindscreenRain(scene),mesh=scene.getMeshByName('windscreen-rain')!;
 expect(mesh.isEnabled()).toBe(false);
 const restore=glass.rehearse();expect(mesh.isEnabled()).toBe(true);
 restore();expect(mesh.isEnabled()).toBe(false);glass.dispose();
});

it('replays the same deterministic windscreen rain as the live cockpit, including backward seeks',async()=>{
 const {WindscreenRain}=await import('../src/render/look/windscreen-rain');
 const h=rendererFixture(),glass=new WindscreenRain(h.scene),mesh=h.scene.getMeshByName('windscreen-rain')!;
 // Actual visual updates, with the renderer's established lightweight NullEngine fixture.
 Object.assign(Reflect.get(h.renderer,'settings'),{quality:'Medium'});Object.assign(h.renderer,{windscreen:glass});
 h.admit(true);h.state.speedMps=22;
 h.campaign.weather={...h.campaign.weather,kind:'rain',intensity:.8,wetness:.9,fog:.03};
 const update=(at:number,replay:boolean)=>{
  h.campaign.elapsedS=at;h.renderer.setReplayFrame(replay?{timeS:at,worldUtcMs:h.campaign.worldUtcMs,progressM:0,weather:h.campaign.weather,events:[],vehicles:[]}:null);
  h.renderer.update(h.state,h.campaign,1/60);expect(h.renderer.render(16)).toBe(true);
  return {enabled:mesh.isEnabled(),state:structuredClone(Reflect.get(glass,'state'))};
 };
 const live=update(3,false);expect(live.enabled).toBe(true);expect(live.state.wet).toBeCloseTo(.35+.65*.8,6);
 expect(update(3,true)).toEqual(live);
 const later=update(4,true);expect(later.enabled).toBe(true);expect(later.state.timeS).toBe(4);
 expect(update(3,true)).toEqual(live);
 h.campaign.weather={...h.campaign.weather,kind:'clear',intensity:0,wetness:0};expect(update(5,true).enabled).toBe(false);
 h.campaign.weather={...h.campaign.weather,kind:'rain',intensity:.8,wetness:.9};h.renderer.setCamera('chase');expect(update(3,true).enabled).toBe(false);
 h.renderer.setCamera('cockpit');Object.assign(Reflect.get(h.renderer,'settings'),{quality:'Minimum'});expect(update(3,true).enabled).toBe(false);
 glass.dispose();
});

it('uses only recorded water contact for replay spray and wetness, never the paused live car',async()=>{
 const {ArrivalFrameGate}=await import('../src/ui/photo-options');const {EyeAdaptation}=await import('../src/render/look/exposure');
 const h=rendererFixture();Object.assign(h.renderer,{eye:new EyeAdaptation(),arrival:new ArrivalFrameGate(),people:{update:vi.fn(),recordedCrews:()=>new Map()}});
 h.admit(true);h.renderer.setCamera('chase');h.state.speedMps=0;h.campaign.weather={...h.campaign.weather,kind:'clear',intensity:0,wetness:0};
 const picture=()=>{h.renderer.update(h.state,h.campaign,0);expect(h.renderer.render(16)).toBe(true);const frame=h.weatherUpdate.mock.lastCall![3];return {wetness:frame.wetness,spray:structuredClone(frame.spray)};};
 h.renderer.inWater=true;const live=picture();expect(live.wetness).toBe(1);expect(live.spray).toHaveLength(1);expect(live.spray[0].speed).toBe(14);
 const dry={timeS:0,worldUtcMs:h.campaign.worldUtcMs,progressM:0,vehicles:[],weather:h.campaign.weather,events:[]};
 h.renderer.setReplayFrame(dry);expect(picture()).toEqual({wetness:0,spray:[]});expect(h.renderer.inWater).toBe(true);
 h.renderer.inWater=false;h.renderer.setReplayFrame({...dry,waterContact:true});expect(picture()).toEqual(live);expect(h.renderer.inWater).toBe(false);
 h.renderer.setReplayFrame(dry);expect(picture()).toEqual({wetness:0,spray:[]});h.renderer.setReplayFrame(null);expect(picture()).toEqual({wetness:0,spray:[]});
});

it('records and redraws the actual roadside police observer without a stale live figure',async()=>{
 const {ArrivalFrameGate}=await import('../src/ui/photo-options');const {EyeAdaptation}=await import('../src/render/look/exposure');
 const {WorldActorManager}=await import('../src/ai/world-actors');const {ReplayRecorder,importReplay,sampleReplay}=await import('../src/race/replay');
 const h=rendererFixture(),police=createVehicleState('police-sedan',{x:2,y:1,z:15}),root=new TransformNode('police-sedan-rig',h.scene);
 const context=new Proxy({}, {get:(_,key)=>key==='measureText'?()=>({width:10}):()=>undefined,set:()=>true});
 h.engine.createCanvas=(width,height)=>({width,height,getContext:()=>context,remove(){}}) as unknown as ReturnType<NullEngine['createCanvas']>;
 const visual={root,update:vi.fn(),setWeather:vi.fn(),setLights:vi.fn(),setEmergency:vi.fn()};
 const actor={id:'police',kind:'police',model:'police-sedan',vehicle:police,boardingS:1.8,lightPhaseS:0,emergencyLights:false};
 const manager=Object.create(WorldActorManager.prototype);Object.assign(manager,{visible:new Map([[actor.id,actor]]),campaign:h.campaign});
 Object.assign(h.renderer,{eye:new EyeAdaptation(),arrival:new ArrivalFrameGate(),people:{update:vi.fn(),recordedCrews:()=>new Map()},worldActors:{ground:new Map([[actor.id,actor]]),helicopter:null},npc:new Map([[actor.id,visual]]),npcDetail:new Map()});
 h.admit(true);h.renderer.setCamera('chase');
 const picture=()=>{h.renderer.update(h.state,h.campaign,0);expect(h.renderer.render(16)).toBe(true);const m=h.scene.getMeshByName('speed-observer');return m?{p:m.position.asArray(),yaw:m.rotation.y,parent:m.parent?.name}:null;};
 const live=picture();expect(live).not.toBeNull();expect(live?.parent).toBe(root.name);
 actor.boardingS=1.35;const liveMiddle=picture();expect(liveMiddle).not.toEqual(live);actor.boardingS=1.8;expect(picture()).toEqual(live);
 const legacyRecord=manager.replayVehicles()[0];delete legacyRecord.speedObserverS;
 const frame={timeS:0,worldUtcMs:h.campaign.worldUtcMs,progressM:0,vehicles:[legacyRecord],weather:h.campaign.weather,events:[]};
 h.renderer.setReplayFrame(frame);expect(picture()).toBeNull(); // same car ID, not its live observer
 const recorder=new ReplayRecorder('fixture','hash');expect(recorder.record({...frame,vehicles:manager.replayVehicles()})).toBe(true);
 actor.boardingS=.9;expect(recorder.record({...frame,timeS:.9,worldUtcMs:frame.worldUtcMs+900,vehicles:manager.replayVehicles()})).toBe(true);
 actor.boardingS=0;expect(recorder.record({...frame,timeS:1.8,worldUtcMs:frame.worldUtcMs+1800,vehicles:manager.replayVehicles()})).toBe(true);
 const replay=importReplay(recorder.export(),'fixture','hash');expect(replay.frames[0]!.vehicles[0]!.speedObserverS).toBe(1.8);expect(replay.frames[2]!.vehicles[0]).not.toHaveProperty('speedObserverS');
 h.renderer.setReplayFrame(sampleReplay(replay,0));expect(picture()).toEqual(live);
 h.renderer.setReplayFrame(sampleReplay(replay,.45));expect(picture()).toEqual(liveMiddle);
 h.renderer.setReplayFrame(sampleReplay(replay,1.8));expect(picture()).toBeNull();
 h.renderer.setReplayFrame(sampleReplay(replay,0));expect(picture()).toEqual(live);
 h.renderer.setReplayFrame(null);expect(picture()).toBeNull(); // restores live actor's completed boarding
 for(const invalid of [-.1,2.1,null,'1',{}]){const bad=structuredClone(replay);Object.assign(bad.frames[0]!.vehicles[0]!,{speedObserverS:invalid});expect(()=>importReplay(JSON.stringify(bad),'fixture','hash')).toThrow(/speed observer/);}
 const bad=structuredClone(replay);bad.frames[0]!.vehicles[0]!.actorKind='civilian';expect(()=>importReplay(JSON.stringify(bad),'fixture','hash')).toThrow(/speed observer/);
});
