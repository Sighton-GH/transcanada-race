import { SeatMotion } from '../src/vehicles/handling';
import {CrashSequence} from '../src/app/crash-sequence';
import {BaseTexture} from '@babylonjs/core/Materials/Textures/baseTexture';
import { SupportTruckVisual } from '../src/render/support-truck';
import { RoadScenesVisual } from '../src/render/road-scenes';
import type { WorldRoute } from '../src/world/route';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { ChaseFollow } from '../src/render/chase-camera';
import { MouseLook } from '../src/render/mouse-look';
import { GameRenderer } from '../src/render/renderer';
import { TransCanadaGame } from '../src/app/game';
import { ArrivalFrameGate } from '../src/ui/photo-options';
import { EyeAdaptation } from '../src/render/look/exposure';
import { RouteClockCache } from '../src/world/time-zones';
import { WebGLFrameQueue } from '../src/render/frame-queue';
import { defaultSettings } from '../src/app/settings';
import { createCampaign } from '../src/race/campaign';
import { createVehicleState, VEHICLES } from '../src/vehicles';
import { atmosphereStub } from './support/atmosphere-stub';

// Exercise the actual renderer orchestration and actual cameras, with explicit
// upload sinks and a fake GL command stream. These are not GPU performance tests.
const fixtures: { queue: WebGLFrameQueue; scene: Scene; engine: NullEngine }[] = [];
function fixture() {
  const engine = new NullEngine({ renderWidth: 64, renderHeight: 64, textureSize: 64, deterministicLockstep: false, lockstepMaxSteps: 4 });
  const scene = new Scene(engine);
  const camera = new FreeCamera('driving-camera', new Vector3(0, 3, -8), scene);
  const orbit = new ArcRotateCamera('photo-camera', -2, 1, 8, Vector3.Zero(), scene);
  scene.activeCamera = camera;
  let signaled = true, serial = 0;
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 1, ALREADY_SIGNALED: 2, CONDITION_SATISFIED: 3, TIMEOUT_EXPIRED: 4, WAIT_FAILED: 5,
    VENDOR: 10, RENDERER: 11, VERSION: 12,
    isContextLost: vi.fn(() => false), fenceSync: vi.fn(() => ({ serial: serial++ })), flush: vi.fn(), deleteSync: vi.fn(),
    clientWaitSync: vi.fn(() => signaled ? 3 : 4), finish: vi.fn(), getExtension: vi.fn(() => null), getParameter: vi.fn(() => 'explicit mock GL'),
  };
  // One frame in flight, so each test can hold the queue full with a single pending fence.
  const queue = new WebGLFrameQueue(gl as unknown as WebGL2RenderingContext, undefined, 1);
  const canvas = { getContext: vi.fn(() => gl), toBlob: vi.fn(), removeEventListener: vi.fn(), width: 64, height: 64 };
  const settings = { ...defaultSettings(), quality: 'Minimum' as const };
  const root = new TransformNode('player-rig', scene);
  const sky = new Mesh('sky', scene); Object.assign(sky, { material: { emissiveColor: Color3.White() } });
  const water = new Mesh('water', scene), tree = new Mesh('tree', scene);
  new Mesh('source-terrain-fixture', scene); new Mesh('source-backed-road-fixture', scene);
  const playerUpdate = vi.fn(), playerSetWeather = vi.fn(), worldUpdate = vi.fn(), weatherUpdate = vi.fn(), draw = vi.fn();
  const preparationAbort = new AbortController();
  const physicalStates = new Map<string, ReturnType<typeof createVehicleState>>();
  const renderer = Object.create(GameRenderer.prototype) as GameRenderer;
  Object.assign(renderer, { seatMotion: new SeatMotion(),arrival:new ArrivalFrameGate(),panelClock:new RouteClockCache(),panelTime:'--:--',people:{update:vi.fn(),recordedCrews:()=>new Map(),dispose:vi.fn()},
    look: new MouseLook(), stopLook: () => undefined, chase: new ChaseFollow(), chaseOffset: Vector3.Zero(), presenter: null, sunward: new Vector3(.4, .8, .2),
    engine, scene, camera, orbit, canvas, api: 'WebGL 2', fallbackReason: '', settings, mode: 'chase',
    route: { undividedAt:()=>false,sample: () => ({ lat: 49.37, lon: -123.27,x:0,y:0,z:0,width:8,heading:0,height:0,structure:'road' }) }, origin: Vector3.Zero(),
    player: { root, cockpitEye: new Vector3(0, 0.7, 0), meshes: [], update: playerUpdate, setWeather: playerSetWeather,setLights:vi.fn(), dispose: vi.fn() },
    world: { snow: { amount: 0 }, root: new TransformNode('world', scene), water, trees: [tree], update: worldUpdate, setAmbience: vi.fn(), dispose: vi.fn() },
    weather: { update: weatherUpdate, dispose: vi.fn() }, sky,
    ...atmosphereStub(), eye:new EyeAdaptation(), aircraftLight: { intensity: 0 },
    supportTruck: new SupportTruckVisual(scene), roadScenes: new RoadScenesVisual(scene, null as unknown as WorldRoute),
    npc: new Map(), npcDetail: new Map(), aircraft: new Map(), visualStates: new Map(), physicalStates, worldActors: { ground: new Map(), helicopter: null },
    preparedActorRunId: null, preparedActorIds: new Set<string>(), preparedActorBudget: null,
    frameQueue: queue, preparationAbort, warming: false, profiling: false, warmupTask: null, actorCompilation: null, resizePending: false,
    captureRequested: false, replayFrame: null, drawTrace: [], lastLightTime: -Infinity, lastScale: 1,
    seaTime: 0, weatherRain: 0, shadow: null, observer: { disconnect: vi.fn() },
    drawFrame: draw, prewarmActors: vi.fn(async () => undefined),
  });
  vi.spyOn(scene, 'whenReadyAsync').mockResolvedValue(undefined);
  const state = createVehicleState(VEHICLES[0]!);
  const campaign = createCampaign({ carId: state.definitionId, vehicleIds: VEHICLES.map(def => def.id), seed: 12 });
  campaign.paused = true;
  const h = { renderer, engine, scene, camera, root, queue, gl, canvas, state, campaign, physicalStates, playerUpdate, playerSetWeather, worldUpdate, weatherUpdate, draw, preparationAbort,
    signal: (value: boolean) => { signaled = value; },
    uploadCount: () => playerUpdate.mock.calls.length + worldUpdate.mock.calls.length + weatherUpdate.mock.calls.length,
  };
  fixtures.push(h); return h;
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => setTimeout(() => callback(performance.now()), 16) as unknown as number);
});
afterEach(() => {
  for (const h of fixtures.splice(0)) { h.queue.clear(); h.scene.dispose(); h.engine.dispose(); }
  vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks();
});

