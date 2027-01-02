import { ROAD_GEOMETRY_VERSION } from '../storage/save';
import {loads} from '../world/scene-loads';
import {stoppedBy} from '../ai/dispatch';
import {roadAudio} from '../audio/surroundings';
import {parkDamage} from "../vehicles/garage-damage";
import {migrateCanyonSave,migrateCanyonReplay,prepareCanyonSave,prepareCanyonReplay} from '../world/canyon-migration';
import {ownTankHillSupportMarker} from '../world/tank-hill-pose-migration';
import {roadDownload} from '../ui/road-download';
import {Recorder} from '../diagnostics/recorder';
import {clearVerge} from './verge-probe';
import {checkpointStart} from '../race/checkpoint-start';
import { localVerticalAt } from '../world/race-vertical';
import type { Vec3 } from '../world/geodesy';
import {insideTunnel} from '../world/highway-structures';
import {replayImpactsBetween} from '../race/replay';
import { replayDestruction } from '../race/replay-destruction';
import {recordRoadFilm} from '../race/replay-road-film';
import {captureWheelSound} from '../race/replay-wheel-sound';
import {rebasePresentedCrew} from '../race/replay-crew';
import {briefRecord,captureVehiclePresentation,replayVehicleState} from '../render/replay-vehicle';
import {recoveryCue} from '../race/recovery-visuals';
import {decodeReplayFile,encodeReplayFile,MAX_REPLAY_FILE_BYTES} from '../race/replay-file';
import {duration,GameUI,sliderText} from '../ui/interface';
import {addTouchHelp,addTouchSettings} from '../ui/touch-settings';
import {TouchControls} from './touch-controls';
import {DriveWakeLock,isMobileDevice,startsWithTouch,toggleFullscreen} from './device';
import type {NitroDriverInput} from '../ui/nitro-gauge';
import {GameRenderer} from '../render/renderer';
import type {CameraMode} from '../render/renderer';
import {cameraAudioPose} from '../render/audio-listener';
import {GameAudio} from '../audio/engine';
import {AudioSceneBuilder,vehicleAudioVelocity,vehicleSound,replayVehicleSound,replayVehicleVelocity} from '../audio/scene';
import {GarageSetups} from './garage-setups';
import {selectSpatialSources} from '../audio/spatial';
import {impactCaption,IMPACT_MIN_DELTA_V_MPS,type ImpactSide} from '../audio/impact';
import type {AudioListenerPose,SpatialAudioScene} from '../audio/spatial';
import {DrivePresentation} from './drive-presentation';
import {TileWorkshop} from './tile-workshop';
import {errorLines,factLines,freezeText,StopLog,stopReport,WORK,type StopKind,type StopReport} from './stop-report';
import {FixedClock,MAX_CATCH_UP_MS,MAX_HITCH_MS,MAX_UNSEEN_MS,SIMULATION_SLICE_MS,SimulationRate,ProcessorBusy,simulationSliceMs} from './timing';
import {FramePace} from './frame-pace';
import type {StallSource} from './timing';
import {InputController} from './input';
import {DriveDirection} from './drive-direction';
import {defaultSettings,loadSettings,saveSettings,validateSettings,DEFAULT_BINDINGS,keyLabel,loadKeyboardLayout,arrowAlternateConflict,stepAutopilotSpeed} from './settings';
import type {Action,Settings} from './settings';
import {PhysicsWorld} from './physics-world';
import {HopePreviewFinish} from './hope-preview-finish';
import {HOPE_DRIVE_SAVE_STORE,RACE_SAVE_STORE,adoptRouteHash,migrateHopeSave,raceMetadata} from './race-route';
import {raceSectionAt} from '../race/legs';
import {loadRaceWorld,type RaceWorld} from '../world/race-world';
import {WorldStreamingPilot} from './world-streaming-pilot';
import {VIEW_STEP_M,hopePreviewPrefetch,viewPrefetch,driveCoverage,fullDriveCoverage,keepFittingBodies,keepsHandoffCoverage,limitPrefetchToPlayer,bodyCollisionSpan,sweptCollisionSpan} from './swept-collision-span';
import {carriagewayLayout,ROADSIDE_M} from '../world/carriageway';
import {isPassingFailure,type NationalDemand,type NationalOccupiedSpan,type NationalReadiness} from '../world/national-streaming';
import {consumedEnergyMj} from '../vehicles/energy';
import {PhysicalAgentCoordinator,plausibleProgressStep} from '../ai/physical-agents';
import type {PhysicalAgentContext} from '../ai/physical-agents';
import {WorldActorManager} from '../ai/world-actors';
import {DIVIDED_FREEWAY_LANES,isDividedLaneGraph} from '../ai/traffic';
import {deviceBodies,deviceTrafficScale} from '../ai/traffic-density';
import {Autopilot} from '../ai/autopilot';
import {cornerAssist} from '../ai/corner-assist';
import type {AutopilotStep} from '../ai/autopilot';
import {rivalRoadShape} from '../ai/rival-road';
import {lineUpField,migrateQueuedStart} from '../ai/start-grid';
import {raceStarted,raceStartView,restartCount} from '../race/race-start';
import {StartCountdown,heldAtStart} from './start-countdown';
import {FuelStop} from './fuel-stop';
import {MapEdge,outwardSpeedAtEdge} from './map-edge';
import {CrashSequence} from './crash-sequence';
import {requestRepair,repairTick} from './repair';
import {CarUpkeep,fillPriceText,serviceBudget,serviceMoney} from './service-bill';
import {stationsForRoute} from '../world/fuel-stations';
import {loadWorld} from '../world/load-world';
import type {WorldRoute,WorldManifest} from '../world/route';
import type {TerrainGrid} from '../world/terrain';
import {VEHICLES,getVehicleDefinition,createVehicleState,requestService,cancelService,validateVehicleState,TUNING_PRESETS,STOCK_TUNING,SUPPORT_TRUCK,nextAutodriveHelp} from '../vehicles';
import {advanceSupportTruck} from './support-truck';
import {RoadSceneSolids} from './road-scene-solids';
import {WorldCameraSolids} from './camera-solids';
import {LaneClosures} from '../ai/lane-closures';
import {adoptScenePlan,newScenePlan,type RoadScene} from '../world/road-scenes';
import type {VehicleState,VehicleInput,VehicleTuning} from '../vehicles';
import {createCampaign,openRoad,stepCampaign,setPaused,skipStory,drainCheckpointEvents,restoreCheckpoint,ReplayRecorder,sampleReplay,weatherGrip,campaignWallet} from '../race';
import {hasPolice,isRace,mayJump,mayUseAutopilot,setPolice} from '../race/game-mode';
import {jumpTo,landingM} from '../race/jump';
import {nearestPlace} from '../race/legs';
import {drawnSeason,isChristmas,rainOf,setScenery,setSeason,setTimeOfDay,skyUtcMs} from '../race/drive-look';
import type {CampaignState,CampaignOptions,RouteMetadata,ReplayData,ReplayVehicle} from '../race';
import {wantedMessage} from '../ai/pursuit';
import {BrowserSaveStore,DriveTab,SaveError,encodeSave,decodeSave,validateSnapshot} from '../storage';
import type {GameSnapshot} from '../storage';
const activeServicePhases=new Set(['requested','approaching','connecting','transferring'])
function groundedCount({frontLeft:a,frontRight:b,rearLeft:c,rearRight:d}:VehicleState['wheels']){
 return +!!a.grounded + +!!b.grounded + +!!c.grounded + +!!d.grounded
}
type Mode='menu'|'driving'|'paused'|'photo'|'replay';
type FrameTrace={atMs:number;rafIntervalMs:number;mode:Mode;clockMs:number;updateMs:number;audioMs:number;drawMs:number;hudMs:number;totalMs:number};
type SimulationTrace={startedMs:number;finishedMs:number;steps:number};
type StallContext={lastRafMs:number|null;lastSeenMs:number|null;simulationCallbackMs:number;recentCallbacks:SimulationTrace[];submission:ReturnType<GameRenderer['frameSubmissionDiagnostics']>};
type HandoffRequest={key:string;tileIds:readonly string[];inFlight:boolean;promise:Promise<NationalReadiness|null>;error?:string;failedAtMs?:number};
/** A failed optional road request is asked again after this long. */
const HANDOFF_RETRY_MS=2000;
/** Fixed steps between two looks at which road has to be installed for whom. */
const HANDOFF_PLAN_STEPS=4;
/** Seconds of driving more for which there has to be road before a car out of sight gets a body. */
const JOINING_ROAD_S=4;
/** The local vertical turns by a hundredth of a degree a kilometre: worked out again only once the car has come this far. */
const VERTICAL_EVERY_M=4;
/** A Christmas drive starts at noon on December 24, Pacific time: the most daylight there is, and dusk for the lights further on. */
const CHRISTMAS_START_UTC_MS=Date.UTC(2026,11,24,20);
/** The traffic level and the local hour are looked up again this often along a section. */
const METADATA_EVERY_M=500;
/** Farther than this above or below the road's surface a car is not on it: thrown over it, or on the ground under a bridge. */
const ON_ROAD_HEIGHT_M=5;
/** Asked for after the restored or new drive could not get its road: the drive waits, paused, and Continue asks again. */
class RoadNotReady extends Error {}
/** How long after a freeze the browser's own account of it is in. */
const LATER_MS=400;
const RELEASE_ID='development-v0.1';
declare const __TCR_SOURCE_REVISION__:string;
const SOURCE_REVISION=typeof __TCR_SOURCE_REVISION__==='string'?__TCR_SOURCE_REVISION__||undefined:undefined;
/** Manual progress and recovery checkpoints are distinct, including after export/reload. */
export function withoutRecovery(snapshot:GameSnapshot<VehicleState>):GameSnapshot<VehicleState>{
 const {recovery:_recovery,...base}=snapshot;return structuredClone(base);
}
export function checkpointFromSave(snapshot:GameSnapshot<VehicleState>):GameSnapshot<VehicleState>|null{
 validateSnapshot(snapshot);
 if(snapshot.recovery)return withoutRecovery(snapshot.recovery);
 // Explicit legacy migration: only a pristine start is known to be a safe checkpoint.
 if(snapshot.campaign.elapsedS===0&&snapshot.campaign.progressM===0&&snapshot.campaign.status==='racing'&&!snapshot.vehicle.destroyed)return withoutRecovery(snapshot);
 return null;
}
export function withRecovery(snapshot:GameSnapshot<VehicleState>,checkpoint:GameSnapshot<VehicleState>|null):GameSnapshot<VehicleState>{
 const saved=withoutRecovery(snapshot);
 if(checkpoint&&checkpoint.campaign.runId===snapshot.campaign.runId)saved.recovery=withoutRecovery(checkpoint);
 validateSnapshot(saved);return saved;
}
export function validateRestoreWorld(snapshot:GameSnapshot<VehicleState>,frame:WorldRoute['frame']):void{
 validateSnapshot(snapshot);
 for(const item of [snapshot,snapshot.recovery].filter((value):value is GameSnapshot<VehicleState>=>!!value)){
  const position=frame.toLocal(item.globalPosition);
  if(Math.hypot(position.x-item.vehicle.position.x,position.y-item.vehicle.position.y,position.z-item.vehicle.position.z)>.02)throw new Error('Saved world position is inconsistent; your existing save was preserved');
 }
}

