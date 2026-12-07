import {GameUI} from '../ui/interface';
import {GameRenderer} from '../render/renderer';
import {GameAudio} from '../audio/engine';
import {FixedClock} from './timing';
import {InputController} from './input';
import {defaultSettings,loadSettings,saveSettings,validateSettings,DEFAULT_BINDINGS} from './settings';
import type {Action,Settings} from './settings';
import {PhysicsWorld} from './physics-world';
import {consumedEnergyMj} from '../vehicles/energy';
import {PhysicalAgentCoordinator} from '../ai/physical-agents';
import {WorldActorManager} from '../ai/world-actors';
import {loadWorldRoute,loadWorldManifest} from '../world/route';
import type {WorldRoute,WorldManifest} from '../world/route';
import {loadWorldTerrain} from '../world/terrain';
import type {TerrainGrid} from '../world/terrain';
import {VEHICLES,getVehicleDefinition,createVehicleState,requestService,cancelService,validateVehicleState,TUNING_PRESETS,STOCK_TUNING} from '../vehicles';
import type {VehicleState,VehicleInput,VehicleTuning} from '../vehicles';
import {createCampaign,stepCampaign,setPaused,skipStory,drainCheckpointEvents,restoreCheckpoint,ReplayRecorder,sampleReplay,weatherGrip} from '../race';
import type {CampaignState,CampaignOptions,RouteMetadata,ReplayData} from '../race';
import {BrowserSaveStore,encodeSave,decodeSave,validateSnapshot} from '../storage';
import type {GameSnapshot} from '../storage';
type Mode='menu'|'driving'|'paused'|'photo'|'replay';
const RELEASE_ID='development-v0.1';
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
function download(text:string,name:string,type='application/json'){const url=URL.createObjectURL(new Blob([text],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}
/** Owns runtime lifecycle and makes UI actions modify actual simulation systems. */
export class TransCanadaGame {
 readonly ui:GameUI;settings:Settings=loadSettings();renderer!:GameRenderer;physics!:PhysicsWorld;private physicalAgents!:PhysicalAgentCoordinator;private worldActors!:WorldActorManager;
 route!:WorldRoute;manifest!:WorldManifest;terrain!:TerrainGrid;vehicle=createVehicleState(VEHICLES[0]!);campaign:CampaignState;
 private audio:GameAudio;private clock:FixedClock;private input:InputController;private store=new BrowserSaveStore<VehicleState>();
 private mode:Mode='menu';private frame=0;private lastFrame=0;private lastRender=0;private ready=false;private running=false;private performanceMode=false;private command:Partial<VehicleInput>={};
 private checkpoint:GameSnapshot<VehicleState>|null=null;private saved:GameSnapshot<VehicleState>|null=null;private recorder!:ReplayRecorder;private replay:ReplayData|null=null;private replayTime=0;private replayPlaying=false;
 private routeMetadata!:RouteMetadata;private lastImpact=0;private lastEnergy=0;private lastDistance=0;private remapping:Action|null=null;private lastAutoSaveS=0;
 private lifecycle=0;private transitionBusy=false;private fatal=false;private rendererNeedsRecovery=false;private drivingCamera:'chase'|'cockpit'='chase';private pauseReason='Your journey is paused.';
 private readonly abort=new AbortController();private metrics:number[]=[];private errorCount=0;private savedApi:Settings['api'];
 constructor(){
  this.campaign=createCampaign({carId:this.vehicle.definitionId,vehicleIds:VEHICLES.map(v=>v.id),startUtcMs:Date.UTC(2026,6,15,18)});setPaused(this.campaign,true);
  this.ui=new GameUI((action,value)=>void this.action(action,value).catch(e=>this.fail(e)));
  this.audio=new GameAudio(this.settings);this.savedApi=this.settings.api;
  this.clock=new FixedClock(dt=>this.step(dt),()=>this.pause('Rendering was interrupted. The simulation paused to keep the car and clock consistent.'));
  this.input=new InputController(this.settings,a=>void this.keyAction(a).catch(error=>this.fail(error)),()=>{if(this.mode==='driving')this.pause('Paused when the game lost focus.');});
  document.documentElement.style.setProperty('--text-scale',String(this.settings.textScale));
  document.addEventListener('change',e=>void this.change(e).catch(err=>this.ui.toast(String(err))),{signal:this.abort.signal});
  document.addEventListener('input',e=>{const t=e.target as HTMLInputElement;if(t.matches('[data-setting],[data-tune],[data-cosmetic],#replay-cursor'))void this.change(e).catch(err=>this.ui.toast(String(err)));},{signal:this.abort.signal});
  document.addEventListener('keydown',e=>{if(!this.remapping)return;e.preventDefault();e.stopImmediatePropagation();if(e.code==='Escape'){this.remapping=null;this.ui.controls(this.settings);return;}const action=this.remapping,conflict=Object.entries(this.settings.bindings).find(([a,c])=>a!==action&&c===e.code);if(conflict){this.ui.toast(`That key is assigned to ${conflict[0]}. Choose another.`);return;}const proposed=validateSettings({...this.settings,bindings:{...this.settings.bindings,[action]:e.code}});if(proposed.bindings[action]!==e.code){this.ui.toast('Use a letter, number, arrow, Shift, Space, + or −.');return;}this.settings=proposed;this.remapping=null;this.applySettings();this.ui.controls(this.settings);},{capture:true,signal:this.abort.signal});
 }
 async initialize(){this.ready=false;this.ui.loading('Verifying geographic source packages…');
  [this.manifest,this.route,this.terrain]=await Promise.all([loadWorldManifest(),loadWorldRoute(),loadWorldTerrain()]);
  this.spawnVehicle(this.vehicle.definitionId);this.ui.loading('Building road surfaces, terrain and the vehicle…');
  this.renderer=await GameRenderer.create(this.ui.canvas,this.route,this.terrain,this.settings,getVehicleDefinition(this.vehicle.definitionId),()=>this.graphicsLost());
  this.ui.loading('Starting the vehicle simulation…');this.physics=await PhysicsWorld.create(this.renderer.world.road,this.renderer.world.terrain,this.vehicle);
  this.routeMetadata={id:this.route.id,hash:this.manifest.route.sha256,lengthM:this.route.length,availableLengthM:this.route.length,complete:this.route.fullRouteComplete,region:'Coastal British Columbia',progressIsContinuous:true,roadSpeedMps:27.8,servicePointsM:[0,2000,4000,6000].filter(s=>s<this.route.length)};
  this.physicalAgents=new PhysicalAgentCoordinator(this.physics,this.route);this.renderer.setPhysicalStates(this.physicalAgents.states);this.renderer.setOrigin(this.physics.origin);
  this.worldActors=new WorldActorManager(this.physicalAgents,this.route,{terrainHeightAt:(x,z)=>this.terrain.sampleHeight(x,z)});this.renderer.setWorldActors(this.worldActors.scene);
  this.recorder=new ReplayRecorder(this.route.id,this.manifest.route.sha256);
  try{const result=await this.store.load({datasetId:this.route.id,routeHash:this.manifest.route.sha256});if(result){if(!validateVehicleState(result.snapshot.vehicle))throw new Error('Saved vehicle state is invalid');validateRestoreWorld(result.snapshot,this.route.frame);this.saved=result.snapshot;this.checkpoint=checkpointFromSave(result.snapshot);this.ui.setContinue(true);if(result.usedBackup)this.ui.toast('Recovered the previous valid save.');}}catch(e){this.ui.toast(e instanceof Error?e.message:'Save unavailable');}
  this.applySettings();this.renderer.update(this.vehicle,this.campaign,1/60,this.physics.body.rotation());await this.renderer.warmup();this.ready=true;this.ui.ready(this.route,this.manifest,this.renderer.api);this.ui.setMode('menu');
  if(this.renderer.fallbackReason)this.ui.toast(this.renderer.fallbackReason);this.running=true;this.frame=requestAnimationFrame(t=>this.tick(t));
  if(new URLSearchParams(location.search).has('diagnostics'))Object.defineProperty(window,'__tcr',{value:{snapshot:()=>this.snapshot(),diagnostics:()=>this.diagnostics(),audioStream:()=>this.audio.captureStream()},configurable:true});
 }
 private spawnVehicle(id:string){const prior=this.vehicle,def=getVehicleDefinition(id),p=this.route.sample(0),offset=Math.min(2.2,p.width*.23);this.vehicle=createVehicleState(def,{x:p.x+Math.cos(p.heading)*offset,y:p.y+.12+def.cogHeightM,z:p.z-Math.sin(p.heading)*offset});this.vehicle.heading=p.heading;if(prior.definitionId===id){this.vehicle.tuning=structuredClone(prior.tuning);this.vehicle.cosmetics=structuredClone(prior.cosmetics);}this.syncAssists();}
 private syncAssists(){this.vehicle.assists={abs:this.settings.abs,traction:this.settings.traction,stability:this.settings.stability,automaticGearbox:this.settings.automatic,steering:this.settings.steeringHelp};}
 private step(dt:number){if(this.mode!=='driving'||!this.ready)return;const sampled=this.input.sample(dt);const input={...sampled,...this.command,performanceMode:this.performanceMode};this.command={};
  const p=this.route.project(this.vehicle.position.x,this.vehicle.position.z,this.campaign.progressM,350),activeService=['requested','approaching','connecting','transferring'].includes(this.vehicle.service.phase),behind=this.vehicle.service.phase==='approaching'?Math.max(0,24-this.vehicle.service.phaseTimeS*5):0;const atStation=this.isAtStation(p);
  const agentContext={playerProgressM:this.campaign.progressM,elapsedS:this.campaign.elapsedS,routeMetadata:this.routeMetadata,environment:{grip:weatherGrip(this.campaign.weather),ambientTemperatureC:this.campaign.weather.temperatureC,windForwardMps:this.campaign.weather.windMps*.3}};
  this.worldActors.beforePhysics(this.campaign,agentContext);
  this.physicalAgents.prepare(this.campaign.rivals,agentContext);
  this.physics.step(input,{...agentContext.environment,grip:agentContext.environment.grip*(p.distance>p.sample.width/2?.58:1),gradeRad:Math.atan(p.sample.grade),service:activeService?{partnerPresent:this.vehicle.service.mode==='mobile'||atStation,resource:this.vehicle.service.resource,relativeSpeedMps:behind>0?5:0,distanceM:this.vehicle.service.mode==='stationary'?0:Math.hypot(5.8,behind),atStation}:undefined},dt);
  this.physicalAgents.finish(this.campaign.rivals,agentContext);
  this.worldActors.afterPhysics(this.campaign,agentContext,dt);
  // Keep GPU/physics floats local without changing global saved metre coordinates.
  const ox=this.vehicle.position.x-this.physics.origin.x,oz=this.vehicle.position.z-this.physics.origin.z;
  if(Math.hypot(ox,oz)>2048){this.physics.rebase({x:Math.round(ox/256)*256,y:0,z:Math.round(oz/256)*256});this.renderer.setOrigin(this.physics.origin);}
  const projected=this.route.project(this.vehicle.position.x,this.vehicle.position.z,this.campaign.progressM,350),impact=this.physics.impactCount!==this.lastImpact;this.lastImpact=this.physics.impactCount;
  const energy=consumedEnergyMj(this.vehicle),unsafeWorld=this.vehicle.position.y<this.terrain.waterLevelLocal-3||projected.distance>250;
  stepCampaign(this.campaign,dt,{progressM:projected.chainage,speedMps:this.vehicle.speedMps,distanceDeltaM:this.vehicle.distanceM-this.lastDistance,damage:this.vehicle.destroyed||unsafeWorld?1:this.vehicle.damage.structure,energyUsed:Math.max(0,energy-this.lastEnergy),energyFraction:getVehicleDefinition(this.vehicle.definitionId).propulsion==='electric'?this.vehicle.batteryKwh/getVehicleDefinition(this.vehicle.definitionId).batteryCapacityKwh:this.vehicle.fuelL/getVehicleDefinition(this.vehicle.definitionId).fuelCapacityL,collisionSeverity:impact?Math.min(1,(this.physics.lastImpact?.deltaVMps??0)/25):0,onRoad:projected.distance<=projected.sample.width/2+1,serviceActive:activeService,nearbyPursuers:this.worldActors.nearbyPursuers,raceIncident:this.worldActors.observedRaceIncident},{...this.routeMetadata,physicalRivalIds:this.physicalAgents.physicalRivalIds,managedTrafficIds:this.worldActors.managedTrafficIds});
  this.physicalAgents.synchronizeFar(this.campaign.rivals);
  this.lastDistance=this.vehicle.distanceM;this.lastEnergy=energy;
  const events=drainCheckpointEvents(this.campaign);if(events.length&&!this.vehicle.destroyed){this.checkpoint=this.snapshot();void this.persist(this.checkpoint).catch(e=>this.ui.toast(String(e)));}
  if(this.campaign.status==='restart-required'){this.pause(this.campaign.pursuit.stage==='caught'?'The fictional race response stopped your run. Restore the last checkpoint to continue.':'Your vehicle needs recovery. Restore the last checkpoint to continue.');return;}
  if(this.campaign.status==='coverage-end'||projected.chainage>=this.route.length-8){this.campaign.status='coverage-end';this.pause('You reached the end of the verified development section. The full Canada route is not yet packaged. Your progress is preserved.');return;}
  if(this.recorder.shouldRecord(this.campaign.elapsedS))this.recorder.record({timeS:this.campaign.elapsedS,worldUtcMs:this.campaign.worldUtcMs,progressM:this.campaign.progressM,weather:this.campaign.weather,events:this.campaign.director.active?[this.campaign.director.active.id]:[],vehicles:[{id:'player',carId:this.vehicle.definitionId,x:this.vehicle.position.x,y:this.vehicle.position.y,z:this.vehicle.position.z,heading:this.vehicle.heading,speedMps:this.vehicle.speedMps,steer:this.vehicle.steeringAngleRad,wheelAngle:this.vehicle.wheels.frontLeft.angleRad,damage:this.vehicle.damage.body,paint:this.vehicle.cosmetics.paint,...(this.vehicle.rotation?{rotation:{...this.vehicle.rotation}}:{}),wheels:Object.fromEntries(Object.entries(this.vehicle.wheels).map(([id,w])=>[id,{angleRad:w.angleRad,compressionM:w.compressionM,angularSpeedRad:w.angularSpeedRad}]))},...this.campaign.rivals.filter(r=>this.physicalAgents.states.has(r.id)&&Math.abs(r.progressM-this.campaign.progressM)<600&&r.status!=='queued').map(r=>{const pose=r.vehicle.position;return{id:r.id,carId:r.carId,x:pose.x,y:pose.y,z:pose.z,heading:r.vehicle.heading,speedMps:r.speedMps,steer:r.vehicle.steeringAngleRad,wheelAngle:r.vehicle.wheels.frontLeft.angleRad,damage:r.damage,paint:r.vehicle.cosmetics.paint,...(r.vehicle.rotation?{rotation:{...r.vehicle.rotation}}:{}),wheels:Object.fromEntries(Object.entries(r.vehicle.wheels).map(([id,w])=>[id,{angleRad:w.angleRad,compressionM:w.compressionM,angularSpeedRad:w.angularSpeedRad}]))};}),...this.worldActors.replayVehicles()],aircraft:this.worldActors.replayAircraft()});
 }
 private tick(now:number){if(!this.running)return;this.frame=requestAnimationFrame(t=>this.tick(t));const frameMs=this.lastFrame?now-this.lastFrame:16.67;this.lastFrame=now;if(!this.ready)return;
  try{this.clock.advance(now);const dt=Math.min(.1,frameMs/1000);if(this.mode==='replay'&&this.replay){if(this.replayPlaying){this.replayTime=Math.min(this.replay.frames.at(-1)!.timeS,this.replayTime+dt);if(this.replayTime>=this.replay.frames.at(-1)!.timeS)this.replayPlaying=false;}this.renderReplay(dt);}else this.renderer.update(this.vehicle,this.campaign,dt,this.physics.body.rotation());
   if(this.mode==='driving'){const def=getVehicleDefinition(this.vehicle.definitionId);this.audio.update({speedMps:this.vehicle.speedMps,rpm:this.vehicle.engineRpm,redline:def.redlineRpm,throttle:this.input.sample(0).throttle,slip:this.vehicle.wheels.frontLeft.slipAngleRad,nitro:this.vehicle.nitroActive,electric:def.propulsion==='electric',cylinders:def.cylinders,turbo:def.turbocharged?this.vehicle.turboSpool:0,gear:this.vehicle.gear,rain:this.campaign.weather.kind==='rain'?this.campaign.weather.intensity:0,pursuit:this.campaign.pursuit.heat/100,cockpit:this.renderer.cameraMode==='cockpit',tunnel:this.route.sample(this.campaign.progressM).structure==='tunnel'});}
   const fps=this.settings.targetFps;if(!fps||now-this.lastRender>=1000/fps-1){const presentedFrameMs=this.lastRender?now-this.lastRender:frameMs;if(this.renderer.render(presentedFrameMs)!==false){this.lastRender=now;if(this.mode==='driving'){this.metrics.push(presentedFrameMs);if(this.metrics.length>7200)this.metrics.shift();}}}
   if(this.mode==='driving')this.ui.hudUpdate(this.vehicle,this.campaign,this.performanceMode,now);
  }catch(e){this.fail(e);}
 }
 private renderReplay(dt:number){
  const frame=sampleReplay(this.replay!,this.replayTime);if(!frame)return;
  const player=frame.vehicles.find(v=>v.id==='player');if(!player)return;
  const vehicle:VehicleState={...this.vehicle,position:{x:player.x,y:player.y,z:player.z},heading:player.heading,speedMps:player.speedMps,steeringAngleRad:player.steer,damage:{...this.vehicle.damage,body:player.damage},wheels:{...this.vehicle.wheels}};
  if(player.rotation)vehicle.rotation={...player.rotation};else delete vehicle.rotation;
  if(player.paint)vehicle.cosmetics={...this.vehicle.cosmetics,paint:player.paint};
  for(const key of Object.keys(vehicle.wheels) as (keyof typeof vehicle.wheels)[])vehicle.wheels[key]={...this.vehicle.wheels[key],angleRad:player.wheelAngle,...player.wheels?.[key]};
  const campaign={...this.campaign,worldUtcMs:frame.worldUtcMs,weather:frame.weather,progressM:frame.progressM};
  this.renderer.setReplayFrame(frame);this.renderer.update(vehicle,campaign,dt,player.rotation);
  const slider=document.querySelector<HTMLInputElement>('#replay-cursor');if(slider)slider.value=String(this.replayTime);
  const output=document.querySelector('#replay-time');if(output)output.textContent=`${this.replayTime.toFixed(1)} s`;
 }
 private clearTransientInput(){this.command={};this.input.clear();}
 private graphicsLost(){this.rendererNeedsRecovery=true;this.pause('The graphics device was interrupted. Return to the main menu to rebuild the renderer.');}
 private recoveryAvailable(){return this.checkpoint!==null&&this.checkpoint.campaign.runId===this.campaign.runId;}
 private isAtStation(position:ReturnType<WorldRoute['project']>){return position.distance<=position.sample.width/2+8&&Math.abs(this.vehicle.speedMps)<.5&&(this.routeMetadata.servicePointsM??[]).some(point=>Math.abs(position.chainage-point)<25);}
 private canSave(){
  if(this.vehicle.destroyed||!['racing','finale'].includes(this.campaign.status))return false;
  const position=this.route.project(this.vehicle.position.x,this.vehicle.position.z,this.campaign.progressM,350);
  return position.distance<=position.sample.width/2+1&&Object.values(this.vehicle.wheels).filter(wheel=>wheel.grounded).length>=2;
 }
 pause(reason?:string){
  if(!this.ready)return;this.lifecycle++;this.clock.pause();this.clearTransientInput();this.input.setEnabled(false);setPaused(this.campaign,true);
  void this.audio.pause().catch(error=>console.warn('Audio pause failed',error));
  this.mode='paused';this.ui.setMode('paused');this.pauseReason=reason??'Your journey is paused.';
  this.ui.pause(this.pauseReason,{canResume:!['restart-required','coverage-end','finished'].includes(this.campaign.status)&&!this.rendererNeedsRecovery,canRestore:this.recoveryAvailable(),canSave:this.canSave()});
 }
 private async resume(){
  if(['restart-required','coverage-end','finished'].includes(this.campaign.status)||this.rendererNeedsRecovery){this.ui.toast(this.rendererNeedsRecovery?'Return to the main menu to rebuild the graphics device.':'Restore an available recovery checkpoint before continuing.');return;}
  const generation=++this.lifecycle;this.clearTransientInput();this.clock.pause();this.input.setEnabled(false);this.mode='driving';this.renderer.setReplayFrame(null);this.renderer.setCamera(this.drivingCamera);this.renderer.update(this.vehicle,this.campaign,0,this.physics.body.rotation());await this.renderer.warmup();if(generation!==this.lifecycle)return;this.ui.closeModal();this.mode='driving';this.ui.setMode('driving');this.clock.resume();this.input.setEnabled(true);setPaused(this.campaign,false);
  try{await this.audio.unlock();if(generation!==this.lifecycle||this.mode!=='driving')await this.audio.pause();}catch{if(generation===this.lifecycle)this.ui.toast('Audio is unavailable. Driving continues; check your browser sound permission.');}
 }
 private snapshot():GameSnapshot<VehicleState>{this.physicalAgents.synchronize(this.campaign.rivals);this.worldActors.synchronize(this.campaign);return {schemaVersion:1,releaseId:RELEASE_ID,datasetId:this.route.id,routeHash:this.manifest.route.sha256,campaign:structuredClone(this.campaign),vehicle:structuredClone(this.vehicle),globalPosition:this.route.frame.toGlobal(this.vehicle.position),settingsRef:'settings:v1',runtime:{performanceMode:this.performanceMode,camera:this.drivingCamera}};}
 private async persist(snapshot=this.snapshot()){
  const saved=withRecovery(snapshot,this.checkpoint);await this.store.save(saved);this.saved=saved;this.ui.setContinue(true);this.lastAutoSaveS=snapshot.campaign.elapsedS;
 }
 private async restore(snapshot:GameSnapshot<VehicleState>,retry=false){
  validateRestoreWorld(snapshot,this.route.frame);
  const checkpoint=retry?withoutRecovery(snapshot):checkpointFromSave(snapshot);
  this.lifecycle++;this.clock.pause();this.clearTransientInput();this.input.setEnabled(false);
  this.worldActors.reset();this.physicalAgents.clear(this.campaign.rivals);
  this.vehicle=structuredClone(snapshot.vehicle);this.campaign=retry?restoreCheckpoint(snapshot.campaign,this.campaign.stats.retries+1):structuredClone(snapshot.campaign);
  this.campaign.stats.energyUsed=consumedEnergyMj(this.vehicle);this.campaign.stats.energyUnit='MJ';
  this.checkpoint=checkpoint;this.performanceMode=snapshot.runtime?.performanceMode??false;this.drivingCamera=snapshot.runtime?.camera??'chase';this.syncAssists();
  this.physics.setVehicle(this.vehicle);this.renderer.setReplayFrame(null);this.renderer.setCar(getVehicleDefinition(this.vehicle.definitionId));this.recorder.clear();this.replay=null;this.replayPlaying=false;
  this.lastDistance=this.vehicle.distanceM;this.lastEnergy=consumedEnergyMj(this.vehicle);this.lastImpact=this.physics.impactCount;
  if(!checkpoint)this.ui.toast('This older save has no separate recovery checkpoint. It can resume, and the next valid checkpoint will add one.');
  if(['restart-required','coverage-end','finished'].includes(this.campaign.status))this.pause('This save is at a stopped state. Restore its recovery checkpoint to continue.');else await this.resume();
 }
 private async returnHome(){
  this.lifecycle++;this.clock.pause();this.clearTransientInput();this.input.setEnabled(false);setPaused(this.campaign,true);await this.audio.pause();this.mode='menu';this.replay=null;this.replayPlaying=false;this.ui.closeModal();this.ui.setMode('menu');this.renderer.setReplayFrame(null);
  if(this.savedApi!==this.settings.api||this.rendererNeedsRecovery){
   this.ready=false;this.ui.loading('Rebuilding the graphics device…');this.renderer.dispose();
   this.renderer=await GameRenderer.create(this.ui.canvas,this.route,this.terrain,this.settings,getVehicleDefinition(this.vehicle.definitionId),()=>this.graphicsLost());
   this.renderer.setPhysicalStates(this.physicalAgents.states);this.renderer.setOrigin(this.physics.origin);this.renderer.setWorldActors(this.worldActors.scene);
   this.savedApi=this.settings.api;this.rendererNeedsRecovery=false;this.ready=true;this.ui.ready(this.route,this.manifest,this.renderer.api);
  }
  this.renderer.setCamera('menu');
 }
 private async action(action:string,value?:string){if(action==='retry'){location.reload();return;}if(!this.ready)return;
  const transition=['begin','continue','restart','home'].includes(action);if(transition&&this.transitionBusy)return;if(transition)this.transitionBusy=true;
  try{switch(action){
   case 'new':if(this.mode==='driving')this.pause();this.ui.startOptions();break;
   case 'begin':{const val=(id:string)=>(document.querySelector('#'+id) as HTMLSelectElement).value;const options:CampaignOptions={carId:this.vehicle.definitionId,mode:val('start-mode') as CampaignOptions['mode'],season:val('start-season') as CampaignOptions['season'],difficulty:val('start-difficulty') as CampaignOptions['difficulty'],initialWeather:val('start-weather') as CampaignOptions['initialWeather'],seed:crypto.getRandomValues(new Uint32Array(1))[0],vehicleIds:VEHICLES.map(v=>v.id)};const month={spring:3,summer:6,autumn:9,winter:11}[options.season!];options.startUtcMs=Date.UTC(2026,month,15,18);this.worldActors.reset();this.physicalAgents.clear(this.campaign.rivals);this.spawnVehicle(this.vehicle.definitionId);this.physics.setVehicle(this.vehicle);this.campaign=createCampaign(options);this.performanceMode=false;this.drivingCamera='chase';this.clearTransientInput();this.recorder.clear();this.replay=null;this.replayPlaying=false;this.renderer.setReplayFrame(null);this.lastDistance=0;this.lastEnergy=0;this.lastImpact=this.physics.impactCount;this.checkpoint=this.snapshot();try{await this.persist(this.checkpoint);}catch(error){this.ui.toast(`This browser could not save. Your in-memory recovery checkpoint is available: ${error instanceof Error?error.message:String(error)}`);}await this.resume();break;}
   case 'continue':if(this.saved)await this.restore(this.saved);break;
   case 'pause':if(this.mode==='driving')this.pause();else if(this.mode==='photo')await this.action('photo-exit');else if(this.mode==='replay')await this.action('replay-exit');else if(this.mode==='paused')await this.resume();break;
   case 'resume':await this.resume();break;
   case 'home':await this.returnHome();break;
   case 'garage':if(this.mode==='driving')this.pause();if(this.mode!=='menu'){this.ui.toast('Return to the main menu to choose a new car for a new drive.');break;}this.ui.garage(this.vehicle);break;
   case 'select-car':{if(this.mode!=='menu')break;const def=getVehicleDefinition(value!);this.worldActors.reset();this.physicalAgents.clear(this.campaign.rivals);this.spawnVehicle(def.id);this.physics.setVehicle(this.vehicle);this.renderer.setCar(def);this.campaign=createCampaign({carId:def.id,vehicleIds:VEHICLES.map(v=>v.id),startUtcMs:Date.UTC(2026,6,15,18)});setPaused(this.campaign,true);this.ui.garage(this.vehicle);break;}
   case 'reset-tuning':this.vehicle.tuning={...STOCK_TUNING};this.ui.garage(this.vehicle);break;
   case 'settings':if(this.mode==='driving')this.pause();this.ui.settings(this.settings);break;
   case 'controls':if(this.mode==='driving')this.pause();this.ui.controls(this.settings);break;
   case 'credits':this.ui.credits(this.manifest);break;
   case 'reset-settings':this.settings=defaultSettings();this.applySettings();this.ui.settings(this.settings);break;
   case 'reset-controls':this.settings.bindings={...DEFAULT_BINDINGS};this.applySettings();this.ui.controls(this.settings);break;
   case 'remap':this.remapping=value as Action;this.ui.toast(`Press a new key for ${value}. Escape cancels.`);break;
   case 'close':this.remapping=null;if(this.mode==='replay'){await this.action('replay-exit');break;}if(this.mode==='photo'){await this.action('photo-exit');break;}if(this.ui.modal==='pause'){await this.resume();break;}this.ui.closeModal();if(this.mode==='paused')this.pause(this.pauseReason);break;
   case 'camera':this.drivingCamera=this.drivingCamera==='cockpit'?'chase':'cockpit';this.renderer.setCamera(this.drivingCamera);break;
   case 'service':if(['requested','approaching','connecting','transferring'].includes(this.vehicle.service.phase)){cancelService(this.vehicle);this.ui.toast('Support request cancelled.');}else this.ui.toast(requestService(this.vehicle,'mobile')?'Fictional support vehicle requested. Keep a steady pace for the in-game link.':'Support is unavailable or your energy is already full.');break;
   case 'station-service':{const position=this.route.project(this.vehicle.position.x,this.vehicle.position.z,this.campaign.progressM,350),atStation=this.isAtStation(position);if(!atStation){this.ui.toast('Stop at a marked fictional service point to use stationary replenishment.');break;}this.ui.toast(requestService(this.vehicle,'stationary')?'Station service requested. Resume the drive to complete replenishment.':'No compatible replenishment needed, or another support request is active.');break;}
   case 'skip-story':skipStory(this.campaign);break;
   case 'save':if(!this.canSave()){this.ui.toast('Save after the vehicle is safely on the road. Your recovery checkpoint is unchanged.');break;}try{await this.persist();this.ui.toast('Drive saved to this browser.');}catch(error){this.ui.toast(`Save was not written; your previous save is preserved. ${error instanceof Error?error.message:String(error)}`);}break;
   case 'restart':if(this.recoveryAvailable()){await this.restore(this.checkpoint!,true);try{await this.persist();}catch(error){this.ui.toast(`Recovery restored in memory, but browser storage is unavailable: ${error instanceof Error?error.message:String(error)}`);}}else this.ui.toast('This drive has no stored recovery checkpoint. A manual save is not a checkpoint.');break;
   case 'export':download(await encodeSave(withRecovery(this.snapshot(),this.checkpoint)),'transcanada-race-save.json');break;
   case 'photo':this.lifecycle++;this.clearTransientInput();this.clock.pause();this.input.setEnabled(false);setPaused(this.campaign,true);await this.audio.pause();this.mode='photo';this.ui.closeModal();this.ui.setMode('photo');this.renderer.setCamera('photo');break;
   case 'capture':this.renderer.capturePhoto();this.ui.toast('Saving the rendered frame.');break;
   case 'photo-exit':this.renderer.setCamera(this.drivingCamera);this.pause();break;
   case 'replay':{this.replay=this.recorder.snapshot();if(this.replay.frames.length<2){this.ui.toast('Drive for a moment to record a replay.');break;}this.lifecycle++;this.clearTransientInput();this.replayPlaying=false;this.mode='replay';this.clock.pause();this.input.setEnabled(false);setPaused(this.campaign,true);await this.audio.pause();this.ui.setMode('replay');this.renderer.setCamera('replay');this.replayTime=this.replay.frames[0]!.timeS;this.ui.replay(this.replayTime,this.replay.frames.at(-1)!.timeS,this.replayTime);break;}
   case 'replay-play':this.replayPlaying=!this.replayPlaying;break;
   case 'replay-exit':this.replayPlaying=false;this.replay=null;document.querySelector('#overlay')?.classList.remove('replay-overlay');this.renderer.setReplayFrame(null);this.renderer.setCamera(this.drivingCamera);this.pause();break;
   case 'replay-export':download(this.recorder.export(),'transcanada-race-replay.json');break;
   case 'fullscreen':if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();break;
  }}finally{if(transition)this.transitionBusy=false;}
 }
 private async keyAction(action:Action){if(action==='pause'){if(this.ui.modal&&this.ui.modal!=='pause'){await this.action('close');return;}await this.action('pause');return;}if(this.mode!=='driving')return;
  if(['camera','service','photo'].includes(action)){await this.action(action);return;}
  switch(action){case 'performance':this.performanceMode=!this.performanceMode;break;case 'cruise':this.command.cruiseToggle=true;break;case 'limiter':this.vehicle.limiterEnabled=!this.vehicle.limiterEnabled;break;case 'targetUp':case 'targetDown':{const delta=action==='targetUp'?10/3.6:-10/3.6;this.vehicle.limiterTargetMps=Math.max(0,Math.min(getVehicleDefinition(this.vehicle.definitionId).boostedEnvelopeMps,this.vehicle.limiterTargetMps+delta));this.vehicle.cruiseTargetMps=this.vehicle.limiterTargetMps;break;}case 'gearUp':this.command.shiftUp=true;break;case 'gearDown':this.command.shiftDown=true;break;}
 }
 private async change(event:Event){const target=event.target as HTMLInputElement|HTMLSelectElement;if(!target)return;
  if(target.dataset.setting){const key=target.dataset.setting as keyof Settings;const value=target instanceof HTMLInputElement&&target.type==='checkbox'?target.checked:typeof this.settings[key]==='number'?Number(target.value):target.value;this.settings=validateSettings({...this.settings,[key]:value});target.parentElement?.querySelector('output')?.replaceChildren(document.createTextNode(String(value)));this.applySettings();}
  if(target.dataset.tune){const key=target.dataset.tune as keyof VehicleTuning;(this.vehicle.tuning as unknown as Record<string,unknown>)[key]=key==='tyreCompound'?target.value:Number(target.value);target.parentElement?.querySelector('output')?.replaceChildren(document.createTextNode(target.value));}
  if(target.dataset.cosmetic==='paint')this.vehicle.cosmetics.paint=target.value;
  if(target.id==='tuning-preset'&&target.value!=='custom'){this.vehicle.tuning={...TUNING_PRESETS[target.value]!};this.ui.garage(this.vehicle);}
  if(target.id==='replay-camera'&&['replay','chase','cockpit'].includes(target.value))this.renderer.setCamera(target.value as 'replay'|'chase'|'cockpit');
  if(target.id==='replay-cursor'){this.replayTime=Number(target.value);this.replayPlaying=false;}
  if(target.id==='import-save'&&target instanceof HTMLInputElement&&target.files?.[0]){if(target.files[0].size>4*1024**2+1024)throw new Error('Save file exceeds 4 MiB');if(this.transitionBusy)return;this.transitionBusy=true;try{const snapshot=await decodeSave<VehicleState>(await target.files[0].text(),{datasetId:this.route.id,routeHash:this.manifest.route.sha256});validateRestoreWorld(snapshot,this.route.frame);await this.store.save(snapshot);this.saved=snapshot;this.ui.setContinue(true);await this.restore(snapshot);this.ui.toast('Imported saved drive.');}finally{this.transitionBusy=false;target.value='';}}
 }
 private applySettings(){if(!saveSettings(this.settings))this.ui.toast('Browser settings storage is unavailable. These preferences apply for this session.');this.ui.updateBindings(this.settings);this.audio.updateSettings(this.settings);this.input.updateSettings(this.settings);this.syncAssists();if(this.renderer)this.renderer.setQuality(this.settings);document.documentElement.style.setProperty('--text-scale',String(this.settings.textScale));}
 private fail(error:unknown){if(this.fatal)return;this.fatal=true;this.errorCount++;this.lifecycle++;this.running=false;this.ready=false;cancelAnimationFrame(this.frame);this.clock.pause();this.clearTransientInput();this.input.setEnabled(false);this.mode='paused';setPaused(this.campaign,true);void this.audio.pause().catch(audioError=>console.warn('Audio pause failed',audioError));console.error(error);this.ui.error(error instanceof Error?error.message:String(error));}
 diagnostics(){const frames=[...this.metrics].sort((a,b)=>a-b),percentile=(p:number)=>frames.length?frames[Math.min(frames.length-1,Math.floor(frames.length*p))]:null;return {release:RELEASE_ID,mode:this.mode==='driving'&&this.campaign.paused?'resuming':this.mode,readyToDrive:this.mode==='driving'&&!this.campaign.paused&&!this.clock.paused,errors:this.errorCount,clockSteps:this.clock.totalSteps,stalls:this.clock.stalls,simulationSeconds:this.campaign.elapsedS,routeMetres:this.route.length,fullRoute:this.route.fullRouteComplete,worldHash:this.manifest.route.sha256,frameMs:{samples:frames.length,median:percentile(.5),p95:percentile(.95),p99:percentile(.99)},render:this.renderer?.diagnostics(),audioNodes:this.audio.nodeCount,lastSaveS:this.lastAutoSaveS,physicsPosition:vector(this.vehicle.position),rivals:this.campaign.rivals.length,traffic:this.campaign.traffic.agents.length};}
 async dispose(){this.lifecycle++;this.running=false;cancelAnimationFrame(this.frame);this.abort.abort();this.input.dispose();this.clock.pause();await this.audio.dispose();this.store.close();this.worldActors?.reset();this.physicalAgents?.clear(this.campaign.rivals);this.physics?.dispose();this.renderer?.dispose();this.ui.dispose();}
}