describe('renderer admission covers cosmetic uploads', () => {
  it('keeps camera tracking and stages only the newest state while a previous GPU frame is pending', () => {
    const h = fixture(); h.signal(false); h.queue.submittedFrame();
    const initialCamera = h.camera.position.clone();
    let latest = h.state, latestCampaign = h.campaign;
    for (let frame = 1; frame <= 6; frame++) {
      latest = structuredClone(h.state); latest.position.x = frame * 3; latest.elapsedS = frame;
      latestCampaign = { ...h.campaign, elapsedS: frame };
      const unchanged = structuredClone(latest);
      h.renderer.update(latest, latestCampaign, 1 / 60);
      expect(h.renderer.render(16)).toBe(false);
      expect(latest).toEqual(unchanged);
    }
    expect(Vector3.Distance(h.camera.position, initialCamera)).toBeGreaterThan(0.1);
    expect(h.root.position.x).toBe(18);
    expect(h.uploadCount()).toBe(0); expect(h.draw).not.toHaveBeenCalled();
    expect(h.gl.clientWaitSync).toHaveBeenCalledTimes(6);
    h.signal(true); expect(h.renderer.render(112)).toBe(true);
    expect(h.playerUpdate).toHaveBeenCalledExactlyOnceWith(latest, false, defaultSettings().reducedMotion);
    expect(h.worldUpdate.mock.calls[0]![0]).toBe(latestCampaign.elapsedS);
    expect(h.weatherUpdate).toHaveBeenCalledOnce(); expect(h.draw).toHaveBeenCalledOnce();
    expect(h.playerUpdate.mock.invocationCallOrder[0]).toBeLessThan(h.draw.mock.invocationCallOrder[0]!);
    expect(h.queue.diagnostics().inFlight).toBe(1);
  });

  it('updates player and replay traffic orientations in their existing quaternion objects', () => {
    const h=fixture(), id='audit-npc',carId=h.state.definitionId;
    const npcRoot=new TransformNode(carId+'-rig',h.scene);
    const npc=Reflect.get(h.renderer,'npc') as Map<string,unknown>;
    npc.set(id,{root:npcRoot,meshes:[],update:vi.fn()});
    const refs:Quaternion[]=[];
    for(const [frame,heading] of [.2,-1.3,Math.PI].entries()){
      const exact=Quaternion.RotationYawPitchRoll(heading,.1,-.04);
      h.state.heading=heading;
      const rotation=frame===1?undefined:{x:exact.x,y:exact.y,z:exact.z,w:exact.w};
      const vehicle={id,carId,x:20,y:1,z:30,heading,speedMps:4,steer:0,wheelAngle:0,damage:0,...(rotation?{rotation}:{})};
      h.renderer.setReplayFrame({timeS:frame+1,worldUtcMs:h.campaign.worldUtcMs,progressM:0,vehicles:[vehicle],weather:h.campaign.weather,events:[]});
      h.renderer.update(h.state,h.campaign,1/60,rotation);
      expect(h.renderer.render((frame+1)*16)).toBe(true);
      const wanted=rotation?exact:Quaternion.FromEulerAngles(0,heading,0);
      for(const [i,root] of [h.root,npcRoot].entries()){
        const q=root.rotationQuaternion!;
        expect(q.asArray()).toEqual(wanted.asArray());
        expect(root.computeWorldMatrix().asArray()).toEqual(Matrix.Compose(root.scaling,wanted,root.position).asArray());
        if(frame===0)refs[i]=q;else expect(q).toBe(refs[i]);
      }
    }
  });

  it.each([
    { kind: 'rain', intensity: .55, wetness: .62, elapsedS: 12, wiperActive: true },
    { kind: 'snow', intensity: .3, wetness: .48, elapsedS: 18, wiperActive: true },
    { kind: 'clear', intensity: .02, wetness: .48, elapsedS: 18, wiperActive: false },
    { kind: 'fog', intensity: .4, wetness: .31, elapsedS: 24, wiperActive: false },
  ] as const)('submits $kind car weather through real update/render', ({ kind, intensity, wetness, elapsedS, wiperActive }) => {
    const h = fixture();
    const weather = { ...h.campaign.weather, kind, target: kind, intensity, wetness, fog: kind === 'fog' ? .72 : 0 };
    h.renderer.update(h.state, { ...h.campaign, elapsedS, weather }, 1 / 60);
    expect(h.renderer.render(16)).toBe(true);
    expect(h.playerSetWeather).toHaveBeenCalledExactlyOnceWith({ rain: kind === 'rain' ? weather.intensity : 0, wetness, wiperActive, timeS: elapsedS });
  });

  it('uses recorded replay time for car weather and defers every weather upload rejected by the frame queue', () => {
    const h = fixture();
    const weather = { ...h.campaign.weather, kind: 'rain' as const, target: 'rain' as const, intensity: .7, wetness: .83 };
    const recordedTimeS = 31.25;
    h.renderer.setReplayFrame({
      timeS: recordedTimeS, worldUtcMs: h.campaign.worldUtcMs, progressM: h.campaign.progressM, season: h.campaign.season,
      vehicles: [], aircraft: [], weather, events: [],
    });
    const campaign = { ...h.campaign, elapsedS: 88, weather };
    h.signal(false); h.queue.submittedFrame();
    h.renderer.update(h.state, campaign, 1 / 60);
    expect(h.renderer.render(16)).toBe(false);
    expect(h.playerUpdate).not.toHaveBeenCalled(); expect(h.playerSetWeather).not.toHaveBeenCalled();
    h.signal(true);
    expect(h.renderer.render(32)).toBe(true);
    expect(h.playerSetWeather).toHaveBeenCalledExactlyOnceWith({ rain: weather.intensity, wetness: weather.wetness, wiperActive: true, timeS: recordedTimeS });
  });

  it('preserves a requested photo through deferral and requests image encoding only after an admitted draw', () => {
    const h = fixture(); h.signal(false); h.queue.submittedFrame();
    h.renderer.update(h.state, h.campaign, 1 / 60); h.renderer.capturePhoto();
    expect(h.renderer.render(16)).toBe(false); expect(h.canvas.toBlob).not.toHaveBeenCalled(); expect(h.uploadCount()).toBe(0);
    h.signal(true); expect(h.renderer.render(32)).toBe(true);
    expect(h.canvas.toBlob).toHaveBeenCalledOnce();
    expect(h.draw.mock.invocationCallOrder[0]).toBeLessThan(h.canvas.toBlob.mock.invocationCallOrder[0]!);
    expect(h.renderer.render(48)).toBe(true); expect(h.canvas.toBlob).toHaveBeenCalledOnce();
  });

  it('does not upload staged work when admission detects a lost context', () => {
    const h = fixture(); h.queue.submittedFrame(); h.renderer.update(h.state, h.campaign, 1 / 60);
    h.gl.isContextLost.mockReturnValue(true);
    expect(() => h.renderer.render(16)).toThrow(/context lost/);
    expect(h.uploadCount()).toBe(0); expect(h.draw).not.toHaveBeenCalled(); expect(h.gl.deleteSync).toHaveBeenCalledOnce();
  });

  it('retains the forest examples through both mirror draws and releases them before the race', async () => {
    const h = fixture(), card = new Mesh('card', h.scene), release = vi.fn();
    const drawCockpitPasses = vi.fn(() => {
      expect(card.isDisposed()).toBe(false);
      expect(release).not.toHaveBeenCalled();
    });
    Object.assign(Reflect.get(h.renderer, 'world'), { forest: { rehearseNear: () => release, rehearseCard: () => card, verge: { prime: vi.fn() } } });
    Object.assign(Reflect.get(h.renderer, 'player'), { mirrorSurfaces: [{}] });
    Object.assign(h.renderer, { mirrors: {}, preparedPasses: new WeakMap(), crashesReady: { has: () => true, add: vi.fn() }, drawCockpitPasses, applyVisualUpdates: vi.fn() });
    const ready = h.renderer.warmup();
    await vi.runAllTimersAsync(); await ready;
    expect(drawCockpitPasses).toHaveBeenCalledTimes(2);
    expect(card.isDisposed()).toBe(true);
    expect(release).toHaveBeenCalledOnce();
  });

  it('keeps a restored rig through a frame without a physical body and reuses it on promotion', async () => {
    const h = fixture(), rival = h.campaign.rivals[0]!;
    rival.status = 'racing';
    rival.vehicle.position = { ...h.state.position, z: h.state.position.z + 10 };
    h.renderer.update(h.state, h.campaign, 1 / 60);
    const ready = h.renderer.warmup({ promotionRadiusM: 100, maxActors: 1 });
    await vi.runAllTimersAsync(); await ready;
    const rig = h.scene.transformNodes.find(node => node.name === `${rival.carId}-rig`)!;
    expect(rig.isEnabled()).toBe(true);
    h.renderer.update(h.state, h.campaign, 1 / 60);
    expect(h.renderer.render(16)).toBe(true);
    expect(rig.isDisposed()).toBe(false);
    expect(rig.isEnabled()).toBe(false);
    h.physicalStates.set(rival.id, rival.vehicle);
    h.renderer.update(h.state, h.campaign, 1 / 60);
    expect(h.renderer.render(16)).toBe(true);
    expect(rig.isEnabled()).toBe(true);
    expect(h.scene.transformNodes.filter(node => node.name === rig.name)).toEqual([rig]);
  });

  it('uploads only at preparation draws and leaves changes received during the final warmup fence staged', async () => {
    const h = fixture(); let ready: () => void = () => undefined;
    vi.mocked(h.scene.whenReadyAsync).mockImplementationOnce(() => new Promise<void>(resolve => { ready = resolve; }));
    h.renderer.update(h.state, h.campaign, 1 / 60);
    const pending = h.renderer.warmup(); await Promise.resolve(); await Promise.resolve();
    expect(h.draw).toHaveBeenCalledOnce(); expect(h.uploadCount()).toBe(3);
    const newer = structuredClone(h.state); newer.position.x = 12; newer.elapsedS = 2;
    h.renderer.update(newer, { ...h.campaign, elapsedS: 2 }, 1 / 60);
    expect(h.uploadCount()).toBe(3); expect(h.renderer.render(16)).toBe(false);
    ready(); await vi.advanceTimersByTimeAsync(32);
    expect(h.draw).toHaveBeenCalledTimes(3);
    const beforeFence = h.uploadCount();
    const latest = structuredClone(newer); latest.position.x = 19; latest.elapsedS = 3;
    h.renderer.update(latest, { ...h.campaign, elapsedS: 3 }, 1 / 60);
    expect(h.uploadCount()).toBe(beforeFence);
    await vi.runAllTimersAsync(); await pending;
    expect(h.uploadCount()).toBe(beforeFence);
    expect(h.renderer.render(48)).toBe(true);
    expect(h.playerUpdate.mock.calls.at(-1)![0]).toBe(latest);
    expect(h.worldUpdate.mock.calls.at(-1)![0]).toBe(3);
  });

  it('settles the staged view before profiling and admits no updates under the exclusive profile lock', async () => {
    const h = fixture(); h.renderer.update(h.state, h.campaign, 1 / 60);
    const pending = h.renderer.profile(() => undefined);
    await Promise.resolve(); await Promise.resolve();
    expect(h.uploadCount()).toBe(3);
    const changed = structuredClone(h.state); changed.position.x = 99; changed.elapsedS = 100;
    h.renderer.update(changed, { ...h.campaign, elapsedS: 100 }, 1 / 60);
    expect(h.renderer.render(16)).toBe(false); expect(h.uploadCount()).toBe(3);
    await vi.runAllTimersAsync(); const report = await pending;
    expect(report.restored).toBe(true); expect(report.variants).toHaveLength(7);
    expect(h.uploadCount()).toBe(3); expect(h.root.position.x).toBe(h.state.position.x);
    expect(h.renderer.render(32)).toBe(true); expect(h.uploadCount()).toBe(3);
    h.renderer.update(changed, { ...h.campaign, elapsedS: 100 }, 1 / 60);
    expect(h.renderer.render(48)).toBe(true); expect(h.playerUpdate.mock.calls.at(-1)![0]).toBe(changed);
  });

  it('releases warmup ownership after a synchronous first-draw failure so a subsequent preparation can run', async () => {
    const h = fixture(); h.draw.mockImplementationOnce(() => { throw new Error('first draw failed'); });
    await expect(h.renderer.warmup()).rejects.toThrow('first draw failed');
    const retry = h.renderer.warmup();
    await vi.runAllTimersAsync(); await expect(retry).resolves.toBeUndefined();
    expect(h.draw).toHaveBeenCalledTimes(4);
  });

  it.each(['dispose', 'context-loss'] as const)('rejects an in-progress preparation on %s even when scene readiness never settles', async interruption => {
    const h = fixture();
    // Babylon clears ready observers on disposal without settling whenReadyAsync.
    vi.mocked(h.scene.whenReadyAsync).mockImplementationOnce(() => new Promise<void>(() => undefined));
    let outcome = 'pending';
    const pending = h.renderer.warmup();
    void pending.then(() => { outcome = 'resolved'; }, () => { outcome = 'rejected'; });
    await Promise.resolve(); await Promise.resolve();
    expect(h.draw).toHaveBeenCalledOnce();
    if (interruption === 'dispose') h.renderer.dispose();
    else {
      // Explicit context-loss delivery: the constructor's real engine callback
      // aborts this token. No real GPU/device-loss claim is made by this fixture.
      h.gl.isContextLost.mockReturnValue(true); h.preparationAbort.abort();
    }
    await vi.runAllTimersAsync();
    expect(outcome).toBe('rejected');
    if (interruption === 'dispose') expect(h.renderer.render(16)).toBe(false);
    else expect(() => h.renderer.render(16)).toThrow(/context lost/);
    expect(h.draw).toHaveBeenCalledOnce();
  });
});

