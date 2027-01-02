import { SeatMotion } from '../src/vehicles/handling';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { ChaseFollow } from '../src/render/chase-camera';
import { MouseLook } from '../src/render/mouse-look';
import { GameRenderer, type CameraMode } from '../src/render/renderer';
import { ArrivalFrameGate } from '../src/ui/photo-options';
import { behindAlpha, orbitLimitM, WATCH_CAMERA, WatchCameraRig, type WatchOrbit } from '../src/render/watch-camera';
import { DEFAULT_BINDINGS, defaultSettings, validateSettings } from '../src/app/settings';
import { createCampaign } from '../src/race/campaign';
import { createVehicleState, VEHICLES } from '../src/vehicles';

// G08 Controls: watch mode's follow camera and its key. Geometry only; no GPU pixels are claimed.
const orbitPosition = (orbit: WatchOrbit) => ({
  x: orbit.target.x + orbit.radius * Math.cos(orbit.alpha) * Math.sin(orbit.beta),
  y: orbit.target.y + orbit.radius * Math.cos(orbit.beta),
  z: orbit.target.z + orbit.radius * Math.sin(orbit.alpha) * Math.sin(orbit.beta),
});
const forward = (heading: number) => ({ x: Math.sin(heading), z: Math.cos(heading) });
const right = (heading: number) => ({ x: Math.cos(heading), z: -Math.sin(heading) });
function settle(rig: WatchCameraRig, orbit: WatchOrbit, position: { x: number; y: number; z: number }, heading: number, seconds = 3) {
  for (let t = 0; t < seconds; t += 1 / 60) rig.follow(orbit, position, heading, 1 / 60);
}

