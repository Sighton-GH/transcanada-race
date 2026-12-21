import {Engine} from '@babylonjs/core/Engines/engine';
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
import {RawCubeTexture} from '@babylonjs/core/Materials/Textures/rawCubeTexture';
import {Texture} from '@babylonjs/core/Materials/Textures/texture';
import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import {createCarVisual} from './car';
import {CrashEffects,bonnetLocal} from './crash-effects';
import type {CrashBurst,CrashView} from '../app/crash-sequence';
import {CockpitMirrors} from './cockpit-mirrors';
import {createRoadVehicleVisual} from './road-vehicles';
import {HelicopterVisual} from './helicopter';
import type {CarVisual} from './car';
import {buildWorld} from './world';
import type {StreamedSurfaceKind,SurfaceMesh,WorldVisual} from './world';
import {profileFor,AdaptiveQuality} from './quality';
import {solarDirection} from './solar';
import {WeatherVisual} from './weather';
import type {Settings} from '../app/settings';
import type {VehicleState,VehicleDefinition} from '../vehicles/types';
import {getVehicleDefinition} from '../vehicles/definitions';
import {replayVehicleState} from './replay-vehicle';
import {observeWebGLReadiness} from './scene-readiness-observer';
import type {ReplayFrame} from '../race/replay';
import type {WorldRoute} from '../world/route';
import type {TerrainGrid} from '../world/terrain';
import type {CampaignState} from '../race/types';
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
export type CameraMode='chase'|'cockpit'|'photo'|'menu'|'replay'|'watch';
export class GameRenderer {
 readonly scene:Scene;readonly camera:FreeCamera;readonly orbit:ArcRotateCamera;readonly world:WorldVisual;
 readonly engine:AbstractEngine;readonly api:string;readonly fallbackReason:string;
 player:CarVisual;private shadow:ShadowGenerator|null=null;private sun:DirectionalLight;private hemi:HemisphericLight;
 private mode:CameraMode='menu';private readonly watchRig=new WatchCameraRig();private readonly watchContextMenu=(event:Event)=>this.preventWatchContextMenu(event);private npc=new Map<string,CarVisual>();private settings:Settings;private adaptive=new AdaptiveQuality();private lastScale=1;
 private preparedActorRunId:string|null=null;
 private readonly preparedActorIds=new Set<string>();
 private preparedActorBudget:RestoredVisualBudget|null=null;
 private sky:Mesh;private seaTime=0;private observer:ResizeObserver;private support:TransformNode;private supportBeam:Mesh;private captureRequested=false;
 private lastLightTime=-Infinity;private weatherRain=0;
 private weather:WeatherVisual;private replayFrame:ReplayFrame|null=null;private visualStates=new Map<string,VehicleState>();
 private physicalStates:ReadonlyMap<string,VehicleState>=new Map();private origin=Vector3.Zero();private reflectionSize=64;
 private worldActors:WorldActorScene={ground:new Map(),helicopter:null};private aircraft=new Map<string,HelicopterVisual>();private actorCompilation:Promise<void>|null=null;
 private readonly aircraftLight:SpotLight;
 private readonly frameQueue:WebGLFrameQueue|null;
 private pendingVisualUpdate:{state:VehicleState;campaign:CampaignState}|null=null;private disposed=false;
 private crashEffects:CrashEffects|null=null;private crashView:CrashView|null=null;
 private readonly preparationAbort=new AbortController();
 private mirrors:CockpitMirrors|null=null;
 private warmupTask:Promise<void>|null=null;private warming=false;private profiling=false;private resizePending=false;private drawTrace:{mode:CameraMode;cpuMs:number;atMs:number}[]=[];
 private menuMotionS=0;private menuOrbitRelease:OrbitPose|null=null;
 private constructor(engine:AbstractEngine,api:string,reason:string,readonly canvas:HTMLCanvasElement,readonly route:WorldRoute,terrain:TerrainGrid,settings:Settings,def:VehicleDefinition,onLost:()=>void,surfaceMode:'legacy'|'streamed'){
  this.engine=engine;this.api=api;this.fallbackReason=reason;this.settings=settings;this.scene=new Scene(engine);const scene=this.scene;
  const context=api==='WebGL 2'?canvas.getContext('webgl2'):null;this.frameQueue=context?new WebGLFrameQueue(context):null;
  scene.clearColor=new Color4(.57,.7,.78,1);scene.ambientColor=new Color3(.24,.27,.3);scene.fogMode=Scene.FOGMODE_EXP2;scene.fogDensity=.00015;scene.fogColor=new Color3(.63,.73,.77);
  scene.imageProcessingConfiguration.toneMappingEnabled=true;scene.imageProcessingConfiguration.toneMappingType=1;scene.imageProcessingConfiguration.exposure=1.1;scene.imageProcessingConfiguration.contrast=1.12;
  this.camera=new FreeCamera('driving-camera',new Vector3(0,3,-8),scene);this.camera.minZ=.06;this.camera.maxZ=20000;this.camera.fov=settings.fov*Math.PI/180;
  this.orbit=new ArcRotateCamera('showroom-photo-camera',-2.0,1.15,8,new Vector3(0,1,0),scene);this.orbit.minZ=.1;this.orbit.maxZ=20000;this.orbit.lowerRadiusLimit=2.8;this.orbit.upperRadiusLimit=60;this.orbit.lowerBetaLimit=.15;this.orbit.upperBetaLimit=1.5;this.orbit.wheelPrecision=30;
  this.hemi=new HemisphericLight('sky-light',new Vector3(0,1,0),scene);this.hemi.intensity=.9;this.hemi.groundColor=new Color3(.26,.29,.24);
  this.aircraftLight=new SpotLight('aircraft-searchlight',Vector3.Zero(),new Vector3(0,-1,0),Math.PI/7,4,scene);this.aircraftLight.intensity=0;
  this.sun=new DirectionalLight('sun',new Vector3(-.7,-.75,.2),scene);this.sun.position=new Vector3(100,160,-100);this.sun.intensity=2.8;this.sun.diffuse=new Color3(1,.91,.78);this.sun.shadowMinZ=1;this.sun.shadowMaxZ=600;
  this.sky=MeshBuilder.CreateSphere('atmospheric-sky',{diameter:32000,segments:24,sideOrientation:1},scene);const skyMat=new StandardMaterial('sky-gradient',scene);skyMat.disableLighting=true;skyMat.emissiveColor=Color3.White();skyMat.backFaceCulling=false;this.sky.material=skyMat;this.sky.isPickable=false;this.sky.infiniteDistance=true;this.sky.applyFog=false;
  const skyPos=this.sky.getVerticesData(VertexBuffer.PositionKind)!,skyColors:number[]=[];for(let i=0;i<skyPos.length;i+=3){const up=Math.max(0,skyPos[i+1]!/16000),blend=up**.35;skyColors.push(.72-(.72-.22)*blend,.81-(.81-.47)*blend,.84-(.84-.68)*blend,1);}this.sky.setVerticesData(VertexBuffer.ColorKind,skyColors);this.sky.hasVertexAlpha=false;
  const faces:Uint8Array[]=[];for(let face=0;face<6;face++){const bytes=new Uint8Array(64*64*4);for(let y=0;y<64;y++)for(let x=0;x<64;x++){const n=(y*64+x)*4,light=face===2?1:face===3?.28:1-y/90;bytes[n]=Math.round(155*light);bytes[n+1]=Math.round(182*light);bytes[n+2]=Math.round(196*light);bytes[n+3]=255;}faces.push(bytes);}const env=new RawCubeTexture(scene,faces,64,Engine.TEXTUREFORMAT_RGBA,Engine.TEXTURETYPE_UNSIGNED_BYTE,true,false,Texture.TRILINEAR_SAMPLINGMODE);env.coordinatesMode=Texture.CUBIC_MODE;env.gammaSpace=false;scene.environmentTexture=env;scene.environmentIntensity=.8;
  const profile=profileFor(settings.quality);this.world=buildWorld(scene,route,terrain,profile,surfaceMode);this.weather=new WeatherVisual(scene);this.player=createCarVisual(scene,def,true);this.crashEffects=new CrashEffects(scene);
  this.support=new TransformNode('fictional-support-car',scene);const body=MeshBuilder.CreateBox('support-body',{width:2,height:1.4,depth:4.8},scene);body.parent=this.support;body.position.y=.9;const sm=new StandardMaterial('support-paint',scene);sm.diffuseColor=new Color3(.74,.79,.72);body.material=sm;const cab=MeshBuilder.CreateBox('support-cab',{width:1.85,height:.65,depth:1.45},scene);cab.parent=this.support;cab.position.set(0,1.6,1.1);cab.material=sm;for(const x of [-1,1])for(const z of [-1.55,1.55]){const wh=MeshBuilder.CreateCylinder('support-wheel',{diameter:.8,height:.3,tessellation:16},scene);wh.rotation.z=Math.PI/2;wh.parent=this.support;wh.position.set(x,.4,z);const rm=new StandardMaterial('support-rubber',scene);rm.diffuseColor=new Color3(.04,.05,.05);wh.material=rm;}
  this.supportBeam=MeshBuilder.CreateCylinder('fictional-service-link',{height:3.8,diameter:.06,tessellation:8},scene);this.supportBeam.parent=this.support;this.supportBeam.rotation.z=Math.PI/2;this.supportBeam.position.set(-1.7,1.2,0);const beamMat=new StandardMaterial('service-link-glow',scene);beamMat.emissiveColor=new Color3(.26,.8,.72);this.supportBeam.material=beamMat;this.support.setEnabled(false);
  this.setQuality(settings);this.setCamera('menu');canvas.addEventListener('contextmenu',this.watchContextMenu);this.observer=new ResizeObserver(()=>{if(this.profiling)this.resizePending=true;else engine.resize();});this.observer.observe(canvas);engine.onContextLostObservable.add(()=>{if(this.disposed)return;this.preparationAbort.abort(new Error('Graphics context was lost during preparation.'));onLost();});
 }
 static async create(canvas:HTMLCanvasElement,route:WorldRoute,terrain:TerrainGrid,settings:Settings,def:VehicleDefinition,onLost:()=>void,surfaceMode:'legacy'|'streamed'='legacy'):Promise<GameRenderer>{
  let engine:AbstractEngine|undefined,api='WebGL 2',reason='';
  if(settings.api!=='webgl2'&&'gpu' in navigator){try{const {WebGPUEngine}=await import('@babylonjs/core/Engines/webgpuEngine');if(await WebGPUEngine.IsSupportedAsync){const gpu=new WebGPUEngine(canvas,{antialias:true,powerPreference:'high-performance'});try{await gpu.initAsync();engine=gpu;api='WebGPU';}catch(e){gpu.dispose();throw e;}}else reason='WebGPU adapter unavailable; using WebGL 2.';}catch{reason='WebGPU could not start; using WebGL 2.';}}
  if(!engine){const antialias=settings.quality!=='Minimum';const gl=new Engine(canvas,antialias,{preserveDrawingBuffer:false,stencil:true,powerPreference:'high-performance',antialias,failIfMajorPerformanceCaveat:false},false);if(gl.webGLVersion<2){gl.dispose();throw new Error('WebGL 2 is unavailable. Enable hardware acceleration in a current desktop browser.');}engine=gl;}
  return new GameRenderer(engine,api,reason,canvas,route,terrain,settings,def,onLost,surfaceMode);
 }
 useStreamedSurfaces(){this.world.useStreamedSurfaces();}
 prepareStreamedRoadMarkings(surface:SurfaceMesh,anchor:Parameters<WorldVisual['prepareStreamedRoadMarkings']>[1]){
  return this.world.prepareStreamedRoadMarkings(surface,anchor);
 }
 installStreamedSurface(id:string,kind:StreamedSurfaceKind,surface:SurfaceMesh,uvs:readonly number[],anchor?:Parameters<WorldVisual['installStreamedSurface']>[4],partitions?:Parameters<WorldVisual['installStreamedSurface']>[5],markings?:Parameters<WorldVisual['installStreamedSurface']>[6]):()=>void{
  const previousLength=this.world.roadMeshes.length,dispose=this.world.installStreamedSurface(id,kind,surface,uvs,anchor,partitions,markings);
  if(kind!=='road')return dispose;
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
 setQuality(settings:Settings){this.settings=settings;const profile=profileFor(settings.quality);const scale=settings.quality==='Custom'?settings.renderScale:settings.quality==='Auto'?this.adaptive.scale:profile.scale;this.lastScale=scale;this.engine.setHardwareScalingLevel(1/(Math.min(devicePixelRatio||1,1.5)*scale));this.camera.fov=settings.fov*Math.PI/180;this.scene.fogDensity=1/profile.viewDistance*.55;
  this.world.setQuality(profile);this.weather.setQuality(profile);
  this.camera.maxZ=profile.viewDistance*1.25;this.orbit.maxZ=this.camera.maxZ;this.sky.scaling.setAll(profile.viewDistance*1.15/16000);
  if(this.reflectionSize!==profile.reflectionSize){this.reflectionSize=profile.reflectionSize;const size=this.reflectionSize,faces:Uint8Array[]=[];for(let face=0;face<6;face++){const bytes=new Uint8Array(size*size*4);for(let y=0;y<size;y++)for(let x=0;x<size;x++){const i=(y*size+x)*4,light=face===2?1:face===3?.28:1-y/(size*1.4);bytes[i]=155*light;bytes[i+1]=182*light;bytes[i+2]=196*light;bytes[i+3]=255;}faces.push(bytes);}this.scene.environmentTexture?.dispose();const env=new RawCubeTexture(this.scene,faces,size,Engine.TEXTUREFORMAT_RGBA,Engine.TEXTURETYPE_UNSIGNED_BYTE,true,false,Texture.TRILINEAR_SAMPLINGMODE);env.coordinatesMode=Texture.CUBIC_MODE;env.gammaSpace=false;this.scene.environmentTexture=env;}
  this.shadow?.dispose();this.shadow=null;if(profile.shadows){this.shadow=new ShadowGenerator(profile.shadows,this.sun);this.shadow.usePercentageCloserFiltering=true;this.shadow.filteringQuality=ShadowGenerator.QUALITY_LOW;this.shadow.bias=.0008;this.shadow.normalBias=.04;for(const mesh of this.player.meshes)this.shadow.addShadowCaster(mesh);for(const actor of this.npc.values())for(const mesh of actor.meshes)this.shadow.addShadowCaster(mesh);for(const actor of this.aircraft.values())for(const mesh of actor.meshes)this.shadow.addShadowCaster(mesh);}this.engine.resize();
 }
 setCar(def:VehicleDefinition){this.mirrors?.dispose();this.mirrors=null;this.player.dispose();this.player=createCarVisual(this.scene,def,true);this.setQuality(this.settings);}
 setCamera(mode:CameraMode){
  if(mode!=='cockpit'&&this.mirrors){this.mirrors.dispose();this.mirrors=null;}
  if(this.mode==='menu'&&mode!=='menu'&&this.menuOrbitRelease){applyOrbitPose(this.orbit,this.menuOrbitRelease);this.menuOrbitRelease=null;this.menuMotionS=0;}
  if(mode==='menu'){if(!this.menuOrbitRelease)this.menuOrbitRelease=captureOrbitPose(this.orbit);if(this.mode!=='menu')this.menuMotionS=0;}
  // Watch mode (autopilot) orbits the moving car from its own default pose, with a longer zoom range.
  if(mode==='watch'&&this.mode!=='watch')this.watchRig.reset(this.orbit);
  this.orbit.lowerRadiusLimit=mode==='watch'?WATCH_CAMERA.lowerRadiusLimitM:2.8;this.orbit.upperRadiusLimit=mode==='watch'?WATCH_CAMERA.upperRadiusLimitM:60;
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
  this.actorCompilation=(async()=>{const cars=NPC_VEHICLES.map(def=>createRoadVehicleVisual(this.scene,def)),helicopter=new HelicopterVisual(this.scene,this.aircraftLight);
   try{for(const car of cars)car.root.setEnabled(false);helicopter.root.setEnabled(false);
    const meshes=[...cars.flatMap(car=>car.meshes),...helicopter.meshes],seen=new Set<string>();
    for(const mesh of meshes){const material=mesh.material;if(!material)continue;const key=material.getClassName()+':'+material.name.replace(/-\d+$/,'');if(seen.has(key))continue;seen.add(key);await material.forceCompilationAsync(mesh);}
   }finally{for(const car of cars)car.dispose();helicopter.dispose();}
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
 setPhysicalStates(states:ReadonlyMap<string,VehicleState>){this.physicalStates=states;}
 setWorldActors(scene:WorldActorScene){this.worldActors=scene;}
 /** Crash presentation for the next frames (camera jolt, circling a wreck) and sparks/debris for new impacts. */
 setCrash(view:CrashView|null,bursts:readonly CrashBurst[]=[]){this.crashView=view;if(!this.crashEffects)return;for(const b of bursts)this.crashEffects.burst(b,new Vector3(b.position.x-this.origin.x,b.position.y-this.origin.y,b.position.z-this.origin.z),b.heading);}
 /** Particles in flight (diagnostics and tests). */
 get crashParticles(){return this.crashEffects?.counts??{spark:0,debris:0,smoke:0};}
 setOrigin(origin:{x:number;y:number;z:number}){const delta=new Vector3(origin.x,origin.y,origin.z).subtract(this.origin);this.crashEffects?.shift(delta);this.origin.set(origin.x,origin.y,origin.z);this.world.root.position.copyFrom(this.origin.negate());this.camera.position.subtractInPlace(delta);this.orbit.target.subtractInPlace(delta);this.watchRig.shift(delta);}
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
  else {const desired=pos.subtract(forward.scale(8.2+Math.min(3,Math.abs(state.speedMps)*.025))).add(new Vector3(0,3.1,0));const t=1-Math.exp(-dt*7);if(Vector3.Distance(this.camera.position,desired)>100)this.camera.position.copyFrom(desired);else Vector3.LerpToRef(this.camera.position,desired,t,this.camera.position);const shake=this.settings.cameraShake&&!this.settings.reducedMotion?Math.min(.035,Math.abs(state.speedMps)*.0003)*Math.sin(campaign.elapsedS*33):0;this.camera.position.y+=shake;this.camera.setTarget(pos.add(forward.scale(8)).add(new Vector3(0,.9,0)));
   const crash=this.crashView;if(crash?.orbit){const a=state.heading+Math.PI+crash.orbit.angleRad;this.camera.position.set(pos.x+Math.sin(a)*crash.orbit.distanceM,pos.y+crash.orbit.heightM,pos.z+Math.cos(a)*crash.orbit.distanceM);this.camera.setTarget(pos.add(new Vector3(0,.5,0)));}
   if(crash)this.camera.position.addInPlaceFromFloats(crash.shake.x,crash.shake.y,crash.shake.z);}
  if(this.crashEffects&&this.mode!=='menu'){const def=getVehicleDefinition(state.definitionId);this.crashEffects.update(dt,state,Vector3.TransformCoordinates(bonnetLocal(def),player.root.computeWorldMatrix(true)),pos.y-def.cogHeightM);}
  this.pendingVisualUpdate={state,campaign};
 }
 private applyVisualUpdates(restoredActorBudget?:RestoredVisualBudget){
  if(!this.pendingVisualUpdate||this.disposed)return;
  const {state,campaign}=this.pendingVisualUpdate;this.pendingVisualUpdate=null;
  if(this.preparedActorRunId!==campaign.runId||this.mode==='menu'||this.replayFrame){this.preparedActorIds.clear();this.preparedActorRunId=null;this.preparedActorBudget=null;}
  if(restoredActorBudget)this.preparedActorBudget=restoredActorBudget;
  const budget=restoredActorBudget??(this.preparedActorIds.size?this.preparedActorBudget:null);
  const eligible=budget?selectRestoredVisuals(campaign,state.position,budget):null;
  const player=this.player,pos=player.root.position,forward=new Vector3(Math.sin(state.heading),0,Math.cos(state.heading));player.update(state,state.accelerationMps2<-.8);
  const now=campaign.worldUtcMs;if(Math.abs(now-this.lastLightTime)>1000){this.lastLightTime=now;const p=this.route.sample(campaign.progressM),sun=solarDirection(now,p.lat,p.lon),day=Math.max(.015,sun.y);this.sun.direction.set(-sun.x,-sun.y,-sun.z);this.sun.position.copyFrom(pos.add(new Vector3(sun.x,sun.y,sun.z).scale(180)));this.sun.intensity=Math.max(.03,day*3.5);this.hemi.intensity=.18+Math.sqrt(day)*.85;const skyMat=this.sky.material as StandardMaterial;skyMat.emissiveColor.set(.1+day*.9,.16+day*.84,.25+day*.75);}
  this.seaTime=this.replayFrame?.timeS??campaign.elapsedS;const carWeather={wetness:campaign.weather.wetness,wiperActive:(campaign.weather.kind==='rain'||campaign.weather.kind==='snow')&&campaign.weather.intensity>.01,timeS:this.seaTime};player.setWeather?.(carWeather);this.weatherRain=campaign.weather.kind==='rain'?campaign.weather.intensity:0;this.world.update(this.seaTime,campaign.weather.wetness,campaign.season,state.position);
  const profile=profileFor(this.settings.quality);this.scene.fogDensity=1.9/profile.viewDistance+campaign.weather.fog*.006+this.weatherRain*.00035;this.weather.update(campaign.weather,this.seaTime,this.scene.activeCamera?.position??pos);
  const live=new Set<string>();
  const draw=(id:string,carId:string,position:{x:number;y:number;z:number},heading:number,vehicle?:VehicleState,fromSave=false)=>{live.add(id);if(fromSave){this.preparedActorRunId=campaign.runId;this.preparedActorIds.add(id);}else this.preparedActorIds.delete(id);let visual=this.npc.get(id);if(visual&&visual.root.name!==carId+'-rig'){visual.dispose();this.npc.delete(id);visual=undefined;}if(!visual){const definition=getVehicleDefinition(carId);visual=definition.bodyStyle&&definition.bodyStyle!=='hypercar'?createRoadVehicleVisual(this.scene,definition):createCarVisual(this.scene,definition,false);this.npc.set(id,visual);for(const mesh of visual.meshes)this.shadow?.addShadowCaster(mesh);}visual.root.setEnabled(true);visual.root.position.set(position.x-this.origin.x,position.y-this.origin.y,position.z-this.origin.z);const q=vehicle?.rotation;visual.root.rotationQuaternion=q?new Quaternion(q.x,q.y,q.z,q.w):Quaternion.FromEulerAngles(0,heading,0);if(vehicle)visual.update(vehicle,vehicle.accelerationMps2<-.5);visual.setWeather?.(carWeather);return visual;};
  if(this.replayFrame){for(const v of this.replayFrame.vehicles){if(v.id==='player')continue;const cached=replayVehicleState(v);this.visualStates.set(v.id,cached);draw(v.id,v.carId,{x:v.x,y:v.y,z:v.z},v.heading,cached).setEmergency?.(v.emergencyLights??false,v.lightPhaseS??this.seaTime,this.settings.reducedMotion);}}
  else {
   for(const r of campaign.rivals){const physical=this.physicalStates.get(r.id),source=rivalVisualSource(r,campaign.progressM,physical?Math.hypot(physical.position.x-state.position.x,physical.position.z-state.position.z):null,!!restoredActorBudget&&!!eligible?.has(r.id));if(source==='body'&&physical)draw(r.id,r.carId,physical.position,physical.heading,physical);else if(source==='saved')draw(r.id,r.carId,r.vehicle.position,r.vehicle.heading,r.vehicle,true);}
   for(const actor of this.worldActors.ground.values()){const v=actor.vehicle;draw(actor.id,v.definitionId,v.position,v.heading,v).setEmergency?.(actor.emergencyLights,actor.lightPhaseS,this.settings.reducedMotion);}
   if(restoredActorBudget)for(const actor of campaign.worldActors?.ground??[]){const v=actor.vehicle;if(!live.has(actor.id)&&eligible?.has(actor.id))draw(actor.id,v.definitionId,v.position,v.heading,v,true).setEmergency?.(actor.emergencyLights,actor.lightPhaseS,this.settings.reducedMotion);}
  }
  const flying=this.replayFrame?(this.replayFrame.aircraft??[]):this.worldActors.helicopter?[this.worldActors.helicopter]:[],airIds=new Set<string>();
  this.aircraftLight.intensity=0;
  for(const flight of flying){airIds.add(flight.id);let visual=this.aircraft.get(flight.id);if(!visual){visual=new HelicopterVisual(this.scene,this.aircraftLight);this.aircraft.set(flight.id,visual);for(const mesh of visual.meshes)this.shadow?.addShadowCaster(mesh);}visual.update(flight,this.origin,state.position);}
  for(const [id,visual]of this.aircraft)if(!airIds.has(id)){visual.dispose();this.aircraft.delete(id);}
  // The first live frame can arrive before all saved bodies have been promoted.
  for(const [id,visual]of this.npc)if(!live.has(id)){if(this.preparedActorIds.has(id)&&eligible?.has(id)||this.physicalStates.has(id)&&!this.replayFrame){visual.root.setEnabled(false);continue;}this.preparedActorIds.delete(id);visual.dispose();this.npc.delete(id);this.visualStates.delete(id);}
  const activeService=['approaching','connecting','transferring'].includes(state.service.phase);this.support.setEnabled(activeService&&state.service.mode==='mobile');if(activeService){const off=5.8,behind=state.service.phase==='approaching'?Math.max(0,24-state.service.phaseTimeS*5):0;this.support.position.set(pos.x+Math.cos(state.heading)*off-forward.x*behind,pos.y-getVehicleDefinition(state.definitionId).cogHeightM,pos.z-Math.sin(state.heading)*off-forward.z*behind);this.support.rotation.y=state.heading;this.supportBeam.setEnabled(state.service.phase==='connecting'||state.service.phase==='transferring');this.supportBeam.scaling.y=state.service.phase==='connecting'?Math.min(1,state.service.phaseTimeS/2):1;}
  const mirrorSurfaces=player.mirrorSurfaces;if(this.mode==='cockpit'&&mirrorSurfaces?.length){if(!this.mirrors)this.mirrors=new CockpitMirrors(this.scene,mirrorSurfaces,player.root);this.mirrors.update(this.camera.position,Math.max(128,this.reflectionSize*2));}
 }
 render(frameMs:number){if(this.disposed||this.warming||this.profiling||this.frameQueue&&!this.frameQueue.canSubmit())return false;if(this.settings.quality==='Auto'&&this.mode!=='menu'){const scale=this.adaptive.sample(frameMs,performance.now()/1000,this.settings.targetFps);if(Math.abs(scale-this.lastScale)>.01){this.lastScale=scale;this.engine.setHardwareScalingLevel(1/(Math.min(devicePixelRatio||1,1.5)*scale));}}
  this.applyVisualUpdates();this.drawFrame();this.frameQueue?.submittedFrame();if(this.captureRequested){this.captureRequested=false;this.canvas.toBlob(blob=>{if(!blob||this.disposed)return;const a=document.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download=`transcanada-race-${Date.now()}.png`;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);},'image/png');}return true;}
 capturePhoto(){this.captureRequested=true;}
 frameSubmissionDiagnostics(){return {frameQueue:this.frameQueue?.diagnostics(),drawTrace:[...this.drawTrace]};}
 /** Collision bodies within drawing range of the player that have no visible car (should be 0). */
 undrawnBodies(){if(this.replayFrame)return 0;const p=this.player.root.position;let missing=0;for(const [id,state]of this.physicalStates){const dx=state.position.x-this.origin.x-p.x,dz=state.position.z-this.origin.z-p.z;if(Math.hypot(dx,dz)<=RIVAL_DRAW_RANGE_M-5&&!this.npc.get(id)?.root.isEnabled())missing++;}return missing;}
 diagnostics(){return {api:this.api,renderer:this.engine instanceof Engine?this.engine.getGlInfo():{renderer:'WebGPU adapter'},width:this.engine.getRenderWidth(),height:this.engine.getRenderHeight(),fps:this.engine.getFps(),meshes:this.scene.meshes.length,materials:this.scene.materials.length,npcs:this.npc.size,undrawnBodies:this.undrawnBodies(),preparedNpcs:this.preparedActorIds.size,aircraft:this.aircraft.size,activeMeshes:this.scene.getActiveMeshes().length,activeIndices:this.scene.getActiveIndices(),drawCalls:this.engine._drawCalls.current,drawCallsScope:'last-submitted-frame',scale:this.lastScale,trees:this.world.treeCount,reflectionSize:this.reflectionSize,particles:this.weather.count,rain:this.weatherRain,warming:this.warming,profiling:this.profiling,frameQueue:this.frameQueue?.diagnostics(),drawTrace:this.drawTrace};}
 dispose(){this.disposed=true;this.canvas.removeEventListener('contextmenu',this.watchContextMenu);this.crashEffects?.dispose();this.crashEffects=null;this.preparationAbort.abort(new Error('Renderer preparation was cancelled by disposal.'));this.pendingVisualUpdate=null;this.captureRequested=false;this.observer.disconnect();this.frameQueue?.clear();this.shadow?.dispose();this.mirrors?.dispose();this.mirrors=null;this.player.dispose();for(const v of this.npc.values())v.dispose();for(const v of this.aircraft.values())v.dispose();this.aircraft.clear();this.visualStates.clear();this.weather.dispose();this.world.dispose();this.scene.dispose();this.engine.dispose();}
}
