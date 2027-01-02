import {shoulderContact} from './weather';
import {crossSection as roadEdges,UNDIVIDED_SHOULDER_M} from '../world/carriageway';
import {Showroom} from './showroom';
import {photoOptions,garageCamera,finishPhoto,clearArrival,ArrivalFrameGate} from '../ui/photo-options';
import {GroundReturn,dawnMist} from './look/daylight';
import {SeatMotion} from "../vehicles/handling";
import {winches} from "./car-winch";
import {previewDamage} from "../vehicles/garage-damage";
import {roadWarnings,buildStrip} from "./car-strip";
import {cargoLayer,rubbleLayer} from './scene-rubble';
import {prepareVerge,prepareVergeCards} from './prepare-verge';
import {roomShare} from '../world/land-hours';
import {People} from './people';
import { RouteClockCache } from '../world/time-zones';
import {prepareFarTerrain} from './prepare-far-terrain';
import {Effect} from '@babylonjs/core/Materials/effect';
import {trafficCarSample,trafficGlassSample} from './prepare-glass';
import {drawLoadedMaterials,rehearseGround} from './prepare-passes';
import {keepBundles} from './keep-bundles';
import {wreckSamples} from './prepare-damage';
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
import type {ShadowGenerator} from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import {createSunShadows,shadeOpen,SHADOW_LEVELS} from './look/sun-shadows';
import {LAMP_LEVELS,NightLights,headlightNeed,streetNeed,type LitCar} from './look/night-lights';
import {WindscreenRain} from './look/windscreen-rain';
import {Tunnels,tunnelLightAt} from './look/tunnels';
import type {TunnelPiece} from './look/scene-light';
import type {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {SceneLight} from './look/scene-light';
import {landRegion,SurfaceArt} from './look/surface-look';
import {SceneWater} from './look/water';
import {WaterPicture} from './water-picture';
import {EyeAdaptation,eyeExposure,setExposure} from './look/exposure';
import {MOONRISE,moonDirection} from './sky-model';
import {hillTowards,OPEN_SUN,reachAt,reachFrom,sunReach,towardsReach,unseenReach,type SunReach} from './look/valley-shade';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import {Vector3,Quaternion} from '@babylonjs/core/Maths/math.vector';
import {Color3,Color4} from '@babylonjs/core/Maths/math.color';
import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {DistantCar} from './distant-car';
import {CrashEffects,bonnetLocal} from './crash-effects';
import type {CrashBurst,CrashView} from '../app/crash-sequence';
import {CockpitMirrors} from './cockpit-mirrors';
import {createActorVisual,createPlayerVisual,prepareActors} from './actor-visual';
import {roadModelOf} from './road-models';
import type {ActorVisual} from './actor-visual';
import {daylight} from './sky-model';
import {HelicopterVisual} from './helicopter';
import {brakeLampsOn,lampPlaces,lightsOf,tailShare} from './vehicle-lights';
import type {CarVisual} from './car';
import {SupportTruckVisual} from './support-truck';
import {buildWorld} from './world';
import type {StreamedSurfaceKind,SurfaceMesh,WorldVisual} from './world';
import {resolutionScale,thisScreen} from './resolution';
import {profileFor,atRenderDistance,autoLightness,autoProfile,adaptiveFloor,guessTier,whileDriving,recallAuto,rememberAuto,AdaptiveQuality,hardwareScaling,verticalFov,MAX_PIXEL_RATIO,MOBILE_AUTO,MOBILE_PIXEL_RATIO,type ProcessorLoad} from './quality';
import {levelTrafficShare} from '../ai/traffic-density';
import {isMobileDevice} from '../app/device';
import {FrameLoad,deviceMemory,deviceName,gpuDone} from './frame-load';
import {MemoryWatch,freeDecodedPictures,watchGraphicsMemory} from './memory-watch';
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
import {freshReplayCrews,type PresentedCrewFrame} from '../race/replay-crew';
import type {WorldRoute} from '../world/route';
import type {TerrainGrid} from '../world/terrain';
import type {CampaignState} from '../race/types';
import {snowCover,snowLineM} from '../world/snow-line';
import {drawnWeather,skyCover,skyUtcMs} from '../race/drive-look';
import {sceneryLook,type SceneryLook} from './scenery-look';
import type {WorldActorScene} from '../ai/world-actors';
import {NPC_VEHICLES} from '../vehicles/npc-definitions';
import {CIVILIAN_VARIANTS} from '../vehicles/traffic-rigs';
import {profileRendering} from './profile-rendering';
import {waitForWebGLCompletion} from './webgl-completion';
import {selectRestoredVisuals} from './restored-visuals';
import {RIVAL_DRAW_RANGE_M,rivalVisualSource} from './rival-visibility';
import type {RestoredVisualBudget} from './restored-visuals';
import {WebGLFrameQueue} from './frame-queue';
import {MouseLook,followMouse} from './mouse-look';
import {MENU_CAMERA,menuCameraArcRadians,solveGarageCameraPose,solveMenuCameraPose,captureOrbitPose,applyOrbitPose} from './menu-camera';
import {fitOrbit,orbitLimitM,WATCH_CAMERA,WatchCameraRig} from './watch-camera';
import type {OrbitPose} from './menu-camera';
const UPSCALED_FLOOR=.67;
import {ChaseFollow} from './chase-camera';
import {cameraFootprintRadius,CameraRoom,type CameraSolids} from './camera-room';
import {checkReadyNowAndThen} from './ready-check';
import {DEPTH_OPTIONS,NEAR_M} from './depth';
import type {BodyPresenter} from '../app/drive-presentation';
/** The share of the usual distance at which cars built with every part leave some out, where Auto has stepped down to that tier since. */
const PIPELINE_WAIT_FRAMES=600,GPU_WAIT_MS=10_000;
const AUTO_CAR_REACH=[.25,.5,1] as const;
/** Which shapes the cars get at each graphics level. */
const carTier=(detail:number)=>detail<2?0:detail<3?1:2;
export type CameraMode='chase'|'cockpit'|'photo'|'menu'|'replay'|'watch';
export class GameRenderer {
 inWater=false;
 private get pictureInWater(){return this.replayFrame?this.replayFrame.waterContact===true:this.inWater;}
 private readonly panelClock=new RouteClockCache();
 private panelTime='--:--';
 private seatMotion=new SeatMotion();
 private headOffset?:Vector3;
 private cockpitPoint(state:VehicleState,eye:Vector3,dt:number){
  if(!this.settings.cameraShake||this.settings.reducedMotion||this.replayFrame){
   this.headOffset?.setAll(0);return eye;
  }
  const w=state.wheels,def=getVehicleDefinition(state.definitionId);
  const travel=(w.frontLeft.compressionM+w.frontRight.compressionM+w.rearLeft.compressionM+w.rearRight.compressionM)*.25;
  const bound=(v:number)=>Math.min(.035,Math.max(-.035,v));
  const follow=1-Math.exp(-12*dt),o=this.headOffset??=Vector3.Zero();
  o.x+=(bound(-state.lateralAccelerationMps2*.0025)-o.x)*follow;
  o.y+=(bound((travel-def.massKg*9.81/(4*def.springRateNPerM))*.3)-o.y)*follow;
  o.z+=(bound(-state.accelerationMps2*.003)-o.z)*follow;
  return eye.add(o);
 }
 private readonly showroom:Showroom;
 readonly scene:Scene;readonly camera:FreeCamera;readonly orbit:ArcRotateCamera;readonly world:WorldVisual;
 /** Sun, sky, haze and lamps, shared by every material (look/scene-light.ts). */readonly light:SceneLight;private readonly eye=new EyeAdaptation();private lastExposureS=0;
 /** The hill between the car and a low sun, and how far the light gets past it now (look/valley-shade.ts). */private hill:ReturnType<typeof hillTowards>=null;private valley:SunReach=[...OPEN_SUN];
 /** Lamps of cars, streets and tunnels (look/night-lights.ts, look/tunnels.ts), and the tunnel the car is in or near. */private readonly nightLights:NightLights;private readonly tunnels:Tunnels;private bores:readonly TunnelPiece[]=[];private brightness={headlights:0,street:0};/** How open to the sky the car is. */private shelter=1;/** Height (sine) of the sun, or of the moon once it is down. */private lightHeight=.5;/** Light on open ground now. */private daylight=3;private windscreen?:WindscreenRain;/** Share of the ground about the car that is under snow, which throws the light back. */private whiteness=0;private playerForward:readonly [number,number,number]=[0,0,1];private readonly sprayers:{player:boolean;halfTrack:number;x:number;y:number;z:number;fx:number;fy:number;fz:number;speed:number}[]=[];

 readonly engine:AbstractEngine;readonly api:string;readonly fallbackReason:string;
 player:CarVisual;private shadow:ShadowGenerator|null=null;private sun:DirectionalLight;private hemi:HemisphericLight;/** Local east-up-north at the player in the route frame (src/world/race-vertical.ts), and its up axis; unset until setVertical (the frame's own axes). */private vertical?:Quaternion;private up?:Vector3;
 /** The garage is open: on an upright phone it covers the lower part of the screen, and the car stands above it. */
 garageView=false;private mode:CameraMode='menu';private readonly watchRig=new WatchCameraRig();private readonly watchContextMenu=(event:Event)=>this.preventWatchContextMenu(event);private npc=new Map<string,ActorVisual>();private readonly npcDetail=new Map<string,ActorDetail>();private settings:Settings;private adaptive=new AdaptiveQuality();private readonly memoryWatch=new MemoryWatch(deviceMemory().memoryGb);private lastScale=1;/** Auto's feature step the scene was last set up for. */private autoTier=0;
 private preparedActorRunId:string|null=null;
 private readonly preparedActorIds=new Set<string>();
 private preparedActorBudget:RestoredVisualBudget|null=null;
 private sky:Mesh;private readonly atmosphere:Atmosphere;/** What rivers and lakes mirror (water-picture.ts). */private readonly waterPicture:WaterPicture;private readonly post:PostEffects;private lightSun={x:.4,y:.6,z:.2};/** Unit vector toward the sun in the route frame. */private readonly sunward=new Vector3(.4,.8,.2);private seaTime=0;private observer:ResizeObserver;private supportTruck:SupportTruckVisual;private captureRequested=false;
 private lastLightTime=-Infinity;private litLook:SceneryLook|null=null;private weatherRain=0;
 /** Roadworks and crash scenes; `sceneSignals` tells what the portable signals at one show (src/ai/lane-closures.ts). */
 private readonly people:People;private presentedCrewFrame?:PresentedCrewFrame;private nextCrewFrame?:PresentedCrewFrame;
 private readonly cargo:ReturnType<typeof cargoLayer>;private readonly chips:ReturnType<typeof rubbleLayer>;private readonly dust:ReturnType<typeof rubbleLayer>;
 readonly roadScenes:RoadScenesVisual;sceneSignals:((scene:RoadScene)=>{ours:boolean;theirs:boolean})|undefined;private lastSceneTime=0;
 private weather:WeatherVisual;private replayFrame:ReplayFrame|null=null;private visualStates=new Map<string,VehicleState>();
 private physicalStates:ReadonlyMap<string,VehicleState>=new Map();private origin=Vector3.Zero();private reflectionSize=64;
 private worldActors:WorldActorScene={ground:new Map(),helicopter:null};private aircraft=new Map<string,HelicopterVisual>();private actorCompilation:Promise<void>|null=null;
 private readonly aircraftLight:SpotLight;
 private readonly frameQueue:WebGLFrameQueue|null;
 /** The graphics card and engine Auto quality remembers its level for, and how busy a frame keeps this computer. */
 private readonly autoDevice:string;private readonly load:FrameLoad;private rememberedAtS=0;
 private pendingVisualUpdate:{state:VehicleState;campaign:CampaignState}|null=null;private disposed=false;private disposeFailure:AggregateError|null=null;
 private playerDefinition:VehicleDefinition;/** 0 simple cars, 1 (Medium) full shapes with solid glass in traffic, 2 all. */private carTier=2;/** The detail the other cars are built at: while driving it follows Auto's level a moment later. */private carDetail=2;/** How far off the other cars keep their small parts (ActorDetail). */private carReach=1;private playerSimple=false;
 private crashEffects:CrashEffects|null=null;private crashView:CrashView|null=null;private replayCrashTime:number|null=null;
 private readonly preparationAbort=new AbortController();
 private mirrors:CockpitMirrors|null=null;
 private warmupTask:Promise<void>|null=null;private warming=false;private profiling=false;private resizePending=false;private traceHead=0;private drawTrace:{mode:CameraMode;cpuMs:number;atMs:number}[]=[];
 /** Phones and tablets: fewer pixels and a lighter Auto start (quality.ts). */
 private readonly mobile=isMobileDevice();private readonly maxPixelRatio=this.mobile?MOBILE_PIXEL_RATIO:MAX_PIXEL_RATIO;
 /** Looking around with the mouse while driving (mouse-look.ts). */private readonly look=new MouseLook();private readonly stopLook:()=>void;
 private readonly chase=new ChaseFollow();private readonly chaseOffset=Vector3.Zero();
 /** What the outside cameras may not go through; the game sets it. */cameraSolids:CameraSolids|null=null;/** Height of the ground that people stand on; the game sets it. */footing?:(x:number,z:number,y:number)=>number|undefined;private readonly room=new CameraRoom();/** How far the orbit was drawn in for the last picture, to be out of a house or the ground. */private orbitHeldM=0;
 /** Where the other cars, the helicopter and the support truck are drawn in this frame (src/app/drive-presentation.ts); null draws them where they are. */private presenter:BodyPresenter|null=null;
 private menuMotionS=0;private menuOrbitRelease:OrbitPose|null=null;
 private winch:ReturnType<typeof winches>;
 private warningRoad:ReturnType<typeof roadWarnings>;
 private strip:ReturnType<typeof buildStrip>;
 private constructor(engine:AbstractEngine,api:string,reason:string,readonly canvas:HTMLCanvasElement,readonly route:WorldRoute,terrain:TerrainGrid,settings:Settings,def:VehicleDefinition,onLost:()=>void,surfaceMode:'legacy'|'streamed'){
  // The last patch of grass can leave a mirror before the next arrives. Keep
  // compiled variants in the engine cache across mesh disposal until shutdown.
  Effect.PersistentMode=true;
  engine.onBeforeShaderCompilationObservable.add(()=>{this.shadersCompiled++;});
  checkReadyNowAndThen();this.engine=engine;this.api=api;this.fallbackReason=reason;this.settings=settings;freeDecodedPictures(engine);this.scene=new Scene(engine);const scene=this.scene;this.light=SceneLight.of(scene);
  this.warningRoad=roadWarnings(this.scene);
  this.strip=buildStrip(this.scene);
  this.winch=winches(this.scene);
  const context=api==='WebGL 2'?canvas.getContext('webgl2'):null;this.frameQueue=context?new WebGLFrameQueue(context):null;
  scene.clearColor=new Color4(.57,.7,.78,1);scene.ambientColor=new Color3(.24,.27,.3);scene.fogMode=Scene.FOGMODE_NONE;
  scene.imageProcessingConfiguration.toneMappingEnabled=true;scene.imageProcessingConfiguration.toneMappingType=1;scene.imageProcessingConfiguration.exposure=1.1;scene.imageProcessingConfiguration.contrast=1.12;
  this.camera=new FreeCamera('driving-camera',new Vector3(0,3,-8),scene);this.camera.minZ=NEAR_M.drive;this.camera.maxZ=20000;this.camera.fov=settings.fov*Math.PI/180;
  this.orbit=new ArcRotateCamera('showroom-photo-camera',-2.0,1.15,8,new Vector3(0,1,0),scene);this.orbit.minZ=NEAR_M.showroom;this.orbit.maxZ=20000;this.orbit.lowerRadiusLimit=2.8;this.orbit.lowerBetaLimit=.15;this.orbit.upperBetaLimit=1.5;this.orbit.wheelDeltaPercentage=.012;this.orbit.useNaturalPinchZoom=true;
  this.hemi=new HemisphericLight('sky-light',new Vector3(0,1,0),scene);this.hemi.intensity=.9;this.hemi.groundColor=new Color3(.26,.29,.24);
  // Sky light and searchlight reach every surface through the shared light, so neither costs a pass of its own.
  this.hemi.setEnabled(false);
  this.aircraftLight=new SpotLight('aircraft-searchlight',Vector3.Zero(),new Vector3(0,-1,0),Math.PI/7,4,scene);this.aircraftLight.intensity=0;this.aircraftLight.setEnabled(false);/* its beam is one of the scene's lamps (look/night-lights.ts); as a Babylon light it would cost every surface a pass */this.aircraftLight.setEnabled(false);
  this.sun=new DirectionalLight('sun',new Vector3(-.7,-.75,.2),scene);this.sun.position=new Vector3(100,160,-100);this.sun.intensity=2.8;this.sun.diffuse=new Color3(1,.91,.78);this.sun.shadowMinZ=1;this.sun.shadowMaxZ=600;
  this.post=new PostEffects(scene,()=>[this.camera,this.orbit],api==='WebGL 2'||api==='WebGPU');scene.environmentIntensity=1;
  this.autoDevice=deviceName(engine);
  watchGraphicsMemory(engine,this.memoryWatch);
  this.adaptive.startAt(this.mobile?MOBILE_AUTO:{startTier:guessTier({graphics:this.autoDevice,...deviceMemory(),pixels:engine.getRenderWidth()*engine.getRenderHeight()}),bestTier:0});this.adaptive.floor=this.autoFloor();if(settings.resolutionLines)this.adaptive.resolutionChosen(true);
  {const settled=recallAuto(this.autoDevice);if(settled)this.adaptive.resume(settled);}
  this.preparedTier=this.adaptive.tier;
  this.load=new FrameLoad(this.frameQueue?null:gpuDone(engine),context);const profile=this.activeProfile(settings);this.world=buildWorld(scene,route,terrain,profile,surfaceMode);gradeGround(scene);this.atmosphere=new Atmosphere(scene,this.world.root,route);this.sky=this.atmosphere.sky;this.waterPicture=new WaterPicture(scene,this.world.root,this.world.waterLevels);this.weather=new WeatherVisual(scene);this.playerDefinition=def;this.carTier=carTier(profile.detail);this.carDetail=profile.detail;this.playerSimple=!this.carTier;this.carReach=this.carTier===1?.5:1;this.player=createPlayerVisual(scene,def,profile.detail);this.crashEffects=new CrashEffects(scene);this.tunnels=new Tunnels(route);this.nightLights=this.world.lamps;this.windscreen=new WindscreenRain(scene);
  this.supportTruck=new SupportTruckVisual(scene);this.roadScenes=new RoadScenesVisual(scene,route,this.world.snow);this.people=new People(scene,route);
  this.showroom=new Showroom(scene);
  this.cargo=cargoLayer(scene);this.chips=rubbleLayer(scene);this.dust=rubbleLayer(scene,true);
  this.setQuality(settings);this.setCamera('menu');canvas.addEventListener('contextmenu',this.watchContextMenu);this.stopLook=followMouse(canvas,this.look,()=>this.mode==='cockpit'||(this.mode==='chase'?false:null));this.observer=new ResizeObserver(()=>{if(this.profiling)this.resizePending=true;else this.fitCanvas();this.applyFov();});this.observer.observe(canvas);engine.onContextLostObservable.add(()=>{if(this.disposed)return;this.preparationAbort.abort(new Error('Graphics context was lost during preparation.'));onLost();});
 }
 static async create(canvas:HTMLCanvasElement,route:WorldRoute,terrain:TerrainGrid,settings:Settings,def:VehicleDefinition,onLost:()=>void,surfaceMode:'legacy'|'streamed'='legacy',freshCanvas?:()=>HTMLCanvasElement):Promise<GameRenderer>{
  let engine:AbstractEngine|undefined,api='WebGL 2',reason='',touched=false;
  // On phones and tablets Auto takes WebGL 2, the path every check of this game has run on; WebGPU stays a choice.
  if(settings.api!=='webgl2'&&!(settings.api==='auto'&&isMobileDevice())&&'gpu' in navigator){try{const {WebGPUEngine}=await import('@babylonjs/core/Engines/webgpuEngine');if(await WebGPUEngine.IsSupportedAsync){touched=true;const gpu=new WebGPUEngine(canvas,{antialias:true,powerPreference:'high-performance',...DEPTH_OPTIONS,deviceDescriptor:{requiredFeatures:['timestamp-query']}});try{await gpu.initAsync();
   // Keep each draw's recorded commands and send them again while its mesh, buffers, material and pipeline are the same. Babylon checks all of them before it does.
   gpu.compatibilityMode=false;
   // A shader's pipeline is built beside the drive and what needs it is drawn once it is there: built in the frame, it keeps every picture waiting.
   gpu.asynchronousPipelineCreation=true;keepBundles(gpu);engine=gpu;api='WebGPU';}catch(e){gpu.dispose();throw e;}}else reason='WebGPU adapter unavailable; using WebGL 2.';}catch{reason='WebGPU could not start; using WebGL 2.';}}
  if(!engine){
   // A canvas keeps the kind of context it was first given: after WebGPU got as far as it, WebGL needs a new one.
   if(touched&&freshCanvas)canvas=freshCanvas();
   const antialias=settings.quality!=='Minimum';const gl=new Engine(canvas,antialias,{preserveDrawingBuffer:false,powerPreference:'high-performance',antialias,failIfMajorPerformanceCaveat:false,...DEPTH_OPTIONS,useNDCHalfZRange:true},false);if(gl.webGLVersion<2){gl.dispose();throw new Error('WebGL 2 is unavailable. Update your browser, or turn on hardware acceleration in its settings.');}
   // Without EXT_clip_control depth runs from -1 to 1, where reversing it would only lose precision.
   if(!gl.isNDCHalfZRange)gl.useReverseDepthBuffer=false;engine=gl;}
  return new GameRenderer(engine,api,reason,canvas,route,terrain,settings,def,onLost,surfaceMode);
 }
 useStreamedSurfaces(){this.world.useStreamedSurfaces();}
 /** The lines of a road tile, to be laid on it off the page or a few at a time (pavement-paint.ts). */
 planStreamedRoadMarkings(interval:readonly [number,number],anchor:Parameters<WorldVisual['planStreamedRoadMarkings']>[1]){return this.world.planStreamedRoadMarkings(interval,anchor);}
 prepareStreamedRoadMarkings(surface:SurfaceMesh,anchor:Parameters<WorldVisual['prepareStreamedRoadMarkings']>[1]){
  return this.world.prepareStreamedRoadMarkings(surface,anchor);
 }
 /** As installStreamedSurface, but hidden until `show` (WorldVisual.stageStreamedSurface). */
 stageStreamedSurface(...surface:Parameters<GameRenderer['installStreamedSurface']>):{show():void;dispose():void}{
  const previousLength=this.world.roadMeshes.length,staged=this.world.stageStreamedSurface(...surface);
  return surface[1]==='road'?{show:staged.show,dispose:this.withoutRoadShadows(this.world.roadMeshes.slice(previousLength),staged.dispose)}:staged;
 }
 /** The same in steps: `pace` gives the frame its turn between them. Null when the graphics were replaced meanwhile. */
 async stageSteps(pace:()=>Promise<void>,...surface:Parameters<GameRenderer['installStreamedSurface']>):Promise<{show():void;dispose():void}|null>{
  let staged:Awaited<ReturnType<WorldVisual['stageParts']>>;
  try{staged=await this.world.stageParts(pace,...surface);}catch(error){if(this.scene.isDisposed)return null;throw error;}
  return surface[1]==='road'?{show:staged.show,dispose:this.withoutRoadShadows(staged.meshes,staged.dispose)}:staged;
 }
 installStreamedSurface(id:string,kind:StreamedSurfaceKind,surface:SurfaceMesh,uvs:readonly number[],anchor?:Parameters<WorldVisual['installStreamedSurface']>[4],partitions?:Parameters<WorldVisual['installStreamedSurface']>[5],markings?:Parameters<WorldVisual['installStreamedSurface']>[6]):()=>void{
  const previousLength=this.world.roadMeshes.length,dispose=this.world.installStreamedSurface(id,kind,surface,uvs,anchor,partitions,markings);
  return kind==='road'?this.withoutRoadShadows(this.world.roadMeshes.slice(previousLength),dispose):dispose;
 }
 /** Road that is taken away takes its shadows along. */
 private withoutRoadShadows(installed:readonly Mesh[],dispose:()=>void):()=>void{
  let pending=[...installed],worldReleased=false;
  return()=>{
   const failures:unknown[]=[];
   if(pending.length)try{
    const shadow=this.shadow,renderList=shadow?.getShadowMap()?.renderList,retry:Mesh[]=[];
    if(renderList)for(const mesh of pending)try{if(renderList.includes(mesh))shadow?.removeShadowCaster(mesh);}
    catch(error){retry.push(mesh);failures.push(error);}
    pending=retry;
   }catch(error){failures.push(error);}
   // A shadow failure must not prevent the independent world resources retiring. The caller's
   // cleanup lease retries only operations that did not finish the previous time.
   if(!worldReleased)try{dispose();worldReleased=true;}catch(error){failures.push(error);}
   if(failures.length)throw new AggregateError(failures,`Streamed road renderer cleanup incomplete: ${String(failures[0])}`);
  };
 }
 /** The profile drawn now: Auto's current feature step, or the chosen preset. */
 /** Auto's step the shaders were last built for; in a drive the present one may be another (whileDriving). */private preparedTier=0;
 private profileCache?:{tier:number;prepared:number;quality:Settings['quality'];distance:number;profile:ReturnType<typeof profileFor>}
 private activeProfile(settings:Settings=this.settings){
  const {quality,renderDistanceM:distance}=settings,cached=this.profileCache
  // Only Auto has steps: a level of the player's own is the same at each of them.
  const tier=quality==='Auto'?this.adaptive.tier:0
  const prepared=quality==='Auto'?this.preparedTier:0
  if(cached&&cached.tier===tier&&cached.prepared===prepared&&cached.quality===quality&&cached.distance===distance)return cached.profile
  const step=quality!=='Auto'?profileFor(quality):tier===prepared?autoProfile(tier):whileDriving(autoProfile(prepared),autoProfile(tier))
  const profile=atRenderDistance(step,distance)
  this.profileCache={tier,prepared,quality,distance,profile}
  return profile
 }
 /** How far the land and road are drawn now: the road is loaded ahead to match. */
 get viewDistanceM():number{return this.activeProfile().viewDistance;}
 /** Share of the traffic this graphics level is meant to carry. */
 get trafficShare():number{return levelTrafficShare(this.settings.quality,autoLightness(this.adaptive.tier));}
 /** Auto's step has changed since the scene was last set up in full: warmup() does the rest. */
 private get levelDue():boolean{return this.settings.quality==='Auto'&&this.preparedTier!==this.adaptive.tier;}
 /** Auto changes its step in the middle of a drive: only what needs no new shader (whileDriving), so that no picture is held up. */
 private setLevelWhileDriving(){
  this.autoTier=this.adaptive.tier;const profile=this.activeProfile(),scale=this.chosenScale()??this.adaptive.scale;this.lastScale=scale;
  // The cars leave their small parts out nearer by at a lighter step, and keep the shapes they have.
  this.reachOfCars(AUTO_CAR_REACH[Math.min(this.carTier,carTier(autoProfile(this.autoTier).detail))]!);
  this.world.setQuality(profile);this.camera.maxZ=profile.viewDistance*(profile.farView>0?1.25:1.1);this.orbit.maxZ=this.camera.maxZ;this.fitZoom(this.mode,0);
  this.atmosphere.setQuality(profile);this.applyScale(scale);
 }
 /** The last full layout, copied by value because settings can be edited in place. */
 private installedQuality?:Pick<Settings,'quality'|'renderScale'|'resolutionLines'|'renderDistanceM'>;
 setQuality(settings:Settings,force=false){const previous=this.installedQuality;
  if((previous?.resolutionLines??this.settings.resolutionLines)!==settings.resolutionLines)this.adaptive.resolutionChosen(settings.resolutionLines>0);
  this.settings=settings;
  // Audio, bindings, comfort controls and FOV use these new settings without remaking every render pass.
  const layout={quality:settings.quality,renderScale:settings.renderScale,resolutionLines:settings.resolutionLines,renderDistanceM:settings.renderDistanceM};
  if(!force&&previous&&previous.quality===layout.quality&&previous.renderScale===layout.renderScale&&previous.resolutionLines===layout.resolutionLines&&previous.renderDistanceM===layout.renderDistanceM){this.applyFov();return;}
  this.autoTier=this.preparedTier=this.adaptive.tier;const profile=this.activeProfile(settings);const scale=this.chosenScale()??(settings.quality==='Custom'?settings.renderScale:settings.quality==='Auto'?this.adaptive.scale:profile.scale);this.lastScale=scale;this.applyFov();
  this.reshapeCars(profile.detail);this.world.setQuality(profile);this.weather.setQuality(profile);this.roadScenes.setDetail(profile.detail<2?0:profile.detail<4?1:2);
  // Without a far view the fog hides everything from the render distance on (1.9/viewDistance below lets 3% through there).
  this.camera.maxZ=profile.viewDistance*(profile.farView>0?1.25:1.1);this.orbit.maxZ=this.camera.maxZ;this.fitZoom(this.mode,0);this.atmosphere.setQuality(profile);this.waterPicture.setQuality(profile.detail,this.atmosphere.farPicture);this.post.setLevel(profile.post,profile.samples,profile.detail);this.applyScale(scale);
  if(this.reflectionSize!==profile.reflectionSize||!this.scene.environmentTexture){this.reflectionSize=profile.reflectionSize;this.refreshEnvironment(true);}
  this.shadow?.dispose();this.shadow=null;this.roadScenes.resetShadows();for(const detail of this.npcDetail.values())detail.resetShadows();this.shadow=createSunShadows(this.sun,profile.detail,profile.shadows);
  this.world.casters.use(this.shadow);if(this.shadow){for(const mesh of shadowParts(this.player.meshes))this.shadow.addShadowCaster(mesh,false);for(const actor of this.aircraft.values())for(const mesh of actor.meshes)this.shadow.addShadowCaster(mesh);}this.engine.resize();this.installedQuality=layout;
 }
 /** The scale of the resolution the player has set by hand, or null where the graphics quality sets it. */
 private chosenScale():number|null{const lines=this.settings.resolutionLines,screen=lines?thisScreen():null;return screen?resolutionScale(screen,lines,this.maxPixelRatio):null;}
 /** Device pixel ratio can change on a monitor switch or page zoom, even if the CSS canvas size doesn't. */
 private appliedPixelRatio=0;private appliedScreenWidth=0;private appliedScreenHeight=0;
 private checkDisplay(){
  if(typeof window==='undefined')return;
  const manual=this.settings.resolutionLines>0&&typeof screen!=='undefined';
  if(this.appliedPixelRatio!==(typeof devicePixelRatio==='undefined'?1:devicePixelRatio||1)||manual&&(this.appliedScreenWidth!==screen.width||this.appliedScreenHeight!==screen.height))this.fitCanvas();
 }
 /** The window has another size, or the page another zoom: update explicit resolution or the device pixel scale. */
 private fitCanvas(){const chosen=this.chosenScale();if(chosen!==null){this.lastScale=chosen;this.applyScale(chosen);}else if(this.appliedPixelRatio!==(typeof devicePixelRatio==='undefined'?1:devicePixelRatio||1))this.applyScale(this.lastScale);this.engine.resize();}
 /** The size the 3D picture is drawn at now, before it is brought to the size of the canvas. */
 get drawnSize(){const share=this.post.upscaling?this.post.scaling:1;return {width:Math.floor(this.engine.getRenderWidth(true)*share),height:Math.floor(this.engine.getRenderHeight(true)*share)};}
 /** Below full resolution the picture is upscaled (post.ts) instead of stretched by the browser, except on Minimum, which has no anti-aliasing for it to work on. */
 private applyScale(scale:number){
  if(this.post.reconstructs)scale=Math.min(.82,scale)
  this.appliedPixelRatio=typeof devicePixelRatio==='undefined'?1:devicePixelRatio||1;this.appliedScreenWidth=typeof screen==='undefined'?0:screen.width;this.appliedScreenHeight=typeof screen==='undefined'?0:screen.height;
  const upscale=scale<1&&this.activeProfile().shadows>0?scale:1;this.engine.setHardwareScalingLevel(hardwareScaling(this.appliedPixelRatio,scale/upscale,this.maxPixelRatio));this.post.setScale(upscale);this.atmosphere.setScale(Math.min(upscale,1/scale));}
 /** Auto's lowest resolution: AMD's "quality" setting of FSR (two thirds each way, 56% fewer pixels) where the picture is upscaled. */
 private autoFloor(){const floor=adaptiveFloor(devicePixelRatio,this.maxPixelRatio);return this.activeProfile().shadows>0?Math.min(floor,UPSCALED_FLOOR):floor;}
 /** The chosen field of view, opened up on a screen taller than wide (quality.ts). */
 private applyFov(){const {clientWidth,clientHeight}=this.canvas;this.camera.fov=verticalFov(this.settings.fov,clientHeight>0?clientWidth/clientHeight:1)*(this.mode==='cockpit'?this.look.zoom.seat:1);}
 setCar(def:VehicleDefinition){
  // A garage or replay switch changes the car only. Babylon removes its old
  // meshes from the shadow map on disposal. Keep the map and all other passes.
  this.mirrors?.dispose();this.mirrors=null;this.player.dispose();this.playerDefinition=def;
  const {detail}=this.activeProfile();this.playerSimple=!carTier(detail);
  this.player=createPlayerVisual(this.scene,def,detail);
  this.reshapeCars(detail);
  if(this.shadow)for(const mesh of shadowParts(this.player.meshes))this.shadow.addShadowCaster(mesh,false);
 }
 /** The two lowest graphics levels draw every car from simpler shapes: when the level crosses that line, the cars are made again. */
 private reshapeCars(detail:number){
  const tier=carTier(detail);
  if(!tier!==this.playerSimple){this.playerSimple=!tier;this.mirrors?.dispose();this.mirrors=null;this.player.dispose();this.player=createPlayerVisual(this.scene,this.playerDefinition,detail);}
  this.reshapeTraffic(detail);
 }
 private reachOfCars(reach:number){this.carReach=reach;for(const car of this.npcDetail.values())car.reach=reach;}
 private reshapeTraffic(detail:number){const tier=carTier(detail);this.carDetail=detail;this.reachOfCars(tier===1?.5:1);if(tier===this.carTier)return;this.carTier=tier;for(const [id,visual] of [...this.npc])this.dropNpc(id,visual);}
 /** Told when Auto has changed its level: that frame takes long, and the game must not take it for a computer that went to sleep. */onLevelChange:(()=>void)|null=null;
  /** Asks for a moment of preparation during a live drive. False if the game cannot stop a drive that isn't running. */onLevelNeeded:(()=>boolean)|null=null;
 private fitZoom(mode:CameraMode,dt:number){
  if(mode==='watch'||mode==='photo'||mode==='replay')fitOrbit(this.orbit,orbitLimitM(this.viewDistanceM),dt);
  else this.orbit.upperRadiusLimit=60;
 }
 setCamera(mode:CameraMode){
  this.letOrbitOut();
  if(mode==='menu'){this.mirrors?.dispose();this.mirrors=null;}else if(mode!=='cockpit')this.mirrors?.suspend();
  if(this.mode==='menu'&&mode!=='menu'&&this.menuOrbitRelease){applyOrbitPose(this.orbit,this.menuOrbitRelease);this.menuOrbitRelease=null;this.menuMotionS=0;}
  if(mode==='menu'){if(!this.menuOrbitRelease)this.menuOrbitRelease=captureOrbitPose(this.orbit);if(this.mode!=='menu')this.menuMotionS=0;}
  // Watch mode (autopilot) orbits the moving car from its own default pose.
  if(mode==='watch'&&this.mode!=='watch')this.watchRig.reset(this.orbit);
  this.orbit.lowerRadiusLimit=mode==='watch'?WATCH_CAMERA.lowerRadiusLimitM:2.8;this.fitZoom(mode,0);
  if(mode!=='chase'||this.mode!=='chase'){this.chase.reset();this.room?.reset();}
  this.camera.minZ=mode==='cockpit'?NEAR_M.cockpit:NEAR_M.drive;this.orbit.minZ=mode==='menu'||mode==='photo'?NEAR_M.showroom:NEAR_M.orbit;
  this.orbit.fov=.8;
  this.look.reset();this.mode=mode;this.applyFov();this.orbit.detachControl();if(mode==='photo'||mode==='menu'||mode==='replay'||mode==='watch'){this.scene.activeCamera=this.orbit;if(mode!=='menu')this.orbit.attachControl(this.canvas,true);}else this.scene.activeCamera=this.camera;
 }
 /** Watch mode's orbit angle and pan relative to the car (diagnostics), or null outside watch mode. */
 get watchView(){return this.mode==='watch'?this.watchRig.offsets:null;}
 /** Right-drag pans the watch camera, so the browser's menu stays closed over the canvas in watch mode. */
 private preventWatchContextMenu(event:Event){if(this.mode==='watch')event.preventDefault();}
 /** How far the driver looks away from the normal view (diagnostics). */
 get mouseLook(){return{yaw:this.look.yaw,pitch:this.look.pitch};}
 /** The compass angle the picture looks along, whatever the camera (diagnostics). */
 get viewHeading(){const f=this.scene.activeCamera?.getDirection(Vector3.Forward());return f?Math.atan2(f.x,f.z):0;}
 /** The drive stopped for a menu or the car was moved: let go of the mouse, and look at the road again. */
 endMouseLook(){this.look.reset();}
 /** Put the watch camera back behind the car (the camera key in watch mode). */
 resetWatchCamera(){this.letOrbitOut();if(this.mode==='watch')this.watchRig.reset(this.orbit);}
 get cameraMode(){return this.mode;}
 setReplayFrame(frame:ReplayFrame|null){
  if(frame&&!this.replayFrame){this.crashEffects?.beginReplay();this.replayCrashTime=frame.timeS;}
  else if(!frame&&this.replayFrame){this.crashEffects?.endReplay();this.replayCrashTime=null;}
  this.replayFrame=frame;this.presentedCrewFrame=undefined;this.nextCrewFrame=undefined;
 }
 resetReplayCrashEffects(){this.crashEffects?.resetReplay();this.replayCrashTime=null;}

 replayCrewPresentation(runId:string,timeS:number){return freshReplayCrews(this.presentedCrewFrame,runId,timeS);}
 /** Compile the actual view before starting its authoritative clock. Shader stalls must not consume race time. */
 warmup(restoredActorBudget?:RestoredVisualBudget,startupMark?:(phase:string)=>void){
  if(this.warmupTask)return this.warmupTask;
  const signal=this.preparationAbort.signal;if(this.disposed||signal.aborted)return Promise.reject(new Error('Renderer preparation was cancelled.'));
  this.warming=this.waterPicture.rehearsing=true;
  let stopObserving=()=>{};
  const assertLive=()=>{if(this.disposed||signal.aborted)throw new Error('Renderer preparation was cancelled.');};
  let cancel:()=>void=()=>undefined;
  const cancelled=new Promise<never>((_resolve,reject)=>{cancel=()=>reject(signal.reason??new Error('Renderer preparation was cancelled.'));signal.addEventListener('abort',cancel,{once:true});});
  const preparing=Promise.resolve().then(async()=>{
   // What Auto left for the next stop (setLevelWhileDriving).
   if(this.levelDue&&this.mode!=='menu')this.setQuality(this.settings,true);
   const forest=this.world?.forest;
   if(forest?.nearReady)await forest.nearReady;
   assertLive();if(restoredActorBudget)this.preparedActorIds.clear();this.applyVisualUpdates(restoredActorBudget);
   if(forest){const p=this.player.root.position;forest.verge.prime(p.x+this.origin.x,p.z+this.origin.z);}
   // Both the driver and the mirrors need these layouts. A mirror clips
   // the scene and draws to a different target with its own pipelines.
   const release=forest?.rehearseNear?.();
   let card:Mesh|undefined,wideCard:Mesh|undefined,animal:Mesh|undefined,releaseGround:(()=>void)|undefined,releaseWorks:(()=>void)|undefined,restoreGlass:(()=>void)|undefined,releaseRain:(()=>void)|undefined;
   try{
   if(this.mode!=='menu'){
    if(this.atmosphere?.farTerrain&&this.activeProfile().detail<2)releaseGround=rehearseGround(this.scene,this.activeProfile().farView?this.atmosphere.farTerrain.occluderMaterial:undefined);
    if(this.api==='WebGPU')releaseWorks=this.roadScenes?.rehearse?.();
    releaseRain=this.weather?.rehearse?.();
    animal=this.world?.rehearseAnimals?.();this.world?.parked?.rehearse();
    if(this.windscreen&&this.activeProfile().detail>=2)restoreGlass=this.windscreen.rehearse();
   }
   card=forest?.rehearseCard?.(false);
   if(this.api==='WebGPU')wideCard=forest?.rehearseCard?.(true);
   this.drawFrame();startupMark?.('warmup:first-draw');
   if(startupMark&&this.engine instanceof Engine)stopObserving=observeWebGLReadiness(this.scene,this.engine);
   try{await this.scene.whenReadyAsync(true);}finally{stopObserving();}
   assertLive();startupMark?.('warmup:scene-ready');await this.prewarmActors();assertLive();startupMark?.('warmup:actors-ready');
   if(this.mode!=='menu'&&this.player.mirrorSurfaces?.length){
    const mirrors=this.mirrors??=new CockpitMirrors(this.scene,this.player.mirrorSurfaces,this.player.root);
    // Two steps of Auto with the same detail still differ in what they draw to.
    const profile=this.activeProfile(),layout=[profile.detail,profile.samples,profile.post,profile.shadows].join('/');
    if(this.preparedPasses.get(mirrors)!==layout){
     const glass=trafficGlassSample(this.scene);
     const releaseCar=trafficCarSample(this.scene,profile.detail),crash=this.playerDefinition.id+'/'+layout,releaseWrecks=this.crashesReady.has(crash)?null:wreckSamples(this.scene,this.playerDefinition,profile.detail);
     const verge=prepareVerge(this.scene,this.world.forest.verge,profile.detail);
     const cards=prepareVergeCards(this.scene,this.world.forest.verge,profile.detail);
     const releaseTerrain=prepareFarTerrain(this.scene,this.atmosphere.farTerrain);
     try{
      this.drawCockpitPasses(mirrors,profile.mirrorSize);
      await this.scene.whenReadyAsync(true);assertLive();
      if(this.mirrors===mirrors){
       this.drawCockpitPasses(mirrors,profile.mirrorSize);
       this.preparedPasses.set(mirrors,layout);this.crashesReady.add(crash);
      }
     }finally{releaseTerrain();verge?.dispose();cards?.dispose();releaseCar();releaseWrecks?.();glass?.dispose();}
    }
   }
   }finally{releaseRain?.();releaseWorks?.();releaseGround?.();restoreGlass?.();animal?.dispose();wideCard?.dispose();card?.dispose();release?.();}
   // Auto gives resolution up first, in the middle of a drive: the passes that bring the smaller picture back are drawn once here, or the ones without them. A resolution set by hand never changes in a drive.
   if(this.mode!=='menu'&&this.settings.quality==='Auto'&&!this.settings.resolutionLines&&this.activeProfile().shadows>0){
    this.post.setScale(this.lastScale<1?1:.8);
    // The first picture asks for the shaders, the second is drawn with them.
    try{this.drawFrame();await this.scene.whenReadyAsync(true);assertLive();this.drawFrame();}finally{if(!this.disposed)this.applyScale(this.lastScale);}
   }
   // On WebGPU a pipeline is built beside the page: the drive starts once nothing in view still waits for one.
   for(let i=0;i<2||i<PIPELINE_WAIT_FRAMES&&!this.engine.areAllEffectsReady();i++){this.applyVisualUpdates(restoredActorBudget);this.drawFrame();await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));assertLive();}
   if(this.api==='WebGPU'&&!this.engine.areAllEffectsReady())throw new Error('WebGPU rendering completion timed out while preparing draw pipelines.');
   startupMark?.('warmup:frames-ready');
   // The authoritative clock stays paused until the command-stream fence
   // actually signals. Chromium's finish() is only a flush, not this barrier.
   if(this.api==='WebGL 2'){const gl=this.canvas.getContext('webgl2');if(!gl)throw new Error('WebGL context disappeared during preparation.');await waitForWebGLCompletion(gl,assertLive);startupMark?.('warmup:fence-ready');this.frameQueue?.clear();}
   // The same on WebGPU. Without it the clock started while the graphics card still had seconds of work, and the first picture came late enough to stop the drive.
   else{
    const done=gpuDone(this.engine);if(!done)throw new Error('WebGPU frame completion failed: the command queue is unavailable.');
    let deadline:ReturnType<typeof setTimeout>|undefined;
    const timeout=new Promise<never>((_resolve,reject)=>{deadline=setTimeout(()=>reject(new Error('WebGPU rendering completion timed out.')),GPU_WAIT_MS);});
    try{await Promise.race([Promise.resolve().then(done).catch(error=>{throw new Error('WebGPU frame completion failed.',{cause:error});}),timeout,cancelled]);}
    finally{clearTimeout(deadline);}
    assertLive();startupMark?.('warmup:queue-done');
   }
  });
  const task=Promise.race([preparing,cancelled]).finally(()=>{stopObserving();signal.removeEventListener('abort',cancel);if(this.warmupTask===task){this.warming=this.waterPicture.rehearsing=false;this.warmupTask=null;}});this.warmupTask=task;return task;
 }
 private shadersCompiled=0;
 /** Shaders, and on WebGPU the pipelines made from them, built so far: each can hold a frame up (src/app/stop-report.ts). */
 get shadersBuilt():number{const cache=(this.engine as unknown as {_cacheRenderPipeline?:{constructor:{NumCacheMiss?:number}}})._cacheRenderPipeline;return this.shadersCompiled+(cache?.constructor.NumCacheMiss??0);}
 /** The graphics card as the browser names it; WebGPU gives no more than the maker and the family. */
 get graphicsCard():string{if(this.engine instanceof Engine)return this.engine.getGlInfo().renderer;const info=(this.engine as unknown as {getInfo?():{vendor:string;renderer:string;version:string}}).getInfo?.();return info?[info.vendor,info.renderer,info.version].filter(text=>text&&!text.startsWith('unknown')).join(' ')||'not named by the browser':'not named by the browser';}
 /** The cars whose damage has been drawn once, with what it was drawn to. */private readonly crashesReady=new Set<string>();
 private readonly preparedPasses=new WeakMap<CockpitMirrors,string>();
 /** Exercise reversed winding, clip planes and the actual samples before the clock
  * starts. Restore the live pose before yielding to input or a pending update. */
 private drawCockpitPasses(mirrors:CockpitMirrors,size:number){
  const active=this.scene.activeCamera,position=this.camera.position.clone(),rotation=this.camera.rotation.clone(),near=this.camera.minZ;
  const world=this.player.root.computeWorldMatrix(true),eye=this.player.cockpitEye;
  // The temporary picture is discarded. On Minimum WebGL, avoid shading a
  // whole extra screen on software GPUs. Never clip a retained shadow map.
  const clip=this.api==='WebGL 2'&&!this.shadow;
  try{
   this.player.setInside?.(true);this.scene.activeCamera=this.camera;this.camera.minZ=NEAR_M.cockpit;
   this.camera.position.copyFrom(Vector3.TransformCoordinates(eye,world));
   this.camera.setTarget(Vector3.TransformCoordinates(eye.add(Vector3.Forward()),world));
   mirrors.update(this.camera.position,size);
   if(clip)this.engine.enableScissor(0,0,1,1);
   drawLoadedMaterials(this.scene.meshes,()=>this.drawFrame());
  }finally{
   if(clip)this.engine.disableScissor();
   if(this.mode!=='cockpit'){mirrors.suspend();this.player.setInside?.(false);}
   this.scene.activeCamera=active;this.camera.minZ=near;
   this.camera.position.copyFrom(position);this.camera.rotation.copyFrom(rotation);
  }
 }
 private actorProfile=-1;
 private prewarmActors(){
  const detail=this.activeProfile().detail;
  if(this.actorCompilation&&this.actorProfile===detail)return this.actorCompilation;
  this.actorProfile=detail;
  this.actorCompilation=(async()=>{await prepareActors(this.scene,[...NPC_VEHICLES,...CIVILIAN_VARIANTS],this.activeProfile().detail);if(this.disposed)return;const cars=[...NPC_VEHICLES,getVehicleDefinition('atlas-v16')].map(def=>createActorVisual(this.scene,def,this.activeProfile().detail)),helicopter=new HelicopterVisual(this.scene,this.aircraftLight);
   try{for(const car of cars)car.root.setEnabled(false);helicopter.root.setEnabled(false);
    const meshes=[...cars.flatMap(car=>car.meshes),...helicopter.meshes],seen=new Set<string>();
    for(const mesh of meshes){const material=mesh.material;if(!material)continue;const key=material.getClassName()+':'+material.name.replace(/-\d+$/,'');if(seen.has(key))continue;seen.add(key);await material.forceCompilationAsync(mesh);}
    // Their shadows need a shader of their own, since they are drawn with turning wheels.
    for(const car of cars)this.shadow?.isReady(car.skin.mesh.subMeshes[0]!,false,false);
   }finally{for(const car of cars)car.dispose();helicopter.dispose();}
   await this.roadScenes.prewarm();await this.people?.prewarm();
  })().catch(error=>{this.actorCompilation=null;throw error;});return this.actorCompilation;
 }
 private drawFrame(){
  // Mirrors select their own trees. The rehearsal needs the whole set and
  // can draw directly, without a visual update in between.
  if(this.world?.forest)this.world.forest.singleView=!this.warming&&(this.mode==='chase'||this.mode==='watch'||this.mode==='cockpit');
  const start=performance.now();this.engine._drawCalls.fetchNewFrame();this.engine.beginFrame();try{this.scene.render();}finally{this.engine.endFrame();const atMs=performance.now(),cpuMs=atMs-start
   if(this.drawTrace.length<64)this.drawTrace.push({mode:this.mode,cpuMs,atMs})
   else{
    const sample=this.drawTrace[this.traceHead]!
    sample.mode=this.mode;sample.cpuMs=cpuMs;sample.atMs=atMs
    this.traceHead=(this.traceHead+1)%64
   }}}
 async profile(assertPaused:()=>void){
  assertPaused();if(this.profiling||this.warming)throw new Error('Renderer is already preparing another operation.');this.profiling=true;
  try{this.applyVisualUpdates();return await profileRendering({scene:this.scene,engine:this.engine,canvas:this.canvas,api:this.api,
   quality:{preset:this.settings.quality,scale:this.lastScale,targetFps:this.settings.targetFps,camera:this.mode},
   layers:{water:[this.world.water],terrain:this.scene.meshes.filter(m=>/^(source|streamed)-terrain-/.test(m.name)),vegetation:this.world.trees,car:[this.player.root],road:this.scene.meshes.filter(m=>/^(source-backed-road|road-shoulders|road-marking|streamed-road|streamed-shoulder)-/.test(m.name)),sky:[this.sky]},
   assertPaused:()=>{assertPaused();if(!this.profiling)throw new Error('Rendering profile lost its exclusive lock.');},warmup:()=>this.warmup(),draw:()=>this.drawFrame()});
  }finally{this.profiling=false;if(this.resizePending){this.resizePending=false;this.fitCanvas();}}
 }
 setPresenter(presenter:BodyPresenter|null){this.presenter=presenter;}
 setPhysicalStates(states:ReadonlyMap<string,VehicleState>){this.physicalStates=states;}
 setWorldActors(scene:WorldActorScene){this.worldActors=scene;}
 /** Crash presentation for the next frames (camera jolt, circling a wreck) and sparks/debris for new impacts. */
 setCrash(view:CrashView|null,bursts:readonly CrashBurst[]=[]){
  // CrashSequence also supplies a view on idle frames. New impacts have bursts
  // even with reduced motion, when there is no camera shake to detect.
  if(bursts.some(b=>!b.scrapeMps)||view?.message||view?.orbit)this.look.reset();
  this.crashView=view;if(!this.crashEffects)return;for(const b of bursts)this.crashEffects.burst(b,new Vector3(b.position.x-this.origin.x,b.position.y-this.origin.y,b.position.z-this.origin.z),b.heading);}
 /** Particles in flight (diagnostics and tests). */
 get crashParticles(){return this.crashEffects?.counts??{spark:0,debris:0,smoke:0};}
 /** The route frame's axes turn away from the local east-up-north far from its origin (src/world/race-vertical.ts): the cameras, sky, clouds, sun and sky light follow the local axes at the player. `rotation` turns the local axes onto the frame's. */
 setVertical(rotation:{x:number;y:number;z:number;w:number}){if(![rotation.x,rotation.y,rotation.z,rotation.w].every(Number.isFinite))throw new Error('Invalid vertical');this.vertical=new Quaternion(rotation.x,rotation.y,rotation.z,rotation.w).normalize();this.up=Vector3.Up().applyRotationQuaternion(this.vertical);this.camera.upVector.copyFrom(this.up);this.orbit.upVector=this.up.clone();this.hemi.direction.copyFrom(this.up);this.atmosphere.setOrientation(this.vertical);this.lastLightTime=-Infinity;}
 setOrigin(origin:{x:number;y:number;z:number}){const delta=new Vector3(origin.x,origin.y,origin.z).subtract(this.origin);this.crashEffects?.shift(delta);this.origin.set(origin.x,origin.y,origin.z);this.world.root.position.copyFrom(this.origin.negate());this.world.originMoved();this.camera.position.subtractInPlace(delta);this.orbit.target.subtractInPlace(delta);this.watchRig.shift(delta);this.chase.shift(delta);
  // The sun's shadow frustum is placed beside the car about once a second; after a shift it must move with it at once.
  this.lastLightTime=-Infinity;}
 update(state:VehicleState,campaign:CampaignState,dt:number,rotation?:{x:number;y:number;z:number;w:number}){
  if(this.profiling||this.disposed)return;
  if(this.mode==='watch'||this.mode==='photo'||this.mode==='replay')this.fitZoom(this.mode,dt);
  // Keep the CPU camera current for input and spatial audio even when the GPU
  // is busy. Mesh/texture uploads are deferred until a draw is admitted.
  // Reuse the quaternion, but assign it via the setter to invalidate Babylon’s cached world matrix.
  const player=this.player;player.root.position.set(state.position.x-this.origin.x,state.position.y-this.origin.y,state.position.z-this.origin.z);const pose=rotation??state.rotation,playerTurn=player.root.rotationQuaternion??new Quaternion();if(pose)playerTurn.set(pose.x,pose.y,pose.z,pose.w);else Quaternion.RotationYawPitchRollToRef(state.heading,0,0,playerTurn);player.root.rotationQuaternion=playerTurn;
  const forward=new Vector3(Math.sin(state.heading),0,Math.cos(state.heading)),pos=player.root.position;{const before=this.look.zoom.seat;this.look.update(dt,state.speedMps,this.settings.reducedMotion);if(this.look.zoom.seat!==before)this.applyFov();}
  // The recorded pose already carries the physical body motion; the live
  // camera spring is not recorded and must not advance at a held replay cursor.
  if(this.mode==="cockpit"&&this.settings.cameraShake&&!this.settings.reducedMotion&&!this.replayFrame)this.seatMotion.step(getVehicleDefinition(state.definitionId).massKg,state.lateralAccelerationMps2,state.accelerationMps2,dt);else this.seatMotion.reset();
  if(this.arrival.observe(campaign.status==='finished',!!this.replayFrame))clearArrival(this.canvas);
  this.letOrbitOut();
  this.showroom.show(this.garageView&&this.mode==='menu',player,this.playerDefinition,this.orbit);
  if(this.mode==='menu'){
   if(!this.settings.reducedMotion)this.menuMotionS+=dt;
   const roadAhead=this.route.sample(campaign.progressM+MENU_CAMERA.roadLookaheadM);
   const arcRadians=menuCameraArcRadians(this.menuMotionS,this.settings.reducedMotion),upright=this.canvas.clientWidth<=700&&this.canvas.clientWidth<=this.canvas.clientHeight*.8;
   const pose=this.garageView&&upright?solveGarageCameraPose({vehiclePosition:pos,heading:state.heading,arcRadians}):solveMenuCameraPose({vehiclePosition:pos,heading:state.heading,roadAhead:{x:roadAhead.x-this.origin.x,y:roadAhead.y-this.origin.y,z:roadAhead.z-this.origin.z},arcRadians});
   applyOrbitPose(this.orbit,pose);
   if(this.garageView&&!upright){
    const turn=this.settings.reducedMotion?0:Math.sin(this.menuMotionS*.18)
    this.orbit.target.copyFrom(pos);this.orbit.target.y+=.36
    this.orbit.alpha=1.05-state.heading+turn*.86;this.orbit.beta=1.28;this.orbit.radius=6.75+turn*1.32
   }
   if(this.garageView&&garageCamera.view!=='whole'){
    const wheel=garageCamera.view==='wheel',car=this.playerDefinition
    const right=wheel?car.trackM*.5:car.widthM*.36,ahead=wheel?car.wheelbaseM*.5:car.lengthM*.21
    this.orbit.target.set(pos.x+forward.z*right+forward.x*ahead,pos.y-car.cogHeightM+(wheel?.35:car.heightM*.55),pos.z-forward.x*right+forward.z*ahead)
    this.orbit.alpha=(wheel?.32:.86)-state.heading;this.orbit.beta=wheel?1.48:1.16
    this.orbit.radius=wheel?2.8:3.55
   }
  }
  else if(this.mode==='watch')this.watchRig.follow(this.orbit,pos,state.heading,dt);
  else if(this.mode==='photo'||this.mode==='replay'){this.orbit.target.copyFrom(pos);this.orbit.target.y+=this.mode==='photo'?photoOptions.aim:.2;if(this.mode==='photo')this.orbit.fov=2*Math.atan(12/photoOptions.lens);}
  else if(this.mode==='cockpit'){const seat=this.cockpitPoint(state,player.cockpitEye,dt),eye=Vector3.TransformCoordinates(seat,player.root.computeWorldMatrix(true));this.camera.position.copyFrom(eye);const jolt=this.replayFrame?null:this.crashView?.shake;if(jolt)this.camera.position.addInPlaceFromFloats(jolt.x*.35,jolt.y*.35,jolt.z*.35);const {yaw,pitch}=this.look,ahead=20*Math.cos(pitch);const look=Vector3.TransformCoordinates(seat.add(new Vector3(Math.sin(yaw)*ahead,-20*Math.sin(pitch),Math.cos(yaw)*ahead)),player.root.getWorldMatrix());this.camera.setTarget(look);this.camera.rotation.x+=this.seatMotion.pitch;this.camera.rotation.z=this.seatMotion.roll;}
  else {const zoom=this.look.zoom.outside,desired=pos.subtract(forward.scale((8.2+Math.min(3,Math.abs(state.speedMps)*.025))*zoom)).add((this.up??Vector3.Up()).scale(3.1*zoom));this.camera.position.subtractInPlace(this.chaseOffset);this.chase.follow(this.camera.position,desired,dt);
   // Road shake sits on top of the followed position (it is not fed back into it, which made it depend on the frame rate).
   const shake=this.settings.cameraShake&&!this.settings.reducedMotion?Math.min(.06,Math.abs(state.speedMps)*.0005)*Math.sin(campaign.elapsedS*33):0;(this.up??Vector3.Up()).scaleToRef(shake,this.chaseOffset);this.camera.position.addInPlace(this.chaseOffset);const target=pos.add(forward.scale(8)).add((this.up??Vector3.Up()).scale(.9));if(this.look.active)this.lookAround(pos,forward,target);this.camera.setTarget(target);
   const crash=this.replayFrame?null:this.crashView;if(crash?.orbit){const a=state.heading+Math.PI+crash.orbit.angleRad;this.camera.position.set(pos.x+Math.sin(a)*crash.orbit.distanceM,pos.y+crash.orbit.heightM,pos.z+Math.cos(a)*crash.orbit.distanceM);this.camera.setTarget(pos.add(new Vector3(0,.5,0)));}
   if(crash)this.camera.position.addInPlaceFromFloats(crash.shake.x,crash.shake.y,crash.shake.z);
   this.keepOutside(pos,target,!!crash?.orbit,dt);}
  this.holdOrbit();
  if(this.crashEffects&&this.mode!=='menu'){
   const def=getVehicleDefinition(state.definitionId);this.crashEffects.eye=this.scene.activeCamera?.position??null;let effectDt=dt;
   if(this.replayFrame){const at=this.replayFrame.timeS,delta=this.replayCrashTime===null?0:at-this.replayCrashTime;this.replayCrashTime=at;
    // Replay smoke still uses the recorded damage/heat, but never advances
    // when the cursor is stopped or carries future particles into a seek.
    if(delta<0||delta>.25){this.crashEffects.resetReplay();effectDt=0;}else effectDt=delta;
   }
   this.crashEffects.update(effectDt,state,Vector3.TransformCoordinates(bonnetLocal(def),player.root.computeWorldMatrix(true)),pos.y-def.cogHeightM);
  }
  this.pendingVisualUpdate={state,campaign};
 }
 /** Takes the chase camera, or the one that circles a wreck, out of walls, ground and trucks (camera-room.ts). Kept in chaseOffset as a turn of the view is. */
 private keepOutside(pos:Vector3,target:Vector3,wreck:boolean,dt:number){
  if(!this.cameraSolids)return;
  const up=this.up??Vector3.Up(),centre=pos.add(up.scale(.9)),eye=this.camera.position,o=this.origin,far=(v:Vector3)=>({x:v.x+o.x,y:v.y+o.y,z:v.z+o.z}),here=far(eye);
  const radius=cameraFootprintRadius(this.camera.minZ,this.camera.fov,this.engine.getAspectRatio(this.camera)),at=this.room.place(this.cameraSolids,far(centre),here,up,dt,radius);if(at===here)return;
  const from=eye.clone();eye.set(at.x-o.x,at.y-o.y,at.z-o.z);this.chaseOffset.addInPlace(eye).subtractInPlace(from);
  // From above, or from close by, it looks down to where the car is in the picture as well as the way ahead of it.
  const near=Vector3.Distance(eye,centre),share=wreck?1:.6*Math.max(Math.min(1,this.room.raise/.8),1-Math.min(1,near/6));
  this.camera.setTarget(Vector3.Lerp(target,centre,share));
 }
 /** An orbit stands where the viewer put it, unless that is in a house or under the ground: then as far in as it is out of it. */
 private holdOrbit(){
  if(!this.cameraSolids||this.mode!=='watch'&&this.mode!=='photo'&&this.mode!=='replay')return;
  const orbit=this.orbit,{alpha,beta,radius,target}=orbit,o=this.origin,lean=new Quaternion();Quaternion.FromUnitVectorsToRef(Vector3.UpReadOnly,orbit.upVector,lean);
  const eye=new Vector3(Math.cos(alpha)*Math.sin(beta),Math.cos(beta),Math.sin(alpha)*Math.sin(beta)).applyRotationQuaternionInPlace(lean).scaleInPlace(radius).addInPlace(target);
  const way=target.subtract(eye).normalize(),by=this.cameraSolids.buried({x:eye.x+o.x,y:eye.y+o.y,z:eye.z+o.z},way,Math.max(0,radius-1.5));
  if(by>0){orbit.radius=radius-by;this.orbitHeldM=by;}
 }
 /** Back to the viewer's own distance before anything reads or moves the orbit; what they zoomed since stays. */
 private letOrbitOut(){if(this.orbitHeldM){this.orbit.radius+=this.orbitHeldM;this.orbitHeldM=0;}}
 /** Turns the chase camera and what it looks at around the car. The turn is kept in chaseOffset, so the camera's own following never sees it. */
 private lookAround(pos:Vector3,forward:Vector3,target:Vector3){
  const up=this.up??Vector3.Up(),centre=pos.add(up.scale(.9)),turn=Quaternion.RotationAxis(up,this.look.yaw).multiplyInPlace(Quaternion.RotationAxis(Vector3.Cross(up,forward).normalize(),this.look.pitch));
  const from=this.camera.position.clone();this.camera.position.subtractInPlace(centre).applyRotationQuaternionInPlace(turn).addInPlace(centre);this.chaseOffset.addInPlace(this.camera.position).subtractInPlace(from);
  target.subtractInPlace(centre).applyRotationQuaternionInPlace(turn).addInPlace(centre);
 }
 private applyVisualUpdates(restoredActorBudget?:RestoredVisualBudget){
  if(!this.pendingVisualUpdate||this.disposed)return;
  const {state,campaign}=this.pendingVisualUpdate;this.pendingVisualUpdate=null;
  if(this.preparedActorRunId!==campaign.runId||this.mode==='menu'||this.replayFrame){this.preparedActorIds.clear();this.preparedActorRunId=null;this.preparedActorBudget=null;}
  if(restoredActorBudget)this.preparedActorBudget=restoredActorBudget;
  const budget=restoredActorBudget??(this.preparedActorIds.size?this.preparedActorBudget:null);
  const eligible=budget?selectRestoredVisuals(campaign,state.position,budget):null;
  const player=this.player,pos=player.root.position;player.update(this.garageView?previewDamage(state):state,brakeLampsOn(state,true),this.settings.reducedMotion);player.setInside?.(this.mode==='cockpit');
  const roadHere=this.route.sample(campaign.progressM),now=skyUtcMs(campaign)+(this.mode==='photo'?photoOptions.hours*3600000:0),look=sceneryLook(campaign),weather=drawnWeather(campaign);let leapt=false;if(Math.abs(now-this.lastLightTime)>1000||look!==this.litLook){leapt=Math.abs(now-this.lastLightTime)>9e5;this.lastLightTime=now;this.litLook=look;const p=roadHere,local=solarDirection(now,p.lat,p.lon),from=local.y>MOONRISE?local:moonDirection(local),sun=new Vector3(from.x,from.y,from.z);if(this.vertical)sun.applyRotationQuaternionInPlace(this.vertical);this.lightHeight=from.y;this.sun.direction.set(-sun.x,-sun.y,-sun.z);this.sunward.copyFrom(sun);this.lightSun=local;{const land=this.atmosphere;this.hill=local.y>-.04&&local.y<.62?hillTowards(local,p.lat,p.lon,p.height+17,(lat,lon)=>land.landHeight(lat,lon)):null;}this.world.setAmbience(local.y,look,roomShare(now,p.lon));}
  // The shadow map's depth range starts at the light's position: it follows the car every frame, also
  // across an origin shift or a restored save. Left behind, it put the whole scene in shadow until the next second.
  this.sunward.scaleToRef(180,this.sun.position);this.sun.position.addInPlace(pos);
  {const w=weather,overcast=skyCover(campaign.weather);const a=this.atmosphere;
   a.update({sun:this.lightSun,overcast,fog:w.fog,rain:w.kind==='rain'?w.intensity:0,timeS:campaign.elapsedS,season:look,focus:{x:state.position.x,z:state.position.z},snow:this.whiteness,fallen:this.world.snow.amount});
   const top=Math.max(...a.sunLight,1e-5);this.sun.intensity=top*Math.PI;this.sun.diffuse.set(a.sunLight[0]/top,a.sunLight[1]/top,a.sunLight[2]/top);this.sun.specular.copyFrom(this.sun.diffuse);
   const light=this.light;light.sunward.x=this.sunward.x;light.sunward.y=this.sunward.y;light.sunward.z=this.sunward.z;light.sun=a.sunLight;light.sky=a.skyLight;light.ground=a.groundLight;light.haze=a.haze;light.glare=a.glare;
   light.hazePerM=a.air.hazePerM;light.fogPerM=a.air.fogPerM;light.fogPerM+=dawnMist(this.lightSun.y,roadHere.height);if(look==='summer')light.hazePerM+=.000048*(1-w.wetness);
   light.ground=this.groundReturn.update(state.position,roadHere.lat,roadHere.lon,this.world.land,this.heightProbe,this.sunward,a.skyLight,a.sunLight,a.groundLight,Math.max(0,campaign.elapsedS-this.lastExposureS));
   light.seaY=pos.y-40;{const drift=(v:number)=>((v%4096)+4096)%4096;light.cloudShade=this.activeProfile().detail>=2?a.cloudShade:0;light.cloudX=drift(this.origin.x+campaign.elapsedS*9);light.cloudZ=drift(this.origin.z+campaign.elapsedS*3.5);}
   light.wetness=w.wetness;light.timeS=campaign.elapsedS;light.originX=((this.origin.x%4096)+4096)%4096;light.originZ=((this.origin.z%4096)+4096)%4096;
   {const since=campaign.elapsedS-this.lastExposureS;this.valley=towardsReach(this.valley,a.farEnabled?sunReach(this.lightSun,this.hill,this.up??{x:0,y:1,z:0}):unseenReach(this.lightSun),leapt||!(since>=0)?1:1-Math.exp(-Math.min(1,since)*.8));light.reach=reachFrom(this.valley,pos);}
   const outside=a.sunLight[1]*Math.max(0,this.lightSun.y)*reachAt(light.reach,pos)+a.skyLight[1];this.bores=this.tunnels.near(state.position,this.origin);light.setTunnels(this.bores);
   const bore=tunnelLightAt(this.bores,pos.x,pos.y,pos.z),murk=w.kind==='clear'?0:Math.max(w.fog,w.intensity*.8);this.shelter=bore.open;this.daylight=outside;this.post.setLight(a.sunLight,a.skyLight,bore.open);this.brightness.headlights=headlightNeed(outside,murk,bore.open);this.brightness.street=streetNeed(outside);
   // The eye takes in the road ahead: its own headlights at night, the lamps in a tunnel.
   const onGround=outside*bore.open*(1+1.7*this.whiteness)+bore.lamps+this.brightness.headlights*.05,wanted=eyeExposure(onGround),dt=campaign.elapsedS-this.lastExposureS;this.lastExposureS=campaign.elapsedS;this.lampStepS=leapt||!(dt>=0)?Infinity:dt;
   setExposure(this.scene.imageProcessingConfiguration,this.eye.stepFrame(wanted,dt,campaign.paused,!!this.replayFrame));
   // A frame drawn between restoring a drive and preparing it takes the leap first, and only a slice of the new sky: preparing owes the rest.
   if(leapt)this.skyOwed=true;
   if(this.skyOwed&&this.warming&&this.scene.environmentTexture){this.skyOwed=false;this.atmosphere.leapEnvironment(Math.min(64,this.reflectionSize));}else this.refreshEnvironment(false);}
  this.seaTime=this.replayFrame?.timeS??campaign.elapsedS;const carWeather={rain:weather.kind==='rain'?weather.intensity:0,wetness:weather.wetness,wiperActive:(weather.kind==='rain'||weather.kind==='snow')&&weather.intensity>.01,timeS:this.seaTime};player.setWeather?.(carWeather);
  const beam=this.brightness.headlights,tail=this.tailShare();
  if(this.mode==='cockpit')this.panelTime=this.panelClock.read(now,roadHere.lon).text;
  player.setLights?.({...lightsOf(state,beam,this.seaTime),tail,clock:this.panelTime});this.weatherRain=weather.kind==='rain'?weather.intensity:0;this.world.update(this.seaTime,weather.wetness,look,state.position,this.warming,state.speedMps,this.up);
  {const eye=this.scene.activeCamera?.globalPosition;this.world.parked?.update(eye?{x:eye.x+this.origin.x,y:eye.y+this.origin.y,z:eye.z+this.origin.z}:state.position,this.replayFrame?.timeS??campaign.elapsedS,this.settings.reducedMotion);}
  SurfaceArt.of(this.scene).bridges.update(this.route,campaign.progressM,this.origin);
  const profile=this.activeProfile();this.scene.fogMode=Scene.FOGMODE_NONE;this.light.edgePerM=this.atmosphere.farEnabled?0:1.75/profile.viewDistance;
  {const forest=this.world.forest,eye=this.scene.activeCamera?.globalPosition;if(forest&&eye){const p=roadHere,w=weather;forest.setLook(look,p.lon,p.lat);const art=SurfaceArt.of(this.scene),up=this.up??Vector3.Up();art.region=landRegion({lon:p.lon,lat:p.lat,heightM:p.height+17});art.up={x:up.x,y:up.y,z:up.z};this.world.land?.setUp(up);
   {const water=SceneWater.of(this.scene),air=this.atmosphere;water.look(p.lat,p.lon,p.height+17,up,look==='winter'||look==='christmas'?1:0,w.kind==='rain'?w.intensity:0,this.light,this.whiteness,(lat,lon)=>air.landHeight(lat,lon),campaign.weather.windMps);}
   // Snow lies down to the season's own line, and settles while it snows (the weather keeps how wet or white the road has become).
   const fallen=w.kind==='snow'?Math.min(.92,w.wetness*1.1+w.intensity*1.3):0;forest.setUp(up);this.world.snow.setHeight(snowLineM(look,p.lon,p.lat),pos,p.height+17,up);this.world.snow.setFallen(fallen);this.whiteness=Math.max(fallen,snowCover(look,p.height+17,p.lon,.5,0,p.lat));forest.setSnowfall(fallen);forest.verge.snowDepth=this.whiteness;
   forest.update(eye,this.origin,pos,this.mode==='chase'||this.mode==='watch'||this.mode==='menu',campaign.elapsedS,Math.min(1,.3+w.intensity*(w.kind==='clear'?.2:.6)),this.sunward);}}
  // A low sun grazes the ground, where a shadow map's own steps would show as dots.
  if(this.shadow)this.shadow.normalBias=.02+.09*Math.max(0,1-Math.max(0,this.lightHeight)/.7);
  if(this.shadow&&this.scene.activeCamera)this.world.casters.update(this.scene.activeCamera.globalPosition,SHADOW_LEVELS[profile.detail]?.reachM??0,profile.detail);
    const live=new Set<string>();
  const present=this.replayFrame?null:this.presenter;
  this.warningRoad?.(campaign,this.route,state.speedMps,this.origin,!this.replayFrame);
  this.strip?.(this.replayFrame?this.replayFrame.strip:campaign.worldActors?.strip,this.origin);
  this.winch?.(this.replayFrame?undefined:this.worldActors,this.origin,this.replayFrame??undefined);
  /** Replay signals come from that frame, never from the current traffic. */const turns=new Map(this.replayFrame?this.replayFrame.vehicles.map(vehicle=>[vehicle.id,vehicle.indicator??'none'] as const):campaign.traffic.agents.map(agent=>[agent.id,agent.indicator] as const));
  const draw=(id:string,carId:string,position:{x:number;y:number;z:number},heading:number,vehicle?:VehicleState,fromSave=false)=>{live.add(id);if(present&&vehicle&&!fromSave){vehicle=present.present(id,vehicle);position=vehicle.position;heading=vehicle.heading;}if(fromSave){this.preparedActorRunId=campaign.runId;this.preparedActorIds.add(id);}else this.preparedActorIds.delete(id);let visual=this.npc.get(id);if(visual&&visual.root.name!==carId+'-rig'){this.dropNpc(id,visual);visual=undefined;}if(!visual){const definition=getVehicleDefinition(carId);visual=createActorVisual(this.scene,definition,this.carDetail,roadModelOf(definition,id,campaign.season),id);this.npc.set(id,visual);this.npcDetail.set(id,new ActorDetail(visual.meshes,definition.bodyStyle&&definition.bodyStyle!=='hypercar'?null:new DistantCar(visual.root,visual.meshes,visual.skin),visual.skin,this.carReach));}visual.root.setEnabled(true);const q=vehicle?.rotation;
   visual.root.position.set(position.x-this.origin.x,position.y-this.origin.y,position.z-this.origin.z);const turn=visual.root.rotationQuaternion??new Quaternion();if(q)turn.set(q.x,q.y,q.z,q.w);else Quaternion.RotationYawPitchRollToRef(heading,0,0,turn);visual.root.rotationQuaternion=turn;if(vehicle)visual.update(vehicle,brakeLampsOn(vehicle),this.settings.reducedMotion);visual.setWeather?.(carWeather);if(vehicle)visual.setLights?.({...lightsOf(vehicle,beam,this.seaTime,turns.get(id)),tail});this.npcDetail.get(id)?.update(Vector3.Distance(visual.root.position,this.scene.activeCamera?.position??pos),Vector3.Distance(visual.root.position,pos),this.shadow);return visual;};
  if(this.replayFrame){for(const v of this.replayFrame.vehicles){if(v.id==='player')continue;const cached=replayVehicleState(v);this.visualStates.set(v.id,cached);const shown=draw(v.id,v.carId,{x:v.x,y:v.y,z:v.z},v.heading,cached);if(v.actorKind==='police'||getVehicleDefinition(v.carId).emergencyRole==='police')this.roadScenes.speedObserver(v.id,shown.root,v.speedObserverS??0,v.carId);if(v.hazards)shown.setLights?.({...lightsOf(cached,beam,this.seaTime,'none',true),tail});shown.setEmergency?.(v.emergencyLights??false,v.lightPhaseS??this.seaTime,this.settings.reducedMotion);}}
  else {
   for(const r of campaign.rivals){const physical=this.physicalStates.get(r.id),source=rivalVisualSource(r,campaign.progressM,physical!==undefined,!!restoredActorBudget&&!!eligible?.has(r.id));if(source==='body'&&physical)draw(r.id,r.carId,physical.position,physical.heading,physical);else if(source==='saved')draw(r.id,r.carId,r.vehicle.position,r.vehicle.heading,r.vehicle,true);}
   for(const actor of this.worldActors.ground.values()){const v=actor.vehicle,rig=draw(actor.id,v.definitionId,v.position,v.heading,v);if(actor.kind==='police')this.roadScenes.speedObserver(actor.id,rig.root,actor.boardingS??0,v.definitionId);if(actor.incident||actor.crew||actor.queue)rig.setLights?.({...lightsOf(v,beam,this.seaTime,'none',true),tail});rig.setEmergency?.(actor.emergencyLights,actor.lightPhaseS,this.settings.reducedMotion);}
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
  const sheltered=roadHere.structure==='tunnel';
  this.gravelWake=false;let dustSide=0;
  // Dust behind a wheel that runs on the gravel beside the pavement.
  if(Math.abs(state.speedMps)>9&&!sheltered&&roadHere.structure!=='bridge'&&weather.kind==='clear'&&weather.wetness<.15&&(state.wheels.rearLeft.grounded||state.wheels.rearRight.grounded)){
   if(roadHere.width!==this.shoulderWidth){
    const edges=roadEdges(roadHere.width)
    this.shoulderWidth=roadHere.width;this.pavementLeft=edges.pavedLeftM;this.pavementRight=edges.pavedRightM
   }
   const side=(state.position.x-roadHere.x)*Math.cos(roadHere.heading)-(state.position.z-roadHere.z)*Math.sin(roadHere.heading)
   const half=this.playerDefinition.trackM*.5
   const undivided=this.route.undividedAt(campaign.progressM),edge=roadHere.width*.5+UNDIVIDED_SHOULDER_M
   const rear=side-Math.sin(state.heading-roadHere.heading)*this.playerDefinition.wheelbaseM*.5
   const dust=shoulderContact(rear,half*Math.cos(state.heading-roadHere.heading),undivided?-edge:this.pavementLeft,undivided?edge:this.pavementRight,state.wheels.rearLeft.grounded,state.wheels.rearRight.grounded)
   this.gravelWake=dust!==0;dustSide=dust===1?-1:dust===2?1:0
  }
  this.lightLamps(state,profile.detail,!sheltered&&(weather.kind==='snow'||weather.wetness>.25));
  {const up=this.up??Vector3.Up(),low=getVehicleDefinition(state.definitionId).cogHeightM,f=this.playerForward,paused=campaign.paused&&!this.replayFrame,v=paused?0:state.speedMps,a=this.atmosphere,near=(k:number)=>a.haze[k]!*.75+a.skyLight[k]!*.3,camera=this.scene.activeCamera
   const light:[number,number,number]=[near(0),near(1),near(2)];
   // Which way the camera looks only matters to the spray behind cars.
   const view=camera&&this.sprayers.length?camera.getDirection(Vector3.Forward()):undefined;
   const frame={dustSide,lamp:this.nightLights.swarm,dust:this.gravelWake,season:look==='autumn'&&SurfaceArt.of(this.scene).region.forest<.25?'':look,night:a.night,sheltered,origin:this.origin,velocity:new Vector3(f[0]*v,f[1]*v,f[2]*v),ground:new Vector3(pos.x-up.x*low,pos.y-up.y*low,pos.z-up.z*low),groundUp:up,light,wetness:sheltered?0:this.pictureInWater?1:weather.wetness,spray:this.sprayers,view};
   this.weather.update(sheltered&&weather.kind!=='clear'?{...weather,intensity:weather.intensity*Math.max(0,this.shelter)}:weather,this.seaTime,this.scene.activeCamera?.globalPosition??pos,frame);
   this.windscreen?.update(this.mode==='cockpit'&&profile.detail>=2&&weather.kind==='rain'?weather.intensity*this.shelter:0,this.scene.activeCamera?.globalPosition??pos,f,this.player.root.rotationQuaternion,this.seaTime,state.speedMps,light,this.mode==='cockpit'&&profile.detail>=2?state.film?.dirt:0);}
  const mirrorSurfaces=player.mirrorSurfaces;if(this.mode==='cockpit'&&mirrorSurfaces?.length){if(!this.mirrors)this.mirrors=new CockpitMirrors(this.scene,mirrorSurfaces,player.root);this.mirrors.update(this.camera.position,profile.mirrorSize);}
 }
 private drawRoadScenes(state:VehicleState,campaign:CampaignState){
  const camera=this.scene.activeCamera?.position??this.player.root.position,timeS=this.seaTime,dt=timeS-this.lastSceneTime;this.lastSceneTime=timeS;if(dt<0||dt>2)this.roadScenes.standUp();
  const cars:SceneCar[]=[],add=(id:string,x:number,y:number,z:number,heading:number,speedMps:number)=>{const def=getVehicleDefinition(id);cars.push({x,y,z,heading,speedMps,halfLengthM:def.lengthM/2,halfWidthM:def.widthM/2});};
  add(state.definitionId,state.position.x,state.position.y,state.position.z,state.heading,state.speedMps);
  if(this.replayFrame){for(const v of this.replayFrame.vehicles)if(v.id!=='player')add(v.carId,v.x,v.y,v.z,v.heading,v.speedMps);}else for(const v of this.physicalStates.values())add(v.definitionId,v.position.x,v.position.y,v.position.z,v.heading,v.speedMps);
  const physicalCount=cars.length;
  const truck=state.service.truck;
  if(truck)cars.push({x:truck.x,y:truck.y,z:truck.z,heading:truck.heading,speedMps:truck.speedMps,halfLengthM:7,halfWidthM:1.6});
  if(!this.replayFrame)for(const [id,visual] of this.npc){
   if(this.physicalStates.has(id)||!visual.root.isEnabled())continue;
   const p=visual.root.position;
   cars.push({x:p.x+this.origin.x,y:p.y+this.origin.y,z:p.z+this.origin.z,heading:0,speedMps:0,halfLengthM:12,halfWidthM:2});
  }
  const season=sceneryLook(campaign),sky=drawnWeather(campaign);
  this.cargo?.(this.origin,this.replayFrame?this.replayFrame.cargo??EMPTY_LOADS:undefined);this.chips?.(this.origin,this.activeProfile().detail);this.dust?.(this.origin,this.activeProfile().detail);
  if(this.people){this.people.responders=this.replayFrame?undefined:this.worldActors.ground;this.people.floor=this.footing;}
  this.people?.update({plan:campaign.roadScenes,progressM:campaign.progressM,origin:this.origin,camera,timeS,dt,sunHeight:this.lightSun.y,reducedMotion:this.settings.reducedMotion,cars},this.activeProfile().detail<2?0:1,sky.kind==='rain'||sky.kind==='snow'?sky.intensity:0,season==='winter'||season==='christmas',this.replayFrame?.vehicles);
  if(!this.replayFrame)this.nextCrewFrame={runId:campaign.runId,timeS,crews:this.people.recordedCrews()};
  cars.length=physicalCount;
  const replaySignals=this.replayFrame?.roadSignals;
  const signals=this.replayFrame ? (replaySignals ? (scene:RoadScene)=>replaySignals.find(s=>s.id===scene.id)??{ours:true,theirs:false} : undefined) : this.sceneSignals;
  this.roadScenes.update({plan:campaign.roadScenes,progressM:campaign.progressM,origin:this.origin,camera,timeS,dt:dt>0&&dt<=.25?dt:0,sunHeight:this.lightSun.y,reducedMotion:this.settings.reducedMotion,cars,signals},this.shadow,this.warming);
 }
 private shoulderWidth=NaN;
 private pavementLeft=0;
 private pavementRight=0;
 private gravelWake=false;
 private readonly arrival=new ArrivalFrameGate()
 private readonly groundReturn=new GroundReturn()
 private heightProbe=(lat:number,lon:number)=>this.atmosphere.landHeight(lat,lon);
 private tailShare(){const picture=this.scene.imageProcessingConfiguration;return tailShare(picture.exposure,picture.applyByPostProcess);}
 /** Time since the lamps before, for what follows them slowly; endless after a leap. */
 private lampStepS=Infinity;
 /** Collects the lamps of this frame: the player's car, the others, the helicopter's searchlight, street lights. */
 private lightLamps(state:VehicleState,detail:number,wet:boolean){
  this.sprayers.length=0;
  const eye=this.scene.activeCamera?.globalPosition;if(!eye){this.light.upload();return;}
  const reachM=LAMP_LEVELS[detail]?.glowM??900,cars:LitCar[]=[];const add=(root:TransformNode,v:VehicleState,player:boolean,beaconS?:number)=>{
   const braking=brakeLampsOn(v,player);
   // Dry-day coasting cars need no beams or spray, but visible brake glows
   // remain important in daylight. Keep the same distance cutoff.
   if(!player&&beaconS===undefined&&(!wet&&this.brightness.headlights<=.02&&this.light.wetness<=.02&&(!braking||v.destroyed)||Math.hypot(root.position.x-eye.x,root.position.z-eye.z)>reachM))return;
   const def=getVehicleDefinition(v.definitionId),turn=root.rotationQuaternion??Quaternion.FromEulerAngles(root.rotation.x,root.rotation.y,root.rotation.z),axis=(x:number,y:number,z:number)=>{const a=new Vector3(x,y,z).applyRotationQuaternion(turn);return [a.x,a.y,a.z] as const;},up=axis(0,1,0),p=root.position,low=def.cogHeightM;
   const ahead=axis(0,0,1);if(player)this.playerForward=ahead;const splash=player&&this.pictureInWater;if(splash||(wet||player&&this.gravelWake)&&Math.abs(v.speedMps)>9&&(!player||this.mode!=='cockpit'))this.sprayers.push({player,halfTrack:def.widthM*.39,x:p.x-up[0]*low-ahead[0]*def.lengthM*.32,y:p.y-up[1]*low-ahead[1]*def.lengthM*.32,z:p.z-up[2]*low-ahead[2]*def.lengthM*.32,fx:ahead[0],fy:ahead[1],fz:ahead[2],speed:Math.abs(v.speedMps)+(splash?14:0)});
   const places=lampPlaces(def);
   cars.push({x:p.x-up[0]*low,y:p.y-up[1]*low,z:p.z-up[2]*low,forward:ahead,right:axis(1,0,0),up,halfLengthM:def.lengthM/2,halfWidthM:def.widthM/2,head:{across:places.head[1].x,up:places.head[1].y+low},tail:{across:places.tail[1].x,up:places.tail[1].y+low},wrecked:!!v.destroyed,braking,player,beaconS});
  };
  if(this.mode!=='menu')add(this.player.root,state,true);
  if(!this.replayFrame){
   for(const actor of this.worldActors.ground.values()){const visual=this.npc.get(actor.id);if(visual?.root.isEnabled())add(visual.root,actor.vehicle,false,actor.emergencyLights&&!this.settings.reducedMotion?actor.lightPhaseS:undefined);}
   for(const [id,v] of this.physicalStates){if(this.worldActors.ground.has(id))continue;const visual=this.npc.get(id);if(visual?.root.isEnabled())add(visual.root,v,false);}
  }else for(const recorded of this.replayFrame.vehicles){
   if(recorded.id==='player')continue;
   const visual=this.npc.get(recorded.id),v=this.visualStates.get(recorded.id);
   if(v&&visual?.root.isEnabled())add(visual.root,v,false,recorded.emergencyLights&&!this.settings.reducedMotion?(recorded.lightPhaseS??this.seaTime):undefined);
  }
  const a=this.aircraftLight,beam=a.intensity>0?{x:a.position.x,y:a.position.y,z:a.position.z,dx:a.direction.x,dy:a.direction.y,dz:a.direction.z,angle:a.angle/2,power:325*a.intensity}:null;
  if(this.shadow)this.shadow.darkness=shadeOpen(this.daylight);
  const nearbyLamps=this.nightLights.update({eye,origin:this.origin,headlights:this.brightness.headlights,tail:this.tailShare(),street:this.brightness.street,daylight:this.daylight*this.shelter,cars,beam,works:this.roadScenes.lamps(),detail,fromInside:this.mode==='cockpit'});
  this.light.setLamps(nearbyLamps,this.lampStepS);
  this.player.illuminate?.(this.daylight*this.shelter,nearbyLamps,eye,state.heading);
  this.light.upload();
 }
 private dropNpc(id:string,visual:ActorVisual){this.npcDetail.get(id)?.stopCasting(this.shadow);this.npcDetail.delete(id);visual.dispose();this.npc.delete(id);}
 /** The time of day leapt and the reflections have not been worked out whole since. */private skyOwed=false;
 private refreshEnvironment(force:boolean){const env=this.atmosphere.environment(Math.min(64,this.reflectionSize),force);if(!env)return;this.scene.environmentTexture?.dispose();this.scene.environmentTexture=env;}
 /** `wantedFps`: the frame rate Auto quality works toward, which the frame rate limit and the screen set together. */
 render(frameMs:number,wantedFps:number=this.settings.targetFps,startedMs:number=performance.now(),processor:ProcessorLoad|null=null){if(this.disposed||this.warming||this.profiling||this.frameQueue&&!this.frameQueue.canSubmit())return false;this.checkDisplay();if(this.settings.quality==='Auto'&&this.mode!=='menu'){this.adaptive.floor=this.autoFloor();const nowS=performance.now()/1000;this.adaptive.prepared=this.preparedTier;if(this.levelDue&&this.adaptive.needsWhole(nowS)&&this.onLevelNeeded?.())return false;if(this.memoryWatch.short(nowS))this.adaptive.relieve(nowS);const scale=this.adaptive.sample(frameMs,nowS,wantedFps,this.load.take(),processor);if(nowS-this.rememberedAtS>15&&this.adaptive.settledS(nowS)>15){this.rememberedAtS=nowS;rememberAuto({device:this.autoDevice,tier:this.adaptive.tier,scale:this.adaptive.scale,tooHeavy:this.adaptive.tooHeavy});}if(this.adaptive.tier!==this.autoTier){this.setLevelWhileDriving();this.onLevelChange?.();}else if(!this.settings.resolutionLines&&Math.abs(scale-this.lastScale)>.01){this.lastScale=scale;this.applyScale(scale);}}
  this.post.focus(this.mode==='photo'?photoOptions.focus:0,photoOptions.lens);
  this.applyVisualUpdates();this.post.beginFrame(frameMs/1000,this.weatherRain,this.sprayers.length);this.drawFrame();
  if(!this.replayFrame)this.presentedCrewFrame=this.nextCrewFrame;
  this.arrival.capture(!!this.replayFrame,()=>{
   const photo=finishPhoto(this.canvas),shot=document.getElementById('arrival-frame')
   if(shot instanceof HTMLCanvasElement)shot.getContext('2d')?.drawImage(photo,0,0,shot.width,shot.height)
  })
  this.frameQueue?.submittedFrame();if(this.settings.quality==='Auto')this.load.submitted(startedMs);if(this.captureRequested){this.captureRequested=false;this.canvas.toBlob(blob=>{if(!blob||this.disposed)return;const a=document.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download=`transcanada-race-${Date.now()}.png`;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);},'image/png');}return true;}
 capturePhoto(){this.captureRequested=true;}
 private traceSnapshot(){
  const trace=this.drawTrace
  return trace.map((_,i)=>({...trace[(this.traceHead+i)%trace.length]!}))
 }
 frameSubmissionDiagnostics(){return {frameQueue:this.frameQueue?.diagnostics(),drawTrace:this.traceSnapshot()};}
 /** Collision bodies within drawing range of the player that have no visible car (should be 0). */
 undrawnBodies(){if(this.replayFrame)return 0;const p=this.player.root.position;let missing=0;for(const [id,state]of this.physicalStates){const dx=state.position.x-this.origin.x-p.x,dz=state.position.z-this.origin.z-p.z;if(Math.hypot(dx,dz)<=RIVAL_DRAW_RANGE_M-5&&!this.npc.get(id)?.root.isEnabled())missing++;}return missing;}
 diagnostics(){return {api:this.api,renderer:this.engine instanceof Engine?this.engine.getGlInfo():{renderer:'WebGPU adapter'},width:this.engine.getRenderWidth(),height:this.engine.getRenderHeight(),fps:this.engine.getFps(),meshes:this.scene.meshes.length,materials:this.scene.materials.length,npcs:this.npc.size,undrawnBodies:this.undrawnBodies(),preparedNpcs:this.preparedActorIds.size,aircraft:this.aircraft.size,activeMeshes:this.scene.getActiveMeshes().length,activeIndices:this.scene.getActiveIndices(),drawCalls:this.engine._drawCalls.current,drawCallsScope:'last-submitted-frame',scale:this.lastScale,upscaling:this.post.upscaling,autoTier:this.settings.quality==='Auto'?this.adaptive.tier:null,trees:this.world.treeCount,reflectionSize:this.reflectionSize,particles:this.weather.count,rain:this.weatherRain,warming:this.warming,profiling:this.profiling,frameQueue:this.frameQueue?.diagnostics(),drawTrace:this.traceSnapshot()};}
 dispose(){
  if(this.disposed){if(this.disposeFailure)throw this.disposeFailure;return;}
  this.disposed=true;
  const failures:unknown[]=[];const close=(operation:()=>void)=>{try{operation();}catch(error){failures.push(error);}};
  close(()=>this.canvas.removeEventListener('contextmenu',this.watchContextMenu));close(()=>this.stopLook());
  close(()=>this.crashEffects?.dispose());this.crashEffects=null;
  close(()=>this.preparationAbort.abort(new Error('Renderer preparation was cancelled by disposal.')));this.pendingVisualUpdate=null;this.captureRequested=false;
  close(()=>this.observer.disconnect());close(()=>this.frameQueue?.clear());close(()=>this.shadow?.dispose());
  close(()=>this.mirrors?.dispose());this.mirrors=null;close(()=>this.player.dispose());
  for(const v of this.npc.values())close(()=>v.dispose());for(const v of this.aircraft.values())close(()=>v.dispose());
  this.npc.clear();this.aircraft.clear();this.visualStates.clear();
  close(()=>this.roadScenes.dispose());close(()=>this.weather.dispose());close(()=>this.windscreen?.dispose());close(()=>this.post.dispose());
  close(()=>this.waterPicture?.dispose());close(()=>this.atmosphere.dispose());close(()=>this.world.dispose());
  // Even a failed resource-specific release cannot be allowed to keep the old graphics device alive.
  close(()=>this.scene.dispose());close(()=>this.engine.dispose());
  if(failures.length){this.disposeFailure=new AggregateError(failures,`Renderer teardown incomplete: ${String(failures[0])}`);throw this.disposeFailure;}
 }
}
const EMPTY_LOADS=[] as const;