describe('watch camera rig', () => {
  it.each([0, .9, -2.4, Math.PI])('starts behind and above the car at heading %s', heading => {
    const rig = new WatchCameraRig(), orbit: WatchOrbit = { alpha: 0, beta: 0, radius: 0, target: { x: 0, y: 0, z: 0 } };
    const car = { x: 120, y: 14, z: -40 };
    rig.reset(orbit); rig.follow(orbit, car, heading, 1 / 60);
    const eye = orbitPosition(orbit), f = forward(heading);
    expect(orbit.alpha).toBeCloseTo(behindAlpha(heading), 9);
    expect((eye.x - car.x) * f.x + (eye.z - car.z) * f.z).toBeLessThan(-WATCH_CAMERA.radius * .8);
    expect(eye.y).toBeGreaterThan(car.y + 2);
    expect(orbit.target).toEqual({ x: car.x, y: car.y + WATCH_CAMERA.targetHeightM, z: car.z });
  });
  it('keeps the viewer\'s orbit angle relative to the car as it turns', () => {
    const rig = new WatchCameraRig(), orbit: WatchOrbit = { alpha: 0, beta: 1, radius: 10, target: { x: 0, y: 0, z: 0 } };
    rig.reset(orbit); rig.follow(orbit, { x: 0, y: 0, z: 0 }, .3, 1 / 60);
    orbit.alpha += 1.1; orbit.beta = .7; orbit.radius = 25; // a drag and a zoom between frames
    settle(rig, orbit, { x: 30, y: 2, z: 80 }, .3 + Math.PI / 2);
    expect(rig.offsets.relativeAlpha).toBeCloseTo(1.1, 6);
    expect(Math.cos(orbit.alpha - (behindAlpha(.3 + Math.PI / 2) + 1.1))).toBeCloseTo(1, 4);
    expect(orbit.beta).toBe(.7); expect(orbit.radius).toBe(25);
  });
  it('keeps a pan in the car\'s frame while it drives and turns, and through an origin shift', () => {
    const rig = new WatchCameraRig(), orbit: WatchOrbit = { alpha: 0, beta: 1, radius: 10, target: { x: 0, y: 0, z: 0 } };
    rig.reset(orbit); rig.follow(orbit, { x: 0, y: 0, z: 0 }, 0, 1 / 60);
    const r0 = right(0); orbit.target.x += r0.x * 3; orbit.target.z += r0.z * 3; orbit.target.y += 1; // pan 3 m right, 1 m up
    const heading = 1.2, car = { x: 50, y: 5, z: 200 };
    settle(rig, orbit, car, heading);
    const r = right(heading);
    expect(orbit.target.x).toBeCloseTo(car.x + r.x * 3, 4); expect(orbit.target.z).toBeCloseTo(car.z + r.z * 3, 4);
    expect(orbit.target.y).toBeCloseTo(car.y + WATCH_CAMERA.targetHeightM + 1, 6);
    // Floating-origin rebase: every rendered position moves by -delta, the pan does not change.
    const delta = { x: 256, y: 0, z: -512 };
    orbit.target.x -= delta.x; orbit.target.z -= delta.z; rig.shift(delta);
    rig.follow(orbit, { x: car.x - delta.x, y: car.y, z: car.z - delta.z }, heading, 1 / 60);
    expect(rig.offsets.pan.right).toBeCloseTo(3, 4); expect(rig.offsets.pan.forward).toBeCloseTo(0, 4);
  });
  it('limits a pan to the car\'s surroundings and resets to the default pose', () => {
    const rig = new WatchCameraRig(), orbit: WatchOrbit = { alpha: 0, beta: 1, radius: 10, target: { x: 0, y: 0, z: 0 } };
    rig.reset(orbit); rig.follow(orbit, { x: 0, y: 0, z: 0 }, 0, 1 / 60);
    orbit.target.x += 5000; rig.follow(orbit, { x: 0, y: 0, z: 0 }, 0, 1 / 60);
    const pan = rig.offsets.pan;
    expect(Math.hypot(pan.right, pan.forward, pan.up)).toBeCloseTo(WATCH_CAMERA.maxPanM, 6);
    orbit.alpha += 2; orbit.beta = .4; orbit.radius = 200;
    rig.reset(orbit); rig.follow(orbit, { x: 10, y: 0, z: 10 }, .5, 1 / 60);
    expect(orbit.beta).toBe(WATCH_CAMERA.beta); expect(orbit.radius).toBe(WATCH_CAMERA.radius);
    expect(orbit.alpha).toBeCloseTo(behindAlpha(.5), 9); expect(rig.offsets.pan).toEqual({ right: 0, forward: 0, up: 0 });
  });
  it('keeps an unpanned view exactly on the car while it drives far from the origin', () => {
    const rig = new WatchCameraRig(), orbit: WatchOrbit = { alpha: 0, beta: 1, radius: 10, target: { x: 0, y: 0, z: 0 } };
    rig.reset(orbit);
    // Large rendered coordinates and a turning car: reading the pan back from the orbit leaves rounding.
    for (let i = 0; i < 600; i++) {
      const heading = .3 + i * .004;
      rig.follow(orbit, { x: 7351.37 + i * 1.731, y: 412.9 - i * .013, z: -18227.5 + i * 2.917 }, heading, 1 / 60);
    }
    expect(rig.offsets.pan).toEqual({ right: 0, forward: 0, up: 0 });
    expect(Object.is(rig.offsets.pan.right, -0) || Object.is(rig.offsets.pan.forward, -0) || Object.is(rig.offsets.pan.up, -0)).toBe(false);
  });
  it('smooths the follow heading instead of jumping with a yaw wobble', () => {
    const rig = new WatchCameraRig(), orbit: WatchOrbit = { alpha: 0, beta: 1, radius: 10, target: { x: 0, y: 0, z: 0 } };
    rig.reset(orbit); rig.follow(orbit, { x: 0, y: 0, z: 0 }, 0, 1 / 60);
    rig.follow(orbit, { x: 0, y: 0, z: 0 }, .4, 1 / 60);
    const turned = behindAlpha(0) - orbit.alpha;
    expect(turned).toBeGreaterThan(0); expect(turned).toBeLessThan(.05);
  });
});