it('takes one sky slice on a live frame after the lighting clock is invalidated',()=>{
 const h=fixture(),sky=Reflect.get(h.renderer,'atmosphere');Reflect.set(h.renderer,'reflectionSize',128);
 h.campaign.paused=false;
 h.scene.environmentTexture=new BaseTexture(h.scene);
 h.renderer.update(h.state,h.campaign,1/60);
 expect(h.renderer.render(16)).toBe(true);
 expect(sky.leapEnvironment).not.toHaveBeenCalled();
 expect(sky.environment).toHaveBeenCalledOnce();
 expect(sky.environment).toHaveBeenCalledWith(64,false);
});

it('has the whole new sky in the reflections before a restored drive is shown, also when a frame was drawn in between',async()=>{
 vi.useFakeTimers();
 try{
  const h=fixture(),sky=Reflect.get(h.renderer,'atmosphere');Reflect.set(h.renderer,'reflectionSize',128);
  h.scene.environmentTexture=new BaseTexture(h.scene);
  // Day in the menu, then a drive at night.
  h.renderer.update(h.state,h.campaign,1/60);expect(h.renderer.render(16)).toBe(true);
  h.campaign.worldUtcMs+=12*3600e3;h.renderer.update(h.state,h.campaign,0);expect(h.renderer.render(16)).toBe(true);
  expect(sky.leapEnvironment).not.toHaveBeenCalled();
  h.renderer.update(h.state,h.campaign,0);const ready=h.renderer.warmup();await vi.runAllTimersAsync();await ready;
  expect(sky.leapEnvironment).toHaveBeenCalledOnce();expect(sky.leapEnvironment).toHaveBeenCalledWith(64);
 }finally{vi.useRealTimers();}
});

