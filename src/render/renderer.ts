import {Engine} from '@babylonjs/core/Engines/engine';
import {ActorDetail,shadowParts} from './actor-detail';
import {RoadScenesVisual,type SceneCar} from './road-scenes';
import type {RoadScene} from '../world/road-scenes';
import type {AbstractEngine} from '@babylonjs/core/Engines/abstractEngine';
import {Scene} from '@babylonjs/core/scene';
import {FreeCamera} from '@babylonjs/core/Cameras/freeCamera';
import {ArcRotateCamera} from '@babylonjs/core/Cameras/arcRotateCamera';
import {HemisphericLight} from '@babylonjs/core/Lights/hemisphericLight';
import {DirectionalLight} from '@babylonjs/core/Lights/directionalLight';
import {SpotLight} from '@babylonjs/core/Lights/spotLight';
import {ShadowGenerator} from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import {Vector3,Quaternion} from '@babylonjs/core/Maths/math.vector';
import {Color3,Color4} from '@babylonjs/core/Maths/math.color';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import {DistantCar} from './distant-car';
import {CrashEffects,bonnetLocal} from './crash-effects';
import type {CrashBurst,CrashView} from '../app/crash-sequence';
import {CockpitMirrors} from './cockpit-mirrors';
import {createActorVisual,createPlayerVisual,prepareActors} from './actor-visual';
import {roadModelOf} from './road-models';
import type {ActorVisual} from './actor-visual';
import {daylight} from './sky-model';
import {HelicopterVisual} from './helicopter';
import {headlampBeam,lightsOf} from './vehicle-lights';
import type {CarVisual} from './car';
import {SupportTruckVisual} from './support-truck';
import {buildWorld} from './world';
import type {StreamedSurfaceKind,SurfaceMesh,WorldVisual} from './world';
import {profileFor,atRenderDistance,autoLightness,autoProfile,adaptiveFloor,guessTier,recallAuto,rememberAuto,AdaptiveQuality,hardwareScaling,verticalFov,MAX_PIXEL_RATIO,MOBILE_AUTO,MOBILE_PIXEL_RATIO} from './quality';
import {levelTrafficShare} from '../ai/traffic-density';
import {isMobileDevice} from '../app/device';
import {FrameLoad,deviceMemory,deviceName,gpuDone} from './frame-load';
import {solarDirection} from './solar';
import {WeatherVisual} from './weather';
import {Atmosphere} from './atmosphere';
import {PostEffects} from './post';
import {gradeGround} from './ground-grade';
import type {Settings} from '../app/settings';
import type {VehicleState,VehicleDefinition} from '../vehicles/types';
import {getVehicleDefinition} from '../vehicles/definitions';
import {replayVehicleState} from './replay-vehicle';
import {observeWebGLReadiness} from './scene-readiness-observer';
import type {ReplayFrame} from '../race/replay';
import type {WorldRoute} from '../world/route';
import type {TerrainGrid} from '../world/terrain';
import type {CampaignState} from '../race/types';
import {drawnWeather,skyUtcMs} from '../race/drive-look';
import {sceneryLook,type SceneryLook} from './scenery-look';
import type {WorldActorScene} from '../ai/world-actors';
import {NPC_VEHICLES} from '../vehicles/npc-definitions';
import {profileRendering} from './profile-rendering';
import {waitForWebGLCompletion} from './webgl-completion';
import {selectRestoredVisuals} from './restored-visuals';
import {RIVAL_DRAW_RANGE_M,rivalVisualSource} from './rival-visibility';
import type {RestoredVisualBudget} from './restored-visuals';
import {WebGLFrameQueue} from './frame-queue';
import {MENU_CAMERA,menuCameraArcRadians,solveMenuCameraPose,captureOrbitPose,applyOrbitPose} from './menu-camera';
import {WATCH_CAMERA,WatchCameraRig} from './watch-camera';
import type {OrbitPose} from './menu-camera';
const UPSCALED_FLOOR=.67;
import {ChaseFollow} from './chase-camera';
import {DEPTH_OPTIONS,NEAR_M} from './depth';
import type {BodyPresenter} from '../app/drive-presentation';
/** Which shapes the cars get at each graphics level. */
const carTier=(detail:number)=>detail<2?0:detail<3?1:2;
export type CameraMode='chase'|'cockpit'|'photo'|'menu'|'replay'|'watch';
export class GameRenderer {
 readonly scene:Scene;readonly camera:FreeCamera;readonly orbit:ArcRotateCamera;readonly world:WorldVisual;
 readonly engine:AbstractEngine;readonly api:string;readonly fallbackReason:string;
 player:CarVisual;private shadow:ShadowGenerator|null=null;private sun:DirectionalLight;private hemi:HemisphericLight;/** Local east-up-north at the player in the route frame (src/world/race-vertical.ts), and its up axis; unset until setVertical (the frame's own axes). */private vertical?:Quaternion;private up?:Vector3;
 private mode:CameraMode='menu';private readonly watchRig=new WatchCameraRig();private readonly watchContextMenu=(event:Event)=>this.preventWatchContextMenu(event);private npc=new Map<string,ActorVisual>();private readonly npcDetail=new Map<string,ActorDetail>();private settings:Settings;private adaptive=new AdaptiveQuality();private lastScale=1;/** Auto's feature step the scene was last set up for. */private autoTier=0;
 private preparedActorRunId:string|null=null;
 private readonly preparedActorIds=new Set<string>();
 private preparedActorBudget:RestoredVisualBudget|null=null;
 private sky:Mesh;private readonly atmosphere:Atmosphere;private readonly post:PostEffects;private lightSun={x:.4,y:.6,z:.2};/** Unit vector toward the sun in the route frame. */private readonly sunward=new Vector3(.4,.8,.2);private seaTime=0;private observer:ResizeObserver;private supportTruck:SupportTruckVisual;private captureRequested=false;
 private lastLightTime=-Infinity;private litLook:SceneryLook|null=null;private weatherRain=0;
 /** Roadworks and crash scenes; `sceneSignals` tells what the portable signals at one show (src/ai/lane-closures.ts). */
 readonly roadScenes:RoadScenesVisual;sceneSignals:((scene:RoadScene)=>{ours:boolean;theirs:boolean})|undefined;private lastSceneTime=0;
 private weather:WeatherVisual;private replayFrame:ReplayFrame|null=null;private visualStates=new Map<string,VehicleState>();
 private physicalStates:ReadonlyMap<string,VehicleState>=new Map();private origin=Vector3.Zero();private reflectionSize=64;
 private worldActors:WorldActorScene={ground:new Map(),helicopter:null};private aircraft=new Map<string,HelicopterVisual>();private actorCompilation:Promise<void>|null=null;
 private readonly aircraftLight:SpotLight;
 private readonly frameQueue:WebGLFrameQueue|null;
 /** The graphics card and engine Auto quality remembers its level for, and how busy a frame keeps this computer. */
 private readonly autoDevice:string;private readonly load:FrameLoad;private rememberedAtS=0;
 private pendingVisualUpdate:{state:VehicleState;campaign:CampaignState}|null=null;private disposed=false;
 private playerDefinition:VehicleDefinition;/** 0 simple cars, 1 (Medium) full shapes with solid glass in traffic, 2 all. */private carTier=2;
 private crashEffects:CrashEffects|null=null;private crashView:CrashView|null=null;
 private readonly preparationAbort=new AbortController();
 private mirrors:CockpitMirrors|null=null;
 private warmupTask:Promise<void>|null=null;private warming=false;private profiling=false;private resizePending=false;private drawTrace:{mode:CameraMode;cpuMs:number;atMs:number}[]=[];
 /** Phones and tablets: fewer pixels and a lighter Auto start (quality.ts). */
 private readonly mobile=isMobileDevice();private readonly maxPixelRatio=this.mobile?MOBILE_PIXEL_RATIO:MAX_PIXEL_RATIO;
 private readonly chase=new ChaseFollow();private readonly chaseOffset=Vector3.Zero();
 /** Where the other cars, the helicopter and the support truck are drawn in this frame (src/app/drive-presentation.ts); null draws them where they are. */private presenter:BodyPresenter|null=null;
 private menuMotionS=0;private menuOrbitRelease:OrbitPose|null=null;
 private constructor(engine:AbstractEngine,api:string,reason:string,readonly canvas:HTMLCanvasElement,readonly route:WorldRoute,terrain:TerrainGrid,settings:Settings,def:VehicleDefinition,onLost:()=>void,surfaceMode:'legacy'|'streamed'){
  this.engine=engine;this.api=api;this.fallbackReason=reason;this.settings=settings;this.scene=new Scene(engine);const scene=this.scene;
  const context=api==='WebGL 2'?canvas.getContext('webgl2'):null;this.frameQueue=context?new WebGLFrameQueue(context):null;
  scene.clearColor=new Color4(.57,.7,.78,1);scene.ambientColor=new Color3(.24,.27,.3);scene.fogMode=Scene.FOGMODE_EXP2;scene.fogDensity=.00015;scene.fogColor=new Color3(.63,.73,.77);
  scene.imageProcessingConfiguration.toneMappingEnabled=true;scene.imageProcessingConfiguration.toneMappingType=1;scene.imageProcessingConfiguration.exposure=1.1;scene.imageProcessingConfiguration.contrast=1.12;
  this.camera=new FreeCamera('driving-camera',new Vector3(0,3,-8),scene);this.camera.minZ=NEAR_M.drive;this.camera.maxZ=20000;this.camera.fov=settings.fov*Math.PI/180;
  this.orbit=new ArcRotateCamera('showroom-photo-camera',-2.0,1.15,8,new Vector3(0,1,0),scene);this.orbit.minZ=NEAR_M.showroom;this.orbit.maxZ=20000;this.orbit.lowerRadiusLimit=2.8;this.orbit.upperRadiusLimit=60;this.orbit.lowerBetaLimit=.15;this.orbit.upperBetaLimit=1.5;this.orbit.wheelPrecision=30;this.orbit.useNaturalPinchZoom=true;
  this.hemi=new HemisphericLight('sky-light',new Vector3(0,1,0),scene);this.hemi.intensity=.9;this.hemi.groundColor=new Color3(.26,.29,.24);
  this.aircraftLight=new SpotLight('aircraft-searchlight',Vector3.Zero(),new Vector3(0,-1,0),Math.PI/7,4,scene);this.aircraftLight.intensity=0;
  this.sun=new DirectionalLight('sun',new Vector3(-.7,-.75,.2),scene);this.sun.position=new Vector3(100,160,-100);this.sun.intensity=2.8;this.sun.diffuse=new Color3(1,.91,.78);this.sun.shadowMinZ=1;this.sun.shadowMaxZ=600;
  this.post=new PostEffects(scene,()=>[this.camera,this.orbit],api==='WebGL 2'||api==='WebGPU');scene.environmentIntensity=.85;
  this.autoDevice=deviceName(engine);
  this.adaptive.startAt(this.mobile?MOBILE_AUTO:{startTier:guessTier({graphics:this.autoDevice,...deviceMemory(),pixels:engine.getRenderWidth()*engine.getRenderHeight()}),bestTier:0});this.adaptive.floor=this.autoFloor();
  {const settled=recallAuto(this.autoDevice);if(settled)this.adaptive.resume(settled);}
  this.load=new FrameLoad(this.frameQueue?null:gpuDone(engine),context);const profile=this.activeProfile(settings);this.world=buildWorld(scene,route,terrain,profile,surfaceMode);gradeGround(scene);this.atmosphere=new Atmosphere(scene,this.world.root,route);this.sky=this.atmosphere.sky;this.weather=new WeatherVisual(scene);this.playerDefinition=def;this.carTier=carTier(profile.detail);this.player=createPlayerVisual(scene,def,profile.detail);this.crashEffects=new CrashEffects(scene);
  this.supportTruck=new SupportTruckVisual(scene);this.roadScenes=new RoadScenesVisual(scene,route,this.world.snow);
  this.setQuality(settings);this.setCamera('menu');canvas.addEventListener('contextmenu',this.watchContextMenu);this.observer=new ResizeObserver(()=>{if(this.profiling)this.resizePending=true;else engine.resize();this.applyFov();});this.observer.observe(canvas);engine.onContextLostObservable.add(()=>{if(this.disposed)return;this.preparationAbort.abort(new Error('Graphics context was lost during preparation.'));onLost();});
 }
 static async create(canvas:HTMLCanvasElement,route:WorldRoute,terrain:TerrainGrid,settings:Settings,def:VehicleDefinition,onLost:()=>void,surfaceMode:'legacy'|'streamed'='legacy'):Promise<GameRenderer>{
  let engine:AbstractEngine|undefined,api='WebGL 2',reason='';
  // On phones and tablets Auto takes WebGL 2, the path every check of this game has run on; WebGPU stays a choice.
  if(settings.api!=='webgl2'&&!(settings.api==='auto'&&isMobileDevice())&&'gpu' in navigator){try{const {WebGPUEngine}=await import('@babylonjs/core/Engines/webgpuEngine');if(await WebGPUEngine.IsSupportedAsync){const gpu=new WebGPUEngine(canvas,{antialias:true,powerPreference:'high-performance',...DEPTH_OPTIONS});try{await gpu.initAsync();
   // Keep each draw's recorded commands and send them again while its mesh, buffers, material and pipeline are the same. Babylon checks all of them before it does.
   gpu.compatibilityMode=false;engine=gpu;api='WebGPU';}catch(e){gpu.dispose();throw e;}}else reason='WebGPU adapter unavailable; using WebGL 2.';}catch{reason='WebGPU could not start; using WebGL 2.';}}
  if(!engine){const antialias=settings.quality!=='Minimum';const gl=new Engine(canvas,antialias,{preserveDrawingBuffer:false,powerPreference:'high-performance',antialias,failIfMajorPerformanceCaveat:false,...DEPTH_OPTIONS,useNDCHalfZRange:true},false);if(gl.webGLVersion<2){gl.dispose();throw new Error('WebGL 2 is unavailable. Update your browser, or turn on hardware acceleration in its settings.');}
   // Without EXT_clip_control depth runs from -1 to 1, where reversing it would only lose precision.
   if(!gl.isNDCHalfZRange)gl.useReverseDepthBuffer=false;engine=gl;}
  return new GameRenderer(engine,api,reason,canvas,route,terrain,settings,def,onLost,surfaceMode);
 }
 useStreamedSurfaces(){this.world.useStreamedSurfaces();}
 prepareStreamedRoadMarkings(surface:SurfaceMesh,anchor:Parameters<WorldVisual['prepareStreamedRoadMarkings']>[1]){
  return this.world.prepareStreamedRoadMarkings(surface,anchor);
 }
 /** As installStreamedSurface, but hidden until `show` (WorldVisual.stageStreamedSurface). */
 stageStreamedSurface(...surface:Parameters<GameRenderer['installStreamedSurface']>):{show():void;dispose():void}{
  const previousLength=this.world.roadMeshes.length,staged=this.world.stageStreamedSurface(...surface);
  return surface[1]==='road'?{show:staged.show,dispose:this.withoutRoadShadows(previousLength,staged.dispose)}:staged;
 }
 installStreamedSurface(id:string,kind:StreamedSurfaceKind,surface:SurfaceMesh,uvs:readonly number[],anchor?:Parameters<WorldVisual['installStreamedSurface']>[4],partitions?:Parameters<WorldVisual['installStreamedSurface']>[5],markings?:Parameters<WorldVisual['installStreamedSurface']>[6]):()=>void{
  const previousLength=this.world.roadMeshes.length,dispose=this.world.installStreamedSurface(id,kind,surface,uvs,anchor,partitions,markings);
  return kind==='road'?this.withoutRoadShadows(previousLength,dispose):dispose;
 }
 private withoutRoadShadows(previousLength:number,dispose:()=>void):()=>void{
  const installed=this.world.roadMeshes.slice(previousLength);
  let active=true;
  return()=>{
   if(active){
    active=false;const renderList=this.shadow?.getShadowMap()?.renderList;
    if(renderList)for(const mesh of installed)if(renderList.includes(mesh))this.shadow?.removeShadowCaster(mesh);
   }
   dispose();
  };
 }
 /** The profile drawn now: Auto's current feature step, or the chosen preset. */
 private activeProfile(settings:Settings=this.settings){return atRenderDistance(settings.quality==='Auto'?autoProfile(this.adaptive.tier):profileFor(settings.quality),settings.renderDistanceM);}
 /** How far the land and road are drawn now: the road is loaded ahead to match. */
 get viewDistanceM():number{return this.activeProfile().viewDistance;}
 /** Share of the traffic this graphics level is meant to carry. */
 get trafficShare():number{return levelTrafficShare(this.settings.quality,autoLightness(this.adaptive.tier));}
 setQuality(settings:Settings){this.settings=settings;const profile=this.activeProfile(settings);this.autoTier=this.adaptive.tier;const scale=settings.quality==='Custom'?settings.renderScale:settings.quality==='Auto'?this.adaptive.scale:profile.scale;this.lastScale=scale;this.applyFov();this.scene.fogDensity=1/profile.viewDistance*.55;
  this.reshapeCars(profile.detail);this.world.setQuality(profile);this.weather.setQuality(profile);this.roadScenes.setDetail(profile.detail<2?0:profile.detail<4?1:2);
  // Without a far view the fog hides everything from the render distance on (1.9/viewDistance below lets 3% through there).
  this.camera.maxZ=profile.viewDistance*(profile.farView>0?1.25:1.1);this.orbit.maxZ=this.camera.maxZ;this.atmosphere.setQuality(profile);this.post.setLevel(profile.post,profile.samples);this.applyScale(scale);
  if(this.reflectionSize!==profile.reflectionSize||!this.scene.environmentTexture){this.reflectionSize=profile.reflectionSize;this.refreshEnvironment(true);}
  this.shadow?.dispose();this.shadow=null;this.roadScenes.resetShadows();for(const detail of this.npcDetail.values())detail.resetShadows();if(profile.shadows){this.shadow=new ShadowGenerator(profile.shadows,this.sun);this.shadow.usePercentageCloserFiltering=true;this.shadow.filteringQuality=profile.shadows>2048?ShadowGenerator.QUALITY_MEDIUM:ShadowGenerator.QUALITY_LOW;this.shadow.darkness=.18;this.shadow.bias=.0008;this.shadow.normalBias=.04;for(const mesh of shadowParts(this.player.meshes))this.shadow.addShadowCaster(mesh,false);for(const actor of this.aircraft.values())for(const mesh of actor.meshes)this.shadow.addShadowCaster(mesh);}this.engine.resize();
 }
 /** Below full resolution the picture is upscaled (post.ts) instead of stretched by the browser, except on Minimum, which has no anti-aliasing for it to work on. */
 private applyScale(scale:number){const upscale=scale<1&&this.activeProfile().shadows>0?scale:1;this.engine.setHardwareScalingLevel(hardwareScaling(devicePixelRatio,scale/upscale,this.maxPixelRatio));this.post.setScale(upscale);this.atmosphere.setScale(upscale);}
 /** Auto's lowest resolution: AMD's "quality" setting of FSR (two thirds each way, 56% fewer pixels) where the picture is upscaled. */
 private autoFloor(){const floor=adaptiveFloor(devicePixelRatio,this.maxPixelRatio);return this.activeProfile().shadows>0?Math.min(floor,UPSCALED_FLOOR):floor;}
 /** The chosen field of view, opened up on a screen taller than wide (quality.ts). */
 private applyFov(){const {clientWidth,clientHeight}=this.canvas;this.camera.fov=verticalFov(this.settings.fov,clientHeight>0?clientWidth/clientHeight:1);}
 setCar(def:VehicleDefinition){this.mirrors?.dispose();this.mirrors=null;this.player.dispose();this.playerDefinition=def;this.player=createPlayerVisual(this.scene,def,this.activeProfile().detail);this.setQuality(this.settings);}
 /** The two lowest graphics levels draw every car from simpler shapes: when the level crosses that line, the cars are made again. */
 private reshapeCars(detail:number){const tier=carTier(detail),before=this.carTier;if(tier===before)return;this.carTier=tier;if(!tier!==!before){this.mirrors?.dispose();this.mirrors=null;this.player.dispose();this.player=createPlayerVisual(this.scene,this.playerDefinition,detail);}for(const [id,visual] of [...this.npc])this.dropNpc(id,visual);}
 setCamera(mode:CameraMode){
  if(mode!=='cockpit'&&this.mirrors){this.mirrors.dispose();this.mirrors=null;}
  if(this.mode==='menu'&&mode!=='menu'&&this.menuOrbitRelease){applyOrbitPose(this.orbit,this.menuOrbitRelease);this.menuOrbitRelease=null;this.menuMotionS=0;}
  if(mode==='menu'){if(!this.menuOrbitRelease)this.menuOrbitRelease=captureOrbitPose(this.orbit);if(this.mode!=='menu')this.menuMotionS=0;}
  // Watch mode (autopilot) orbits the moving car from its own default pose, with a longer zoom range.
  if(mode==='watch'&&this.mode!=='watch')this.watchRig.reset(this.orbit);
  this.orbit.lowerRadiusLimit=mode==='watch'?WATCH_CAMERA.lowerRadiusLimitM:2.8;this.orbit.upperRadiusLimit=mode==='watch'?WATCH_CAMERA.upperRadiusLimitM:60;
  if(mode!=='chase'||this.mode!=='chase')this.chase.reset();
  this.camera.minZ=mode==='cockpit'?NEAR_M.cockpit:NEAR_M.drive;this.orbit.minZ=mode==='menu'||mode==='photo'?NEAR_M.showroom:NEAR_M.orbit;
  this.mode=mode;this.orbit.detachControl();if(mode==='photo'||mode==='menu'||mode==='replay'||mode==='watch'){this.scene.activeCamera=this.orbit;if(mode!=='menu')this.orbit.attachControl(this.canvas,true);}else this.scene.activeCamera=this.camera;
 }
 /** Watch mode's orbit angle and pan relative to the car (diagnostics), or null outside watch mode. */
 get watchView(){return this.mode==='watch'?this.watchRig.offsets:null;}
 /** Right-drag pans the watch camera, so the browser's menu stays closed over the canvas in watch mode. */
 private preventWatchContextMenu(event:Event){if(this.mode==='watch')event.preventDefault();}
 /** Put the watch camera back behind the car (the camera key in watch mode). */
 resetWatchCamera(){if(this.mode==='watch')this.watchRig.reset(this.orbit);}
 get cameraMode(){return this.mode;}
 setReplayFrame(frame:ReplayFrame|null){this.replayFrame=frame;}
 /** Compile the actual view before starting its authoritative clock. Shader stalls must not consume race time. */
 warmup(restoredActorBudget?:RestoredVisualBudget,startupMark?:(phase:string)=>void){
  if(this.warmupTask)return this.warmupTask;
  const signal=this.preparationAbort.signal;if(this.disposed||signal.aborted)return Promise.reject(new Error('Renderer preparation was cancelled.'));
  this.warming=true;
  let stopObserving=()=>{};
  const assertLive=()=>{if(this.disposed||signal.aborted)throw new Error('Renderer preparation was cancelled.');};
  let cancel:()=>void=()=>undefined;
  const cancelled=new Promise<never>((_resolve,reject)=>{cancel=()=>reject(signal.reason??new Error('Renderer preparation was cancelled.'));signal.addEventListener('abort',cancel,{once:true});});
  const preparing=Promise.resolve().then(async()=>{
   assertLive();if(restoredActorBudget)this.preparedActorIds.clear();this.applyVisualUpdates(restoredActorBudget);this.drawFrame();startupMark?.('warmup:first-draw');
   if(startupMark&&this.engine instanceof Engine)stopObserving=observeWebGLReadiness(this.scene,this.engine);
   try{await this.scene.whenReadyAsync(true);}finally{stopObserving();}
   assertLive();startupMark?.('warmup:scene-ready');await this.prewarmActors();assertLive();startupMark?.('warmup:actors-ready');
   for(let i=0;i<2;i++){this.applyVisualUpdates(restoredActorBudget);this.drawFrame();await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));assertLive();}
   startupMark?.('warmup:frames-ready');
   // The authoritative clock stays paused until the command-stream fence
   // actually signals. Chromium's finish() is only a flush, not this barrier.
   if(this.api==='WebGL 2'){const gl=this.canvas.getContext('webgl2');if(!gl)throw new Error('WebGL context disappeared during preparation.');await waitForWebGLCompletion(gl,assertLive);startupMark?.('warmup:fence-ready');this.frameQueue?.clear();}
  });
  const task=Promise.race([preparing,cancelled]).finally(()=>{stopObserving();signal.removeEventListener('abort',cancel);if(this.warmupTask===task){this.warming=false;this.warmupTask=null;}});this.warmupTask=task;return task;
 }
 private prewarmActors(){
  if(this.actorCompilation)return this.actorCompilation;
  this.actorCompilation=(async()=>{await prepareActors(this.scene,NPC_VEHICLES,this.activeProfile().detail);if(this.disposed)return;const cars=[...NPC_VEHICLES,getVehicleDefinition('atlas-v16')].map(def=>createActorVisual(this.scene,def,this.activeProfile().detail)),helicopter=new HelicopterVisual(this.scene,this.aircraftLight);
   try{for(const car of cars)car.root.setEnabled(false);helicopter.root.setEnabled(false);
    const meshes=[...cars.flatMap(car=>car.meshes),...helicopter.meshes],seen=new Set<string>();
    for(const mesh of meshes){const material=mesh.material;if(!material)continue;const key=material.getClassName()+':'+material.name.replace(/-\d+$/,'');if(seen.has(key))continue;seen.add(key);await material.forceCompilationAsync(mesh);}
    // Their shadows need a shader of their own, since they are drawn with turning wheels.
    for(const car of cars)this.shadow?.isReady(car.skin.mesh.subMeshes[0]!,false,false);
   }finally{for(const car of cars)car.dispose();helicopter.dispose();}
   await this.roadScenes.prewarm();
  })();return this.actorCompilation;
 }
 private drawFrame(){const start=performance.now();this.engine._drawCalls.fetchNewFrame();this.engine.beginFrame();try{this.scene.render();}finally{this.engine.endFrame();this.drawTrace.push({mode:this.mode,cpuMs:performance.now()-start,atMs:performance.now()});if(this.drawTrace.length>64)this.drawTrace.shift();}}
 async profile(assertPaused:()=>void){
  assertPaused();if(this.profiling||this.warming)throw new Error('Renderer is already preparing another operation.');this.profiling=true;
  try{this.applyVisualUpdates();return await profileRendering({scene:this.scene,engine:this.engine,canvas:this.canvas,api:this.api,
   quality:{preset:this.settings.quality,scale:this.lastScale,targetFps:this.settings.targetFps,camera:this.mode},
   layers:{water:[this.world.water],terrain:this.scene.meshes.filter(m=>/^(source|streamed)-terrain-/.test(m.name)),vegetation:this.world.trees,car:[this.player.root],road:this.scene.meshes.filter(m=>/^(source-backed-road|road-shoulders|road-marking|streamed-road|streamed-shoulder)-/.test(m.name)),sky:[this.sky]},
   assertPaused:()=>{assertPaused();if(!this.profiling)throw new Error('Rendering profile lost its exclusive lock.');},warmup:()=>this.warmup(),draw:()=>this.drawFrame()});
  }finally{this.profiling=false;if(this.resizePending){this.resizePending=false;this.engine.resize();}}
 }
 setPresenter(presenter:BodyPresenter|null){this.presenter=presenter;}
 setPhysicalStates(states:ReadonlyMap<string,VehicleState>){this.physicalStates=states;}
 setWorldActors(scene:WorldActorScene){this.worldActors=scene;}
 /** Crash presentation for the next frames (camera jolt, circling a wreck) and sparks/debris for new impacts. */
 setCrash(view:CrashView|null,bursts:readonly CrashBurst[]=[]){this.crashView=view;if(!this.crashEffects)return;for(const b of bursts)this.crashEffects.burst(b,new Vector3(b.position.x-this.origin.x,b.position.y-this.origin.y,b.position.z-this.origin.z),b.heading);}
 /** Particles in flight (diagnostics and tests). */
 get crashParticles(){return this.crashEffects?.counts??{spark:0,debris:0,smoke:0};}
 /** The route frame's axes turn away from the local east-up-north far from its origin (src/world/race-vertical.ts): the cameras, sky, clouds, sun and sky light follow the local axes at the player. `rotation` turns the local axes onto the frame's. */
 setVertical(rotation:{x:number;y:number;z:number;w:number}){if(![rotation.x,rotation.y,rotation.z,rotation.w].every(Number.isFinite))throw new Error('Invalid vertical');this.vertical=new Quaternion(rotation.x,rotation.y,rotation.z,rotation.w).normalize();this.up=Vector3.Up().applyRotationQuaternion(this.vertical);this.camera.upVector.copyFrom(this.up);this.orbit.upVector=this.up.clone();this.hemi.direction.copyFrom(this.up);this.atmosphere.setOrientation(this.vertical);this.lastLightTime=-Infinity;}
 setOrigin(origin:{x:number;y:number;z:number}){const delta=new Vector3(origin.x,origin.y,origin.z).subtract(this.origin);this.crashEffects?.shift(delta);this.origin.set(origin.x,origin.y,origin.z);this.world.root.position.copyFrom(this.origin.negate());this.world.originMoved();this.camera.position.subtractInPlace(delta);this.orbit.target.subtractInPlace(delta);this.watchRig.shift(delta);this.chase.shift(delta);
  // The sun's shadow frustum is placed beside the car about once a second; after a shift it must move with it at once.
  this.lastLightTime=-Infinity;}
 update(state:VehicleState,campaign:CampaignState,dt:number,rotation?:{x:number;y:number;z:number;w:number}){
  if(this.profiling||this.disposed)return;
  // Keep the CPU camera current for input and spatial audio even when the GPU
  // is busy. Mesh/texture uploads are deferred until a draw is admitted.
  const player=this.player;player.root.position.set(state.position.x-this.origin.x,state.position.y-this.origin.y,state.position.z-this.origin.z);const pose=rotation??state.rotation;player.root.rotationQuaternion=pose?new Quaternion(pose.x,pose.y,pose.z,pose.w):Quaternion.FromEulerAngles(0,state.heading,0);
  const forward=new Vector3(Math.sin(state.heading),0,Math.cos(state.heading)),pos=player.root.position;
  if(this.mode==='menu'){
   if(!this.settings.reducedMotion)this.menuMotionS+=dt;
   const roadAhead=this.route.sample(campaign.progressM+MENU_CAMERA.roadLookaheadM);
   const pose=solveMenuCameraPose({vehiclePosition:pos,heading:state.heading,roadAhead:{x:roadAhead.x-this.origin.x,y:roadAhead.y-this.origin.y,z:roadAhead.z-this.origin.z},arcRadians:menuCameraArcRadians(this.menuMotionS,this.settings.reducedMotion)});
   applyOrbitPose(this.orbit,pose);
  }
  else if(this.mode==='watch')this.watchRig.follow(this.orbit,pos,state.heading,dt);
  else if(this.mode==='photo'||this.mode==='replay'){this.orbit.target.copyFrom(pos);this.orbit.target.y+=.2;}
  else if(this.mode==='cockpit'){const eye=Vector3.TransformCoordinates(player.cockpitEye,player.root.computeWorldMatrix(true));this.camera.position.copyFrom(eye);const jolt=this.crashView?.shake;if(jolt)this.camera.position.addInPlaceFromFloats(jolt.x*.35,jolt.y*.35,jolt.z*.35);const look=Vector3.TransformCoordinates(player.cockpitEye.add(new Vector3(0,0,20)),player.root.getWorldMatrix());this.camera.setTarget(look);}
  else {const desired=pos.subtract(forward.scale(8.2+Math.min(3,Math.abs(state.speedMps)*.025))).add((this.up??Vector3.Up()).scale(3.1));this.camera.position.subtractInPlace(this.chaseOffset);this.chase.follow(this.camera.position,desired,dt);
   // Road shake sits on top of the followed position (it is not fed back into it, which made it depend on the frame rate).
   const shake=this.settings.cameraShake&&!this.settings.reducedMotion?Math.min(.06,Math.abs(state.speedMps)*.0005)*Math.sin(campaign.elapsedS*33):0;(this.up??Vector3.Up()).scaleToRef(shake,this.chaseOffset);this.camera.position.addInPlace(this.chaseOffset);this.camera.setTarget(pos.add(forward.scale(8)).add((this.up??Vector3.Up()).scale(.9)));
   const crash=this.crashView;if(crash?.orbit){const a=state.heading+Math.PI+crash.orbit.angleRad;this.camera.position.set(pos.x+Math.sin(a)*crash.orbit.distanceM,pos.y+crash.orbit.heightM,pos.z+Math.cos(a)*crash.orbit.distanceM);this.camera.setTarget(pos.add(new Vector3(0,.5,0)));}
   if(crash)this.camera.position.addInPlaceFromFloats(crash.shake.x,crash.shake.y,crash.shake.z);}
  if(this.crashEffects&&this.mode!=='menu'){const def=getVehicleDefinition(state.definitionId);this.crashEffects.eye=this.scene.activeCamera?.position??null;this.crashEffects.update(dt,state,Vector3.TransformCoordinates(bonnetLocal(def),player.root.computeWorldMatrix(true)),pos.y-def.cogHeightM);}
  this.pendingVisualUpdate={state,campaign};
 }
 private applyVisualUpdates(restoredActorBudget?:RestoredVisualBudget){
  if(!this.pendingVisualUpdate||this.disposed)return;
  const {state,campaign}=this.pendingVisualUpdate;this.pendingVisualUpdate=null;
  if(this.preparedActorRunId!==campaign.runId||this.mode==='menu'||this.replayFrame){this.preparedActorIds.clear();this.preparedActorRunId=null;this.preparedActorBudget=null;}
  if(restoredActorBudget)this.preparedActorBudget=restoredActorBudget;
  const budget=restoredActorBudget??(this.preparedActorIds.size?this.preparedActorBudget:null);
  const eligible=budget?selectRestoredVisuals(campaign,state.position,budget):null;
  const player=this.player,pos=player.root.position;player.update(state,state.accelerationMps2<-.8);player.setInside?.(this.mode==='cockpit');
  const now=skyUtcMs(campaign),look=sceneryLook(campaign),weather=drawnWeather(campaign);if(Math.abs(now-this.lastLightTime)>1000||look!==this.litLook){this.lastLightTime=now;this.litLook=look;const p=this.route.sample(campaign.progressM),local=solarDirection(now,p.lat,p.lon),sun=this.vertical?new Vector3(local.x,local.y,local.z).applyRotationQuaternion(this.vertical):new Vector3(local.x,local.y,local.z);this.sun.direction.set(-sun.x,-sun.y,-sun.z);this.sunward.copyFrom(sun);this.lightSun=local;this.world.setAmbience(local.y,look);}
  // The shadow map's depth range starts at the light's position: it follows the car every frame, also
  // across an origin shift or a restored save. Left behind, it put the whole scene in shadow until the next second.
  this.sun.position.copyFrom(pos).addInPlace(this.sunward.scale(180));
  {const w=weather,overcast=w.kind==='clear'?Math.min(.35,w.intensity*.35):Math.min(1,.45+w.intensity*.55);const a=this.atmosphere;
   a.update({sun:this.lightSun,overcast,fog:w.fog,rain:w.kind==='rain'?w.intensity:0,timeS:campaign.elapsedS,season:look,focus:{x:state.position.x,z:state.position.z}});
   this.sun.intensity=Math.max(.02,a.sunIntensity*1.35);this.sun.diffuse.set(a.sunColour[0],a.sunColour[1],a.sunColour[2]);this.sun.specular.copyFrom(this.sun.diffuse);
   const z=a.zenith,h=a.haze,day=Math.max(.04,Math.min(1,(this.lightSun.y+.1)/.35));this.hemi.intensity=.35+day*.55;this.hemi.diffuse.set(Math.min(1,z[0]*.9+h[0]*.9),Math.min(1,z[1]*.9+h[1]*.9),Math.min(1,z[2]*.9+h[2]*.9));if(look==='christmas'){
    // Snow lights the ground from below by day, and holds what little light there is after dark, so the road can be followed on a white night.
    this.hemi.groundColor.set(.4*day+.03,.43*day+.035,.48*day+.045);const night=1-day,c=this.hemi.diffuse;c.set(Math.max(c.r,.27*night),Math.max(c.g,.32*night),Math.max(c.b,.46*night));
   }else this.hemi.groundColor.set(.11*day+.02,.12*day+.02,.08*day+.02);
   this.scene.fogColor.set(Math.min(1,Math.pow(h[0],1/2.2)*.95),Math.min(1,Math.pow(h[1],1/2.2)*.95),Math.min(1,Math.pow(h[2],1/2.2)*.95));
   this.refreshEnvironment(false);}
  this.seaTime=this.replayFrame?.timeS??campaign.elapsedS;const carWeather={wetness:weather.wetness,wiperActive:(weather.kind==='rain'||weather.kind==='snow')&&weather.intensity>.01,timeS:this.seaTime};player.setWeather?.(carWeather);
  // The one switch for every car's lamps, and for the light they throw.
  const beam=headlampBeam({sunHeight:this.lightSun.y,fog:weather.fog,precipitation:weather.kind==='clear'?0:weather.intensity,tunnel:this.route.sample(campaign.progressM).structure==='tunnel'});
  player.setLights?.(lightsOf(state,beam,this.seaTime));this.weatherRain=weather.kind==='rain'?weather.intensity:0;this.world.update(this.seaTime,weather.wetness,look,state.position);
  const profile=this.activeProfile();if(this.atmosphere.farEnabled){this.scene.fogMode=Scene.FOGMODE_EXP;this.scene.fogDensity=this.atmosphere.hazeDensity;}else{this.scene.fogMode=Scene.FOGMODE_EXP2;this.scene.fogDensity=1.9/profile.viewDistance+weather.fog*.006+this.weatherRain*.00035;}this.weather.update(weather,this.seaTime,this.scene.activeCamera?.position??pos,look==='christmas'&&this.route.sample(campaign.progressM).structure!=='tunnel');
  const live=new Set<string>();
  const present=this.replayFrame?null:this.presenter;
  /** Which way each ordinary driver signals; a recording does not hold it. */const turns=new Map(this.replayFrame?[]:campaign.traffic.agents.map(agent=>[agent.id,agent.indicator] as const));
  const draw=(id:string,carId:string,position:{x:number;y:number;z:number},heading:number,vehicle?:VehicleState,fromSave=false)=>{live.add(id);if(present&&vehicle&&!fromSave){vehicle=present.present(id,vehicle);position=vehicle.position;heading=vehicle.heading;}if(fromSave){this.preparedActorRunId=campaign.runId;this.preparedActorIds.add(id);}else this.preparedActorIds.delete(id);let visual=this.npc.get(id);if(visual&&visual.root.name!==carId+'-rig'){this.dropNpc(id,visual);visual=undefined;}if(!visual){const definition=getVehicleDefinition(carId);visual=createActorVisual(this.scene,definition,this.activeProfile().detail,roadModelOf(definition,id));this.npc.set(id,visual);this.npcDetail.set(id,new ActorDetail(visual.meshes,definition.bodyStyle&&definition.bodyStyle!=='hypercar'?null:new DistantCar(visual.root,visual.meshes,visual.skin),visual.skin,this.carTier===1?.5:1));}visual.root.setEnabled(true);visual.root.position.set(position.x-this.origin.x,position.y-this.origin.y,position.z-this.origin.z);const q=vehicle?.rotation;visual.root.rotationQuaternion=q?new Quaternion(q.x,q.y,q.z,q.w):Quaternion.FromEulerAngles(0,heading,0);if(vehicle)visual.update(vehicle,vehicle.accelerationMps2<-.5);visual.setWeather?.(carWeather);if(vehicle)visual.setLights?.(lightsOf(vehicle,beam,this.seaTime,turns.get(id)));this.npcDetail.get(id)?.update(Vector3.Distance(visual.root.position,this.scene.activeCamera?.position??pos),Vector3.Distance(visual.root.position,pos),this.shadow);return visual;};
  if(this.replayFrame){for(const v of this.replayFrame.vehicles){if(v.id==='player')continue;const cached=replayVehicleState(v);this.visualStates.set(v.id,cached);draw(v.id,v.carId,{x:v.x,y:v.y,z:v.z},v.heading,cached).setEmergency?.(v.emergencyLights??false,v.lightPhaseS??this.seaTime,this.settings.reducedMotion);}}
  else {
   for(const r of campaign.rivals){const physical=this.physicalStates.get(r.id),source=rivalVisualSource(r,campaign.progressM,physical?Math.hypot(physical.position.x-state.position.x,physical.position.z-state.position.z):null,!!restoredActorBudget&&!!eligible?.has(r.id));if(source==='body'&&physical)draw(r.id,r.carId,physical.position,physical.heading,physical);else if(source==='saved')draw(r.id,r.carId,r.vehicle.position,r.vehicle.heading,r.vehicle,true);}
   for(const actor of this.worldActors.ground.values()){const v=actor.vehicle;draw(actor.id,v.definitionId,v.position,v.heading,v).setEmergency?.(actor.emergencyLights,actor.lightPhaseS,this.settings.reducedMotion);}
   if(restoredActorBudget)for(const actor of campaign.worldActors?.ground??[]){const v=actor.vehicle;if(!live.has(actor.id)&&eligible?.has(actor.id))draw(actor.id,v.definitionId,v.position,v.heading,v,true).setEmergency?.(actor.emergencyLights,actor.lightPhaseS,this.settings.reducedMotion);}
  }
  const flying=this.replayFrame?(this.replayFrame.aircraft??[]):this.worldActors.helicopter?[this.worldActors.helicopter]:[],airIds=new Set<string>();
  this.aircraftLight.intensity=0;
  for(const flight of flying){airIds.add(flight.id);let visual=this.aircraft.get(flight.id);if(!visual){visual=new HelicopterVisual(this.scene,this.aircraftLight);this.aircraft.set(flight.id,visual);for(const mesh of visual.meshes)this.shadow?.addShadowCaster(mesh);}const shown=present?.presentPose('air:'+flight.id);visual.update(shown?{...flight,position:{x:shown.x,y:shown.y,z:shown.z},heading:shown.heading}:flight,this.origin,state.position,1-daylight(this.lightSun.y));}
  for(const [id,visual]of this.aircraft)if(!airIds.has(id)){visual.dispose();this.aircraft.delete(id);}
  // The first live frame can arrive before all saved bodies have been promoted.
  for(const [id,visual]of this.npc)if(!live.has(id)){if(this.preparedActorIds.has(id)&&eligible?.has(id)||this.physicalStates.has(id)&&!this.replayFrame){visual.root.setEnabled(false);continue;}this.preparedActorIds.delete(id);this.dropNpc(id,visual);this.visualStates.delete(id);}
  const truckPose=present&&state.service.truck?present.presentPose('support-truck'):null;
  this.supportTruck.update(truckPose?{...state,service:{...state.service,truck:{...state.service.truck!,...truckPose}}}:state,this.origin,this.seaTime,this.settings.reducedMotion);this.supportTruck.castShadows(this.shadow);
  this.drawRoadScenes(state,campaign);
  {const truck=state.service.truck;player.setFiller?.(truck&&truck.boom>.2?truck.side:0,truck?(truck.boom-.2)*3:0);}
  const mirrorSurfaces=player.mirrorSurfaces;if(this.mode==='cockpit'&&mirrorSurfaces?.length){if(!this.mirrors)this.mirrors=new CockpitMirrors(this.scene,mirrorSurfaces,player.root);this.mirrors.update(this.camera.position,profile.mirrorSize);}
 }
 private drawRoadScenes(state:VehicleState,campaign:CampaignState){
  const camera=this.scene.activeCamera?.position??this.player.root.position,timeS=this.seaTime,dt=timeS-this.lastSceneTime;this.lastSceneTime=timeS;if(dt<0||dt>2)this.roadScenes.standUp();
  const cars:SceneCar[]=[],add=(id:string,x:number,y:number,z:number,heading:number,speedMps:number)=>{const def=getVehicleDefinition(id);cars.push({x,y,z,heading,speedMps,halfLengthM:def.lengthM/2,halfWidthM:def.widthM/2});};
  add(state.definitionId,state.position.x,state.position.y,state.position.z,state.heading,state.speedMps);
  if(this.replayFrame){for(const v of this.replayFrame.vehicles)if(v.id!=='player')add(v.carId,v.x,v.y,v.z,v.heading,v.speedMps);}else for(const v of this.physicalStates.values())add(v.definitionId,v.position.x,v.position.y,v.position.z,v.heading,v.speedMps);
  this.roadScenes.update({plan:campaign.roadScenes,progressM:campaign.progressM,origin:this.origin,camera,timeS,dt:dt>0&&dt<=.25?dt:0,sunHeight:this.lightSun.y,reducedMotion:this.settings.reducedMotion,cars,...(this.replayFrame?{}:{signals:this.sceneSignals})},this.shadow,this.warming);
 }
 private dropNpc(id:string,visual:ActorVisual){this.npcDetail.get(id)?.stopCasting(this.shadow);this.npcDetail.delete(id);visual.dispose();this.npc.delete(id);}
 private refreshEnvironment(force:boolean){const env=this.atmosphere.environment(Math.min(64,this.reflectionSize),force);if(!env)return;this.scene.environmentTexture?.dispose();this.scene.environmentTexture=env;}
 /** `wantedFps`: the frame rate Auto quality works toward, which the frame rate limit and the screen set together. */
 render(frameMs:number,wantedFps:number=this.settings.targetFps,startedMs:number=performance.now()){if(this.disposed||this.warming||this.profiling||this.frameQueue&&!this.frameQueue.canSubmit())return false;if(this.settings.quality==='Auto'&&this.mode!=='menu'){this.adaptive.floor=this.autoFloor();const nowS=performance.now()/1000,scale=this.adaptive.sample(frameMs,nowS,wantedFps,this.load.take());if(nowS-this.rememberedAtS>15&&this.adaptive.settledS(nowS)>15){this.rememberedAtS=nowS;rememberAuto({device:this.autoDevice,tier:this.adaptive.tier,scale:this.adaptive.scale,tooHeavy:this.adaptive.tooHeavy});}if(this.adaptive.tier!==this.autoTier)this.setQuality(this.settings);else if(Math.abs(scale-this.lastScale)>.01){this.lastScale=scale;this.applyScale(scale);}}
  this.applyVisualUpdates();this.drawFrame();this.frameQueue?.submittedFrame();if(this.settings.quality==='Auto')this.load.submitted(startedMs);if(this.captureRequested){this.captureRequested=false;this.canvas.toBlob(blob=>{if(!blob||this.disposed)return;const a=document.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download=`transcanada-race-${Date.now()}.png`;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);},'image/png');}return true;}
 capturePhoto(){this.captureRequested=true;}
 frameSubmissionDiagnostics(){return {frameQueue:this.frameQueue?.diagnostics(),drawTrace:[...this.drawTrace]};}
 /** Collision bodies within drawing range of the player that have no visible car (should be 0). */
 undrawnBodies(){if(this.replayFrame)return 0;const p=this.player.root.position;let missing=0;for(const [id,state]of this.physicalStates){const dx=state.position.x-this.origin.x-p.x,dz=state.position.z-this.origin.z-p.z;if(Math.hypot(dx,dz)<=RIVAL_DRAW_RANGE_M-5&&!this.npc.get(id)?.root.isEnabled())missing++;}return missing;}
 diagnostics(){return {api:this.api,renderer:this.engine instanceof Engine?this.engine.getGlInfo():{renderer:'WebGPU adapter'},width:this.engine.getRenderWidth(),height:this.engine.getRenderHeight(),fps:this.engine.getFps(),meshes:this.scene.meshes.length,materials:this.scene.materials.length,npcs:this.npc.size,undrawnBodies:this.undrawnBodies(),preparedNpcs:this.preparedActorIds.size,aircraft:this.aircraft.size,activeMeshes:this.scene.getActiveMeshes().length,activeIndices:this.scene.getActiveIndices(),drawCalls:this.engine._drawCalls.current,drawCallsScope:'last-submitted-frame',scale:this.lastScale,upscaling:this.post.upscaling,autoTier:this.settings.quality==='Auto'?this.adaptive.tier:null,trees:this.world.treeCount,reflectionSize:this.reflectionSize,particles:this.weather.count,rain:this.weatherRain,warming:this.warming,profiling:this.profiling,frameQueue:this.frameQueue?.diagnostics(),drawTrace:this.drawTrace};}
 dispose(){this.disposed=true;this.canvas.removeEventListener('contextmenu',this.watchContextMenu);this.crashEffects?.dispose();this.crashEffects=null;this.preparationAbort.abort(new Error('Renderer preparation was cancelled by disposal.'));this.pendingVisualUpdate=null;this.captureRequested=false;this.observer.disconnect();this.frameQueue?.clear();this.shadow?.dispose();this.mirrors?.dispose();this.mirrors=null;this.player.dispose();for(const v of this.npc.values())v.dispose();for(const v of this.aircraft.values())v.dispose();this.aircraft.clear();this.visualStates.clear();this.roadScenes.dispose();this.weather.dispose();this.post.dispose();this.atmosphere.dispose();this.world.dispose();this.scene.dispose();this.engine.dispose();}
}