const fixtures: { scene: Scene; engine: NullEngine }[] = [];
afterEach(() => { for (const { scene, engine } of fixtures.splice(0)) { scene.dispose(); engine.dispose(); } });
function rendererFixture() {
  const engine = new NullEngine({ renderWidth: 64, renderHeight: 64, textureSize: 64, deterministicLockstep: true, lockstepMaxSteps: 4 });
  const scene = new Scene(engine);
  const camera = new FreeCamera('driving-camera', new Vector3(0, 3, -8), scene);
  const orbit = new ArcRotateCamera('showroom-photo-camera', -2, 1.15, 8, new Vector3(0, 1, 0), scene);
  orbit.lowerRadiusLimit = 2.8; orbit.upperRadiusLimit = 60;
  const attached: boolean[] = [];
  orbit.attachControl = (() => { attached.push(true); }) as typeof orbit.attachControl;
  orbit.detachControl = (() => { attached.push(false); }) as typeof orbit.detachControl;
  const settings = { ...defaultSettings(), quality: 'Minimum' as const, reducedMotion: true };
  const root = new TransformNode('player-rig', scene);
  const sky = new Mesh('sky', scene); Object.assign(sky, { material: { emissiveColor: Color3.White() } });
  const water = new Mesh('water', scene), tree = new Mesh('tree', scene);
  const drawTrace: { mode: CameraMode; cpuMs: number; atMs: number }[] = [];
  const canvas = { getContext: vi.fn(), toBlob: vi.fn(), width: 64, height: 64 } as unknown as HTMLCanvasElement;
  const renderer = Object.create(GameRenderer.prototype) as GameRenderer;
  // The same field set as the menu camera fixture (tests/menu-camera.test.ts), plus the watch rig.
  Object.assign(renderer, { seatMotion: new SeatMotion(),
    look: new MouseLook(), stopLook: () => undefined, chase: new ChaseFollow(), chaseOffset: Vector3.Zero(), presenter: null, sunward: new Vector3(.4, .8, .2),
    engine, scene, camera, orbit, canvas, api: 'WebGL 2', fallbackReason: '', settings, mode: 'chase', watchRig: new WatchCameraRig(),
    route: { sample: (chainage: number) => ({ x: 0, y: 0, z: chainage, lat: 49.37, lon: -123.27, height: 0, chainage, width: 8, sourceId: 'watch-camera-fixture', structure: 'road' as const, heading: 0, grade: 0 }) },
    origin: Vector3.Zero(),
    player: { root, cockpitEye: new Vector3(0, .7, 0), meshes: [], update: vi.fn(), setWeather: vi.fn(), dispose: vi.fn() },
    world: { root: new TransformNode('world', scene), water, trees: [tree], update: vi.fn(), setAmbience: vi.fn(), originMoved: vi.fn(), dispose: vi.fn() },
    weather: { update: vi.fn(), setAmbience: vi.fn(), originMoved: vi.fn(), dispose: vi.fn() }, sky,
    sun: { direction: Vector3.Zero(), position: Vector3.Zero(), intensity: 0 }, hemi: { intensity: 0 }, aircraftLight: { intensity: 0 },
    support: new TransformNode('support', scene), supportBeam: new Mesh('support-beam', scene),
    npc: new Map(), aircraft: new Map(), visualStates: new Map(), physicalStates: new Map(), worldActors: { ground: new Map(), helicopter: null },
    preparedActorRunId: null, preparedActorIds: new Set<string>(), preparedActorBudget: null,
    frameQueue: null, preparationAbort: new AbortController(), warming: false, profiling: false, warmupTask: null, actorCompilation: null, resizePending: false,
    captureRequested: false, replayFrame: null, drawTrace, lastLightTime: -Infinity, lastScale: 1,
    seaTime: 0, weatherRain: 0, shadow: null, observer: { disconnect: vi.fn() },
    arrival:new ArrivalFrameGate(), pendingVisualUpdate: null, disposed: false, menuMotionS: 0, menuOrbitRelease: null, showroom: { show: vi.fn() },
  });
  const state = createVehicleState(VEHICLES[0]!, { x: 40, y: 2, z: 90 });
  const campaign = createCampaign({ carId: state.definitionId, vehicleIds: VEHICLES.map(def => def.id), seed: 12 });
  campaign.paused = true;
  fixtures.push({ scene, engine });
  return { renderer, orbit, camera, scene, attached, state, campaign };
}