it.each(['chase','cockpit'] as const)('keeps a live %s drag through idle crash updates and cancels it on impact', mode=>{
 const h=fixture(),look=Reflect.get(h.renderer,'look') as MouseLook,crash=new CrashSequence();
 crash.setReducedMotion(true);
 h.renderer.setCamera(mode);
 const frame=()=>{
  h.renderer.setCrash(crash.view(1/60),crash.drainBursts());
  h.renderer.update(h.state,h.campaign,1/60);
 };
 look.hold();look.drag(200,30,mode==='cockpit');frame();frame();
 expect(h.renderer.mouseLook.yaw).toBeCloseTo(1.2);expect(look.holding).toBe(true);
 crash.impact(18,'front',h.state.position);frame();
 expect(look.active).toBe(false);
 look.hold();crash.startTotalled('violent-crash');frame();
 expect(look.active).toBe(false);
});

it('rehearses roadworks with receiving signs and instanced lamps and releases every probe',()=>{
 const engine=new NullEngine(),scene=new Scene(engine);
 const context=new Proxy({}, {get:(_,key)=>key==='measureText'?()=>({width:10}):()=>undefined,set:()=>true});
 engine.createCanvas=(width,height)=>({width,height,getContext:()=>context,remove(){}}) as unknown as ReturnType<NullEngine['createCanvas']>;
 const works=new RoadScenesVisual(scene,null as unknown as WorldRoute);
 try{
  const release=works.rehearse();
  expect(scene.getMeshByName('warm-faces')?.receiveShadows).toBe(true);
  expect(scene.getMeshByName('warm-core')?.hasThinInstances).toBe(true);
  expect(scene.getMeshByName('warm-glow')?.alwaysSelectAsActiveMesh).toBe(true);
  release();expect(scene.meshes.filter(m=>m.name.startsWith('warm-'))).toHaveLength(0);
 }finally{works.dispose();scene.dispose();engine.dispose();}
});