const vector=(v:{x:number;y:number;z:number})=>({x:v.x,y:v.y,z:v.z});
function download(data:string|Uint8Array,name:string,type='application/json'){const part=typeof data==='string'?data:new Uint8Array(data),url=URL.createObjectURL(new Blob([part],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}
/** Off its wheels but close above the road, upright and barely moving up or down (VehicleState.position is the centre of gravity). */
export function hoppingOverRoad(vehicle:Readonly<VehicleState>,roadY:number):boolean{
 const {x,z}=vehicle.rotation??{x:0,z:0},height=vehicle.position.y-roadY,def=getVehicleDefinition(vehicle.definitionId);
 return 1-2*(x*x+z*z)>.9&&height>0&&height<def.cogHeightM+1.5&&Math.abs(vehicle.verticalSpeedMps??0)<6;
}
/** Owns runtime lifecycle and makes UI actions modify actual simulation systems. */
/** What an impact hit, for the wanted level: police units are 'police-N', other actors are vehicles, anything else is an object. */
function collisionTarget(otherActorId:string|null|undefined):'police'|'vehicle'|'object'{return !otherActorId?'object':otherActorId.startsWith('police-')?'police':'vehicle';}
/** Errors that mean the graphics device went away (frame-queue.ts, webgl-completion.ts, renderer.ts), not that the game is broken. */
const GRAPHICS_INTERRUPTED=/context (was |is )?lost|context disappeared|frame did not complete|frame completion failed|rendering completion (timed out|fence failed)|could not track WebGL frame|could not create a rendering completion/i;
export class TransCanadaGame {
 readonly ui:GameUI;settings:Settings=loadSettings();renderer!:GameRenderer;physics!:PhysicsWorld;private physicalAgents!:PhysicalAgentCoordinator;private worldActors!:WorldActorManager;
 route!:WorldRoute;manifest!:WorldManifest;terrain!:TerrainGrid;vehicle=createVehicleState(VEHICLES[0]!);campaign:CampaignState;
 private readonly drivePresentation=new DrivePresentation();
 private readonly simulationRate=new SimulationRate();private readonly processorBusy=new ProcessorBusy();/** Auto changed its graphics level in this frame. */private levelChanged=false;
 /** The display's usual frame interval, and when a frame was last really drawn. */
 private readonly pace=new FramePace();private lastDrawnMs=0;
 private audio:GameAudio;private audioScenes!:AudioSceneBuilder;private lastAudioCaption='';private nextAudioCaptionS=0;private clock:FixedClock;private input:InputController;
 private readonly openingPreview=import.meta.env.VITE_TCR_ENABLE_WORLD_PILOT==='opening';
 private readonly handoffBuild=import.meta.env.VITE_TCR_ENABLE_WORLD_PILOT==='handoff';
 // The Horseshoe Bay to Hope build always drives the streamed road; ?stream-pilot is no longer required.
 private movingHandoff=this.handoffBuild;
 private useStreamingPilot=this.openingPreview||this.movingHandoff||(import.meta.env.VITE_TCR_ENABLE_WORLD_PILOT==='1'&&new URLSearchParams(location.search).has('stream-pilot'));
 private hopeFinish:HopePreviewFinish|null=null;
 /** The normal build drives one stage over every mapped section of Highway 1 (src/world/race-world.ts). */
 private race:RaceWorld|null=null;
 /** Leg id of the section whose route metadata (lanes, region, speed) is in use. */
 private metadataSection='';
 private streamingPilot:WorldStreamingPilot|null=null;private streamingOriginShifts=0;private streamingSeamShiftRunId:string|null=null;private streamingSeamShifted=false;
 private handoffRequest:HandoffRequest|null=null;
 /** Cars whose far road tile was given up for the player's this tick; the far integrator takes them over. */
 private readonly handoffReleased=new Set<string>();
 /** The resume() under way; a later one waits for it to give up. */
 private resuming:Promise<void>|null=null;
 private store=new BrowserSaveStore<VehicleState>(this.movingHandoff?RACE_SAVE_STORE:this.useStreamingPilot?'transcanada-race-stream-pilot-saves':undefined);
 /** Keeps the player's car on the ground beside the road (map-edge.ts); `nearEdge` shows the warning. */
 private mapEdge:MapEdge|null=null;private nearEdge=false;
 private readonly driveTab=new DriveTab();
 /** Another tab has saved over the save this drive was last written to: nothing is written until the player chooses which to keep. */
 private otherSave=false;
 private mode:Mode='menu';private frame=0;private lastFrame=0;private lastRender=0;private ready=false;private running=false;private performanceMode=false;private command:Partial<VehicleInput>={};
 /** Throttle that drove the car in the last step, whoever pressed it (the player, cruise control or the autopilot), for the engine sound. */
 private drivenThrottle:number|null=null;
 /** Tyre grip the last physics step used (road, wear, damage), for the steering's grip share; 0 before the first step. */
 private steeringGrip=0;
 /** A checkpoint was reached and its snapshot is still to be taken. */
 private checkpointDue=false;private checkpoint:GameSnapshot<VehicleState>|null=null;private saved:GameSnapshot<VehicleState>|null=null;private recorder!:ReplayRecorder;private replay:ReplayData|null=null;private replayTime=0;private replayPlaying=false;private replayExiting=false;
 private replayVisualCarId:string|null=null;private replayLastImpactS:number|null=null;
 private repairing:VehicleState|null=null;
 /** The player stopped a repair that the autopilot had ordered: it does not start it again. */
 private repairRefused=false;
 /** Pays for fuel and charge, and watches the wear (service-bill.ts). */
 private readonly upkeep=new CarUpkeep();
 private routeMetadata!:RouteMetadata;private nitroDriver:NitroDriverInput={};private driveGripLimited=0;private fuelStop=new FuelStop([]);private lastImpact=0;private lastScrapeS=0;private lastEnergy=0;private lastDistance=0;private remapping:Action|null=null;private lastAutoSaveS=0;private resetRequested=false;private readonly direction=new DriveDirection();private readonly autopilot=new Autopilot();private autopilotOn=false;private autopilotLimiter:boolean|null=null;private autopilotRepairs=false;private autopilotLast:AutopilotStep|null=null;private readonly crash=new CrashSequence();private readonly countdown=new StartCountdown();private wantedSeen:{campaign:CampaignState|null;serial:number}={campaign:null,serial:0};
 private touch!:TouchControls;private readonly wakeLock=new DriveWakeLock();private readonly mobile=isMobileDevice();
 private lifecycle=0;private transitionBusy=false;private saveChoiceEpoch=0;private profileBusy=false;private fatal=false;private rendererNeedsRecovery=false;private drivingCamera:'chase'|'cockpit'='chase';private pauseReason='Your journey is paused.';private simulationTimer:number|null=null;private pendingSimulationCpuMs=0;private stallFrameTrace:FrameTrace[]|null=null;private stallContext:StallContext|null=null;private lastPresentationRafMs:number|null=null;private lastPresentationSeenMs:number|null=null;
 private readonly abort=new AbortController();private metrics:number[]=[];private errorCount=0;private savedApi:Settings['api'];
 private readonly logbook:Recorder;
 private readonly recordingTrace:FrameTrace={atMs:0,rafIntervalMs:0,mode:'driving',clockMs:0,updateMs:0,audioMs:0,drawMs:0,hudMs:0,totalMs:0};
 private readonly diagnosticEnabled=new URLSearchParams(location.search).has('diagnostics')&&new URLSearchParams(location.search).get('diagnostics')!=='log';private frameTrace:FrameTrace[]=[];
 private readonly simulationTrace:SimulationTrace[]=[];
 /** Why the drive last stopped by itself, until it goes on. */
 private stopped:StopReport|null=null;private stallReportTimer=0;private readonly stopLog=new StopLog(()=>this.renderer?.shadersBuilt??0,this.abort.signal);
 constructor(){
  this.campaign=createCampaign({carId:this.vehicle.definitionId,vehicleIds:VEHICLES.map(v=>v.id),startUtcMs:Date.UTC(2026,6,15,18)});setPaused(this.campaign,true);
  this.ui=new GameUI((action,value)=>{this.input.present();void this.action(action,value).catch(e=>this.fail(e));});this.ui.unattended=()=>this.watchedFromAway();
  this.logbook=new Recorder(this.abort.signal,message=>this.ui.toast(message));
  this.ui.savedGame=()=>this.saved;
  this.ui.drawnSize=()=>this.renderer?.drawnSize;
  this.ui.viewDistanceM=()=>this.renderer?.viewDistanceM;
  this.audio=new GameAudio(this.settings);this.savedApi=this.settings.api;
  this.clock=new FixedClock(dt=>{
   const result=this.step(dt);
   if(result!==false&&!this.clock.paused)this.recordPresentation(dt);
   return result;
  },()=>this.simulationInterrupted(),ms=>this.drivePresentation.drop(ms));
  this.input=new InputController(this.settings,a=>void this.keyAction(a).catch(error=>this.fail(error)),why=>this.lostFocus(why));
  this.touch=new TouchControls(document.querySelector<HTMLElement>('#hud')!,{mark:()=>this.logbook.markProblem(),command:command=>void (command==='station-service'||command==='fullscreen'?this.action(command):this.keyAction(command)).catch(error=>this.fail(error)),settings:()=>this.settings,cruising:()=>this.vehicle.cruiseActive,watching:()=>this.autopilotOn},startsWithTouch());
  this.input.touch=this.touch;
  // A phone call or another app can stop the sound under a running drive; the next touch brings it back.
  document.addEventListener('pointerup',()=>{if(this.mode==='driving'&&!this.campaign.paused&&this.audio.context&&this.audio.context.state!=='running')void this.unlockAudioGesture();},{signal:this.abort.signal});
  // The phone's back button or edge swipe pauses the drive first instead of leaving the page.
  window.addEventListener('popstate',()=>{if(this.mode==='driving')this.pause();},{signal:this.abort.signal});
  // Back at this tab's menu: another tab may have saved a drive meanwhile.
  window.addEventListener('focus',()=>this.lookForOtherSave(),{signal:this.abort.signal});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)this.lookForOtherSave();},{signal:this.abort.signal});
  void loadKeyboardLayout().then(found=>{if(found&&!this.abort.signal.aborted)this.ui.updateBindings(this.settings);});
  document.documentElement.style.setProperty('--text-scale',String(this.settings.textScale));
  document.addEventListener('change',e=>void this.change(e).catch(err=>this.ui.toast(String(err))),{signal:this.abort.signal});
  document.addEventListener('input',e=>{const t=e.target as HTMLInputElement;if(t.matches('[data-setting],[data-tune],[data-cosmetic],#replay-cursor'))void this.change(e).catch(err=>this.ui.toast(String(err)));},{signal:this.abort.signal});
  document.addEventListener('keydown',e=>{if(!this.remapping)return;e.preventDefault();e.stopImmediatePropagation();if(this.profileBusy)return;if(e.code==='Escape'){this.remapping=null;this.showControls();return;}this.assignKey(this.remapping,e.code);},{capture:true,signal:this.abort.signal});
 }
 async initialize(){
  const signal=this.abort.signal;if(signal.aborted)return;this.ready=false;
  // HMR can retire a startup during any of its asynchronous resource acquisitions.
  const retired=(resource:{dispose():void})=>{if(!signal.aborted)return false;try{resource.dispose();}catch(error){console.warn('A cancelled startup resource did not close cleanly',error);}return true;};
  try{
  const startupPrefix=this.useStreamingPilot?'tcr-pilot-startup:':'tcr-startup:';
  const startupMark=this.diagnosticEnabled?(phase:string)=>{performance.mark(startupPrefix+phase);}:undefined;
  startupMark?.('begin');
  this.ui.loading('Verifying geographic source packages…');
  // The normal build joins every mapped section into one race route; the development previews load their one package.
  if(this.handoffBuild){const race=await loadRaceWorld();if(signal.aborted)return;this.race=race;}
  const world=this.race??await loadWorld(undefined,this.movingHandoff?'hope-preview':undefined);if(signal.aborted)return;
  ({manifest:this.manifest,route:this.route,terrain:this.terrain}=world);
  if(world.chapterIndex){
   if(this.useStreamingPilot)throw new Error('A development preview cannot load the Hope chapter.');
   this.movingHandoff=true;
   this.useStreamingPilot=true;
   this.store.close();
   this.store=new BrowserSaveStore<VehicleState>('transcanada-race-hope-saves');
  }
  if(this.openingPreview&&(this.route.id!=='horseshoe-cypress-native-opening-v1'||this.route.length!==10960||this.route.fullRouteComplete))throw new Error('This preview requires the 10.960 km Horseshoe Bay opening');
  startupMark?.('base-world-ready');
  this.setups.apply(this.vehicle);this.spawnVehicle(this.vehicle.definitionId);this.ui.loading('Building road surfaces, terrain and the vehicle…');
  const renderer=await GameRenderer.create(this.ui.canvas,this.route,this.terrain,this.settings,getVehicleDefinition(this.vehicle.definitionId),()=>{if(!signal.aborted)this.graphicsLost();},this.useStreamingPilot?'streamed':'legacy',()=>{signal.throwIfAborted();return this.ui.freshCanvas();});if(retired(renderer))return;this.renderer=renderer;this.followLevel();
  startupMark?.('renderer-created');
  this.ui.loading('Starting the vehicle simulation…');const physics=await PhysicsWorld.create(this.useStreamingPilot?null:this.renderer.world.road,this.useStreamingPilot?null:this.renderer.world.terrain,this.vehicle,deviceBodies({mobile:isMobileDevice(),cores:navigator.hardwareConcurrency}));if(retired(physics))return;this.physics=physics;
  this.renderer.cameraSolids=new WorldCameraSolids(this.physics);this.renderer.footing=(x,z,y)=>this.physics.roadHeightAt(x,z,y,1.2);
  // Fuel-station pumps, columns and shops, sign posts and energy pedestals stop a car where they are drawn.
  for(const solid of this.renderer.world.solids)this.physics.addFixture(solid.center,solid.halfExtents,solid.headingRad);
  startupMark?.('physics-created');
  if(this.useStreamingPilot){this.ui.loading('Preparing streamed collision and road surfaces…');const pilot=await WorldStreamingPilot.install(this.route,this.manifest.route.sha256,this.manifest.terrain!.sha256,this.physics,this.renderer,this.abort.signal,startupMark,this.movingHandoff?'handoff':'fixed',world.chapterIndex,{waterLevelLocal:this.terrain.waterLevelLocal},undefined,this.race?.sections.map(section=>({route:section.world.route,startM:section.startM,endM:section.endM,offsetM:section.offsetM,routeSha256:section.world.manifest.route.sha256,terrainSha256:section.world.manifest.terrain!.sha256,fetch:section.fetch,servedAt:section.leg.servedAt,terrainReady:section.terrainReady,get grading(){const terrain=section.world.terrain;return terrain?{waterLevelLocal:terrain.waterLevelLocal,ground:(x:number,z:number)=>terrain.sampleHeight(x,z)}:undefined;}})),this.race?()=>TileWorkshop.start(this.route.length):undefined);if(retired(pilot))return;this.streamingPilot=pilot;}
  this.mapEdge=new MapEdge(this.route,this.race?.sections);
  this.hopeFinish=this.race?HopePreviewFinish.forRace(this.route):HopePreviewFinish.create(this.route,this.handoffBuild&&this.movingHandoff&&!world.chapterIndex);
  if(this.race){this.laneClosures=new LaneClosures(this.route);this.sceneSolids=new RoadSceneSolids(this.physics,this.route);}
  this.routeMetadata=this.raceRouteMetadata(0,{...(this.laneClosures?{laneClosures:this.laneClosures}:{}),canonicalChainageOffsetM:this.route.data.nationalChainageOffsetMetres,id:this.route.id,hash:this.manifest.route.sha256,lengthM:this.route.length,availableLengthM:this.route.length,complete:this.route.fullRouteComplete,region:'Coastal British Columbia',progressIsContinuous:true,roadSpeedMps:27.8,curvatureAt:rivalRoadShape(this.route),trafficBodies:this.physics.maxAgents,trafficScale:deviceTrafficScale({mobile:isMobileDevice(),cores:navigator.hardwareConcurrency}),servicePointsM:this.serviceChainages(),...(this.route.endsAtHope?{trafficLanes:DIVIDED_FREEWAY_LANES}:{})});
  this.physicalAgents=new PhysicalAgentCoordinator(this.physics,this.route,{maxActors:this.physics.maxAgents});this.renderer.setPhysicalStates(this.physicalAgents.states);this.centreOrigin();
  this.worldActors=new WorldActorManager(this.physicalAgents,this.route,{terrainHeightAt:(x,z)=>this.terrain.sampleHeight(x,z)});this.renderer.setWorldActors(this.worldActors.scene);this.ui.mapTraffic=()=>this.worldActors.scene.ground.values();this.ui.cameraMode=()=>this.renderer.cameraMode;
  this.audioScenes=new AudioSceneBuilder(this.physics);
  this.recorder=new ReplayRecorder(this.route.id,this.manifest.route.sha256,undefined,undefined,SOURCE_REVISION,ownTankHillSupportMarker(this.route));
  try{if(await this.readSave())this.checkpoint=checkpointFromSave(this.saved!);}catch(e){if(!signal.aborted)this.ui.toast(e instanceof Error?e.message:'Save unavailable');}
  if(signal.aborted)return;this.applySettings();this.renderer.update(this.vehicle,this.campaign,1/60,this.physics.body.rotation());startupMark?.('warmup:begin');await this.renderer.warmup(undefined,startupMark);if(signal.aborted)return;startupMark?.('warmup:end');this.ready=true;if(this.race)this.ui.setRace({sections:this.race.sections});this.ui.ready(this.route,this.manifest,this.renderer.api);this.ui.setMode('menu');if(new URLSearchParams(location.search).has('leg'))this.ui.toast('The race is one stage from Horseshoe Bay now, so the whole road is open.');
  if(this.renderer.fallbackReason)this.ui.toast(this.renderer.fallbackReason);this.running=true;this.frame=requestAnimationFrame(this.frameCallback);
  if(this.diagnosticEnabled)Object.defineProperty(window,'__tcr',{value:{snapshot:()=>this.snapshot(),driveTelemetry:()=>this.driveTelemetry(),diagnostics:()=>this.diagnostics(),audioStream:()=>this.audio.captureStream(),profileRendering:()=>this.profileRendering()},configurable:true});
  startupMark?.('ready');
  }catch(error){if(!signal.aborted)throw error;}
 }
 /** Reads the saved drive for Continue; false when there is none. */
 private async readSave(stillCurrent=()=>!this.abort.signal.aborted):Promise<boolean>{
  return this.queueStore(async()=>{
   if(!stillCurrent())return false;
   const result=await this.loadSave(stillCurrent);if(!result||!stillCurrent())return false;
   this.saved=result.snapshot;this.otherSave=false;this.ui.setContinue(true);if(result.usedBackup)this.ui.toast('Recovered the previous valid save.');return true;
  });
 }
 /** From the menu, where no drive of this tab's is at stake: takes up what another tab has saved since. */
 private lookForOtherSave(){if(this.ready&&!this.transitionBusy)void this.readOtherSave();}
 private async readOtherSave(duringTransition=false,stillRelevant=()=>true){
  const generation=this.lifecycle,stillCurrent=()=>!this.abort.signal.aborted&&this.mode==='menu'&&generation===this.lifecycle&&(duringTransition||!this.transitionBusy)&&stillRelevant();
  if(!stillCurrent())return;
  try{if(await this.store.changedElsewhere()&&stillCurrent())await this.readSave(stillCurrent);}catch(error){if(stillCurrent())console.warn('The save could not be read again',error);}
 }
 private wantsCanyonSave(snapshot:GameSnapshot<VehicleState>):boolean{return !!this.race||this.route.id==='nrn-bc-hope-offline-v1'&&[snapshot.canyonVersion,snapshot.recovery?.canyonVersion].some(v=>v!==undefined&&v>=2&&v<ROAD_GEOMETRY_VERSION);}
 /** Before a store accepts or normalizes this file's source, identify each
  * original primary/recovery independently. The adopted copy may then be
  * migrated atomically without destroying the original raw identity. */
 private async usableSave(snapshot:GameSnapshot<VehicleState>,original:GameSnapshot<VehicleState>,stillCurrent:()=>boolean){
  if(!validateVehicleState(snapshot.vehicle))throw new Error('Saved vehicle state is invalid');
  validateRestoreWorld(snapshot,this.route.frame);
  if(this.wantsCanyonSave(snapshot)){
   if(!stillCurrent())return snapshot;
   const plan=await prepareCanyonSave(this.route,original);
   if(!stillCurrent())return snapshot;
   migrateCanyonSave(this.route,snapshot,SOURCE_REVISION,plan,result=>validateRestoreWorld(result,this.route.frame));
  }
  validateRestoreWorld(snapshot,this.route.frame);this.hopeFinish?.validateRestore(snapshot.campaign,snapshot.vehicle);return snapshot;
 }
 /** The race's save, or the separate Hope drive carried into this race.
  * A geometry refusal counts as bad here too, so the backup remains usable. */
 private async loadSave(stillCurrent:()=>boolean):Promise<{snapshot:GameSnapshot<VehicleState>;usedBackup:boolean}|null>{
  if(!this.race)return this.store.load({datasetId:this.route.id,routeHash:this.manifest.route.sha256},snapshot=>this.usableSave(snapshot,snapshot,stillCurrent),stillCurrent);
  const hashes=this.race.routeHashes,own=await this.store.load({datasetId:this.route.id},snapshot=>this.usableSave(adoptRouteHash(snapshot,hashes),snapshot,stillCurrent),stillCurrent);
  if(own||!stillCurrent())return own;
  const hope=this.race.sections[0]!,legacy=new BrowserSaveStore<VehicleState>(HOPE_DRIVE_SAVE_STORE);
  try{
   const old=await legacy.load({datasetId:hope.world.route.id,routeHash:hope.world.manifest.route.sha256},undefined,stillCurrent);
   if(!old||!stillCurrent())return null;
   validateRestoreWorld(old.snapshot,hope.world.route.frame);
   const converted=migrateHopeSave(old.snapshot,hope.world.route,{route:this.route,routeHash:this.manifest.route.sha256});
   const snapshot=await this.usableSave(converted,converted,stillCurrent);if(!stillCurrent())return null;
   this.ui.toast('Your Horseshoe Bay to Hope drive carries on in the one-stage race.');
   return {snapshot,usedBackup:old.usedBackup};
  }catch(error){console.warn('The Horseshoe Bay to Hope save could not be carried over',error);return null;}
  finally{legacy.close();}
 }
 /** A raw file for this world. Keep original source provenance through
  * asynchronous geometry preparation; abandoned imports cannot restore. */
 private async decodeSaveFile(text:string,stillCurrent=()=>true):Promise<GameSnapshot<VehicleState>>{
  if(!this.race){const snapshot=await decodeSave<VehicleState>(text,{datasetId:this.route.id,routeHash:this.manifest.route.sha256});return this.usableSave(snapshot,snapshot,stillCurrent);}
  const snapshot=await decodeSave<VehicleState>(text),hope=this.race.sections[0]!.world;
  if(!stillCurrent())return snapshot;
  if(snapshot.datasetId===hope.route.id&&snapshot.routeHash===hope.manifest.route.sha256){
   validateRestoreWorld(snapshot,hope.route.frame);
   const converted=migrateHopeSave(snapshot,hope.route,{route:this.route,routeHash:this.manifest.route.sha256});return this.usableSave(converted,converted,stillCurrent);
  }
  if(snapshot.datasetId!==this.route.id)throw new Error('This save is from another road.');
  return this.usableSave(adoptRouteHash(snapshot,this.race.routeHashes),snapshot,stillCurrent);
 }
 /** Route metadata of the section at a chainage; the base is kept for later sections. */
 private metadataBase:RouteMetadata|null=null;
 private metadataAtM=0;
 private raceRouteMetadata(progressM:number,base:RouteMetadata|null=this.metadataBase):RouteMetadata{
  if(!base)throw new Error('Route metadata is not ready');
  this.metadataBase=base;
  if(!this.race)return base;
  this.metadataSection=raceSectionAt(progressM).leg.id;this.metadataAtM=progressM;
  return {...raceMetadata(base,progressM),trafficShare:this.renderer.trafficShare,longitudeDeg:this.route.sample(progressM).lon};
 }
 /** Gravity, the cameras and the sky follow the local vertical at the car (src/world/race-vertical.ts); re-aimed once it has turned by about 0.003 degrees (about 300 m of road). */
 private verticalAt:Vec3|null=null;
 private syncVertical(){
  const at=this.vehicle.position,was=this.verticalAt;
  if(this.verticalUp&&was&&Math.abs(at.x-was.x)<VERTICAL_EVERY_M&&Math.abs(at.z-was.z)<VERTICAL_EVERY_M)return;
  this.verticalAt={...at};
  const {up,rotation}=localVerticalAt(this.route.frame,this.vehicle.position),last=this.verticalUp;
  if(last&&up.x*last.x+up.y*last.y+up.z*last.z>.999999999)return;
  this.verticalUp=up;this.physics.setGravityUp(up);this.renderer?.setVertical(rotation);
 }
 /** Roadworks and crash scenes of this drive: known to every driver through the route metadata, and solid. */
 private laneClosures:LaneClosures|null=null;private sceneSolids:RoadSceneSolids|null=null;
 private readonly sceneSignals=(scene:RoadScene)=>this.laneClosures!.signals(scene);
 private syncRoadScenes(){if(!this.laneClosures)return;this.laneClosures.follow(this.campaign.roadScenes);this.renderer.sceneSignals=this.sceneSignals;this.sceneSolids?.update(this.campaign.roadScenes,this.campaign.progressM);}
 /** On the one-stage race, the lanes, region and posted speed follow the section the player is on. */
 private syncRouteMetadata(){
  if(!this.race)return;
  if(raceSectionAt(this.campaign.progressM).leg.id===this.metadataSection&&this.routeMetadata.trafficShare===this.renderer.trafficShare){
   // Lane geometry stays the same, but the posted limit may change between periodic traffic updates.
   const roadSpeedMps=this.routeMetadata.roadSpeedAt?.(this.campaign.progressM)??this.routeMetadata.roadSpeedMps;
   if(Math.abs(this.campaign.progressM-this.metadataAtM)<METADATA_EVERY_M){
    if(roadSpeedMps!==this.routeMetadata.roadSpeedMps)this.routeMetadata={...this.routeMetadata,roadSpeedMps};
    return;
   }
   const {trafficPerKm,longitudeDeg}=this.raceRouteMetadata(this.campaign.progressM);
   this.routeMetadata={...this.routeMetadata,trafficPerKm,longitudeDeg,roadSpeedMps};
   return;
  }
  this.routeMetadata=this.raceRouteMetadata(this.campaign.progressM);this.keepTrafficOnLanes();
 }
 /** Traffic on lanes the section's road does not have leaves; the next spawns use its own. A restored checkpoint can stand just past a change of road. */
 private keepTrafficOnLanes(){
  const lanes=this.routeMetadata.trafficLanes??[];
  this.campaign.traffic.agents=this.campaign.traffic.agents.filter(agent=>lanes.some(lane=>lane.id===agent.lane&&lane.direction===agent.direction));
 }
 /** The paint and tuning each car was left with in the garage. */
 private readonly setups=new GarageSetups();
 private spawnVehicle(id:string){this.autodriveHelp=0;const prior=this.vehicle,def=getVehicleDefinition(id),p=this.route.sample(0),offset=Math.min(2.2,p.width*.23);this.vehicle=createVehicleState(def,{x:p.x+Math.cos(p.heading)*offset,y:p.y+.12+def.cogHeightM,z:p.z-Math.sin(p.heading)*offset});this.vehicle.heading=p.heading;if(prior.definitionId===id){this.vehicle.tuning=structuredClone(prior.tuning);this.vehicle.cosmetics=structuredClone(prior.cosmetics);}else{this.setups.keep(prior);this.setups.apply(this.vehicle);}this.syncAssists();}
 private syncAssists(){this.vehicle.assists={abs:this.settings.abs,traction:this.settings.traction,stability:this.settings.stability,automaticGearbox:this.settings.automatic||this.autopilotOn,steering:this.settings.steeringHelp&&!this.autopilotOn};}
 private requestedHandoff(pilot:WorldStreamingPilot,demand:NationalDemand,coverage:NationalReadiness,retainIfInstalled:NationalDemand,reason?:'required'|'retry'){
  const tileIds=coverage.requiredTileIds,key=tileIds.join(':')+(reason?`:${reason}`:'');
  const last=this.handoffRequest;
  if(last?.key===key&&(last.failedAtMs===undefined||performance.now()-last.failedAtMs<HANDOFF_RETRY_MS))return last;
  const request:HandoffRequest={key,tileIds,inFlight:true,promise:Promise.resolve(null)};
  this.handoffRequest=request;
  request.promise=pilot.prepareCoverage(demand,retainIfInstalled).then(result=>{
   if(!result.ready)request.error=result.fatalError??'Road collision is not ready.';
   return result;
  },error=>{const message=error instanceof Error?error.message:String(error);
   request.error=isPassingFailure(error)?'The road could not be downloaded. Check your connection.':message;
   return null;}).finally(()=>{request.inFlight=false;if(request.error)request.failedAtMs=performance.now();});
  return request;
 }
 private actorHandoffProjection(state:Readonly<VehicleState>,progressM:number){
  return this.route.project(state.position.x,state.position.z,progressM,100);
 }
 // The continuous strip disambiguates bends. Use the canonical Douglas plane for finish timing.
 private readonly observedRoadStation=(position:VehicleState['position'],projection:ReturnType<WorldRoute['project']>)=>
  this.hopeFinish&&projection.chainage>this.hopeFinish.line-100
   ?projection.chainage:this.renderer.world.roadChainageAt(position)??projection.chainage;
 private handoffBodies(player:ReturnType<WorldRoute['project']>){
  // An actor whose stopping span has left the installed collision is demoted by the coordinator this tick; it
  // must not pin tiles or hold the player's safe envelope.
  const pilot=this.streamingPilot,grip=weatherGrip(this.campaign.weather);
  const own={id:'player',state:this.vehicle as Readonly<VehicleState>,projection:player};
  const bodies=[own]
  for(const [id,state] of this.physicalAgents.states){
   if(this.handoffReleased.has(id))continue
   const body={id,state,projection:this.actorHandoffProjection(state,this.physicalAgents.getPhysicalProgress(id))}
   if(!pilot||keepsHandoffCoverage(own,body,()=>pilot.hasInstalledCollision(bodyCollisionSpan(this.route,body,own,grip,1))))bodies.push(body)
  }
  return bodies
 }
 private pinHandoffBodies(pilot:WorldStreamingPilot,bodies:Readonly<ReturnType<TransCanadaGame['handoffBodies']>>,grip:number):boolean{
  const spans:NationalOccupiedSpan[]=[];
  for(const {id,state,projection} of bodies){
   const footprint=sweptCollisionSpan(this.route,state,projection);
   // Only the player's own road can stop the drive; any other car that lost its road is handed to the far integrator.
   if(!pilot.hasInstalledCollision(footprint)){if(id==='player')return false;continue;}
   const stop=bodyCollisionSpan(this.route,{state,projection},bodies[0]!,grip,1);
   spans.push(pilot.hasInstalledCollision(stop)?stop:footprint);
  }
  pilot.setOccupiedCollisionSpans(spans);
  return true;
 }
 private handoffDemand(bodies:Readonly<ReturnType<TransCanadaGame['handoffBodies']>>,grip:number,latency:number):NationalDemand{
  return driveCoverage(this.route,bodies,grip,latency,demand=>this.streamingPilot!.fitsOccupied(demand));
 }
 /**
  * The cars whose road stays installed this tick, player first, with that road pinned; null when the player has none.
  * The player's stopping distance always comes first: while the whole request does not fit in memory, the car farthest
  * along the road is released (it goes on without a physical body), until the player's road and the cars around it fit.
  */
 private planHandoffBodies(pilot:WorldStreamingPilot,player:ReturnType<WorldRoute['project']>,grip:number){
  this.handoffReleased.clear();
  const all=this.handoffBodies(player);
  const kept=keepFittingBodies(all,bodies=>this.pinHandoffBodies(pilot,bodies,grip),bodies=>pilot.fitsOccupied(fullDriveCoverage(this.route,bodies,grip,0)));
  if(kept&&kept.length<all.length)for(const body of all)if(!kept.includes(body))this.handoffReleased.add(body.id);
  return kept;
 }
 private handoffCanStep(p:ReturnType<WorldRoute['project']>,grip:number):boolean{
  const pilot=this.streamingPilot!, bodies=this.planHandoffBodies(pilot,p,grip);
  if(!bodies){
   this.stopFor('road-unavailable','The road under one of the cars is not loaded, so nobody can drive on. Restore a checkpoint to continue.');
   return false;
  }
  const safeDemand=this.handoffDemand(bodies,grip,0), safe=pilot.readiness(safeDemand);
  if(!safe.ready){
   // An optional prefetch can exceed the tile budget or still be in flight.
   // Request only the stopping envelope. The coordinator shares identical in-flight work.
   this.stopSimulation();
   const here={...safeDemand,velocityMps:0,actorSpans:[]};
   const request=this.requestedHandoff(pilot,safeDemand,safe,here,'required');
   const generation=this.lifecycle;
   const active=()=>generation===this.lifecycle&&this.mode==='driving'&&this.handoffRequest===request;
   const timeout=window.setTimeout(()=>{
    if(!active())return;
    this.stopFor('road-timeout','The road ahead did not finish loading within 15 seconds. Your drive and the race clock are safe. Continue driving tries again. If that does not help, check your connection or restore a checkpoint.');
    this.handoffRequest=null;
   },15000);
   const loading='Loading the road ahead…';
   const notice=window.setTimeout(()=>{if(active())this.ui.toast(loading);},250);
   void request.promise.then(()=>{
    window.clearTimeout(timeout);
    window.clearTimeout(notice);
    if(!active())return;
    this.ui.dismissToast(loading);
    this.handoffRequest=null;
    if(!pilot.readiness(safeDemand).ready){
     this.stopFor('road-unavailable',`Road ahead is unavailable. ${request.error??'It was loaded, but the car could not have driven on it yet.'} Your drive and the race clock are safe. Continue driving tries again, or restore a checkpoint.`,request.error);
    }else if(document.hidden){
     this.pause('Paused when the game lost focus.');
    }else{
     this.startSimulation();
    }
   }).catch(error=>this.fail(error));
   return false;
  }
  const aheadDemand=limitPrefetchToPlayer(this.route,this.handoffDemand(bodies,grip,4),bodies,grip,span=>pilot.hasInstalledCollision(span));
  const viewM=this.renderer.viewDistanceM,fits=(request:NationalDemand)=>pilot.fitsOccupied(request);
  // View follows where the car faces, even when stationary or reversing.
  const viewDirection=this.hopeFinish&&Math.cos(this.vehicle.heading-p.sample.heading)<0?-1:1;
  let demand=this.hopeFinish?viewPrefetch(this.route,hopePreviewPrefetch(this.route,aheadDemand),viewM,fits,viewDirection):aheadDemand;
  // The player stands or drives slowly: the road that the cars, the police and the crews behind wait for, a kilometre back, comes too where it fits.
  const waiting=this.vehicle.speedMps<12?this.physicalAgents.waitingForRoad.slice(0,2):[];
  if(waiting.length&&demand.actorSpans){const wider={...demand,actorSpans:[...demand.actorSpans,...waiting.map(w=>this.roadFor(w.vehicle,w.progressM,grip,JOINING_ROAD_S))]};if(fits(wider))demand=wider;}
  if(!fits(demand))return true;
  const ahead=pilot.readiness(demand);
  // Optional work must always retain the entire current safety window.
  if(!safe.requiredTileIds.every(id=>ahead.requiredTileIds.includes(id)))return true;
  // A ready subset adds no coverage. Let the larger request finish without
  // cancelling its fetch, then allow a smaller request to release old tiles.
  const pending=this.handoffRequest;
  if(ahead.ready&&pending?.inFlight&&ahead.requiredTileIds.every(id=>pending.tileIds.includes(id)))return true;
  // The view was shortened for a car elsewhere on the road: keep what is installed ahead, or it would be fetched again a moment later.
  if(ahead.ready&&pilot.installedBeyond(demand,p.chainage+viewDirection*(viewM+VIEW_STEP_M),viewDirection))return true;
  this.requestedHandoff(pilot,demand,ahead,safeDemand);
  return true;
 }
 private projectHandoffPose(vehicle:Readonly<VehicleState>,progressM:number){
  const projected=this.route.project(vehicle.position.x,vehicle.position.z,progressM,100);
  if(Math.abs(projected.chainage-progressM)>3)throw new Error('Saved position does not meet the requested route station.');
  return projected;
 }
 /** The road under the car for a new or restored drive. When it cannot be had, the game stays usable and the reason is in the error. */
 private async installHandoffPose(progressM:number){
  const loading='Loading the road…',notice=window.setTimeout(()=>this.ui.toast(loading),600);
  try{await this.layHandoffRoad(progressM);}
  catch(error){
   if(this.abort.signal.aborted)throw error;
   this.logbook.event('warning','collision');console.warn('The road under the car could not be loaded',error);
   this.physics.setVehicle(this.vehicle);this.centreOrigin();this.ready=true;
   throw new RoadNotReady(isPassingFailure(error)?'The road could not be downloaded. Check your connection':`The road could not be loaded (${error instanceof Error?error.message:String(error)})`,{cause:error});
  }finally{window.clearTimeout(notice);this.ui.dismissToast(loading);}
 }
 private async layHandoffRoad(progressM:number){
  const pilot=this.streamingPilot!;
  const projected=this.projectHandoffPose(this.vehicle,progressM);
  const grip=weatherGrip(this.campaign.weather), bodies=this.handoffBodies(projected);
  this.ready=false;
  this.physics.releaseVehicle();
  const pending=this.handoffRequest?.promise;
  this.handoffRequest=null;
  // The caller has stopped the clock and removed the other bodies: what is installed of the road there stays, the rest goes.
  const demand=this.handoffDemand(bodies,grip,0);
  pilot.releaseCoverage(demand);
  // Asked for at once: that ends a request for the road where the car was.
  const [result]=await Promise.all([pilot.prepareCoverage(demand),pending]);
  this.abort.signal.throwIfAborted();
  if(!result.ready||!pilot.hasInstalledCollision(sweptCollisionSpan(this.route,this.vehicle,projected)))throw new Error(result.fatalError??'Saved position has no installed road collision.');
  this.physics.setVehicle(this.vehicle);
  this.centreOrigin();
  if(!this.pinHandoffBodies(pilot,this.handoffBodies(projected),grip))throw new Error('Restored road collision is unavailable.');
  this.ready=true;
 }
 /** Put the floating origin beside the car. The race route's own origin is about 290 km from its start, where 32-bit floats only resolve 3 cm.
  * Height counts too: the earth's curve puts Banff 5.4 km below the origin, where a stopped car kept a false fall of 0.2 m/s and was never at rest. */
 private centreOrigin(){
  const at=this.vehicle.position,o=this.physics.origin;
  this.physics.rebase({x:Math.round((at.x-o.x)/256)*256,y:Math.round((at.y-o.y)/256)*256,z:Math.round((at.z-o.z)/256)*256});
  this.renderer.setOrigin(this.physics.origin);
 }
 /** Whether a car has road to stop on, looked at as often as the whole plan. */
 private readonly roadUnderCars=new Map<Readonly<VehicleState>,boolean>();
 /** The road a car needs to have a body. One that is `joining` needs what it covers in the next seconds as well. */
 private roadUnder(state:Readonly<VehicleState>,progressM:number,grip:number,joining=false):boolean{
  if(joining)return this.streamingPilot!.hasInstalledCollision(this.roadFor(state,progressM,grip,JOINING_ROAD_S));
  let has=this.roadUnderCars.get(state);
  if(has===undefined)this.roadUnderCars.set(state,has=this.streamingPilot!.hasInstalledCollision(this.roadFor(state,progressM,grip,1)));
  return has;
 }
 private roadFor(state:Readonly<VehicleState>,progressM:number,grip:number,reactionS:number){
  const at=this.route.project(this.vehicle.position.x,this.vehicle.position.z,this.campaign.progressM,350);
  return bodyCollisionSpan(this.route,{state,projection:this.actorHandoffProjection(state,progressM)},{state:this.vehicle,projection:at},grip,reactionS);
 }
 private handoffPlanIn=0;private handoffPlanFor=-1;
 private step(dt:number){if(this.mode!=='driving'||!this.ready)return;
  this.syncRouteMetadata();this.syncVertical();this.syncRoadScenes();
  // A totalled car plays its crash sequence (slow motion, then a frozen moment), then goes back to the last checkpoint.
  if(this.crash.totalledActive){if(this.crash.advanceTotalled(dt)){this.holdOnMap(this.route.project(this.vehicle.position.x,this.vehicle.position.z,this.campaign.progressM,350).distance,dt);this.physics.step({throttle:0,brake:1,steer:0},{},dt);}return;}
  if(this.crash.totalledFinished){this.finishTotalled();return false;}
  const p=this.route.project(this.vehicle.position.x,this.vehicle.position.z,this.campaign.progressM,350),activeService=activeServicePhases.has(this.vehicle.service.phase);const atStation=this.isAtStation(p);
  // The mobile service's refuelling truck: joins from behind, pulls up beside the car and holds its speed (fictional).
  const truckPartner=advanceSupportTruck(this.vehicle,this.route,p.chainage,p.lateral,this.physicalAgents.obstacles,dt,(x,z,y)=>this.physics.roadHeightAt(x,z,y));
  this.physics.truck.update(this.vehicle);
  const grip=weatherGrip(this.campaign.weather);
  const agentContext={autopilot:this.autopilotOn,startHold:!raceStarted(this.campaign),playerProgressM:this.campaign.progressM,elapsedS:this.campaign.elapsedS,routeMetadata:this.routeMetadata,environment:{grip,precipitation:this.campaign.weather,ambientTemperatureC:this.campaign.weather.temperatureC,windForwardMps:this.campaign.weather.windMps*.3},
   ...(this.route.endsAtHope?{roadChainageAt:this.observedRoadStation}:{}),
   ...(this.movingHandoff?{hasPromotionCoverage:(state:Readonly<VehicleState>,progressM:number,joining?:boolean)=>this.roadUnder(state,progressM,grip,joining)}:{})} satisfies PhysicalAgentContext;
  // The road under everyone is checked and asked for every fourth step (33 ms), and at once when a car gains or loses its body: the
  // spans it holds reach a second's stopping distance ahead, and the shortest of them metres beyond what a car covers meanwhile.
  const plan=this.movingHandoff&&(--this.handoffPlanIn<=0||this.handoffPlanFor!==this.physics.bodyRevision);
  if(plan){this.handoffPlanIn=0;this.roadUnderCars.clear();if(!this.handoffCanStep(p,grip))return false;this.handoffPlanIn=HANDOFF_PLAN_STEPS;this.handoffPlanFor=this.physics.bodyRevision;}
  {const v=this.vehicle,car=getVehicleDefinition(v.definitionId);this.input.setMotion({speedMps:v.speedMps,lateralSpeedMps:v.lateralSpeedMps,yawRate:v.yawRate,wheelbaseM:car.wheelbaseM,maxSteerRad:car.maxSteerRad,tyreGrip:this.steeringGrip>0?this.steeringGrip:car.tyreGrip,steeringHelp:v.assists.steering,frontWeightFraction:car.frontWeightFraction,corneringStiffnessNPerRad:car.corneringStiffnessNPerRad,massKg:car.massKg,totalLoadN:v.wheels.frontLeft.normalLoadN+v.wheels.frontRight.normalLoadN+v.wheels.rearLeft.normalLoadN+v.wheels.rearRight.normalLoadN,stability:v.assists.stability});}const sampled=this.input.sample(dt),pedals=this.fuelStop.holds(this.vehicle,atStation,sampled)?this.direction.hold():this.direction.apply(sampled,this.vehicle.speedMps,dt);let input:VehicleInput={...sampled,...pedals,...this.command,performanceMode:this.performanceMode},assisting=false;this.command={};
  this.worldActors.beforePhysics(this.campaign,agentContext);
  this.physicalAgents.prepare(this.campaign.rivals,agentContext);
  if(this.movingHandoff&&this.handoffPlanFor!==this.physics.bodyRevision&&!this.pinHandoffBodies(this.streamingPilot!,this.handoffBodies(p),grip))throw new Error('Physics actor promotion lost its collision coverage.');
  // Watch mode before GO: the autopilot waits on the grid with everyone else and starts at GO.
  if(this.autopilotOn&&agentContext.startHold)this.autopilot.reset();
  else if(this.autopilotOn){
   // Watch mode: the autopilot's pedals and steering go through the same physics step as the keys'.
   const drive=this.autopilot.step(this.vehicle,this.route,{verge:(m,x,w)=>clearVerge(this.physics,this.route,this.terrain.waterLevelLocal,m,x,w),progressM:this.campaign.progressM,endM:Math.min(this.routeMetadata.lengthM,this.routeMetadata.availableLengthM,this.route.length),elapsedS:this.campaign.elapsedS,grip,obstacles:this.physicalAgents.obstacles,divided:isDividedLaneGraph(this.routeMetadata.trafficLanes),stations:this.fuelStop.stations,supportTruck:true,police:this.worldActors.policeView(this.campaign),autodriveHelp:this.autodriveHelp,...(this.settings.autopilotKmh?{maxMps:this.settings.autopilotKmh/3.6}:{}),money:serviceMoney(this.vehicle,campaignWallet(this.campaign)),...(this.laneClosures?{laneClosures:this.laneClosures}:{})},dt);
   input=drive.input;this.autopilotLast=drive;if(drive.recover)this.resetRequested=true;
   if(drive.notice)this.ui.toast(drive.notice);
   if(drive.cancelService)cancelService(this.vehicle,'Autopilot broke off');
   // As the Support key does: at the pumps if the station has not started the fill, or the mobile support vehicle when nearly dry with no station in reach.
   if(drive.serviceRequest&&requestService(this.vehicle,drive.serviceRequest)){this.audio.playUI('service');this.ui.toast(drive.serviceRequest==='mobile'?`Autopilot: called the ${this.vehicle.service.resource==='electric'?'charging':'refuelling'} truck and holds ${Math.round(SUPPORT_TRUCK.adviseSpeedMps*3.6)} km/h in the slow lane while it ${this.vehicle.service.resource==='electric'?'charges':'refuels'} the car on the move (${fillPriceText(this.vehicle,true)}).`:'Autopilot: asked the station to start the fill.');}
   // As the Repair key does; it keeps the money for a tank.
   if(drive.repair&&!this.repairRefused&&this.repairing!==this.vehicle){const outcome=requestRepair(this.vehicle,campaignWallet(this.campaign),atStation);if(outcome.ok){if(outcome.paid)this.repairing=this.vehicle;this.ui.toast(`Autopilot: ${outcome.message.replace(' Press Repair again to stop.','')}`);}}
   else if(!drive.repair&&this.repairing===this.vehicle&&this.autopilotRepairs)this.repairing=null;
   this.autopilotRepairs=drive.repair;if(!drive.repair)this.repairRefused=false;
  }
  // Flat-out corner assist (settings): the player's held gas eases off just enough for the bend ahead; the steering stays theirs.
  else if(this.settings.cornerAssist){const endM=Math.min(this.routeMetadata.lengthM,this.routeMetadata.availableLengthM,this.route.length);const assist=cornerAssist(this.vehicle,this.route,this.autopilot.racingLine(this.route,getVehicleDefinition(this.vehicle.definitionId)),this.campaign.progressM,endM,grip,input);input=assist.input;assisting=assist.active;}
  // Standing start: nobody moves before GO, whether the player or the autopilot is driving.
  if(this.campaign.checkpointHold){if(this.autopilotOn||sampled.throttle||sampled.brake)delete this.campaign.checkpointHold;else input=heldAtStart(input);}
  if(agentContext.startHold){input=heldAtStart(input);this.direction.reset();this.resetRequested=false;}
  if(this.hopeFinish)input=this.hopeFinish.beforeStep(this.campaign,this.vehicle,p,grip,input,this.physicalAgents.states);
  if(this.repairing===this.vehicle){
   const message=repairTick(this.vehicle,campaignWallet(this.campaign),atStation);
   if(message){this.repairing=null;this.ui.toast(message);}
  }
  const inTunnel=insideTunnel(this.route,p.chainage,p.distance,ROADSIDE_M,this.vehicle.position.y);
  this.autodriveHelp=nextAutodriveHelp(this.autodriveHelp,this.autopilotOn,dt);
  this.holdOnMap(p.distance,dt);
  const offRoad=!this.onRoad(p),budget=serviceBudget(this.vehicle,campaignWallet(this.campaign));this.upkeep.before(this.vehicle);
  this.sceneSolids?.simulate(this.physicalAgents.states);this.physics.parked.nowS=this.campaign.elapsedS;
  const telemetry=this.physics.step(input,{...agentContext.environment,autodriveHelp:this.autodriveHelp,grip:agentContext.environment.grip,rough:offRoad,roadEdge:Math.abs(p.distance-p.sample.width/2)<3?{x:p.sample.x,z:p.sample.z,half:p.sample.width/2,sin:Math.sin(p.sample.heading),cos:Math.cos(p.sample.heading),at:p.chainage}:undefined,gradeRad:Math.atan(p.sample.grade),service:activeService?(this.vehicle.service.mode==='mobile'?truckPartner&&{...truckPartner,...budget}:{partnerPresent:atStation,resource:this.vehicle.service.resource,relativeSpeedMps:0,distanceM:0,atStation,...budget}):undefined},dt,inTunnel);this.drivenThrottle=telemetry?.throttle??null;this.steeringGrip=Number.isFinite((telemetry as {tyreGrip?:number}|undefined)?.tyreGrip)?telemetry.tyreGrip:0;
  this.renderer.inWater=this.physics.inWater;
  if(this.vehicle.brakeTemperatureC<510)this.brakeWarning=false;
  if(!this.brakeWarning&&this.vehicle.brakeTemperatureC>=600){
   this.brakeWarning=true;
   this.ui.toast('Brakes hot. Ease off and use a lower gear.');
  }
  {const news=this.upkeep.after(this.vehicle,campaignWallet(this.campaign));if(news&&!(this.autopilotOn&&this.repairing===this.vehicle))this.ui.toast(news);this.ui.bill=this.upkeep.bill;this.ui.atStation=atStation;}
  this.physicalAgents.finish(this.campaign.rivals,agentContext);
  // HUD: smoothed so a single slipping step does not flash GRIP LIMIT.
  this.driveGripLimited+=((telemetry?.driveGripLimited?1:0)-this.driveGripLimited)*Math.min(1,dt*3);
  this.nitroDriver={held:this.autopilotOn?!!input.nitro:sampled.nitro,throttleHeld:(this.autopilotOn?input:pedals).throttle>0.1,brakeHeld:(this.autopilotOn?input:pedals).brake>=0.05,cornerAssist:assisting,gripLimited:this.driveGripLimited>0.5,throttleKey:this.touch.active?'GAS':keyLabel(this.settings.bindings.throttle)};
  this.worldActors.afterPhysics(this.campaign,agentContext,dt);
  let projected=this.route.project(this.vehicle.position.x,this.vehicle.position.z,this.campaign.progressM,350);
  const impact=this.physics.impactCount!==this.lastImpact;this.lastImpact=this.physics.impactCount;
  if(this.logbook.active){this.logbook.lateral=projected.lateral;this.logbook.width=projected.sample.width;}
  const pulledIn=this.fuelStop.update(this.vehicle,projected,dt);if(pulledIn){this.audio.playUI('service');this.ui.toast(pulledIn);}this.ui.stationHint=(this.autopilotOn?this.autopilotLast?.energyNote:null)??this.fuelStop.hint(this.vehicle,projected.chainage);
  if(impact&&this.physics.lastImpact){const hit=this.physics.lastImpact;this.impactSound(hit);this.crash.impact(hit.deltaVMps,hit.side,hit.position,this.vehicle.heading);}
  const rub=this.physics.scrape;
  if(rub&&rub.elapsedS>this.lastScrapeS+.065||rub&&rub.elapsedS<this.lastScrapeS){this.lastScrapeS=rub.elapsedS;this.crash.scrape(rub.at,rub.side,rub.slideMps,rub.pushMps2,this.vehicle.heading);}
  // Keep GPU/physics floats local without changing global saved metre coordinates.
  let ox=this.vehicle.position.x-this.physics.origin.x,oz=this.vehicle.position.z-this.physics.origin.z;
  if(this.useStreamingPilot&&this.streamingPilot){
   if(this.streamingSeamShiftRunId!==this.campaign.runId){this.streamingSeamShiftRunId=this.campaign.runId;this.streamingSeamShifted=false;}
   if(!this.streamingSeamShifted&&projected.chainage>=this.streamingPilot.seamM+8){
    this.streamingSeamShifted=true;
    const delta={x:Math.round(ox/16)*16,y:Math.round((this.vehicle.position.y-this.physics.origin.y)/16)*16,z:Math.round(oz/16)*16};
    if(delta.x||delta.y||delta.z){this.physics.rebase(delta);this.renderer.setOrigin(this.physics.origin);this.streamingOriginShifts++;ox-=delta.x;oz-=delta.z;}
   }
  }
  if(Math.hypot(ox,oz)>2048){this.physics.rebase({x:Math.round(ox/256)*256,y:Math.round((this.vehicle.position.y-this.physics.origin.y)/256)*256,z:Math.round(oz/256)*256});this.renderer.setOrigin(this.physics.origin);}
  const belowFloor=this.movingHandoff ? this.physics.belowStreamedFloor(this.vehicle.position.y)
   : this.vehicle.position.y<this.terrain.waterLevelLocal-3;
  const energy=consumedEnergyMj(this.vehicle);
  const recovery=this.vehicle.destroyed?null:this.resetRequested?'Back on the road.':this.physics.sunk?'Car submerged. Back on the road.':belowFloor?'No terrain beneath the car. Back on the road.':this.physics.playerRolledOver?'The car was righted and put back on the road.':null;
  this.resetRequested=false;
  // Recovery still consumes a fixed tick. A reset cannot cross a checkpoint or finish line.
  const recovered=!!recovery&&this.campaign.status==='racing'&&this.recoverToRoad(projected);
  if(recovered){
   this.direction.reset();this.lastImpact=this.physics.impactCount;
   projected=this.route.project(this.vehicle.position.x,this.vehicle.position.z,this.campaign.progressM,50);
   this.logbook.event('reset',projected.chainage);
   this.ui.toast(recovery+(this.touch.active?' Tap ↻ any time to do this.':' Press '+keyLabel(this.settings.bindings.reset)+' any time to do this.'));
  }
  const progressM=recovered?this.campaign.progressM:this.observedRoadStation(this.vehicle.position,projected);
  const beforeImpactClock=this.campaign.elapsedS;
  stepCampaign(this.campaign,dt,{progressM,progressStepM:plausibleProgressStep(this.route,this.campaign.progressM,projected.lateral,this.vehicle.speedMps,dt),speedMps:this.vehicle.speedMps,distanceDeltaM:this.vehicle.distanceM-this.lastDistance,damage:this.vehicle.destroyed?1:this.vehicle.damage.structure,totalled:this.vehicle.destroyed,energyUsed:Math.max(0,energy-this.lastEnergy),energyFraction:getVehicleDefinition(this.vehicle.definitionId).propulsion==='electric'?this.vehicle.batteryKwh/getVehicleDefinition(this.vehicle.definitionId).batteryCapacityKwh:this.vehicle.fuelL/getVehicleDefinition(this.vehicle.definitionId).fuelCapacityL,drivingEvent:this.worldActors.drivingEvent,impactAtFault:!impact||this.physics.lastImpact?.atFault===true,collisionSeverity:impact?Math.min(1,(this.physics.lastImpact?.deltaVMps??0)/25):0,onRoad:this.onRoad(projected),serviceActive:activeService,nearbyPursuers:this.worldActors.nearbyPursuers,raceIncident:this.worldActors.observedRaceIncident,failingToStop:this.worldActors.failingToStop,seenByPolice:this.worldActors.seenByPolice,witness:this.worldActors.witness,wrongWay:this.wrongWay(projected),collisionWith:impact?collisionTarget(this.physics.lastImpact?.otherActorId):undefined},{...this.routeMetadata,physicalRivalIds:this.physicalAgents.physicalRivalIds,managedTrafficIds:this.worldActors.managedTrafficIds});
  if(impact&&this.physics.lastImpact&&this.campaign.elapsedS>beforeImpactClock){
   const hit=this.physics.lastImpact;
   if(Number.isFinite(hit.deltaVMps)&&hit.deltaVMps>=IMPACT_MIN_DELTA_V_MPS&&!this.recorder.noteImpact({timeS:this.campaign.elapsedS,deltaVMps:Math.min(1000,hit.deltaVMps),side:hit.side}))console.warn('Replay impact cue could not be retained');
  }
  this.physicalAgents.synchronizeFar(this.campaign.rivals);
  this.announceWanted();
  if(this.worldActors.speedNotice)this.ui.toast(this.worldActors.speedNotice);
  this.lastDistance=this.vehicle.distanceM;this.lastEnergy=energy;
  // Reached in the air or sideways off the road, a checkpoint is kept as soon as the car is somewhere safe to come back to.
  if(drainCheckpointEvents(this.campaign).length)this.checkpointDue=true;
  if(this.checkpointDue&&this.canSave()){this.checkpointDue=false;this.checkpoint=this.snapshot();void this.persist(this.checkpoint).catch(e=>this.ui.toast(e instanceof SaveError?`Not saved. ${e.message}`:String(e)));}
  const needsRecovery=this.campaign.status==='restart-required';
  if(this.hopeFinish?.afterStep(this.campaign,this.vehicle,recovered?projected:p,projected,this.physicalAgents.physicalRivalIds)){
   this.recordReplayFrame(input,true);
   this.pause();
   // A free drive has no result, but it arrived too: Continue comes back to it here.
   void this.persist().catch(error=>this.ui.toast(`Result could not be saved. The previous save is preserved. ${String(error)}`));
   return;
  }
  if(!needsRecovery&&this.campaign.status==='restart-required'){this.recordReplayFrame(input,true);this.pause(this.campaign.story.objective);return;}
  // Totalled is the only damage outcome that resets the run (src/vehicles/totalled.ts); being caught is a separate rule.
  if(this.campaign.status==='restart-required'&&this.campaign.pursuit.stage!=='caught'&&this.vehicle.destroyed){this.recordReplayFrame(input,true);this.crash.startTotalled(this.physics.lastImpact?.totalled??'accumulated-damage');this.foreseeCheckpoint();this.audio.playUI('error');return;}
  if(this.campaign.status==='restart-required'){this.recordReplayFrame(input,true);this.pause(this.campaign.pursuit.stage==='caught'?stoppedBy(this.campaign.pursuit.wanted?.total??0)+' Restore the last checkpoint to continue.':'Your vehicle needs recovery. Restore the last checkpoint to continue.');return;}
  if(this.campaign.status==='coverage-end'||(!this.routeMetadata.complete&&projected.chainage>=this.routeMetadata.availableLengthM-8)){this.campaign.status='coverage-end';this.recordReplayFrame(input,true);this.pause('You reached the end of the verified development section. The full Canada route is not yet packaged. Your progress is preserved.');return;}
  if(this.recorder.shouldRecord(this.campaign.elapsedS))this.recordReplayFrame(input);
 }
 private holdOnMap(roadDistanceM:number,dt:number){
  const edge=this.mapEdge?.at(this.vehicle.position,roadDistanceM)??null;this.nearEdge=edge!==null;
  if(edge)this.physics.limitSpeedAlong({x:-edge.toward.x,z:-edge.toward.z},speed=>outwardSpeedAtEdge(speed,edge.roomM,dt));
 }
 private damageTime=-10;
 private damageSeen='';
 private warnedCrewReplayRebase=false;
 private beforeReplayDamage?:import('../race/surroundings').Surroundings;
 // undefined: new recording; null: no recorded roadside damage; number: last applied snapshot.
 private damageCursor:number|null|undefined;
 private recordReplayFrame(input:VehicleInput,terminal=false){
  const pose=(id:string,vehicle:VehicleState):ReplayVehicle=>({id,carId:vehicle.definitionId,x:vehicle.position.x,y:vehicle.position.y,z:vehicle.position.z,heading:vehicle.heading,speedMps:vehicle.speedMps,steer:vehicle.steeringAngleRad,wheelAngle:vehicle.wheels.frontLeft.angleRad,damage:vehicle.damage.body,paint:vehicle.cosmetics.paint,presentation:captureVehiclePresentation(vehicle),...recordRoadFilm(vehicle.film),...replayDestruction(vehicle),...(vehicle.rotation?{rotation:{...vehicle.rotation}}:{}),wheels:Object.fromEntries(Object.entries(vehicle.wheels).map(([key,wheel])=>[key,{angleRad:wheel.angleRad,compressionM:wheel.compressionM,angularSpeedRad:wheel.angularSpeedRad}])),velocity:vehicleAudioVelocity(vehicle),sound:vehicleSound(vehicle,id==='player'?input.throttle:undefined),...(id==='player'?{wheelSound:captureWheelSound(vehicle.wheels)}:{})});
  const rivals=this.campaign.rivals.filter(rival=>this.physicalAgents.states.has(rival.id)&&Math.abs(rival.progressM-this.campaign.progressM)<600&&rival.status!=='queued').map(rival=>pose(rival.id,rival.vehicle));
  const crewPictures=this.renderer.replayCrewPresentation?.(this.campaign.runId,this.campaign.elapsedS);
  const actors=this.worldActors.replayVehicles().map(recorded=>{
   const state=this.physicalAgents.states.get(recorded.id),actor=this.worldActors.scene.ground.get(recorded.id);
   const recovery=actor?recoveryCue(actor,this.worldActors.scene.ground):undefined;
   const brief=state?{...briefRecord(recorded,state,!!actor?.crew),...(recorded.actorKind==='police'?{sound:vehicleSound(state)}:{})}:recorded;
   const crew=crewPictures?.get(recorded.id),crewVisual=crew&&rebasePresentedCrew(crew,{position:{x:brief.x,y:brief.y,z:brief.z},heading:brief.heading});
   if(crew&&!crewVisual&&!this.warnedCrewReplayRebase){this.warnedCrewReplayRebase=true;console.warn('A rendered roadside crew exceeded replay pose bounds after rebasing');}
   return recovery||crewVisual?{...brief,...(recovery?{recovery}:{}),...(crewVisual?{crewVisual}:{})}:brief;
  });
  // Outside this window LaneClosures uses the default indication. Only store non-default states.
  const roadSignals=this.laneClosures?.scenes.filter(s=>s.shared&&Math.abs(s.closedFromM-this.campaign.progressM)<=6000)
   .map(s=>({id:s.id,...this.sceneSignals(s)})).filter(s=>!s.ours||s.theirs);
  const t=this.campaign.elapsedS;
  const surroundings=terminal||t-this.damageTime>=2||t<this.damageTime?this.newDamage(this.damageTime=t):undefined;
  this.recorder.record({...(loads.size?{cargo:[...loads]}:{}),...(surroundings?{surroundings}:{}),timeS:this.campaign.elapsedS,worldUtcMs:this.campaign.worldUtcMs,progressM:this.campaign.progressM,pursuitHeat:this.campaign.pursuit.heat,...(this.physics.inWater?{waterContact:true as const}:{}),weather:this.campaign.weather,season:drawnSeason(this.campaign),...(this.campaign.seasonNow?{seasonNow:this.campaign.seasonNow}:{}),...(isChristmas(this.campaign)?{scenery:'christmas' as const}:{}),...(this.campaign.timeOfDay?{skyUtcMs:skyUtcMs(this.campaign)}:{}),...(this.campaign.roadScenes?{roadScenes:this.campaign.roadScenes}:{}),...(this.campaign.roadScenes&&roadSignals?.length?{roadSignals}:{}),...(this.campaign.worldActors?.strip?{strip:(({x,y,z,heading})=>({x,y,z,heading}))(this.campaign.worldActors.strip)}:{}),events:this.campaign.director.active?[this.campaign.director.active.id]:[],vehicles:[pose('player',this.vehicle),...rivals,...actors],aircraft:this.worldActors.replayAircraft()},terminal);
 }
 /** What lies broken around the car, if that has changed since it was last recorded. */
 private newDamage(t:number){
  const found=this.physics.surroundings(t,true),{at:_,...what}=found,seen=JSON.stringify(what);
  if(seen===this.damageSeen)return;
  this.damageSeen=seen;return found;
 }
 private verticalUp:Vec3|null=null;
 private readonly frameCallback=(now:number)=>this.tick(now)
 private catchupSteps=0
 private catchupCpu=0
 private catchupDropped=0
 private advanceDrive(now:number,budget:number){
  const clock=this.clock,before=clock.totalSteps,dropped=clock.droppedMs
  this.stepDeadline=now+budget
  const debt=clock.advance(now,this.stepDue)
  if(clock.droppedMs>dropped||debt>=1){
   this.catchupCpu+=performance.now()-now;this.catchupSteps+=clock.totalSteps-before
   this.catchupDropped+=clock.droppedMs-dropped
  }
 }
 private stepDeadline=0
 private readonly stepDue=()=>performance.now()>=this.stepDeadline
 private tick(now:number){if(!this.running)return;this.frame=requestAnimationFrame(this.frameCallback);const frameMs=this.lastFrame?now-this.lastFrame:16.67;this.lastFrame=now;if(!this.ready||this.profileBusy||this.rendererNeedsRecovery)return;
  const trace:FrameTrace|undefined=this.diagnosticEnabled?{atMs:performance.now(),rafIntervalMs:frameMs,mode:this.mode,clockMs:0,updateMs:0,audioMs:0,drawMs:0,hudMs:0,totalMs:0}:this.logbook.active?this.recordingTrace:undefined;
  if(trace===this.recordingTrace)trace.atMs=performance.now();
  let measuredAt=trace?.atMs??0;
  const measure=(phase:'updateMs'|'audioMs'|'drawMs'|'hudMs')=>{if(trace){const time=performance.now();trace[phase]=time-measuredAt;measuredAt=time;}};
  const startedMs=performance.now();let partMs=startedMs;const timed=(what:string)=>{const time=performance.now();this.stopLog.did(what,partMs,time);partMs=time;};this.stopLog.alive(startedMs);
  try{this.presentationObserved(now);if(trace){trace.clockMs=this.pendingSimulationCpuMs;this.pendingSimulationCpuMs=0;}const dt=Math.min(.1,frameMs/1000);
   // Step up to the present before drawing it: a timer alone runs out of phase with the display, so some frames had no new step to show.
   // The graphics device has taken no frame for a while: the car waits for the picture rather than driving unseen.
   if(this.presentationLive()&&performance.now()-this.lastDrawnMs>MAX_UNSEEN_MS)this.clock.hold(performance.now());
   if(this.presentationLive()){const at=performance.now(),slice=simulationSliceMs(frameMs);this.advanceDrive(at,slice);this.simulationRate.sample(at,this.clock.totalSteps);}timed(WORK.step);
   if(trace){const end=performance.now();trace.clockMs+=end-measuredAt;measuredAt=end;}
   if(this.mode==='replay'&&this.replay){const end=this.replay.frames.at(-1)!.timeS,at=this.replayPlaying?Math.min(end,this.replayTime+dt):this.replayTime;const shown=this.renderReplay(dt,at);if(shown&&this.replayPlaying&&this.replayTime>=end){this.replayPlaying=false;const tail=this.replayLastImpactS!==null&&end-this.replayLastImpactS<=.6;void (tail?this.audio.finishReplayImpact():this.audio.pause()).catch(error=>console.warn('Audio pause failed',error));}}else{if(this.mode==='driving'){const view=this.crash.view(this.campaign.paused?0:dt);this.renderer.setCrash(view,this.crash.drainBursts());this.ui.crashBanner(view.message);}
    const live=this.presentationLive(),visual=live?this.drivePresentation.sample(now,this.clock.stepSeconds,this.vehicle):this.vehicle;this.renderer.setPresenter(live?this.drivePresentation:null);
    if(this.mode!=='driving')this.syncVertical();
    this.renderer.garageView=this.mode==='menu'&&this.ui.modal==='garage';
    this.renderer.update(visual,this.campaign,live?Math.min(.1,this.drivePresentation.frameSeconds):dt,visual.rotation??this.physics.body.rotation());
   }measure('updateMs');timed(WORK.update);
   if(this.mode==='driving'&&!this.campaign.paused){const def=getVehicleDefinition(this.vehicle.definitionId),sound=vehicleSound(this.vehicle,this.drivenThrottle??this.input.sample(0).throttle),scene=this.audioScenes.live(this.campaign.elapsedS,this.audioListener(),this.physicalAgents.states,this.worldActors.scene);this.audio.update({speedMps:this.vehicle.speedMps,rpm:sound.rpm,redline:def.redlineRpm,throttle:sound.load,slip:sound.slip,nitro:sound.nitro,electric:def.propulsion==='electric',cylinders:def.cylinders,hybrid:def.propulsion==='hybrid',singleSpeed:def.gearRatios.length===1,crackle:def.turbocharged&&def.cylinders>=8,turbo:def.turbocharged?sound.turbo:0,gear:sound.gear,rain:rainOf(this.campaign),pursuit:this.campaign.pursuit.heat/100,cockpit:this.renderer.cameraMode==='cockpit',scrape:this.physics.scrape&&this.vehicle.elapsedS-this.physics.scrape.elapsedS<.1?this.physics.scrape:null,...roadAudio(this.route,this.campaign.progressM,this.vehicle.position,def,this.campaign,this.renderer.world.trainM,this.vehicle.wheels),timeS:this.campaign.elapsedS},scene);this.audio.response?.(this.campaign,this.vehicle);this.audioCaptions(scene);}
   measure('audioMs');timed(WORK.sound);this.pace.observe(frameMs,typeof screen==='undefined'?undefined:screen);const waitingReplay=this.mode==='replay'&&(this.replayExiting||!this.replayRoadIsReady);if(waitingReplay)this.lastRender=0;else if(this.pace.due(now-this.lastRender,this.settings.targetFps)){const presentedFrameMs=this.lastRender?now-this.lastRender:null;if(this.renderer.render(presentedFrameMs??frameMs,this.pace.wantedFps(this.settings.targetFps),startedMs,this.mode==='driving'?{busy:this.processorBusy.take(startedMs),rate:this.simulationRate.recent}:null)!==false){this.lastRender=now;this.lastDrawnMs=performance.now();if(this.mode==='driving'&&!this.campaign.paused&&presentedFrameMs!==null){this.metrics.push(presentedFrameMs);if(this.metrics.length>7200)this.metrics.shift();}}if(this.levelChanged&&this.presentationLive()){const at=performance.now();this.clock.drop(at,0);this.lastPresentationRafMs=null;this.lastPresentationSeenMs=at;}this.levelChanged=false;}measure('drawMs');timed(WORK.draw);
   if(this.mode==='driving')this.ui.hudUpdate(this.vehicle,this.campaign,this.performanceMode,now,this.direction.reverse,this.nitroDriver,this.repairing===this.vehicle);
   this.ui.edgeWarning(this.mode==='driving'&&this.nearEdge?`Edge of the map. Turn back, or ${this.touch.active?'tap ↻':`press ${keyLabel(this.settings.bindings.reset)}`} to return to the road.`:null);
   this.countdown.present(this.mode==='driving'?this.campaign:null,this.ui,this.audio);
   measure('hudMs');timed(WORK.hud);
  }catch(e){this.fail(e);}finally{this.processorBusy.add(performance.now()-startedMs);if(trace){trace.totalMs=performance.now()-trace.atMs;if(this.diagnosticEnabled){this.frameTrace.push(trace);if(this.frameTrace.length>64)this.frameTrace.shift();}
   if(this.catchupCpu||this.catchupDropped){
    if(this.logbook.active)this.logbook.event('catch-up',{cpuMs:this.catchupCpu,steps:this.catchupSteps,droppedMs:this.catchupDropped})
    this.catchupSteps=this.catchupCpu=this.catchupDropped=0
   }
   if(this.logbook.active&&this.lastRender===now&&this.presentationLive()){
    try{this.logbook.sample(trace,this.renderer,this.campaign,this.vehicle.speedMps,this.settings,this.pace.screenHz,RELEASE_ID);}
    catch{this.logbook.toggle(false);this.ui.toast('Diagnostics stopped.');}
   }}}
 }
 private audioListener(recorded?:ReplayVehicle):AudioListenerPose {
  const camera=this.renderer.scene?.activeCamera,pose=camera?cameraAudioPose(camera):undefined,position=pose?.position;
  return{position:position?{x:position.x+this.physics.origin.x,y:position.y+this.physics.origin.y,z:position.z+this.physics.origin.z}:recorded?{x:recorded.x,y:recorded.y,z:recorded.z}:{...this.vehicle.position},velocity:recorded?replayVehicleVelocity(recorded):vehicleAudioVelocity(this.vehicle),heading:pose?.heading??recorded?.heading??this.vehicle.heading,cockpit:this.renderer.cameraMode==='cockpit'};
 }
 private impactSound(impact:{deltaVMps:number;side:ImpactSide}){
  // The words are for whoever does not hear it, so they do not wait for the sound.
  this.logbook.event('impact',impact.deltaVMps);
  this.audio.playImpact(impact.deltaVMps,impact.side,this.renderer.cameraMode==='cockpit');
  if(this.settings.audioCaptions&&impact.deltaVMps>=4&&this.campaign.elapsedS>=this.nextAudioCaptionS){this.ui.toast(`[Sound] ${impactCaption(impact.side)}`);this.nextAudioCaptionS=this.campaign.elapsedS+3;}
 }
 private audioCaptions(scene:SpatialAudioScene){
  if(!this.settings.audioCaptions)return;
  const messages=selectSpatialSources(scene,new Set()).filter(item=>(item.source.siren||item.source.kind==='helicopter')&&item.mix.attenuation>.003).slice(0,2).map(item=>`${item.source.siren?'Fictional siren':'Aircraft'} ${item.mix.pan<-.25?'to the left':item.mix.pan>.25?'to the right':'nearby'}`),caption=messages.join(' · ');
  if(!caption){this.lastAudioCaption='';return;}
  if(caption!==this.lastAudioCaption&&scene.timeS>=this.nextAudioCaptionS){this.ui.toast(`[Sound] ${caption}`);this.lastAudioCaption=caption;this.nextAudioCaptionS=scene.timeS+5;}
 }
 private replayRoad:{key:string;promise:Promise<void>}|null=null;private replayRoadIsReady=true;private replayRoadFailure:{key:string;atMs:number}|null=null;
 /** Loads the road under a replayed car: a recording reaches back several kilometres, farther than the drive keeps road. The simulation is stopped meanwhile. */
 private loadReplayRoad(progressM:number,speedMps:number):Promise<void>{
  const pilot=this.streamingPilot;if(!this.movingHandoff||!pilot){this.replayRoadIsReady=true;return Promise.resolve();}
  // Replay imports allow centimetre rounding at the finish. Collision requests still require an exact in-range station.
  const chainage=Math.min(this.route.length,Math.max(0,progressM));
  const span=(aheadM:number)=>({startChainage:Math.max(0,chainage-300),endChainage:Math.min(this.route.length,chainage+aheadM)});
  let demand:NationalDemand={chainage,velocityMps:0,latencySeconds:0,brakingDecelerationMps2:2,actorSpans:[span(600+Math.abs(speedMps)*5)]};
  if(!pilot.fitsOccupied(demand))demand={...demand,actorSpans:[span(300)]};
  const coverage=pilot.readiness(demand),key=coverage.requiredTileIds.join(':');this.replayRoadIsReady=coverage.ready;
  if(coverage.ready)this.replayRoadFailure=null;
  if(this.replayRoad?.key===key)return this.replayRoad.promise;
  // The delay suppresses repeated frames, not a new deliberate scrub or a live prefetch supersession.
  if(!coverage.ready&&!this.replayRoad&&!this.handoffRequest?.inFlight&&this.replayRoadFailure?.key===key&&performance.now()-this.replayRoadFailure.atMs<HANDOFF_RETRY_MS)return Promise.resolve();
  // A different pending generation (including a gameplay prefetch) may
  // evict the road we just scrubbed back to.
  // Ask the coordinator to pin the newest demand, even if it is already installed.
  if(coverage.ready&&!this.replayRoad&&!this.handoffRequest?.inFlight)return Promise.resolve();
  pilot.setOccupiedCollisionSpans([]);this.handoffRequest=null;
  const request={key,promise:Promise.resolve()};this.replayRoad=request;
  const failed=(error:unknown)=>{if(this.replayRoad!==request)return;this.replayRoadFailure={key,atMs:performance.now()};this.logbook.event('warning','replay');console.warn('Replay road could not be loaded',error);};
  request.promise=pilot.prepareCoverage(demand).then(result=>{if(this.replayRoad!==request)return;if(result?.ready===false)failed(new Error(result.fatalError??'Replay road collision is not ready.'));else this.replayRoadFailure=null;},failed).finally(()=>{if(this.replayRoad===request)this.replayRoad=null;});
  return request.promise;
 }
 /** Puts the paused drive's own road back after a replay. */
 private async restoreDriveRoad(){
  const pilot=this.streamingPilot;if(!this.movingHandoff||!pilot)return;
  if(this.replayRoad)await this.replayRoad.promise;
  const p=this.route.project(this.vehicle.position.x,this.vehicle.position.z,this.campaign.progressM,350),grip=weatherGrip(this.campaign.weather);
  if(this.pinHandoffBodies(pilot,this.handoffBodies(p),grip))return;
  this.ui.toast('Loading the road for your drive…');
  // The other cars' road first; if it no longer fits with the player's, the player's comes back alone.
  const spans=[{state:this.vehicle,projection:p},...[...this.physicalAgents.states].map(([id,state])=>({state,projection:this.actorHandoffProjection(state,this.physicalAgents.getPhysicalProgress(id))}))];
  const demand=driveCoverage(this.route,spans,grip,0,request=>pilot.fitsOccupied(request));
  try{await pilot.prepareCoverage(demand);}catch(error){console.warn('Road for the paused drive could not be loaded',error);}
  this.pinHandoffBodies(pilot,this.handoffBodies(p),grip);
 }
 private renderReplay(dt:number,at=this.replayTime):boolean{
  // The last replay image can stay on screen while the live drive's road returns.
  // Do not issue another replay coverage request or mutate its surroundings.
  if(this.replayExiting)return false;
  const frame=sampleReplay(this.replay!,at);if(!frame)return false;
  const player=frame.vehicles.find(v=>v.id==='player');if(!player)return false;
  void this.loadReplayRoad(frame.progressM,player.speedMps);
  // Keep the previous complete frame and its time while the required road is
  // arriving. Playback advances only on a drawable frame, never into a hole.
  if(!this.replayRoadIsReady){this.audio.setPlaybackHold(true);const output=document.querySelector('#replay-time');if(output&&output.textContent!=='Loading road…')output.textContent='Loading road…';return false;}
  const previousReplayTime=this.replayTime;this.replayTime=at;
  const vehicle=replayVehicleState(player);
  const campaign={...this.campaign,elapsedS:frame.timeS,worldUtcMs:frame.worldUtcMs,weather:frame.weather,progressM:frame.progressM,season:frame.season??'summer',scenery:frame.scenery,sceneryNow:undefined,seasonNow:frame.seasonNow,roadScenes:frame.roadScenes,timeOfDay:frame.skyUtcMs===undefined?undefined:{mode:'day' as const,utcMs:frame.skyUtcMs,atS:frame.timeS}};
  const damage=frame.surroundings,damageAt=damage?.at??null;
  if(damageAt!==this.damageCursor){
   this.beforeReplayDamage??=this.physics.surroundings(this.campaign.elapsedS);
   this.sceneSolids?.prepareRestore(frame.roadScenes);
   this.physics.restoreSurroundings(damage,true);
   this.sceneSolids?.update(frame.roadScenes,frame.progressM);this.damageCursor=damageAt;
  }
  this.renderer.setReplayFrame(frame);this.renderer.update(vehicle,campaign,dt,player.rotation);
  this.audio.setPlaybackHold(false);
  if(this.replayPlaying){const def=getVehicleDefinition(player.carId),sound=replayVehicleSound(player),scene=this.audioScenes.replay(frame,this.audioListener(player));
   for(const hit of replayImpactsBetween(this.replay!,previousReplayTime,at)){
    if(this.audio.playImpact(hit.deltaVMps,hit.side,this.renderer.cameraMode==='cockpit'))this.replayLastImpactS=hit.timeS;
    if(this.settings.audioCaptions&&hit.deltaVMps>=4&&hit.timeS>=this.nextAudioCaptionS){this.ui.toast(`[Sound] ${impactCaption(hit.side)}`);this.nextAudioCaptionS=hit.timeS+3;}
   }
   this.audio.update({speedMps:player.speedMps,rpm:sound.rpm,redline:def.redlineRpm,throttle:sound.load,slip:sound.slip,nitro:sound.nitro,electric:def.propulsion==='electric',cylinders:def.cylinders,hybrid:def.propulsion==='hybrid',singleSpeed:def.gearRatios.length===1,crackle:def.turbocharged&&def.cylinders>=8,turbo:def.turbocharged?sound.turbo:0,gear:sound.gear,rain:rainOf(campaign),pursuit:(frame.pursuitHeat??0)/100,cockpit:this.renderer.cameraMode==='cockpit',...roadAudio(this.route,frame.progressM,player,def,campaign,this.renderer.world.trainM,player.wheelSound?vehicle.wheels:undefined),timeS:frame.timeS},scene);this.audioCaptions(scene);}
  const slider=document.querySelector<HTMLInputElement>('#replay-cursor');if(slider)slider.value=String(this.replayTime);
  const output=document.querySelector('#replay-time');if(output)output.textContent=duration(this.replayTime);return true;
 }
 private restoreReplayVisual(){
  if(this.beforeReplayDamage){
   this.sceneSolids?.prepareRestore(this.campaign.roadScenes);
   this.physics.restoreSurroundings(this.beforeReplayDamage,true);this.syncRoadScenes();this.beforeReplayDamage=undefined;this.damageCursor=undefined}
  if(this.replayVisualCarId&&this.replayVisualCarId!==this.vehicle.definitionId)this.renderer.setCar(getVehicleDefinition(this.vehicle.definitionId));this.replayVisualCarId=null;}
 private async openReplay(data:ReplayData){
  if(this.replayExiting)return false;
  const playerId=data.frames[0]?.vehicles.find(v=>v.id==='player')?.carId;
  if(data.frames.length<2||!playerId||!VEHICLES.some(def=>def.id===playerId))throw new Error('Replay needs at least two frames with a supported player car.');
  const identities=new Map<string,string>();
  for(const frame of data.frames){
   if(frame.vehicles.find(v=>v.id==='player')?.carId!==playerId)throw new Error('Replay player identity changes between frames.');
   if(frame.progressM<0||frame.progressM>this.route.length+.01)throw new Error('Replay progress is outside this world dataset.');
   for(const vehicle of frame.vehicles){getVehicleDefinition(vehicle.carId);const prior=identities.get(vehicle.id);if(prior&&prior!==vehicle.carId)throw new Error('Replay vehicle identity changes between frames.');identities.set(vehicle.id,vehicle.carId);}
  }
  const generation=++this.lifecycle;this.clearTransientInput();this.replayPlaying=false;this.stopSimulation();this.input.setEnabled(false);setPaused(this.campaign,true);await this.audio.pause();if(generation!==this.lifecycle)return false;
  this.replayRoadFailure=null;await this.loadReplayRoad(data.frames[0]!.progressM,0);if(generation!==this.lifecycle)return false;
  const currentVisual=this.replayVisualCarId??this.vehicle.definitionId;if(currentVisual!==playerId)this.renderer.setCar(getVehicleDefinition(playerId));this.replayVisualCarId=playerId;
  this.damageCursor=undefined; // another file may use the same snapshot times
  this.renderer.resetReplayCrashEffects?.();
  this.replayLastImpactS=null;this.replay=data;this.mode='replay';this.ui.setMode('replay');this.renderer.setCamera('replay');this.audioScenes?.reset();this.lastAudioCaption='';this.nextAudioCaptionS=0;
  this.replayTime=data.frames[0]!.timeS;this.ui.replay(this.replayTime,data.frames.at(-1)!.timeS,this.replayTime);this.renderReplay(0);return true;
 }
 private simulationInterrupted(){this.stallFrameTrace=this.frameTrace.slice(-32);if(this.diagnosticEnabled)this.stallContext={lastRafMs:this.lastPresentationRafMs,lastSeenMs:this.lastPresentationSeenMs,simulationCallbackMs:this.pendingSimulationCpuMs,recentCallbacks:[...this.simulationTrace],submission:this.renderer.frameSubmissionDiagnostics()};
  const stall=this.clock.lastStall!,told=()=>{
   const freeze=this.stopLog.freeze(stall.previousMs,stall.nowMs,stall.source);
   return this.report('freeze',freezeText(freeze),undefined,factLines({Froze:`${Math.round(stall.elapsedMs)} ms, noticed by ${stall.source}; the page itself stood still for ${Math.round(freeze.blockedMs)} ms of it`,'Longest task the browser saw in it':freeze.longTaskMs?`${Math.round(freeze.longTaskMs)} ms`:null,'Shaders built in it':freeze.shaders}));
  };
  const report=told();this.pause(report.text,report);
  // The browser says a moment later what held the page up.
  window.clearTimeout(this.stallReportTimer);this.stallReportTimer=window.setTimeout(()=>{this.stallReportTimer=0;if(this.abort.signal.aborted||this.stopped!==report||this.mode!=='paused')return;const more=told();this.stopped=more;this.logbook.event('stop',more.details);this.pauseReason=more.text;if(this.ui.modal==='pause')this.showPause();},LATER_MS);
 }
 /** Pauses the drive and says why, with the details for the pause menu. */
 private stopFor(kind:StopKind,text:string,error?:unknown,more:readonly string[]=[]){this.pause(text,this.report(kind,text,error,more));}
 private report(kind:StopKind,text:string,error?:unknown,more:readonly string[]=[]):StopReport{let facts:string[];try{facts=this.stopFacts();}catch(failure){facts=[`The state of the drive could not be read: ${String(failure)}`];}return stopReport(kind,text,more,facts,errorLines(error));}
 /** Where the drive was and what it ran on. Nothing here says who is playing. */
 private stopFacts():string[]{
  const {campaign,vehicle,settings}=this,graphics=this.renderer?.diagnostics(),road=this.streamingPilot?.diagnostics(campaign.progressM),request=this.handoffRequest,percent=(share:number)=>`${Math.round(share*100)}%`;
  return [...factLines({
   Drive:`${isRace(campaign)?'Race':'Freeplay'}, ${campaign.elapsedS.toFixed(1)} s in, km ${(campaign.progressM/1000).toFixed(2)}, ${Math.round(vehicle.speedMps*3.6)} km/h, ${vehicle.definitionId}${this.autopilotOn?', autopilot driving':''}${campaign.jumps?`, ${campaign.jumps} map jump${campaign.jumps>1?'s':''}`:''}`,
   'Other cars near':this.physicalAgents?.states.size,View:this.renderer?.cameraMode,
   Graphics:graphics&&`${settings.quality}${graphics.autoTier===null||graphics.autoTier===undefined?'':` (now ${graphics.autoTier})`}, ${graphics.width} x ${graphics.height}, scale ${percent(graphics.scale)}, ${graphics.api}, ${graphics.drawCalls} draw calls, ${graphics.meshes} meshes`,
   'Render distance':this.renderer?.viewDistanceM&&`${this.renderer.viewDistanceM} m`,'Graphics card':this.renderer?.graphicsCard,'WebGPU not used because':this.renderer?.fallbackReason,
   'Shaders built since the page opened':this.renderer?.shadersBuilt,
   'Recording of diagnostics':this.logbook.active?'on':'off',
   'Speed of the drive':`${percent(this.simulationRate.recent)} of real time lately, ${this.clock.hitches} short hitches, ${this.clock.stalls} freezes`,
   Road:road&&`${road.ids.length} pieces in place${road.workshop?`, ${road.workshop.waiting} being prepared (${road.workshop.state})`:''}`,
   'Road asked for':request&&`${request.tileIds.join(', ')}${request.inFlight?', on its way':''}${request.error?`, failed: ${request.error}`:''}`,
  }),...this.stopLog.lines(performance.now())];
 }
 /** The poses of this step, for frames drawn between steps (drive-presentation.ts). */
 private recordPresentation(dt:number){
  const view=this.drivePresentation;view.record(this.vehicle,dt,this.physicalAgents?.states);
  const truck=this.vehicle.service.truck;if(truck)view.recordPose('support-truck',truck);
  const air=this.worldActors?.scene.helicopter;if(air)view.recordPose('air:'+air.id,{...air.position,heading:air.heading});
 }
 private startSimulation(){
  this.stopSimulation();this.handoffPlanIn=0;this.stallFrameTrace=null;this.stallContext=null;this.simulationTrace.length=0;this.clock.resume();const started=performance.now();this.stopLog.start(started);this.drivePresentation.reset(started,this.vehicle);this.clock.advance(started);this.simulationRate.restart(started,this.clock.totalSteps);this.lastDrawnMs=started;this.lastPresentationRafMs=null;this.lastPresentationSeenMs=started;if(this.diagnosticEnabled)this.pendingSimulationCpuMs+=performance.now()-started;
  this.simulationTimer=window.setInterval(()=>{
   const callbackStarted=performance.now();
   const stepsBefore=this.clock.totalSteps;this.stopLog.alive(callbackStarted);
   try{
    if(!this.presentationLive())return;
    const nowMs=performance.now();if(!this.presentationSeenFresh(nowMs,'timer-presentation-age'))return;
    if(nowMs-this.lastDrawnMs>MAX_UNSEEN_MS){this.clock.hold(nowMs);return;}
    // Leave the remaining elapsed time queued so a long catch-up cannot monopolize presentation.
    this.advanceDrive(nowMs,SIMULATION_SLICE_MS);
   }catch(error){this.fail(error);}
   finally{const finishedMs=performance.now();this.stopLog.did(WORK.step,callbackStarted,finishedMs);this.processorBusy.add(finishedMs-callbackStarted);if(this.diagnosticEnabled||this.logbook.active)this.pendingSimulationCpuMs+=finishedMs-callbackStarted;
    if(this.diagnosticEnabled){
    if(this.simulationTrace.length===32)this.simulationTrace.shift();
    this.simulationTrace.push({startedMs:callbackStarted,finishedMs,steps:this.clock.totalSteps-stepsBefore});
   }}
  },1000/60);
 }
 private stopSimulation(){if(this.simulationTimer!==null){window.clearInterval(this.simulationTimer);this.simulationTimer=null;}this.lastPresentationRafMs=null;this.lastPresentationSeenMs=null;this.clock.pause();}
 private presentationLive(){return this.running&&this.ready&&this.mode==='driving'&&!this.clock.paused&&!this.campaign.paused&&!this.profileBusy;}
 private presentationSeenFresh(nowMs:number,source:Extract<StallSource,'timer-presentation-age'|'raf-presentation-age'>){
  if(!this.presentationLive()||this.lastPresentationSeenMs===null)return false;
  const elapsed=nowMs-this.lastPresentationSeenMs;
  if(elapsed<0||elapsed>MAX_HITCH_MS){this.clock.reportStall(this.lastPresentationSeenMs,nowMs,source);return false;}
  // Nothing has been drawn for a while: the car waits rather than driving unseen, and goes on with the next frame.
  if(elapsed>MAX_CATCH_UP_MS){this.clock.drop(nowMs);return source==='raf-presentation-age';}
  return true;
 }
 private presentationObserved(rafMs:number){
  if(!this.presentationLive()||this.lastPresentationSeenMs===null)return false;
  if(this.lastPresentationRafMs!==null){
   const elapsed=rafMs-this.lastPresentationRafMs;
   if(elapsed<0||elapsed>MAX_HITCH_MS){this.clock.reportStall(this.lastPresentationRafMs,rafMs,'raf-interval');return false;}
  }
  const seenMs=performance.now();if(!this.presentationSeenFresh(seenMs,'raf-presentation-age'))return false;
  this.lastPresentationRafMs=rafMs;this.lastPresentationSeenMs=seenMs;return true;
 }
 /** The autopilot drives while the player works in another window and only watches. */
 private watchedFromAway(){return this.autopilotOn&&this.input.away;}
 private lostFocus(why:'blur'|'hidden'){if(this.mode==='driving'){
   // Watch mode goes on in view behind another window; a page nobody can see still pauses.
   if(why==='blur'&&this.watchedFromAway())return;
   this.pause('Paused when the game lost focus.');
   // Phones close background tabs without warning, so the drive is kept as it is now.
   if(this.mobile&&this.canSave())void this.persist().catch(error=>console.warn('The drive could not be saved in the background',error));
  }else if(this.mode==='replay'&&this.replayPlaying){this.lifecycle++;this.replayPlaying=false;void this.audio.pause().catch(error=>console.warn('Audio pause failed',error));this.ui.toast('Replay paused when the game lost focus.');}}
 /** `keepHeld` for a change of view or driver while driving: the keys the player is holding still count, and only a real pause drops them. */
 private clearTransientInput(keepHeld=false){this.renderer?.endMouseLook();this.resetRequested=false;this.command={};this.input.clear(keepHeld);this.direction.reset();this.autopilot.reset();}
 /** Watch mode from the driver's seat instead of the orbit camera (the camera key switches). */
 private autopilotSeat=false;
 /** Share of the autopilot's extra grip on the car now: in while it drives, fading out after the player takes over (autodrive-help.ts). */
 private autodriveHelp=0;
 /** The view while driving: while the autopilot drives, watch mode's orbit camera or the driver's seat; otherwise the chosen chase or cockpit camera. */
 private drivingView():CameraMode{return this.autopilotOn?(this.autopilotSeat?'cockpit':'watch'):this.drivingCamera;}
 /** While the autopilot drives, the player's speed limiter is kept aside: snapshots store the player's choice and a restored car drives without it. */
 private setLimiterAside(){this.autopilotLimiter=this.vehicle.limiterEnabled;this.vehicle.limiterEnabled=false;this.vehicle.cruiseActive=false;}
 /** Watch mode (G08): the autopilot drives the player's car at its fastest and the camera orbits it. */
 private async setAutopilot(on:boolean){
  if(on===this.autopilotOn)return;
  if(on&&!mayUseAutopilot(this.campaign)){this.ui.toast('The autopilot is for Freeplay. In a race you drive yourself.');return;}
  this.stopLog.note(on?'autopilot on':'autopilot off');this.autopilotOn=on;this.autopilotSeat=this.repairRefused=false;this.clearTransientInput(true);this.touch.release();
  // As fast as the car goes: the speed limiter and cruise control are off while it drives, and the limiter comes back after.
  if(on)this.setLimiterAside();
  else if(this.autopilotLimiter!==null){this.vehicle.limiterEnabled=this.autopilotLimiter;this.autopilotLimiter=null;}
  // Work the autopilot ordered ends with it: the player decides what their money buys.
  if(!on&&this.autopilotRepairs){this.autopilotRepairs=false;this.repairing=null;}
  this.syncAssists();this.ui.setAutopilot(on);
  if(on){this.renderer.setCamera('watch');this.ui.toast(`Autopilot is driving. Drag to look around the car, ${this.touch.active?"tap the camera for the driver's seat":`press ${keyLabel(this.settings.bindings.camera)} for the driver's seat`} and ${this.touch.active?'tap Take control':`press ${keyLabel(this.settings.bindings.autopilot)}`} to take back control.`);return;}
  this.ui.toast('You have control.');
  this.renderer.setCamera(this.drivingCamera);
  // Nobody is at the wheel while the player is in another window.
  if(this.mode==='driving'&&this.input.away)this.pause('Paused when the game lost focus.');
 }
 /** The browser took the graphics device back (common on phones after a while in the background). Continue rebuilds it. */
 private graphicsLost(error?:unknown){this.logbook.event('device-lost');
  const known=this.rendererNeedsRecovery;this.rendererNeedsRecovery=true;
  if(this.mode==='menu'){if(!known)void this.whenVisible().then(async visible=>{
   if(!visible||this.abort.signal.aborted||!this.rendererNeedsRecovery||!this.ready||this.mode!=='menu')return;
   await this.rebuildRenderer();if(!this.abort.signal.aborted&&this.mode==='menu')this.renderer.setCamera('menu');
  }).catch(error=>{if(!this.abort.signal.aborted)this.fail(error);});return;}
  if(!known||this.mode!=='paused')this.stopFor('graphics-lost','The browser or the graphics driver took the graphics card away from the game, and does not say why. A driver restart, a full graphics memory or a computer waking up can do it. Your drive is safe. Continue driving draws the road again.',error);
 }
 /** Automatic changes its graphics level by itself while driving (GameRenderer.render). */
 private followLevel(){
  this.renderer.onLevelChange=()=>{this.levelChanged=true;this.stopLog.note('Automatic changed the graphics level');};
  this.renderer.onLevelNeeded=()=>{if(this.settingLevel||!this.presentationLive())return false;void this.stopForLevel().catch(error=>this.fail(error));return true;};
 }
 private settingLevel=false;
 /** Too slow to drive on: the clock stands still, with a word on why, until the lighter level is ready to draw. */
 private async stopForLevel(){
  if(this.settingLevel||!this.presentationLive())return;
  const generation=this.lifecycle;this.settingLevel=true;this.clock.pause();this.stopLog.note('Automatic stopped the clock to set the graphics level up');this.ui.toast('One moment: Automatic is setting up lighter graphics.');
  try{await this.renderer.warmup();}
  finally{this.settingLevel=false;if(generation===this.lifecycle&&this.mode==='driving'&&!this.campaign.paused){this.lastPresentationRafMs=this.lastPresentationSeenMs=null;this.lastRender=this.lastFrame=0;this.lastDrawnMs=performance.now();this.clock.resume();}}
 }
 private whenVisible():Promise<boolean>{
  const signal=this.abort.signal;if(signal.aborted)return Promise.resolve(false);if(!document.hidden)return Promise.resolve(true);
  return new Promise(resolve=>{
   const finish=(visible:boolean)=>{document.removeEventListener('visibilitychange',seen);signal.removeEventListener('abort',cancelled);resolve(visible);};
   const seen=()=>{if(!document.hidden)finish(!signal.aborted);},cancelled=()=>finish(false);
   document.addEventListener('visibilitychange',seen);signal.addEventListener('abort',cancelled,{once:true});
   if(signal.aborted)cancelled();else if(!document.hidden)seen();
  });
 }
 /** A new renderer on a new canvas, holding the same cars, road tiles and origin as the old one. */
 private async rebuildRenderer(){
  const signal=this.abort.signal;signal.throwIfAborted();
  this.ready=false;this.ui.loading('Rebuilding the graphics device…');this.streamingPilot?.detachRenderer();
  try{this.renderer.dispose();}catch(error){console.warn('The lost renderer did not close cleanly',error);}
  const create=()=>GameRenderer.create(this.ui.freshCanvas(),this.route,this.terrain,this.settings,getVehicleDefinition(this.vehicle.definitionId),()=>this.graphicsLost(),this.useStreamingPilot?'streamed':'legacy',()=>this.ui.freshCanvas());
  // Right after a loss the device may still refuse; it is asked once more.
  const replacement=await create().catch(async error=>{signal.throwIfAborted();console.warn('The graphics device is not back yet',error);await new Promise(resolve=>setTimeout(resolve,1500));signal.throwIfAborted();return create();});
  if(signal.aborted){try{replacement.dispose();}catch(error){console.warn('The cancelled replacement renderer did not close cleanly',error);}signal.throwIfAborted();}
  this.renderer=replacement;this.followLevel();
  this.renderer.cameraSolids=new WorldCameraSolids(this.physics);this.renderer.footing=(x,z,y)=>this.physics.roadHeightAt(x,z,y,1.2);
  this.renderer.setPhysicalStates(this.physicalAgents.states);this.renderer.setOrigin(this.physics.origin);this.renderer.setWorldActors(this.worldActors.scene);
  this.streamingPilot?.attachRenderer(this.renderer);this.verticalUp=null;this.syncVertical();
  this.savedApi=this.settings.api;this.rendererNeedsRecovery=false;this.ready=true;this.ui.ready(this.route,this.manifest,this.renderer.api);
 }
 private recoveryAvailable(){return this.checkpoint!==null&&this.checkpoint.campaign.runId===this.campaign.runId;}
 /** Real Highway 1 stops from tools/fuel when the route has a station file; otherwise the old fictional points. */
 private serviceChainages(){const stations=stationsForRoute(this.route.id);this.fuelStop=new FuelStop(stations,chainage=>this.route.twoWayAt(chainage));if(stations.length)return stations.map(s=>s.chainageM);
  // A later race stage without source-backed stations has no stops; the development fallback is for other routes.
  return [0,2000,4000,6000].filter(s=>s<this.route.length);}
 /** End of the totalled sequence: back to the last checkpoint (the car as it was there), or a stop when there is none. */
 private endCrash(){this.crash.reset();this.renderer.setCrash(null);this.ui.crashBanner(null);}
 /** The wreck is on the screen for three seconds: the road of the checkpoint is prepared meanwhile, not after it. */
 private foreseeCheckpoint(){
  const checkpoint=this.checkpoint;if(!this.movingHandoff||!checkpoint||!this.recoveryAvailable())return;
  this.streamingPilot?.foresee({chainage:checkpoint.campaign.progressM,velocityMps:Math.max(0,checkpoint.vehicle.speedMps),latencySeconds:0,brakingDecelerationMps2:6});
 }
 private finishTotalled(){
  this.endCrash();
  if(!this.recoveryAvailable()){this.pause('The car was totalled and this drive has no recovery checkpoint. Start a new drive from the menu.');return;}
  const notice=window.setTimeout(()=>this.ui.loading('Going back to the last checkpoint…'),400);
  void this.action('restart').then(()=>{if(this.mode==='driving')this.ui.toast('Totalled. You are back at the last checkpoint.');}).catch(error=>this.fail(error)).finally(()=>{window.clearTimeout(notice);this.ui.loaded();this.streamingPilot?.foresee(null);});
 }
 private isAtStation(position:ReturnType<WorldRoute['project']>){if(this.fuelStop.stations.length)return !!this.fuelStop.station(this.vehicle,position);return position.distance<=position.sample.width/2+8&&Math.abs(this.vehicle.speedMps)<.5&&(this.routeMetadata.servicePointsM??[]).some(point=>Math.abs(position.chainage-point)<25);}
 /** Between the road's edges, and at its height: thrown high over it, or down beside a bridge, the car is not on it. */
 private brakeWarning=false;
 private onRoad(at:ReturnType<WorldRoute['project']>):boolean{
  return at.distance<=at.sample.width/2+ROADSIDE_M&&Math.abs(this.vehicle.position.y-at.sample.y-getVehicleDefinition(this.vehicle.definitionId).cogHeightM)<ON_ROAD_HEIGHT_M;
 }
 private canSave(){
  if(this.vehicle.destroyed||!['racing','finale'].includes(this.campaign.status))return false;
  if(this.hopeFinish&&this.campaign.status==='finale'){
   try{this.hopeFinish.validateRestore(this.campaign,this.vehicle);}catch{return false;}
  }
  const position=this.route.project(this.vehicle.position.x,this.vehicle.position.z,this.campaign.progressM,350);
  if(this.movingHandoff&&Math.abs(position.chainage-this.campaign.progressM)>3)return false;
  if(!this.onRoad(position))return false;
  // Paused in the short hop over a crest at speed is as safe to come back to as on the wheels: low over the road, upright and not falling.
  return groundedCount(this.vehicle.wheels)>=2||hoppingOverRoad(this.vehicle,position.sample.y);
 }
 pause(reason?:string,report:StopReport|null=null){
  if(!this.ready)return;if(report||reason!==this.pauseReason)this.stopped=report;
  // A collision just before a manual pause may be newer than the last
  // 10Hz sample. Keep its physical picture so exporting now retains it.
  if(this.mode==='driving'&&this.recorder.hasPendingImpact(this.campaign.elapsedS)){
   try{this.recordReplayFrame({throttle:this.drivenThrottle??0,brake:0,steer:0},true);}catch(error){console.warn('Replay impact could not be retained at pause',error);}
  }
  // The recording holds the same facts as Show details, never a second version of them.
  this.logbook.pause(report?.kind??(reason?.includes('lost focus')?'focus':this.campaign.status==='racing'||this.campaign.status==='finale'?'menu':this.campaign.status),report?.details);
  this.lifecycle++;this.stopSimulation();this.clearTransientInput();this.input.setEnabled(false);setPaused(this.campaign,true);void this.wakeLock.set(false);
  void this.audio.pause().catch(error=>console.warn('Audio pause failed',error));
  // Paused during the totalled sequence: it ends here, and the dialog offers the checkpoint it was going back to.
  if(this.crash.totalledActive||this.crash.totalledFinished){this.endCrash();this.stopped=null;reason='Your car was totalled. Restore the last checkpoint to continue.';}
  this.hopeFinish?.resetDwell();
  this.mode='paused';this.ui.setMode('paused');this.pauseReason=this.hopeFinish?.result(this.campaign,this.vehicle)??reason??'Your journey is paused.';this.showPause();
 }
 private showPause(){
  const arrival=this.hopeFinish?.result(this.campaign,this.vehicle);
  this.ui.pause(this.pauseReason,{autopilotKmh:this.settings.autopilotKmh,vehicle:this.autopilotLimiter===null?this.vehicle:{...this.vehicle,limiterEnabled:this.autopilotLimiter},...(arrival?{arrived:true,arrivedAt:this.race?this.race.sections.at(-1)!.leg.to:'Hope'}:{}),canResume:!['restart-required','coverage-end','finished'].includes(this.campaign.status),canRestore:this.recoveryAvailable(),look:{scenery:isChristmas(this.campaign)?'christmas':'season',season:this.campaign.seasonNow??this.campaign.season,time:this.campaign.timeOfDay?.mode??'clock'},canSave:this.canSave(),otherTab:this.otherSave,details:this.stopped?.details,race:isRace(this.campaign),map:this.canJump(),...(isRace(this.campaign)?{}:{police:hasPolice(this.campaign)?this.campaign.pursuit.difficulty:'off' as const})});
 }
 private async resume(audioReady?:Promise<boolean>,prepareRestored=false){
  if(['restart-required','coverage-end','finished'].includes(this.campaign.status)){this.ui.toast('Restore an available recovery checkpoint before continuing.');return;}
  // Resuming the present drive supersedes an unfinished choice to open the other tab’s drive.
  this.saveChoiceEpoch++;
  // Fingers left on the screen from before the pause do not drive.
  if(this.mode!=='driving')this.touch.release();
  if(this.rendererNeedsRecovery)await this.rebuildRenderer();
  const soundReady=audioReady??this.unlockAudioGesture(),generation=++this.lifecycle;
  // One at a time: an earlier one (Continue, then Escape, then Continue again) sees that it is over at its next step.
  while(this.resuming)await this.resuming;
  if(generation!==this.lifecycle)return;
  let ended=()=>{};this.resuming=new Promise(resolve=>{ended=()=>{this.resuming=null;resolve();};});
  try{
   this.clearTransientInput();this.stopSimulation();this.input.setEnabled(false);setPaused(this.campaign,true);
   // Interrupted before GO: the count starts again from 3 (shown while the drive warms up). Switching the view is no interruption.
   restartCount(this.campaign);
   if(this.unfinished){
    if(!await this.finishOrWait(this.unfinished)||generation!==this.lifecycle)return;
    prepareRestored=true;
   }
   if(this.movingHandoff){
    const pilot=this.streamingPilot!,v=this.vehicle,p=this.route.project(v.position.x,v.position.z,this.campaign.progressM,350);
    const grip=weatherGrip(this.campaign.weather), bodies=this.planHandoffBodies(pilot,p,grip);
    if(!bodies){this.stopFor('road-unavailable','The road under one of the cars is not loaded, so nobody can drive on. Restore a checkpoint to continue.');return;}
    const safe=this.handoffDemand(bodies,grip,0);
    if(!pilot.readiness(safe).ready){
     const pending=this.handoffRequest?.promise;if(pending)await pending;
     if(generation!==this.lifecycle)return;
     if(!pilot.readiness(safe).ready){
      const request=this.requestedHandoff(pilot,safe,pilot.readiness(safe),{...safe,velocityMps:0,actorSpans:[]},'retry');
      await request.promise;
      if(this.handoffRequest===request)this.handoffRequest=null;
      if(generation!==this.lifecycle)return;
      if(!pilot.readiness(safe).ready){this.pause(request.error??'Road ahead is still unavailable.');return;}
     }
    }
    // Grade adjacent Hope tiles before the clock resumes, while the saved
    // footprint is pinned. Keep optional prefetch failures separate from safe coverage.
    if(prepareRestored&&this.hopeFinish){
     const nearby=hopePreviewPrefetch(this.route,limitPrefetchToPlayer(this.route,this.handoffDemand(bodies,grip,4),bodies,grip,span=>pilot.hasInstalledCollision(span)));
     const coverage=pilot.readiness(nearby);
     if(pilot.fitsOccupied(nearby)&&pilot.readiness(safe).requiredTileIds.every(id=>coverage.requiredTileIds.includes(id)))await this.requestedHandoff(pilot,nearby,coverage,safe).promise;
     if(generation!==this.lifecycle)return;
     if(!pilot.readiness(safe).ready){this.stopFor('road-unavailable','The road where this drive stands could not be made ready. Continue driving tries again, or restore a checkpoint.');return;}
    }
   }
   // Commit the driving layout before warming the active view. The first HUD layout can take longer than a driving frame.
   this.mode='driving';this.ui.closeModal();this.ui.setMode('driving');
   if(this.diagnosticEnabled){performance.clearMarks('tcr-drive:layout');performance.clearMarks('tcr-drive:active');performance.mark('tcr-drive:layout');}
   this.restoreReplayVisual();this.renderer.setReplayFrame(null);this.renderer.setCamera(this.drivingView());this.renderer.update(this.vehicle,this.campaign,0,this.physics.body.rotation());await this.renderer.warmup(prepareRestored?this.physicalAgents.options:undefined);
   if(generation!==this.lifecycle)return;
   // Left for another window while the road or the picture was loading: only the autopilot starts without a driver.
   if((this.movingHandoff&&document.hidden)||(this.input.away&&!this.autopilotOn)){this.pause('Paused when the game lost focus.');return;}
   if(prepareRestored&&this.diagnosticEnabled){
    const p=this.physics.body.translation(),o=this.physics.origin;
    performance.clearMarks('tcr-restore:before-resume');
    performance.mark('tcr-restore:before-resume',{detail:{
     position:{x:p.x+o.x,y:p.y+o.y,z:p.z+o.z},runId:this.campaign.runId,
     elapsedS:this.campaign.elapsedS,distanceM:this.vehicle.distanceM,clockPaused:this.clock.paused,
     installedTileIds:this.streamingPilot?.diagnostics(this.campaign.progressM).ids,
    }});
   }
   this.stopped=null;this.driveTab.set(true);this.lastRender=0;this.lastFrame=0;this.startSimulation();this.input.setEnabled(true);setPaused(this.campaign,false);void this.wakeLock.set(true);
   if(this.touch.active&&(history.state as {tcr?:string}|null)?.tcr!=='drive')history.pushState({tcr:'drive'},'');
   if(this.diagnosticEnabled)performance.mark('tcr-drive:active');
   // The drive never waits for the sound: some browsers do not answer until they may play it.
   void soundReady.then(async audible=>{
    if(this.mode!=='driving'&&!this.replayPlaying)await this.audio.pause();
    else if(!audible&&generation===this.lifecycle)this.ui.toast('Audio is unavailable. Driving continues; check your browser sound permission.');
   }).catch(error=>console.warn('Audio could not start',error));
  }finally{ended();}
 }
 driveTelemetry(){const vehicle=this.vehicle,campaign=this.campaign;return {definitionId:vehicle.definitionId,x:vehicle.position.x,z:vehicle.position.z,heading:vehicle.heading,speedMps:vehicle.speedMps,lateralSpeedMps:vehicle.lateralSpeedMps,steeringAngleRad:vehicle.steeringAngleRad,groundedWheels:groundedCount(vehicle.wheels),limiterTargetMps:vehicle.limiterTargetMps,limiterEnabled:vehicle.limiterEnabled,progressM:campaign.progressM,elapsedS:campaign.elapsedS,mode:this.mode,paused:campaign.paused,autopilot:this.autopilotOn,cameraMode:this.renderer.cameraMode,nitroActive:vehicle.nitroActive,watchView:this.renderer.watchView,mouseLook:this.renderer.mouseLook,viewHeading:this.renderer.viewHeading,autopilotStep:this.autopilotOn&&this.autopilotLast?{targetSpeedMps:this.autopilotLast.targetSpeedMps,laneOffsetM:this.autopilotLast.laneOffsetM,passing:this.autopilotLast.passing,nearestGapM:this.autopilotLast.nearestGapM,curvaturePerM:this.autopilotLast.curvaturePerM,pit:this.autopilotLast.pit,pitStationId:this.autopilotLast.pitStationId}:null,energy:{fuelL:vehicle.fuelL,batteryKwh:vehicle.batteryKwh,service:vehicle.service.phase},raceStart:raceStartView(campaign)};}
 /** What the speed readout measures against: the wanted frame rate, and whether the frame rate limit sets it. */
 get paceTarget(){const limit=this.settings.targetFps;return {fps:this.pace.wantedFps(limit),limited:this.pace.limits(limit)};}
 /** Standing-start state: an autopilot or scripted driver waits for `started` (GO). */
 get raceStart(){return raceStartView(this.campaign);}
 /** Standing start: every rival becomes a real car on its grid slot before the first frame is drawn. */
 /** Everything a drive begins with is there before it is first drawn: the grid, and the traffic already on the road. */
 private promoteGrid(){
  const grip=weatherGrip(this.campaign.weather),coverage={elapsedS:this.campaign.elapsedS,...(this.movingHandoff?{hasPromotionCoverage:(state:Readonly<VehicleState>,progressM:number,joining?:boolean)=>this.roadUnder(state,progressM,grip,joining)}:{})};
  if(!raceStarted(this.campaign))this.physicalAgents.promoteGrid(this.campaign.rivals,coverage);
  if(this.campaign.traffic.serial>0)return;
  this.syncRouteMetadata();openRoad(this.campaign,this.routeMetadata);this.worldActors.openRoad(this.campaign,{playerProgressM:this.campaign.progressM,routeMetadata:this.routeMetadata,elapsedS:this.campaign.elapsedS});this.physicalAgents.promoteTraffic(coverage);
 }
 private snapshot():GameSnapshot<VehicleState>{this.physicalAgents.synchronize(this.campaign.rivals);this.worldActors.synchronize(this.campaign);const tankHillSupportSha256=ownTankHillSupportMarker(this.route);return {schemaVersion:1,canyonVersion: ROAD_GEOMETRY_VERSION,...(SOURCE_REVISION&&{sourceRevision:SOURCE_REVISION}),...(tankHillSupportSha256&&{tankHillSupportSha256}),releaseId:RELEASE_ID,datasetId:this.route.id,routeHash:this.manifest.route.sha256,campaign:{...structuredClone(this.campaign),surroundings:this.physics.surroundings(this.campaign.elapsedS)},vehicle:{...structuredClone(this.vehicle),...(this.autopilotLimiter!==null?{limiterEnabled:this.autopilotLimiter}:{})},globalPosition:this.route.frame.toGlobal(this.vehicle.position),settingsRef:'settings:v1',runtime:{performanceMode:this.performanceMode,camera:this.drivingCamera}};}
 // Storage serializes transactions; serialize their application receipts too so a look-only edit cannot copy an older drive.
 private storeTail:Promise<void>|null=null;
 private queueStore<T>(operation:()=>Promise<T>):Promise<T>{
  const work=this.storeTail?this.storeTail.then(operation):operation(),tail=work.then(()=>undefined,()=>undefined);this.storeTail=tail;
  void tail.then(()=>{if(this.storeTail===tail)this.storeTail=null;});return work;
 }
 /** Never over a drive that another tab has saved since, unless the player chose to (`replaceOther`). */
 private async persist(snapshot?:GameSnapshot<VehicleState>,replaceOther=false){
  this.abort.signal.throwIfAborted();const saved=withRecovery(snapshot??this.snapshot(),this.checkpoint);return this.queueStore(()=>this.writeSave(saved,replaceOther));
 }
 private async writeSave(saved:GameSnapshot<VehicleState>,replaceOther=false){
  this.abort.signal.throwIfAborted();try{await this.store.save(saved,{keepOthers:!replaceOther});}catch(error){
   if(!this.abort.signal.aborted&&error instanceof SaveError&&error.code==='conflict'){this.otherSave=true;if(this.mode==='paused'&&this.ui.modal==='pause')this.showPause();}
   throw error;
  }
  if(this.abort.signal.aborted)return;this.otherSave=false;this.saved=saved;this.ui.setContinue(true);this.lastAutoSaveS=saved.campaign.elapsedS;
 }
 private async keepImported(snapshot:GameSnapshot<VehicleState>){
  const saved=structuredClone(snapshot);return this.queueStore(async()=>{this.abort.signal.throwIfAborted();try{await this.store.save(saved,{keepOthers:true});}catch(error){
   // Another tab saved in this very moment: the imported drive goes on, and the pause menu asks.
   if(error instanceof SaveError&&error.code==='conflict'){if(!this.abort.signal.aborted)this.otherSave=true;return;}
   throw error;
  }
  if(!this.abort.signal.aborted){this.otherSave=false;this.saved=saved;this.ui.setContinue(true);}});
 }
 private async restore(snapshot:GameSnapshot<VehicleState>,retry=false,audioReady?:Promise<boolean>,beforeResume?:(restored:GameSnapshot<VehicleState>)=>Promise<void>){
  validateRestoreWorld(snapshot,this.route.frame);
  if(this.wantsCanyonSave(snapshot)){
   const current=[snapshot,snapshot.recovery].every(item=>!item||item.canyonVersion===ROAD_GEOMETRY_VERSION);
   if(current)migrateCanyonSave(this.route,snapshot,SOURCE_REVISION);
   else{const generation=this.lifecycle,plan=await prepareCanyonSave(this.route,snapshot);if(this.abort.signal.aborted||generation!==this.lifecycle)return;migrateCanyonSave(this.route,snapshot,SOURCE_REVISION,plan,result=>validateRestoreWorld(result,this.route.frame));}
   validateRestoreWorld(snapshot,this.route.frame);
  }
  this.hopeFinish?.validateRestore(snapshot.campaign,snapshot.vehicle);
  this.hopeFinish?.resetDwell();
  if(this.rendererNeedsRecovery)await this.rebuildRenderer();
  if(this.movingHandoff)try{this.projectHandoffPose(snapshot.vehicle,snapshot.campaign.progressM);}catch(error){
   // A save made while its progress stood still does not match its place on the road; its own recovery checkpoint does.
   if(!snapshot.recovery)throw error;
   const recovery=withoutRecovery(snapshot.recovery);
   await this.restore(withRecovery(recovery,recovery),false,audioReady,beforeResume);
   this.ui.toast('This save could not be placed on the road, so the drive carries on from its last checkpoint.');
   return;
  }
  const checkpoint=retry?withoutRecovery(snapshot):checkpointFromSave(snapshot);
  this.sceneSolids?.clear();
  this.checkpointDue=false;this.unfinished=null;
  if(!mayUseAutopilot(snapshot.campaign))this.endAutopilot();
  this.lifecycle++;this.stopSimulation();this.clearTransientInput();this.input.setEnabled(false);
  this.audioScenes?.reset();this.lastAudioCaption='';this.nextAudioCaptionS=0;this.crash.reset();this.ui.crashBanner(null);
  this.worldActors.reset();this.physicalAgents.clear(this.campaign.rivals);
  this.autodriveHelp=0;this.vehicle=structuredClone(snapshot.vehicle);this.campaign=retry?restoreCheckpoint(snapshot.campaign,this.campaign.stats.retries+1):structuredClone(snapshot.campaign);
  // A save on the start grid restores to the whole grid and countdown; one mid-route resumes at once.
  if(retry)this.endAutopilot();
  migrateQueuedStart(this.campaign,this.route);restartCount(this.campaign,true);
  if(this.race)this.campaign.roadScenes??=adoptScenePlan(this.campaign.seed,this.campaign.progressM);
  this.sceneSolids?.prepareRestore(this.campaign.roadScenes);
  this.physics.restoreSurroundings(this.campaign.surroundings);
  delete this.campaign.surroundings;this.syncRoadScenes();
  if(this.race){this.routeMetadata=this.raceRouteMetadata(this.campaign.progressM);this.keepTrafficOnLanes();}
  if(retry&&raceStarted(this.campaign))this.vehicle=checkpointStart(this.campaign,this.vehicle,this.route,m=>this.laneClosures?.covers(m)??false);
  this.campaign.stats.energyUsed=consumedEnergyMj(this.vehicle);this.campaign.stats.energyUnit='MJ';
  if(this.autopilotOn)this.setLimiterAside();
  this.checkpoint=checkpoint;this.performanceMode=snapshot.runtime?.performanceMode??false;this.drivingCamera=snapshot.runtime?.camera??'chase';this.syncAssists();
  this.renderer.setReplayFrame(null);this.renderer.setCar(getVehicleDefinition(this.vehicle.definitionId));this.damageTime=-10;this.damageSeen='';this.recorder.clear();this.replay=null;this.replayPlaying=false;
  this.lastDistance=this.vehicle.distanceM;this.lastEnergy=consumedEnergyMj(this.vehicle);
  const finish=async()=>{
   if(this.movingHandoff)await this.installHandoffPose(this.campaign.progressM);else this.physics.setVehicle(this.vehicle);
   this.promoteGrid();this.lastImpact=this.physics.impactCount;
   if(beforeResume)await beforeResume(snapshot);
  };
  if(!checkpoint&&this.campaign.status!=='finished')this.ui.toast('This older save has no separate recovery checkpoint. It can resume, and the next valid checkpoint will add one.');
  if(!await this.finishOrWait(finish))return;
  if(['restart-required','coverage-end','finished'].includes(this.campaign.status))this.pause('This save is at a stopped state. Restore its recovery checkpoint to continue.');else await this.resume(audioReady,true);
 }
 /** The rest of a restore or a new drive, kept while its road could not be had: Continue driving asks for it again. */
 private unfinished:(()=>Promise<void>)|null=null;
 /** Runs it; without its road the drive waits in the pause menu, and nothing that was saved is touched. */
 private async finishOrWait(finish:()=>Promise<void>):Promise<boolean>{
  try{await finish();this.unfinished=null;return true;}
  catch(error){
   if(!(error instanceof RoadNotReady))throw error;
   this.unfinished=finish;this.stopFor('road-unavailable',`${error.message}, then choose Continue driving to try again.`,error);return false;
  }
 }
 /** Freeplay on the race road: the player may go on from any place on the map. */
 private canJump(){return !!this.race&&!this.unfinished&&mayJump(this.campaign)&&!this.vehicle.destroyed;}
 /** Goes on from another place (src/race/jump.ts). The drive as it stood is put back if the road there cannot be loaded. */
 private async jump(wantedM:number,audioReady?:Promise<boolean>){
  if(this.mode!=='paused'||!this.canJump()||!Number.isFinite(wantedM))return;
  const before=this.snapshot(),checkpoint=this.checkpoint,rivals=before.campaign.rivals.length>0,atM=landingM(wantedM,this.hopeFinish!.line,rivals,m=>this.laneClosures?.covers(m)??false);
  const next=jumpTo(before.campaign,before.vehicle,this.route,atM,this.routeMetadata.chapters),there:GameSnapshot<VehicleState>={...before,...next,globalPosition:this.route.frame.toGlobal(next.vehicle.position)},near=nearestPlace(atM).name;
  this.stopLog.note(`map jump to km ${Math.round(atM/1000)}`);this.ui.loading(`Loading the road near ${near}…`);
  try{await this.restore(withRecovery(there,there),false,audioReady);if(this.unfinished)throw new Error('The road there is not ready');}
  catch(error){
   console.warn('The road at the chosen place could not be loaded',error);
   await this.restore(withRecovery(before,checkpoint));
   if(!this.unfinished)this.pause(`The road near ${near} could not be loaded, so you are back where you were. Check your connection and try again.`,this.report('road-unavailable',`The road near ${near} could not be loaded.`,error));return;
  }finally{this.ui.loaded();}
  if((this.mode as string)==='driving')this.ui.toast(`You are at km ${Math.round(atM/1000)}, near ${near}. ${rivals?'The field has lined up for a new start.':'The tank is full.'}`);
  try{await this.persist();}catch(error){this.ui.toast(`The drive goes on, but could not be saved here. ${error instanceof Error?error.message:String(error)}`);}
 }
 /** The autopilot lets go because the drive ends or a race begins, without a word. */
 private endAutopilot(){
  if(!this.autopilotOn)return;
  this.autopilotOn=false;this.autopilot.reset();if(this.autopilotLimiter!==null){this.vehicle.limiterEnabled=this.autopilotLimiter;this.autopilotLimiter=null;}this.syncAssists();this.ui.setAutopilot(false);
 }
 private async returnHome(){
  // The drive is kept as it stands, so Continue in the menu carries on from here.
  let kept='',keeping:Promise<unknown>|null=null;const asked=this.otherSave,waiting=this.unfinished!==null;this.otherSave=false;this.unfinished=null;
  if(this.mode==='paused'&&!asked&&!waiting&&['racing','finale'].includes(this.campaign.status)&&raceStarted(this.campaign)){
   if(this.canSave())keeping=this.persist().catch(error=>{if(!this.otherSave)kept=`This drive could not be saved. ${error instanceof Error?error.message:String(error)}`;});
   else if(this.saved&&this.campaign.elapsedS-this.saved.campaign.elapsedS>5)kept='The car cannot be saved where it stands. Continue goes back to your last save.';
  }
  this.endAutopilot();
  this.lifecycle++;this.stopSimulation();this.clearTransientInput();this.input.setEnabled(false);setPaused(this.campaign,true);void this.wakeLock.set(false);
  // The audio graph is silenced synchronously; a stalled device suspend must not hold the menu hostage.
  void this.audio.pause().catch(error=>console.warn('Audio pause failed',error));this.endCrash();this.restoreReplayVisual();parkDamage(this.vehicle);this.mode='menu';this.driveTab.set(false);this.replay=null;this.replayPlaying=false;this.ui.closeModal();this.ui.setMode('menu');this.renderer.setReplayFrame(null);
  if(this.savedApi!==this.settings.api||this.rendererNeedsRecovery){
   await this.rebuildRenderer();
  }
  this.renderer.setCamera('menu');
  await keeping;
  // Another tab has saved a drive since: back to the pause menu, which asks. Main menu there leaves without saving.
  if(this.otherSave){this.renderer.setCamera(this.drivingView());this.pause(this.pauseReason);return;}
  if(kept)this.ui.toast(kept);
 }
 /** The controls dialog, with the touch controls explained on a touch screen each time it is drawn. */
 private showControls(){this.ui.controls(this.settings);addTouchHelp();}
 private unlockAudioGesture():Promise<boolean>{return this.audio.unlock().then(()=>true,()=>false);}
 private async action(action:string,value?:string){if(this.profileBusy)return;if(action==='retry'){location.reload();return;}
  // While a chosen car's road loads other actions wait, but the garage can be closed.
  if(!this.ready){if(action==='close'&&this.mode==='menu'&&this.ui.modal==='garage')this.ui.closeModal();return;}
  // Whatever else is pressed, the key being changed no longer waits.
  if(action!=='remap')this.remapping=null;
  const transition=['begin','continue','restart','home','save-here','save-other','jump','replay-exit'].includes(action);if(transition&&this.transitionBusy)return;if(transition)this.transitionBusy=true;
  const startsAudio=action==='begin'||action==='jump'||action==='save-other'||(action==='continue'&&!!this.saved)||(action==='restart'&&this.recoveryAvailable())||(action==='resume'&&!['restart-required','coverage-end','finished'].includes(this.campaign.status))||(action==='pause'&&this.mode==='paused')||(action==='close'&&this.ui.modal==='pause')||(action==='replay-play'&&!this.replayPlaying&&!this.replayExiting);
  const audioReady=startsAudio?this.unlockAudioGesture():undefined;
  try{switch(action){
   case 'new':{if(this.mode==='driving')this.pause();this.ui.startOptions(this.vehicle);const dialog=this.ui.dialogSignal;await this.readOtherSave(false,()=>!dialog.aborted);if(!dialog.aborted&&await this.driveTab.another(dialog)&&!dialog.aborted)this.ui.otherTabNotice();break;}
   case 'begin':{const val=(id:string)=>(document.querySelector('#'+id) as HTMLSelectElement).value;const police=val('start-difficulty'),freeplay=val('start-mode')==='free-drive';if(!freeplay)this.endAutopilot();const options:CampaignOptions={...(freeplay?{police:police!=='off',rivals:val('start-rivals')==='on'}:{}),weatherModel:'regional',canonicalChainageOffsetM:this.route.data.nationalChainageOffsetMetres,carId:this.vehicle.definitionId,mode:val('start-mode') as CampaignOptions['mode'],season:val('start-season') as CampaignOptions['season'],difficulty:police==='off'?undefined:police as CampaignOptions['difficulty'],initialWeather:val('start-weather') as CampaignOptions['initialWeather'],scenery:val('start-scenery')==='christmas'?'christmas':undefined,timeOfDay:val('start-time') as CampaignOptions['timeOfDay'],seed:crypto.getRandomValues(new Uint32Array(1))[0],vehicleIds:VEHICLES.map(v=>v.id)};const month={spring:3,summer:6,autumn:9,winter:11}[options.season!];options.startUtcMs=options.scenery==='christmas'?CHRISTMAS_START_UTC_MS:Date.UTC(2026,month,15,18);this.worldActors.reset();this.physicalAgents.clear(this.campaign.rivals);this.crash.reset();this.ui.crashBanner(null);this.spawnVehicle(options.carId);this.setSpeedLimit(val('start-speed'));if(this.autopilotOn)this.setLimiterAside();
    this.physics.mendSurroundings();
    this.campaign=createCampaign(options);setPaused(this.campaign,true);if(this.race)this.campaign.roadScenes=newScenePlan(this.campaign.seed);this.routeMetadata=this.raceRouteMetadata(0);if(this.campaign.rivals.length)lineUpField(this.campaign,this.route,this.campaign.progressM);
    this.performanceMode=false;this.drivingCamera='chase';this.clearTransientInput();this.damageTime=-10;this.damageSeen='';this.recorder.clear();this.replay=null;this.replayPlaying=false;this.renderer.setReplayFrame(null);this.lastDistance=0;this.lastEnergy=0;this.checkpointDue=false;this.unfinished=null;this.audioScenes?.reset();this.lastAudioCaption='';this.nextAudioCaptionS=0;
    const finish=async()=>{
     if(this.movingHandoff)await this.installHandoffPose(0);else this.physics.setVehicle(this.vehicle);
     this.promoteGrid();
     this.lastImpact=this.physics.impactCount;this.checkpoint=this.snapshot();
     try{await this.persist(this.checkpoint);}catch(error){this.ui.toast(`This browser could not save. Your in-memory recovery checkpoint is available: ${error instanceof Error?error.message:String(error)}`);}
    };
    if(!await this.finishOrWait(finish))break;
    await this.resume(audioReady);break;}
   // The autopilot from the first metre, and from the pause menu (or the player back in its place).
   case 'begin-autopilot':await this.action('begin');if(this.mode==='driving')await this.setAutopilot(true);break;
   case 'resume-autopilot':if(this.mode!=='paused')break;await this.action('resume');if((this.mode as string)==='driving')await this.setAutopilot(!this.autopilotOn);break;
   case 'continue':await this.readOtherSave(true);if(this.saved)await this.restore(this.saved,false,audioReady);break;
   case 'pause':if(this.mode==='driving')this.pause();else if(this.mode==='photo')await this.action('photo-exit');else if(this.mode==='replay')await this.action('replay-exit');else if(this.mode==='paused')await this.resume(audioReady);break;
   case 'resume':await this.resume(audioReady);break;
   case 'home':await this.returnHome();break;
   case 'autopilot-faster':case 'autopilot-slower':await this.keyAction(action==='autopilot-faster'?'targetUp':'targetDown');break;
   case 'autopilot':if(this.mode!=='driving'||this.campaign.paused||this.crash.totalledActive)break;this.audio.playUI();await this.setAutopilot(!this.autopilotOn);break;
   case 'garage':if(this.mode==='driving')this.pause();if(this.mode!=='menu'){this.ui.toast('Return to the main menu to choose a new car for a new drive.');break;}this.ui.garage(this.vehicle);break;
   case 'select-car':{if(this.mode!=='menu')break;const def=getVehicleDefinition(value!);this.worldActors.reset();this.physicalAgents.clear(this.campaign.rivals);this.spawnVehicle(def.id);
    // Without its road the car is chosen all the same: beginning the drive asks for the road again.
    if(this.movingHandoff)await this.installHandoffPose(0).catch(error=>{if(!(error instanceof RoadNotReady))throw error;this.ui.toast(`${error.message}.`);});else this.physics.setVehicle(this.vehicle);this.renderer.setCar(def);this.campaign=createCampaign({canonicalChainageOffsetM:this.route.data.nationalChainageOffsetMetres,carId:def.id,vehicleIds:VEHICLES.map(v=>v.id),startUtcMs:Date.UTC(2026,6,15,18)});setPaused(this.campaign,true);
    // The road under the car may have taken a while: a garage closed meanwhile stays closed.
    if(this.ui.modal==='garage')this.ui.garage(this.vehicle);break;}
   case 'reset-tuning':this.vehicle.tuning={...STOCK_TUNING};this.setups.keep(this.vehicle);this.ui.garage(this.vehicle);break;
   case 'save-log':this.logbook.save();break;
   case 'settings':if(this.mode==='driving')this.pause();this.ui.settings(this.settings,this.logbook.active);addTouchSettings(this.settings);if(this.race&&this.streamingPilot)roadDownload(this.streamingPilot.roads,this.ui.dialogSignal);break;
   case 'controls':if(this.mode==='driving')this.pause();this.showControls();break;
   case 'credits':this.ui.credits(this.manifest);break;
   case 'reset-settings':this.settings=defaultSettings();this.applySettings();this.ui.settings(this.settings,this.logbook.active);addTouchSettings(this.settings);if(this.race&&this.streamingPilot)roadDownload(this.streamingPilot.roads,this.ui.dialogSignal);break;
   case 'reset-controls':this.settings.bindings={...DEFAULT_BINDINGS};this.applySettings();this.showControls();break;
   case 'remap':this.remapping=value as Action;this.ui.awaitKey(this.remapping);break;
   case 'close':this.remapping=null;if(this.mode==='replay'){await this.action('replay-exit');break;}if(this.mode==='photo'){await this.action('photo-exit');break;}if(this.ui.modal==='pause'){await this.resume(audioReady);break;}this.ui.closeModal();if(this.mode==='paused')this.pause(this.pauseReason);
    // At the main menu another graphics engine starts at once.
    else if(this.mode==='menu'&&this.savedApi!==this.settings.api&&!this.transitionBusy){await this.rebuildRenderer();this.renderer.setCamera('menu');}
    break;
   case 'camera':{
    this.audio.playUI();if(this.mode==='driving'&&this.campaign.paused)break;
    // In watch mode the camera key switches between the driver's seat and the orbit view, which starts again behind the car.
    const watching=this.autopilotOn&&this.mode==='driving';
    if(watching)this.autopilotSeat=!this.autopilotSeat;else this.drivingCamera=this.drivingCamera==='cockpit'?'chase':'cockpit';
    const nextCamera=watching?this.drivingView():this.drivingCamera;
    const fromMs=performance.now();this.renderer.setCamera(nextCamera);if(this.mode==='driving'){this.stopLog.did('changing the camera',fromMs,performance.now());this.stopLog.note(`camera changed to ${nextCamera}`);}
    break;
   }
   case 'service':this.audio.playUI('service');if(activeServicePhases.has(this.vehicle.service.phase)){const truck=this.vehicle.service.mode==='mobile';cancelService(this.vehicle,'Cancelled by driver');this.ui.toast(truck?'Truck call cancelled. It drops back and leaves.':'Station service cancelled.');}else if(this.isAtStation(this.route.project(this.vehicle.position.x,this.vehicle.position.z,this.campaign.progressM,350)))this.ui.toast(requestService(this.vehicle,'stationary')?`Station service started: ${fillPriceText(this.vehicle,false)}. Stay stopped until it is full.`:this.vehicle.service.cooldownS>0?'The pump is resetting. Try again in a moment.':'Your energy is already full.');else this.ui.toast(requestService(this.vehicle,'mobile')?`${this.vehicle.service.resource==='electric'?'Charging':'Refuelling'} truck called. Hold a steady speed under ${Math.round(SUPPORT_TRUCK.topSpeedMps*3.6)} km/h: it pulls up beside you and ${this.vehicle.service.resource==='electric'?'charges':'refuels'} you on the move for ${fillPriceText(this.vehicle,true)}. ${this.touch.active?'Tap Support truck':`Press ${keyLabel(this.settings.bindings.service)}`} again to cancel.`:this.vehicle.service.cooldownS>0?'The service truck is turning round. Try again in a moment.':'Your energy is already full.');break;
   case 'station-service':{const position=this.route.project(this.vehicle.position.x,this.vehicle.position.z,this.campaign.progressM,350),atStation=this.isAtStation(position);if(!atStation){this.ui.toast(this.fuelStop.stations.length?'Pull onto the shoulder beside a fuel stop and stop to fill up. The HUD shows the next one.':'Stop at a marked fictional service point to use stationary replenishment.');break;}this.ui.toast(requestService(this.vehicle,'stationary')?'Station service requested. Resume the drive to complete replenishment.':'No compatible replenishment needed, or another support request is active.');break;}
   case 'skip-story':skipStory(this.campaign);break;
   case 'repair':{if(this.mode!=='driving'||this.campaign.paused||this.crash.totalledActive)break;
    if(this.repairing===this.vehicle){this.repairing=null;this.repairRefused=this.autopilotRepairs;this.ui.toast('Repair stopped.');break;}
    this.repairRefused=false;
    const outcome=requestRepair(this.vehicle,campaignWallet(this.campaign),this.isAtStation(this.route.project(this.vehicle.position.x,this.vehicle.position.z,this.campaign.progressM,350)));if(outcome.paid)this.repairing=this.vehicle;
    this.audio.playUI(outcome.ok?'service':'error');this.ui.toast(outcome.message);break;}
   case 'save':if(!this.canSave()){this.ui.toast('Save after the vehicle is safely on the road. Your recovery checkpoint is unchanged.');break;}try{await this.persist();this.ui.toast('Drive saved to this browser.');}catch(error){this.ui.toast(`Save was not written; your previous save is preserved. ${error instanceof Error?error.message:String(error)}`);}break;
   case 'save-here':{if(this.mode!=='paused')break;const generation=this.lifecycle;try{await this.persist(this.canSave()||this.campaign.status==='finished'||!this.checkpoint?undefined:this.checkpoint,true);if(this.mode==='paused'&&generation===this.lifecycle)this.showPause();this.ui.toast('This drive is saved. The other tab asks before it saves over it.');}catch(error){this.ui.toast(`Save was not written; your previous save is preserved. ${error instanceof Error?error.message:String(error)}`);}break;}
   case 'save-other':{if(this.mode!=='paused')break;const own=this.saved,choice=++this.saveChoiceEpoch,generation=this.lifecycle,stillCurrent=()=>!this.abort.signal.aborted&&this.mode==='paused'&&generation===this.lifecycle&&choice===this.saveChoiceEpoch;
    let found=false;try{found=await this.readSave(stillCurrent);}catch(error){if(stillCurrent()){this.saved=own;this.ui.toast(`The other tab's drive could not be opened. ${error instanceof Error?error.message:String(error)}`);}break;}
    if(found&&stillCurrent()){await this.restore(this.saved!,false,audioReady);}break;}
   case 'restart':if(this.recoveryAvailable()){await this.restore(this.checkpoint!,true,audioReady);try{await this.persist();}catch(error){this.ui.toast(`Recovery restored in memory, but browser storage is unavailable: ${error instanceof Error?error.message:String(error)}`);}}else this.ui.toast('This drive has no stored recovery checkpoint. A manual save is not a checkpoint.');break;
   case 'map':if(this.mode==='paused'&&this.canJump())this.ui.showMap({progressM:this.campaign.progressM,heading:this.vehicle.heading},this.campaign.rivals.length>0);break;
   case 'jump':await this.jump(Number(value),audioReady);break;
   case 'export':try{download(await encodeSave(this.mode==='menu'&&this.saved?this.saved:withRecovery(this.snapshot(),this.checkpoint)),'transcanada-race-save.json');}catch(error){console.warn('Export failed',error);this.ui.toast(`The save could not be exported. ${error instanceof Error?error.message:String(error)}`);}break;
   case 'photo':{if(this.mode==='driving')this.pauseReason='Your journey is paused.';const generation=++this.lifecycle;this.clearTransientInput();this.stopSimulation();this.input.setEnabled(false);setPaused(this.campaign,true);void this.wakeLock.set(false);this.mode='photo';await this.audio.pause();
    // Escape, another mode or disposal can supersede a pending audio suspension.
    if(this.abort.signal.aborted||generation!==this.lifecycle||this.mode!=='photo')break;
    this.ui.closeModal();this.ui.setMode('photo');this.renderer.setCamera('photo');break;}
   case 'capture':this.renderer.capturePhoto();this.ui.toast('Saving the rendered frame.');break;
   case 'photo-exit':this.renderer.setCamera(this.drivingView());this.pause(this.pauseReason);break;
   case 'replay':{const data=this.recorder.snapshot();if(data.frames.length<2){this.ui.toast('Drive for a moment to record a replay.');break;}await this.openReplay(data);break;}
   case 'replay-play':{if(this.mode!=='replay'||!this.replay||this.replayExiting)break;const generation=++this.lifecycle;this.replayPlaying=!this.replayPlaying;if(this.replayPlaying){if(this.replayTime>=this.replay.frames.at(-1)!.timeS){this.replayTime=this.replay.frames[0]!.timeS;this.replayLastImpactS=null;this.renderer.resetReplayCrashEffects?.();this.audioScenes?.reset();this.lastAudioCaption='';this.nextAudioCaptionS=0;}const audible=await(audioReady??this.unlockAudioGesture());
    // Audio owns the cancellation of its individual unlock. A stale Play must
    // not suspend a newer Play, drive or terminal impact tail.
    if(generation!==this.lifecycle)break;
    if(this.mode!=='replay'||!this.replayPlaying)await this.audio.pause();else if(!audible)this.ui.toast('Replay audio is unavailable. Check your browser sound permission.');}else await this.audio.pause();break;}
   case 'replay-exit':{if(this.mode!=='replay'||this.replayExiting)break;this.replayExiting=true;this.replayPlaying=false;const generation=++this.lifecycle;try{await this.audio.pause();await this.restoreDriveRoad();if(generation!==this.lifecycle)break;this.replay=null;document.querySelector('#overlay')?.classList.remove('replay-overlay');this.audioScenes?.reset();this.lastAudioCaption='';this.nextAudioCaptionS=0;this.restoreReplayVisual();this.renderer.setReplayFrame(null);this.renderer.setCamera(this.drivingView());this.pause(this.pauseReason);}finally{this.replayExiting=false;}break;}
   case 'replay-export':try{const data=this.replay??this.recorder.snapshot();if(typeof CompressionStream==='undefined'){download(JSON.stringify(data),'transcanada-race-replay.json');this.ui.toast('This browser saved a compatible JSON replay because compression is unavailable.');}else download(await encodeReplayFile(data),'transcanada-race-replay.tcrreplay','application/octet-stream');}catch(error){console.warn('Export failed',error);this.ui.toast(`The replay could not be exported. ${error instanceof Error?error.message:String(error)}`);}break;
   case 'fullscreen':if(await toggleFullscreen()==='unavailable')this.ui.toast(this.mobile?'This browser has no full screen for pages. Use Share, then Add to Home Screen, to play without its bars.':'Full screen is not available in this browser.');break;
  }}finally{if(transition)this.transitionBusy=false;}
 }
 /** Puts the car upright in the nearest clear lane at the current chainage, slowly, facing along the road. */
 /** Moving against the road's direction of travel at speed, on the road: a wrong-way offence once held (src/ai/pursuit.ts). */
 private wrongWay(projected:ReturnType<WorldRoute['project']>):boolean{
  if(!this.onRoad(projected))return false;
  return this.vehicle.speedMps*Math.cos(this.vehicle.heading-projected.sample.heading)<-8;
 }
 /** One toast for each new offence or escape on the wanted level; a restored or new campaign only resyncs. */
 private announceWanted():void{
  const wanted=this.campaign.pursuit.wanted;if(!wanted)return;
  const fresh=this.wantedSeen.campaign===this.campaign&&wanted.serial>this.wantedSeen.serial;
  this.wantedSeen={campaign:this.campaign,serial:wanted.serial};
  if(!fresh)return;
  const message=wantedMessage(this.campaign.pursuit);if(message)this.ui.toast(message);
 }
 private recoverToRoad(projected:ReturnType<WorldRoute['project']>):boolean{
  const def=getVehicleDefinition(this.vehicle.definitionId),end=Math.max(0,this.routeMetadata.availableLengthM-30);
  const others=[...this.physicalAgents.states.values()].map(v=>v.position);
  // Never further along than the last stretch actually driven on the road.
  const base=Math.min(projected.chainage,this.campaign.progressM,this.campaign.validatedProgressM);
  for(const back of [0,-15,-30,-45]){
   const chainage=Math.max(0,Math.min(end,base+back)),s=this.route.sample(chainage),layout=carriagewayLayout(s.width);
   const lanes=[...layout.laneCentresM].sort((a,b)=>Math.abs(a-projected.lateral)-Math.abs(b-projected.lateral));
   for(const lane of lanes){
    const x=s.x+Math.cos(s.heading)*lane,z=s.z-Math.sin(s.heading)*lane;
    if(others.some(o=>Math.hypot(o.x-x,o.z-z)<9)||this.laneClosures?.occupies(chainage,lane,def.widthM,def.lengthM))continue;
    const state=this.vehicle,saved={position:{...state.position},heading:state.heading,rotation:state.rotation};
    state.position={x,y:s.y+.12+def.cogHeightM,z};state.heading=s.heading;state.rotation={x:0,y:Math.sin(s.heading/2),z:0,w:Math.cos(s.heading/2)};
    const at=this.route.project(x,z,chainage,50);
    if(this.movingHandoff&&!this.streamingPilot!.hasInstalledCollision(sweptCollisionSpan(this.route,state,at))){state.position=saved.position;state.heading=saved.heading;state.rotation=saved.rotation;continue;}
    state.speedMps=Math.min(Math.max(0,state.speedMps),6);state.lateralSpeedMps=0;state.verticalSpeedMps=0;state.yawRate=0;state.angularVelocity={x:0,y:0,z:0};
    state.cruiseActive=false;state.cruiseIntegral=0;
    this.physics.setVehicle(state);this.campaign.progressM=Math.max(0,chainage);this.clearTransientInput(true);
    return true;
   }
  }
  return false;
 }
 private async keyAction(action:Action){if(action==='pause'){if(this.ui.modal&&this.ui.modal!=='pause'){await this.action('close');return;}await this.action('pause');return;}if(this.mode!=='driving')return;
  if(['camera','service','photo','repair','autopilot'].includes(action)){await this.action(action);return;}
  switch(action){case 'performance':this.performanceMode=!this.performanceMode;break;case 'cruise':this.command.cruiseToggle=true;break;case 'limiter':this.vehicle.limiterEnabled=!this.vehicle.limiterEnabled;break;case 'targetUp':case 'targetDown':{if(this.autopilotOn){this.setAutopilotSpeed(stepAutopilotSpeed(this.settings.autopilotKmh,action==='targetUp',this.vehicle.speedMps*3.6,getVehicleDefinition(this.vehicle.definitionId).boostedEnvelopeMps*3.6));break;}const v=this.vehicle,delta=action==='targetUp'?10/3.6:-10/3.6,top=getVehicleDefinition(v.definitionId).boostedEnvelopeMps;
   // Cruise control steps from the speed it holds; otherwise the keys set the speed limiter.
   if(v.cruiseActive)v.cruiseTargetMps=Math.max(2,Math.min(top,v.cruiseTargetMps+delta));else v.limiterTargetMps=Math.max(0,Math.min(top,v.limiterTargetMps+delta));break;}case 'gearUp':this.command.shiftUp=true;break;case 'gearDown':this.command.shiftDown=true;break;case 'reset':this.resetRequested=true;break;}
 }
 /** The speed the autopilot holds (0: as fast as it can). It stays set for the next time. */
 private setAutopilotSpeed(kmh:number){this.settings=validateSettings({...this.settings,autopilotKmh:kmh});if(!saveSettings(this.settings))this.ui.toast('Browser settings storage is unavailable. The speed applies for this session.');this.ui.updateBindings(this.settings);}
 private setSpeedLimit(value:string){
  const kmh=Number(value);
  this.vehicle.limiterEnabled=value!==''&&Number.isFinite(kmh);
  if(this.vehicle.limiterEnabled)this.vehicle.limiterTargetMps=Math.min(getVehicleDefinition(this.vehicle.definitionId).boostedEnvelopeMps,Math.max(1,Math.round(kmh))/3.6);
 }
 /** Scenery, season, time of day and Freeplay's police belong to the whole drive: its checkpoint and its saved copy take them too, each staying where it is on the road. */
 private async changeLook(apply:(drive:CampaignState)=>void){
  const runId=this.campaign.runId,own=(kept:GameSnapshot<VehicleState>|null)=>kept?.campaign.runId===runId?kept:null;
  apply(this.campaign);const checkpoint=own(this.checkpoint);if(checkpoint)apply(checkpoint.campaign);
  try{await this.queueStore(async()=>{
   // Only edit the receipt of the latest successful write for this run. Its saved recovery and pose stay where they were.
   const saved=own(this.saved);if(!saved)return;
   const copy=structuredClone(saved);apply(copy.campaign);if(copy.recovery)apply(copy.recovery.campaign);
   validateSnapshot(copy);await this.writeSave(copy);
  });}catch(error){this.ui.toast(`The change is on, but could not be saved. ${error instanceof Error?error.message:String(error)}`);}
 }
 private assignKey(action:Action,code:string){const conflict=Object.entries(this.settings.bindings).find(([a,c])=>a!==action&&c===code);if(conflict){this.ui.toast(`That key is assigned to ${conflict[0]}. Choose another.`);return;}const arrow=arrowAlternateConflict(action,code);if(arrow){this.ui.toast(`${keyLabel(code)} always works as ${({throttle:'accelerate',brake:'brake',left:'steer left',right:'steer right'} as Record<string,string>)[arrow]} too. Choose another key.`);return;}const proposed=validateSettings({...this.settings,bindings:{...this.settings.bindings,[action]:code}});if(proposed.bindings[action]!==code){this.ui.toast('Use a letter, number, arrow, Shift, Space, + or −.');return;}this.settings=proposed;this.remapping=null;this.applySettings();this.showControls();}
 private async change(event:Event){if(this.profileBusy)return;const target=event.target as HTMLInputElement|HTMLSelectElement;if(!target)return;
  if(target instanceof HTMLSelectElement&&target.dataset.touchBinding){
   const action=target.dataset.touchBinding as Action
   if(Object.hasOwn(DEFAULT_BINDINGS,action)){this.assignKey(action,target.value);target.value=this.settings.bindings[action]}
   return
  }
  if(target.id==='record-log'){this.logbook.toggle((target as HTMLInputElement).checked);return;}
  if(target.id==='pause-autopilot-speed'){this.setAutopilotSpeed(Number(target.value));target.value=this.settings.autopilotKmh?String(this.settings.autopilotKmh):'';return;}
  if(target.id==='pause-speed'&&this.mode==='paused'){
   this.setSpeedLimit(target.value);
   target.value=this.vehicle.limiterEnabled?String(Math.round(this.vehicle.limiterTargetMps*3.6)):'';
   // Set during watch mode, the limit waits until the player drives again.
   if(this.autopilotOn)this.setLimiterAside();
   return;
  }
  if(this.mode==='paused'&&['pause-scenery','pause-season','pause-time','pause-police'].includes(target.id)){const value=target.value;await this.changeLook(drive=>{if(target.id==='pause-police'){setPolice(drive,value!=='off');if(value==='relaxed'||value==='balanced'||value==='relentless')drive.pursuit.difficulty=value;}else if(target.id==='pause-scenery')setScenery(drive,value==='christmas'?'christmas':'season');else if(target.id==='pause-season'){if(value==='spring'||value==='summer'||value==='autumn'||value==='winter')setSeason(drive,value);}else if(value==='cycle'||value==='day'||value==='night')setTimeOfDay(drive,value);});return;}
  if(target.dataset.setting){const key=target.dataset.setting as keyof Settings;const value=target instanceof HTMLInputElement&&target.type==='checkbox'?target.checked:typeof this.settings[key]==='number'?Number(target.value):target.value;this.settings=validateSettings({...this.settings,[key]:value});target.parentElement?.querySelector('output')?.replaceChildren(document.createTextNode(typeof value==='number'?sliderText(key,value):String(value)));this.applySettings();if(key==='quality'||key==='resolutionLines')this.ui.syncRenderScale(this.settings);}
  if(target.dataset.tune){const key=target.dataset.tune as keyof VehicleTuning;(this.vehicle.tuning as unknown as Record<string,unknown>)[key]=key==='tyreCompound'?target.value:Number(target.value);target.parentElement?.querySelector('output')?.replaceChildren(document.createTextNode(target.value));}
  if((target.dataset.cosmetic==='paint'||target.dataset.cosmetic==='wheelColor')&&/^#[a-fA-F0-9]{6}$/.test(target.value))this.vehicle.cosmetics[target.dataset.cosmetic]=target.value;
  if(target.dataset.cosmetic==='metallic'&&Number.isFinite(Number(target.value))){this.vehicle.cosmetics.metallic=Math.max(0,Math.min(1,Number(target.value)));target.parentElement?.querySelector('output')?.replaceChildren(document.createTextNode(String(this.vehicle.cosmetics.metallic)));}
  if(target.dataset.cosmetic==='stripe'&&target instanceof HTMLInputElement)this.vehicle.cosmetics.stripe=target.checked;
  if(target.dataset.tune||target.dataset.cosmetic){this.setups.keep(this.vehicle);this.ui.garagePower(this.vehicle);}
  if(target.id==='tuning-preset'&&target.value!=='custom'){this.vehicle.tuning={...TUNING_PRESETS[target.value]!};this.setups.keep(this.vehicle);this.ui.garage(this.vehicle);}
  if(target.id==='replay-camera'&&['replay','chase','cockpit'].includes(target.value))this.renderer.setCamera(target.value as 'replay'|'chase'|'cockpit');
  if(target.id==='replay-cursor'){if(this.replayExiting)return;this.replayTime=Number(target.value);this.replayPlaying=false;this.replayLastImpactS=null;this.lifecycle++;this.renderer.resetReplayCrashEffects?.();this.audioScenes?.reset();this.lastAudioCaption='';this.nextAudioCaptionS=0;await this.audio.pause();}
  if(target.id==='import-replay'&&target instanceof HTMLInputElement&&target.files?.[0]){
   if(!['paused','replay'].includes(this.mode)||this.transitionBusy)return;
   const file=target.files[0];if(file.size>MAX_REPLAY_FILE_BYTES)throw new Error('Replay file exceeds the supported size.');
   const generation=this.lifecycle;this.transitionBusy=true;
   const mode=this.mode,modal=this.ui.modal,attached=target.isConnected,stillCurrent=()=>!this.abort.signal.aborted&&generation===this.lifecycle&&mode===this.mode&&modal===this.ui.modal&&(!attached||target.isConnected);
   try{const bytes=await file.arrayBuffer();if(!stillCurrent())return;const data=await decodeReplayFile(bytes,this.route.id,this.manifest.route.sha256);if(!stillCurrent())return;
    if(this.race||this.route.id==='nrn-bc-hope-offline-v1'&&data.canyonVersion!==undefined&&data.canyonVersion>=2&&data.canyonVersion<ROAD_GEOMETRY_VERSION){const plan=await prepareCanyonReplay(this.route,data);if(!stillCurrent())return;migrateCanyonReplay(this.route,data,SOURCE_REVISION,plan);}
    if(await this.openReplay(data))this.ui.toast('Replay imported. Your paused drive is unchanged.');}
   finally{this.transitionBusy=false;target.value='';}
  }
  if(target.id==='import-save'&&target instanceof HTMLInputElement&&target.files?.[0]){
   if(!['menu','paused'].includes(this.mode)||this.transitionBusy)return;
   const file=target.files[0];if(file.size>4*1024**2+1024)throw new Error('Save file exceeds 4 MiB');
   const generation=this.lifecycle,choice=this.saveChoiceEpoch,mode=this.mode,modal=this.ui.modal,attached=target.isConnected;
   const stillCurrent=()=>!this.abort.signal.aborted&&generation===this.lifecycle&&choice===this.saveChoiceEpoch&&mode===this.mode&&modal===this.ui.modal&&(!attached||target.isConnected);
   this.transitionBusy=true;let handling=false;
   try{
    const text=await file.text();if(!stillCurrent())return;
    const snapshot=await this.decodeSaveFile(text,stillCurrent);if(!stillCurrent())return;
    validateRestoreWorld(snapshot,this.route.frame);
    const changed=await this.store.changedElsewhere();if(!stillCurrent())return;
    if(changed){
     // At the main menu no drive is at stake here: the other tab's is taken up as the saved one, and importing again replaces it.
     if(this.mode==='menu'){await this.readOtherSave(true,stillCurrent);if(!stillCurrent())return;handling=true;if(this.ui.modal==='saves')this.ui.saves();throw new Error('Not imported yet: another tab has saved a drive since. Continue journey opens that one. To replace it, import the file again.');}
     handling=true;this.otherSave=true;this.showPause();throw new Error('Not imported: another tab has saved a drive since. Choose first which one to keep.');
    }
    handling=true;let restoredRecovery=false;
    await this.restore(snapshot,false,undefined,restored=>{restoredRecovery=restored!==snapshot;return this.keepImported(restored);});if(!this.unfinished&&!restoredRecovery&&!this.abort.signal.aborted)this.ui.toast('Imported saved drive.');
   }catch(error){
    if(this.abort.signal.aborted||!handling&&!stillCurrent())return;
    // The drive is open but could not start, as when the graphics card answers too late: the pause menu says so and goes on from there. A word in passing left the car standing on the road.
    if(this.movingHandoff&&!this.ready||this.mode==='driving'&&this.campaign.paused)this.fail(error);else throw error;
   }finally{this.transitionBusy=false;target.value='';}
  }
 }
 private applySettings(){this.crash.slowMotion=this.settings.wreckSlowMotion;this.crash.setReducedMotion(this.settings.reducedMotion||!this.settings.cameraShake);if(!saveSettings(this.settings))this.ui.toast('Browser settings storage is unavailable. These preferences apply for this session.');this.ui.updateBindings(this.settings);this.audio.updateSettings(this.settings);this.input.updateSettings(this.settings);this.touch.configure(this.settings);this.syncAssists();if(this.renderer)this.renderer.setQuality(this.settings);document.documentElement.style.setProperty('--text-scale',String(this.settings.textScale));}
 private fail(error:unknown){if(this.fatal||this.abort.signal.aborted)return;
  // A lost device can surface as an error from the frame being drawn before the browser's own event arrives.
  if(this.ready&&GRAPHICS_INTERRUPTED.test(error instanceof Error?error.message:String(error))){console.warn(error);this.graphicsLost(error);return;}
  this.fatal=true;this.errorCount++;this.lifecycle++;this.running=false;this.ready=false;cancelAnimationFrame(this.frame);this.stopSimulation();this.clearTransientInput();this.input.setEnabled(false);this.mode='paused';setPaused(this.campaign,true);void this.audio.pause().catch(audioError=>console.warn('Audio pause failed',audioError));console.error(error);const message=error instanceof Error?error.message:String(error),report=this.report('error',message,error);this.logbook.pause('fatal',report.details);this.ui.error(message,report.details,isPassingFailure(error)&&(!(error instanceof TypeError)||/fetch|network|load failed/i.test(message)));}
 /** The game could not start at all. */
 startFailed(error:unknown){if(this.abort.signal.aborted)return;const message=error instanceof Error?error.message:String(error);this.ui.error(message,this.report('error',message,error).details,true);}
 async profileRendering(){
  if(!this.canProfileRendering())throw new Error('Pause the game before measuring rendering completion.');
  const generation=this.lifecycle;this.profileBusy=true;
  const check=()=>{if(!this.profileBusy||generation!==this.lifecycle||!this.clock.paused||!this.campaign.paused||!['menu','paused'].includes(this.mode))throw new Error('The paused rendering measurement was interrupted.');};
  try{return await this.renderer.profile(check);}finally{this.profileBusy=false;this.lastFrame=0;this.lastRender=0;}
 }
 private canProfileRendering(){return this.ready&&!this.transitionBusy&&!this.profileBusy&&['menu','paused'].includes(this.mode)&&this.clock.paused&&this.campaign.paused;}
 diagnostics(){const frames=[...this.metrics].sort((a,b)=>a-b),percentile=(p:number)=>frames.length?frames[Math.min(frames.length-1,Math.floor(frames.length*p))]:null;const streamingPilot=this.streamingPilot?{...this.streamingPilot.diagnostics(this.route.project(this.vehicle.position.x,this.vehicle.position.z,this.campaign.progressM,350).chainage),originShifts:this.streamingOriginShifts,collisionOrigin:vector(this.physics.origin),coverageError:this.handoffRequest?.error??null}:null;return {release:RELEASE_ID,mode:this.mode==='driving'&&this.campaign.paused?'resuming':this.mode,readyToDrive:this.mode==='driving'&&!this.campaign.paused&&!this.clock.paused,canProfileRendering:this.canProfileRendering(),frameTrace:this.stallFrameTrace?[...this.stallFrameTrace]:[...this.frameTrace],errors:this.errorCount,clockSteps:this.clock.totalSteps,stalls:this.clock.stalls,lastStall:this.clock.lastStall,stallContext:this.stallContext,simulationSeconds:this.campaign.elapsedS,simulationRate:this.simulationRate.diagnostics(),clock:{hitches:this.clock.hitches,droppedMs:this.clock.droppedMs},routeMetres:this.route.length,fullRoute:this.route.fullRouteComplete,worldHash:this.manifest.route.sha256,frameMs:{samples:frames.length,median:percentile(.5),p95:percentile(.95),p99:percentile(.99)},render:this.renderer?.diagnostics(),audioNodes:this.audio.nodeCount,audio:this.audio.diagnostics(),lastSaveS:this.lastAutoSaveS,physicsPosition:vector(this.vehicle.position),impactCount:this.physics.impactCount,lastImpact:structuredClone(this.physics.lastImpact),rivals:this.campaign.rivals.length,physicalRivals:this.physicalAgents?[...this.physicalAgents.physicalRivalIds]:[],actors:this.physicalAgents?{...this.physicalAgents.counts,events:this.physicalAgents.events.slice(-16)}:null,traffic:this.campaign.traffic.agents.length,streamingPilot};}
 private disposal:Promise<void>|null=null;
 dispose():Promise<void>{
  if(this.disposal)return this.disposal;
  // Publish the promise before any cleanup can call back into dispose. Closing downstream devices
  // makes retrying the entire teardown unsafe, so repeated callers receive the same result.
  let finish!:()=>void,fail!:(reason:unknown)=>void;
  this.disposal=new Promise<void>((resolve,reject)=>{finish=resolve;fail=reject;});
  void this.disposeGame().then(finish,fail);return this.disposal;
 }
 private async disposeGame():Promise<void>{
  this.lifecycle++;this.running=false;
  const failures:unknown[]=[];const close=(operation:()=>void)=>{try{operation();}catch(error){failures.push(error);}};
  close(()=>cancelAnimationFrame(this.frame));close(()=>window.clearTimeout(this.stallReportTimer));this.stallReportTimer=0;close(()=>this.input.dispose());close(()=>this.touch.dispose());
  close(()=>this.driveTab.set(false));close(()=>{void this.wakeLock.set(false);});close(()=>this.stopSimulation());
  const removeActors=()=>{close(()=>this.worldActors?.reset());close(()=>this.physicalAgents?.clear(this.campaign.rivals));};
  const moving=this.movingHandoff;
  // Release moving bodies before aborting streamed road collision: no live body should lose its support.
  if(moving){removeActors();close(()=>this.physics?.releaseVehicle());}
  close(()=>this.abort.abort());
  // Closing the hardware audio context may never answer. Stop its graph now, but retire all other devices without waiting for that receipt.
  const audioAt=failures.length,audioClosing=(async()=>{try{await this.audio.dispose();return [];}catch(error){return [error];}})();
  close(()=>this.store.close());if(!moving)removeActors();
  close(()=>this.streamingPilot?.dispose());close(()=>this.physics?.dispose());close(()=>this.renderer?.dispose());close(()=>this.ui.dispose());
  failures.splice(audioAt,0,...await audioClosing);
  if(failures.length)throw new AggregateError(failures,`Game teardown incomplete: ${String(failures[0])}`);
 }
}