describe('renderer watch mode', () => {
  it('orbits with the viewer\'s mouse in watch mode and gives the chase camera back after', () => {
    const { renderer, orbit, camera, scene, attached } = rendererFixture();
    renderer.setCamera('watch');
    expect(renderer.cameraMode).toBe('watch'); expect(scene.activeCamera).toBe(orbit); expect(attached.at(-1)).toBe(true);
    expect(orbit.upperRadiusLimit).toBe(orbitLimitM(renderer.viewDistanceM)); expect(orbit.lowerRadiusLimit).toBe(WATCH_CAMERA.lowerRadiusLimitM);
    expect(orbit.beta).toBe(WATCH_CAMERA.beta); expect(orbit.radius).toBe(WATCH_CAMERA.radius);
    expect(renderer.watchView).toEqual({ relativeAlpha: 0, pan: { right: 0, forward: 0, up: 0 } });
    orbit.radius = 40; renderer.resetWatchCamera(); expect(orbit.radius).toBe(WATCH_CAMERA.radius);
    renderer.setCamera('chase');
    expect(scene.activeCamera).toBe(camera); expect(attached.at(-1)).toBe(false); expect(orbit.upperRadiusLimit).toBe(60); expect(renderer.watchView).toBeNull();
  });
  it('keeps the browser menu off the canvas only in watch mode, so right-drag pans', () => {
    const { renderer } = rendererFixture();
    const menu = (event: Event) => (renderer as unknown as { preventWatchContextMenu: (event: Event) => void }).preventWatchContextMenu(event);
    const event = () => ({ preventDefault: vi.fn() }) as unknown as Event & { preventDefault: ReturnType<typeof vi.fn> };
    const chase = event(); menu(chase); expect(chase.preventDefault).not.toHaveBeenCalled();
    renderer.setCamera('watch'); const watch = event(); menu(watch); expect(watch.preventDefault).toHaveBeenCalledOnce();
  });
  it('follows the car in watch mode on each update and through an origin shift', () => {
    const { renderer, orbit, state, campaign } = rendererFixture();
    renderer.setCamera('watch'); state.heading = .6;
    renderer.update(state, campaign, 1 / 60);
    expect(orbit.target.x).toBeCloseTo(40, 6); expect(orbit.target.z).toBeCloseTo(90, 6); expect(orbit.target.y).toBeCloseTo(2 + WATCH_CAMERA.targetHeightM, 6);
    expect(orbit.alpha).toBeCloseTo(behindAlpha(.6), 9);
    orbit.alpha += .8; // the viewer drags between frames
    state.position = { x: 60, y: 2, z: 120 };
    renderer.update(state, campaign, 1 / 60);
    expect(renderer.watchView!.relativeAlpha).toBeCloseTo(.8, 9);
    expect(orbit.target.x).toBeCloseTo(60, 6); expect(orbit.target.z).toBeCloseTo(120, 6);
    renderer.setOrigin({ x: 32, y: 0, z: 64 });
    renderer.update(state, campaign, 1 / 60);
    expect(orbit.target.x).toBeCloseTo(60 - 32, 6); expect(orbit.target.z).toBeCloseTo(120 - 64, 6);
    expect(renderer.watchView!.pan.right).toBeCloseTo(0, 6); expect(renderer.watchView!.pan.forward).toBeCloseTo(0, 6);
  });
});