describe('WebGPU warmup queue completion',()=>{
  const prepareQueue=()=>{
    const h=fixture();Reflect.set(h.renderer,'api','WebGPU');Reflect.set(h.renderer,'mode','menu');let complete:()=>void=()=>undefined;
    const receipt=new Promise<void>(resolve=>{complete=resolve;}),done=vi.fn(()=>receipt);Reflect.set(h.engine,'_device',{queue:{onSubmittedWorkDone:done}});
    return {h,complete,done};
  };
  it('does not claim readiness when asynchronous WebGPU draw pipelines are still pending at the frame limit',async()=>{
    const {h,complete,done}=prepareQueue(),mark=vi.fn();vi.spyOn(h.engine,'areAllEffectsReady').mockReturnValue(false);complete();
    const ready=h.renderer.warmup(undefined,mark);void ready.catch(()=>undefined);await vi.advanceTimersByTimeAsync(10_000);
    await expect(ready).rejects.toThrow(/rendering completion timed out/i);expect(mark).not.toHaveBeenCalledWith('warmup:frames-ready');expect(done).not.toHaveBeenCalled();
  });
  it('accepts draw pipelines completed on the final allowed WebGPU preparation frame',async()=>{
    const {h,complete,done}=prepareQueue(),mark=vi.fn();vi.spyOn(h.engine,'areAllEffectsReady').mockImplementation(()=>h.draw.mock.calls.length>=601);complete();
    const ready=h.renderer.warmup(undefined,mark);await vi.advanceTimersByTimeAsync(10_000);await expect(ready).resolves.toBeUndefined();
    expect(h.draw).toHaveBeenCalledTimes(601);expect(mark).toHaveBeenCalledWith('warmup:frames-ready');expect(done).toHaveBeenCalledOnce();
  });
  it('never marks a silent WebGPU command queue ready after its bounded preparation wait',async()=>{
    const {h,complete,done}=prepareQueue(),mark=vi.fn(),ready=h.renderer.warmup(undefined,mark);void ready.catch(()=>undefined);
    try{await vi.advanceTimersByTimeAsync(100);expect(done).toHaveBeenCalledOnce();expect(mark).not.toHaveBeenCalledWith('warmup:queue-done');
      await vi.advanceTimersByTimeAsync(10_000);await expect(ready).rejects.toThrow(/rendering completion timed out/i);expect(mark).not.toHaveBeenCalledWith('warmup:queue-done');}
    finally{complete();}
  });
  it('clears the queue deadline and cannot certify a completion after device loss',async()=>{
    const {h,complete,done}=prepareQueue(),mark=vi.fn(),ready=h.renderer.warmup(undefined,mark);void ready.catch(()=>undefined);await vi.advanceTimersByTimeAsync(100);expect(done).toHaveBeenCalledOnce();const timers=vi.getTimerCount();
    h.preparationAbort.abort(new Error('Graphics context was lost'));await expect(ready).rejects.toThrow(/context was lost/i);await Promise.resolve();expect(vi.getTimerCount()).toBeLessThan(timers);
    complete();await Promise.resolve();expect(mark).not.toHaveBeenCalledWith('warmup:queue-done');
  });
  it('reports a rejected or missing WebGPU queue receipt as a recoverable graphics completion failure',async()=>{
    const {h,done}=prepareQueue();done.mockRejectedValueOnce(new Error('device refused receipt'));const ready=h.renderer.warmup();void ready.catch(()=>undefined);await vi.advanceTimersByTimeAsync(100);await expect(ready).rejects.toThrow(/frame completion failed/i);
    Reflect.set(h.engine,'_device',{});const retry=h.renderer.warmup();void retry.catch(()=>undefined);await vi.advanceTimersByTimeAsync(100);await expect(retry).rejects.toThrow(/frame completion failed/i);
  });
  it('clears the queue deadline when the graphics completion actually arrives',async()=>{
    const {h,complete,done}=prepareQueue(),mark=vi.fn(),ready=h.renderer.warmup(undefined,mark);await vi.advanceTimersByTimeAsync(100);expect(done).toHaveBeenCalledOnce();const timers=vi.getTimerCount();expect(timers).toBeGreaterThan(0);
    complete();await ready;expect(mark).toHaveBeenCalledWith('warmup:queue-done');expect(vi.getTimerCount()).toBeLessThan(timers);
  });
});

it.each(['paused','photo'] as const)('continues drawing the %s view when Auto cannot stop a running drive for preparation',mode=>{
  const h=fixture();Object.assign(h.renderer,{settings:{...defaultSettings(),quality:'Auto'},adaptive:{tier:4,prepared:1,needsWhole:()=>true,sample:()=>1},autoTier:4,preparedTier:1,rememberedAtS:Infinity,memoryWatch:{short:()=>false},load:{take:()=>null,submitted:vi.fn()},autoFloor:()=>1,mode:mode==='photo'?'photo':'chase'});
  const game=Object.assign(Object.create(TransCanadaGame.prototype),{renderer:h.renderer,mode,running:true,ready:true,clock:{paused:true},campaign:{paused:true},profileBusy:false,settingLevel:false});
  (Reflect.get(game,'followLevel') as ()=>void).call(game);const warmup=vi.spyOn(h.renderer,'warmup');
  expect(h.renderer.render(80)).toBe(true);expect(h.draw).toHaveBeenCalledOnce();expect(warmup).not.toHaveBeenCalled();
});