describe('autopilot key', () => {
  it('is O by default and unique among the bindings', () => {
    expect(DEFAULT_BINDINGS.autopilot).toBe('KeyO');
    expect(new Set(Object.values(DEFAULT_BINDINGS)).size).toBe(Object.keys(DEFAULT_BINDINGS).length);
  });
  it('gives an older save O without changing its bindings, or a free spare key when O is taken', () => {
    const old: Record<string, string> = { ...DEFAULT_BINDINGS }; delete old.autopilot;
    expect(validateSettings({ version: 1, bindings: old }).bindings).toEqual({ ...old, autopilot: 'KeyO' });
    const taken: Record<string, string> = { ...DEFAULT_BINDINGS, photo: 'KeyO' }; delete taken.autopilot;
    const migrated = validateSettings({ version: 1, bindings: taken }).bindings;
    expect(migrated).toMatchObject(taken); expect(migrated.autopilot).not.toBe('KeyO');
    expect(new Set(Object.values(migrated)).size).toBe(Object.keys(DEFAULT_BINDINGS).length);
    expect(validateSettings(validateSettings({ version: 1, bindings: taken })).bindings).toEqual(migrated);
  });
});

it.each(['watch','photo','replay'] as const)('scales %s zoom with the chosen distance and eases back on a downgrade', mode => {
  const { renderer, orbit, state, campaign } = rendererFixture();
  const settings = Reflect.get(renderer, 'settings');
  const limits = ['Minimum','Low','Medium','High','Ultra','Extreme'].map(level => {
    settings.quality = level;
    renderer.setCamera(mode);
    return orbit.upperRadiusLimit;
  });
  expect(limits).toEqual([75,120,175,250,375,500]);
  orbit.radius = 500;
  settings.renderDistanceM = 2000;
  renderer.update(state,campaign,.1);
  expect(orbit.radius).toBeLessThan(500);
  expect(orbit.radius).toBeGreaterThan(100);
  expect(orbit.upperRadiusLimit).toBe(orbit.radius);
  for(let i=0;i<30;i++)renderer.update(state,campaign,.1);
  expect(orbit.radius).toBe(100);
  expect(orbit.upperRadiusLimit).toBe(100);
});

it('does not put the paused live car crash camera jolt into an unrelated replay cockpit',()=>{
 const {renderer,camera,state,campaign}=rendererFixture();
 renderer.setCamera('cockpit');renderer.update(state,campaign,0);const normal=camera.position.clone();
 const shock={shake:{x:.4,y:.2,z:-.1},orbit:null,message:null};renderer.setCrash(shock);renderer.update(state,campaign,0);
 expect(Vector3.Distance(camera.position,normal)).toBeGreaterThan(.1);
 renderer.setReplayFrame({timeS:0,worldUtcMs:campaign.worldUtcMs,progressM:0,vehicles:[],weather:campaign.weather,events:[]});
 renderer.update(state,campaign,0);expect(Vector3.Distance(camera.position,normal)).toBeLessThan(1e-8);
 // The live crash presentation remains owned by the paused drive.
 renderer.setReplayFrame(null);renderer.update(state,campaign,0);expect(Vector3.Distance(camera.position,normal)).toBeGreaterThan(.1);
});

 it('does not force an unrelated replay chase camera into the live wreck orbit',()=>{
 const {renderer,camera,state,campaign}=rendererFixture();
 renderer.setCamera('chase');camera.position.set(state.position.x,state.position.y+3.1,state.position.z-8.2);renderer.update(state,campaign,0);const normal=camera.position.clone();
 renderer.setCrash({shake:{x:.4,y:.2,z:-.1},orbit:{angleRad:.9,distanceM:16,heightM:6},message:'TOTALLED'});renderer.update(state,campaign,0);
 expect(Vector3.Distance(camera.position,normal)).toBeGreaterThan(1);
 renderer.setReplayFrame({timeS:0,worldUtcMs:campaign.worldUtcMs,progressM:0,vehicles:[],weather:campaign.weather,events:[]});
 renderer.setCamera('replay');renderer.setCamera('chase');camera.position.copyFrom(normal);renderer.update(state,campaign,0);
 expect(Vector3.Distance(camera.position,normal)).toBeLessThan(1e-8);
 renderer.setReplayFrame(null);renderer.update(state,campaign,0);expect(Vector3.Distance(camera.position,normal)).toBeGreaterThan(1);
 });

it('isolates live sparks and smoke from replay, holds a stopped picture and restores the live particles',async()=>{
 const {ArrivalFrameGate}=await import('../src/ui/photo-options');const {CrashEffects}=await import('../src/render/crash-effects');
 const {CrashSequence}=await import('../src/app/crash-sequence');
 const {renderer,state,campaign,scene}=rendererFixture(),effects=new CrashEffects(scene);Object.assign(renderer,{arrival:new ArrivalFrameGate(),crashEffects:effects});
 try{
  renderer.setCamera('cockpit');state.damage.cooling=.9;state.temperatureC=90;for(let i=0;i<4;i++)renderer.update(state,campaign,.1);
  const clean=structuredClone(state);clean.damage.cooling=0;const crash=new CrashSequence();crash.impact(25,'front',state.position,state.heading);renderer.setCrash(crash.view(0),crash.drainBursts());renderer.update(state,campaign,.05);
  const picture=()=>scene.meshes.filter(m=>/^(crash-(spark|debris|smoke)-\d+|coolant-patch)$/.test(m.name)&&m.isEnabled()).map(m=>({name:m.name,p:m.position.asArray(),scale:m.scaling.asArray(),q:m.rotationQuaternion?.asArray(),euler:m.rotation.asArray()}));
  const live=picture();expect(live.length).toBeGreaterThan(0);expect(effects.counts.spark).toBeGreaterThan(0);expect(live.some(m=>m.name==='coolant-patch')).toBe(true);
  const frame=(timeS:number)=>({timeS,worldUtcMs:campaign.worldUtcMs,progressM:0,vehicles:[],weather:campaign.weather,events:[]});
  renderer.setReplayFrame(frame(0));renderer.update(clean,campaign,.05);expect(picture()).toEqual([]);
  // Existing replay smoke comes from the recorded state, rather than the live crash.
  const wreck=structuredClone(clean);wreck.destroyed=true;
  for(const t of [.1,.2,.3,.4]){renderer.setReplayFrame(frame(t));renderer.update(wreck,campaign,.1);}
  const paused=picture();expect(effects.counts.smoke).toBeGreaterThan(0);expect(effects.counts.spark).toBe(0);
  for(let i=0;i<10;i++){renderer.setReplayFrame(frame(.4));renderer.update(wreck,campaign,.1);}
  expect(picture()).toEqual(paused);
  renderer.setReplayFrame(frame(0));renderer.update(clean,campaign,.1);expect(picture()).toEqual([]);
  for(const t of [.1,.2,.3,.4]){renderer.setReplayFrame(frame(t));renderer.update(wreck,campaign,.1);}
  expect(picture()).toEqual(paused); // deterministic traversal after a backward seek
  renderer.resetReplayCrashEffects();renderer.setReplayFrame(frame(.4));renderer.update(wreck,campaign,.1);expect(picture()).toEqual([]); // explicit scrub to the same time
  renderer.setOrigin({x:32,y:0,z:64});renderer.setReplayFrame(null);renderer.update(state,campaign,0);
  expect(picture()).toEqual(live.map(m=>({...m,p:[m.p[0]!-32,m.p[1]!,m.p[2]!-64]})));
 }finally{effects.dispose();}
});

it('borrows no additional meshes and preserves the live particle random stream through replay',async()=>{
 const {CrashEffects}=await import('../src/render/crash-effects');const {CrashSequence}=await import('../src/app/crash-sequence');
 const engineA=new NullEngine(),engineB=new NullEngine(),sceneA=new Scene(engineA),sceneB=new Scene(engineB),a=new CrashEffects(sceneA),b=new CrashEffects(sceneB);
 try{
  const v=createVehicleState('atlas-v16',{x:40,y:2,z:90});v.damage.cooling=.9;v.temperatureC=100;const at=new Vector3(40,2,90);
  const crash=new CrashSequence(),burst=crash.impact(25,'front',v.position,v.heading)!;
  for(const e of [a,b]){e.burst(burst,at,v.heading);for(let j=0;j<4;j++)e.update(.1,v,at.clone(),1);}
  const meshes=sceneA.meshes.length;
  a.beginReplay();const wreck=structuredClone(v);wreck.destroyed=true;for(let j=0;j<10;j++)a.update(.1,wreck,at.clone(),1);a.endReplay();
  expect(sceneA.meshes).toHaveLength(meshes);
  for(const e of [a,b]){e.burst(burst,at,v.heading);for(let j=0;j<4;j++)e.update(.1,v,at.clone(),1);}
  const snapshot=(scene:Scene)=>scene.meshes.filter(m=>m.isEnabled()).map(m=>({name:m.name,p:m.position.asArray(),scale:m.scaling.asArray(),q:m.rotationQuaternion?.asArray(),rotation:m.rotation.asArray(),colour:Reflect.get(m,'instancedBuffers')?.color?.asArray?.()}));
  expect(snapshot(sceneA)).toEqual(snapshot(sceneB));expect(a.counts).toEqual(b.counts);
 }finally{a.dispose();b.dispose();engineA.dispose();engineB.dispose();}
});

it('keeps the replay cockpit still at a held braking frame and independent of previous live or replay seat motion',()=>{
 const {renderer,camera,state,campaign}=rendererFixture();
 Object.assign(Reflect.get(renderer,'settings'),{cameraShake:true,reducedMotion:false});
 renderer.setCamera('cockpit');
 renderer.update(state,campaign,0);const neutral=camera.rotation.clone();
 state.accelerationMps2=-11;state.lateralAccelerationMps2=10;
 for(let i=0;i<12;i++)renderer.update(state,campaign,.05);
 expect(Math.abs(camera.rotation.x-neutral.x)).toBeGreaterThan(.01);
 expect(Math.abs(camera.rotation.z-neutral.z)).toBeGreaterThan(.02);
 const frame={timeS:3,worldUtcMs:campaign.worldUtcMs,progressM:0,vehicles:[],weather:campaign.weather,events:[]};
 renderer.setReplayFrame(frame);
 state.lateralAccelerationMps2=0;
 renderer.update(state,campaign,0);const first=camera.rotation.clone();
 for(let i=0;i<12;i++)renderer.update(state,campaign,.05);
 expect.soft(Vector3.Distance(first,camera.rotation),'paused replay drift').toBeLessThan(1e-8);
 expect.soft(Vector3.Distance(neutral,camera.rotation),'live seat motion leak').toBeLessThan(1e-8);
 state.accelerationMps2=9;renderer.setReplayFrame({...frame,timeS:8});renderer.update(state,campaign,.05);
 state.accelerationMps2=-11;renderer.setReplayFrame(frame);renderer.update(state,campaign,.05);
 expect.soft(Vector3.Distance(first,camera.rotation),'backward seek').toBeLessThan(1e-8);
 renderer.setReplayFrame(null);state.lateralAccelerationMps2=10;
 for(let i=0;i<12;i++)renderer.update(state,campaign,.05);
 expect(Math.abs(camera.rotation.x-neutral.x)).toBeGreaterThan(.01);
 expect(Math.abs(camera.rotation.z-neutral.z)).toBeGreaterThan(.02);
});
