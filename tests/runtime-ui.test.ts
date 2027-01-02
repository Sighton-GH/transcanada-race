// @vitest-environment happy-dom
// DOM/controller unit integration only; this is not browser/WebGL acceptance evidence.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameUI } from '../src/ui/interface';
import { TransCanadaGame, checkpointFromSave, withRecovery, validateRestoreWorld } from '../src/app/game';
import { WorldRoute } from '../src/world/route';
import type { WorldManifest } from '../src/world/route';
import { geodesicDistance } from '../src/world/geodesy';
import { createCampaign } from '../src/race/campaign';
import {drawnWeather,rainOf} from '../src/race/drive-look';
import type { Surroundings } from '../src/race/surroundings';
import {rolling,scrub} from '../src/audio/road';
import { ReplayRecorder, importReplay, type ReplayData } from '../src/race/replay';
import { decodeReplayFile, encodeReplayFile, MAX_REPLAY_FILE_BYTES } from '../src/race/replay-file';
import { Blob as NodeBlob } from 'node:buffer';
import {applyCollision} from '../src/vehicles/damage';
import { VEHICLES, createVehicleState } from '../src/vehicles';
import { encodeSave, decodeSave, SaveError } from '../src/storage/save';
import { BrowserSaveStore } from '../src/storage/browser-store';
import { FakeIDB } from './support/fake-storage';
import type { GameSnapshot } from '../src/storage/save';
import type { VehicleState } from '../src/vehicles';
import { defaultSettings } from '../src/app/settings';
import {repairPriceText} from '../src/app/service-bill';
import type { FixedClock } from '../src/app/timing';
import type { RouteMetadata } from '../src/race/types';
import { RACE_SECTIONS } from '../src/race/legs';
const mocks=vi.hoisted(()=>({createRenderer:vi.fn(),audioUnlock:vi.fn(async():Promise<void>=>undefined),audioPause:vi.fn(async():Promise<void>=>undefined)}));
vi.mock('../src/render/renderer',()=>({GameRenderer:{create:mocks.createRenderer}}));
vi.mock('../src/audio/engine',()=>({GameAudio:class{nodeCount=0;unlock=mocks.audioUnlock;pause=mocks.audioPause;setPlaybackHold=vi.fn();update=vi.fn();playUI=vi.fn();playImpact=vi.fn(()=>true);finishReplayImpact=vi.fn(async()=>undefined);diagnostics=vi.fn(()=>({nodes:0,spatialIds:[],state:'locked',running:false,muted:false}));updateSettings=vi.fn();dispose=vi.fn(async()=>undefined);captureStream=vi.fn();}}));
const fixtures:TransCanadaGame[]=[];
function routeFixture(){
 const origin={lat:49.3,lon:-123.2,height:5};let chainage=0;
 const points=Array.from({length:21},(_,i)=>{const point={lat:origin.lat+i*.001,lon:origin.lon,height:5};if(i)chainage+=geodesicDistance({...origin,lat:origin.lat+(i-1)*.001},point);return {...point,chainage,width:8,sourceId:'synthetic-unit-fixture'};});
 return new WorldRoute({schemaVersion:1,id:'synthetic-controller-fixture',title:'Synthetic controller fixture',fullRouteComplete:false,elevationStatus:'fixture',sourceIds:['fixture'],origin,points});
}
function manifestFor(route:WorldRoute):WorldManifest{return {schemaVersion:1,id:'fixture',title:'Synthetic fixture',fullRouteComplete:false,totalLength:route.length,coverage:'Unit fixture only',route:{id:'fixture',url:'/world/fixture.json',sha256:'fixturehash',bytes:0,startChainage:0,endChainage:route.length},attribution:['Unit fixture'],knownLimitations:['Not geographic data']};}
function rendererStub(){return {profile:vi.fn(async(check:()=>void)=>{check();return {fixtureProfile:true};}),warmup:vi.fn(async():Promise<void>=>undefined),update:vi.fn(),endMouseLook:vi.fn(),setPresenter:vi.fn(),render:vi.fn(),setReplayFrame:vi.fn(),setPhysicalStates:vi.fn(),setWorldActors:vi.fn(),setOrigin:vi.fn(),setVertical:vi.fn(),setCamera:vi.fn(),setCar:vi.fn(),setQuality:vi.fn(),setCrash:vi.fn(),dispose:vi.fn(),capturePhoto:vi.fn(),diagnostics:vi.fn(),world:{roadChainageAt:vi.fn(()=>undefined),solids:[]},frameSubmissionDiagnostics:vi.fn(()=>({frameQueue:undefined,drawTrace:[] as {mode:string;atMs:number;cpuMs:number}[]})),api:'DOM unit fixture',cameraMode:'chase'};}
function runtime(){
 const game=new TransCanadaGame(),route=routeFixture(),renderer=rendererStub(),store={save:vi.fn(async(_snapshot:GameSnapshot<VehicleState>):Promise<void>=>undefined),changedElsewhere:vi.fn(async()=>false),close:vi.fn()};fixtures.push(game);
 const vehicle=createVehicleState(VEHICLES[0]!);vehicle.position=route.sample(0);vehicle.heading=0;
 Object.assign(game,{audioScenes:{reset:vi.fn(),live:vi.fn(()=>({timeS:game.campaign.elapsedS,listener:{position:{x:0,y:0,z:0},velocity:{x:0,y:0,z:0},heading:0,cockpit:false},sources:[]})),replay:vi.fn(()=>({timeS:0,listener:{position:{x:0,y:0,z:0},velocity:{x:0,y:0,z:0},heading:0,cockpit:false},sources:[]}))},route,manifest:manifestFor(route),vehicle,terrain:{waterLevelLocal:-100},renderer,worldActors:{openRoad:vi.fn(),scene:{ground:new Map(),helicopter:null},managedTrafficIds:new Set(),nearbyPursuers:0,observedRaceIncident:false,beforePhysics:vi.fn(),afterPhysics:vi.fn(),synchronize:vi.fn(),reset:vi.fn(),replayVehicles:vi.fn(()=>[]),replayAircraft:vi.fn(()=>[])},physicalAgents:{waitingForRoad:[],states:new Map(),physicalRivalIds:new Set(),counts:{},events:[],promoteGrid:vi.fn(),promoteTraffic:vi.fn(),prepare:vi.fn(),finish:vi.fn(),synchronize:vi.fn(),synchronizeFar:vi.fn(),clear:vi.fn()},physics:{parked:{nowS:0},mendSurroundings:vi.fn(),surroundings:vi.fn((at:number)=>({at,walls:[],cargo:[],trees:[],land:[],props:[]})),restoreSurroundings(){this.mendSurroundings();},truck:{update:vi.fn()},origin:{x:0,y:0,z:0},rebase:vi.fn(),step:vi.fn(),setGravityUp:vi.fn(),body:{rotation:()=>({x:0,y:0,z:0,w:1})},setVehicle:vi.fn(),dispose:vi.fn(),impactCount:0},store,ready:true,mode:'paused',routeMetadata:{id:route.id,hash:'fixturehash',lengthM:route.length,availableLengthM:route.length,complete:false,servicePointsM:[0]},recorder:new ReplayRecorder(route.id,'fixturehash')});
 game.campaign=createCampaign({carId:vehicle.definitionId,vehicleIds:VEHICLES.map(v=>v.id),seed:44});game.campaign.paused=true;
 game.ui.ready(route,manifestFor(route),'DOM unit fixture');game.ui.setMode('paused');
 const get=(key:string)=>Reflect.get(game,key) as unknown;
 const set=(key:string,value:unknown)=>Reflect.set(game,key,value);
 const call=<T=Promise<void>>(key:string,...args:unknown[]):T=>(Reflect.get(game,key) as (...args:unknown[])=>T).apply(game,args);
 return {game,route,renderer,store,get,set,call};
}
function simulationTimerControl(){
 let nextId=1;const callbacks=new Map<number,()=>void>();
 const setIntervalSpy=vi.spyOn(window,'setInterval').mockImplementation(((handler:TimerHandler)=>{
  if(typeof handler!=='function')throw new Error('Simulation timer must use a function callback');
  const id=nextId++;callbacks.set(id,()=>{(handler as ()=>void)();});return id;
 }) as typeof window.setInterval);
 const clearIntervalSpy=vi.spyOn(window,'clearInterval').mockImplementation((id:Parameters<typeof window.clearInterval>[0])=>{if(typeof id==='number')callbacks.delete(id);});
 return {callbacks,setIntervalSpy,clearIntervalSpy};
}
function controlPerformanceNow(start=1000){
 let now=start;vi.spyOn(performance,'now').mockImplementation(()=>now);
 return {get now(){return now;},advance(ms:number){now+=ms;},set(ms:number){now=ms;}};
}
function snapshotFor(route=routeFixture()):GameSnapshot<VehicleState>{const vehicle=createVehicleState(VEHICLES[0]!);vehicle.position={x:0,y:0,z:0};return {schemaVersion:1,releaseId:'controller-fixture',datasetId:route.id,routeHash:'fixturehash',campaign:createCampaign({carId:vehicle.definitionId,vehicleIds:VEHICLES.map(v=>v.id),seed:44}),vehicle,globalPosition:route.frame.toGlobal(vehicle.position),settingsRef:'settings:v1',runtime:{performanceMode:true,camera:'cockpit'}};}
beforeEach(()=>{document.body.innerHTML='<div id="app"></div>';localStorage.clear();vi.clearAllMocks();mocks.audioUnlock.mockResolvedValue(undefined);mocks.audioPause.mockResolvedValue(undefined);});
afterEach(async()=>{for(const game of fixtures.splice(0))await game.dispose();vi.restoreAllMocks();vi.unstubAllGlobals();});
it('puts the floating origin beside the car before the first frame, on a whole-metre step',()=>{
 const {game,renderer,get,set,call}=runtime(),before=get('physics'),origin={x:0,y:0,z:0},rebase=vi.fn((d:{x:number;y:number;z:number})=>{origin.x+=d.x;origin.y+=d.y;origin.z+=d.z;});
 set('physics',{origin,rebase});game.vehicle.position={x:-277366.1,y:-6749.7,z:-95944.6};call('centreOrigin');
 expect(origin).toEqual({x:-277248,y:-6656,z:-96000});expect(Math.abs(origin.y-game.vehicle.position.y)).toBeLessThanOrEqual(128);expect(Math.abs(origin.x-game.vehicle.position.x)).toBeLessThanOrEqual(128);expect(renderer.setOrigin).toHaveBeenLastCalledWith(origin);
 call('centreOrigin');expect(origin.x).toBe(-277248);
 set('physics',before);
});
it('leaves the garage closed when it is closed while the chosen car is still loading',async()=>{
 const {game,set,call}=runtime();let loaded:()=>void=()=>undefined;
 set('movingHandoff',true);set('installHandoffPose',()=>{set('ready',false);return new Promise<void>(resolve=>{loaded=()=>{set('ready',true);resolve();};});});set('mode','menu');set('spawnVehicle',(id:string)=>{game.vehicle=createVehicleState(VEHICLES.find(v=>v.id===id)!);});
 game.ui.garage(game.vehicle);const chosen=call('action','select-car','longbow-gt');await Promise.resolve();
 await call('action','close');loaded();await chosen;
 expect(game.vehicle.definitionId).toBe('longbow-gt');expect(game.ui.modal).toBe('');
 game.ui.garage(game.vehicle);const again=call('action','select-car','aurora-e');await Promise.resolve();loaded();await again;
 expect(game.ui.modal).toBe('garage');expect(document.querySelector('.car-card.selected')!.getAttribute('data-value')).toBe('aurora-e');
 set('movingHandoff',false);
});
it('uses the drive HUD layout for the joined race',()=>{
 const {game}=runtime();game.ui.setRace({sections:RACE_SECTIONS});
 expect(document.querySelector('#app')!.classList.contains('hope-drive')).toBe(true);
 const text=document.querySelector('.menu-description')!.textContent!;expect(text).toContain('Kamloops');expect(text.length).toBeLessThan(200);
});
it('keeps a save notice in the pause layout and restores the live region on close',()=>{
 const {game}=runtime();
 game.ui.toast('Recovery unavailable');
 game.ui.pause('Simulation interrupted');
 const toast=document.querySelector('#toast')!;
 expect(document.querySelector('.dialog-body')?.firstElementChild).toBe(toast);
 expect(toast.nextElementSibling?.textContent).toBe('Simulation interrupted');
 game.ui.closeModal();
 expect(document.querySelector('#app > #toast')).toBe(toast);
});
it('labels the playable excerpt separately from the planned Hope trip',()=>{
 const h=runtime();
 h.game.ui.setMode('menu');
 expect(document.querySelector('.wordmark')?.getAttribute('aria-label')).toBe('TransCanada Race home');
 expect(document.querySelector('.menu-description')?.textContent).toContain('Hope, British Columbia');
 expect(document.querySelector('.development-note')?.textContent).toContain('The route to Hope is under construction');
 expect(document.querySelector('#coverage-label')?.textContent).toBe(`${(h.route.length/1000).toFixed(2)} km playable · 1:1 scale`);
});
it('G04/G16 changes the Hope objective after launch and at the finish',()=>{
 const {game,route}=runtime();
 const preview=Object.assign(route,{id:'nrn-bc-hope-offline-v1',endsAtHope:true,length:171364.7337128037});
 game.ui.ready(preview,manifestFor(preview),'DOM unit fixture');
 for(const [station,expected] of [[0,'Leave Horseshoe Bay'],[150020,'21.3 km to Hope'],[171250,'Cross Douglas Street']] as const){
  game.campaign.progressM=station;
  game.ui.hudUpdate(game.vehicle,game.campaign,false,1000+station);
  expect(document.querySelector('#objective-copy')!.textContent).toContain(expected);
 }
 // D12/G13: British Columbia Pacific time is UTC-7 all year from March 2026, whatever the browser database says.
 game.campaign.worldUtcMs=Date.UTC(2026,11,15,18);
 game.ui.hudUpdate(game.vehicle,game.campaign,false,500000);
 expect(document.querySelector('#hud-clock')!.textContent).toBe('11:00 PT');
 game.ui.pause('Result',{arrived:true,canResume:false,canRestore:true,canSave:false});
 expect(document.querySelector('#dialog-title')!.textContent).toBe('Welcome to Hope.');
});
it.each([{complete:false,status:'coverage-end',mode:'paused'},{complete:true,status:'racing',mode:'driving'}])(
 'pauses at the excerpt safety buffer only with incomplete coverage ($complete)',({complete,status,mode})=>{
  const h=runtime();
  const progress=h.route.length-6;
  const {x,y,z}=h.route.sample(progress);
  h.game.vehicle.position={x,y:y+.7,z};
  h.set('mode','driving');
  h.set('routeMetadata',{...(h.get('routeMetadata') as RouteMetadata),complete,progressIsContinuous:true});
  Object.assign(h.game.campaign,{paused:false,progressM:progress,validatedProgressM:progress});
  h.call<void>('step',1/120);
  expect(h.game.campaign.status).toBe(status);
  expect(h.game.campaign.paused).toBe(!complete);
  expect(h.get('mode')).toBe(mode);
  expect(h.game.campaign.finishRank).toBeNull();
 });

it('retains the final actual terminal replay frame before the normal 10Hz sample is due',()=>{
 const h=runtime(),v=h.game.vehicle,progress=100,p=h.route.sample(progress);
 v.position={x:p.x,y:p.y+.7,z:p.z};
 h.set('mode','driving');Object.assign(h.game.campaign,{paused:false,progressM:progress,validatedProgressM:progress});
 h.call<void>('recordReplayFrame',{throttle:0,brake:0,steer:0});
 expect(applyCollision(v,{deltaVMps:60,side:'front'})).toBe('violent-crash');
 h.call<void>('step',1/120);
 expect(h.game.campaign.status).toBe('restart-required');
 const data=(h.get('recorder') as ReplayRecorder).snapshot();
 expect(data.frames).toHaveLength(2);
 expect(data.frames.at(-1)!.timeS).toBe(h.game.campaign.elapsedS);
 expect(data.frames.at(-1)!.vehicles.find(v=>v.id==='player')).toMatchObject({destroyed:true});
 expect(data.frames[0]!.vehicles.find(v=>v.id==='player')?.destroyed).not.toBe(true);
});
it('retains the actual final coverage boundary pose between ordinary samples',()=>{
 const h=runtime(),progress=h.route.length-6,p=h.route.sample(progress);
 h.game.vehicle.position={x:p.x,y:p.y+.7,z:p.z};h.set('mode','driving');
 h.set('routeMetadata',{...(h.get('routeMetadata') as RouteMetadata),complete:false,progressIsContinuous:true});
 Object.assign(h.game.campaign,{paused:false,progressM:progress,validatedProgressM:progress});
 h.call<void>('recordReplayFrame',{throttle:0,brake:0,steer:0});
 h.call<void>('step',1/120);
 expect(h.game.campaign.status).toBe('coverage-end');expect(h.get('mode')).toBe('paused');
 const data=(h.get('recorder') as ReplayRecorder).snapshot();
 expect(data.frames).toHaveLength(2);expect(data.frames.at(-1)!.timeS).toBe(h.game.campaign.elapsedS);
});
describe('safe progress and recovery persistence',()=>{
 it('preserves an actual checkpoint separately from a later manual save across a verified round trip',async()=>{
  const checkpoint=snapshotFor(),manual=structuredClone(checkpoint);manual.campaign.elapsedS=60;manual.campaign.worldUtcMs+=60_000;manual.campaign.progressM=30;manual.campaign.validatedProgressM=30;
  const recovered=await decodeSave<VehicleState>(await encodeSave(withRecovery(manual,checkpoint)));
  expect(recovered.campaign.elapsedS).toBe(60);expect(checkpointFromSave(recovered)?.campaign.elapsedS).toBe(0);
  expect(checkpointFromSave(recovered)?.runtime?.camera).toBe('cockpit');
 });
 it('does not promote arbitrary legacy manual progress to a recovery checkpoint',()=>{
  const save=snapshotFor();save.campaign.elapsedS=5;save.campaign.worldUtcMs+=5000;
  expect(checkpointFromSave(save)).toBeNull();save.campaign.elapsedS=0;save.campaign.worldUtcMs-=5000;
  expect(checkpointFromSave(save)).not.toBeNull();
 });
 it('rejects nested recovery, a checkpoint from another run and inconsistent checkpoint global coordinates',async()=>{
  const base=snapshotFor();const other=structuredClone(base);other.campaign.runId='other-run';
  await expect(encodeSave({...base,recovery:other})).rejects.toThrow(/safe checkpoint/);
  const bundle=withRecovery(base,base);(bundle.recovery as GameSnapshot<VehicleState>).recovery=structuredClone(base);
  await expect(encodeSave(bundle)).rejects.toThrow(/nested/);
  const bad=withRecovery(base,base);bad.recovery!.globalPosition.lat+=.1;
  expect(()=>validateRestoreWorld(bad,routeFixture().frame)).toThrow(/world position/);
 });
 it('rejects a validly checksummed inconsistent import before touching existing browser storage',async()=>{
  const h=runtime(),source=snapshotFor(h.route);source.globalPosition.lat+=.1;
  const input=document.createElement('input');input.type='file';input.id='import-save';
  Object.defineProperty(input,'files',{value:[new File([await encodeSave(source)],'broken-position.json',{type:'application/json'})]});
  await expect(h.call('change',{target:input})).rejects.toThrow(/world position/);
  expect(h.store.save).not.toHaveBeenCalled();expect(h.game.vehicle.position).toEqual(h.route.sample(0));
 });
 it('rejects a standalone Hope import with inconsistent coordinates before frame migration can conceal them',async()=>{
  const h=runtime(),source=snapshotFor(h.route);
  h.set('race',{sections:[{world:{route:h.route,manifest:manifestFor(h.route)}}]});
  source.globalPosition.lat+=.1;
  const input=document.createElement('input');input.type='file';input.id='import-save';
  Object.defineProperty(input,'files',{value:[new File([await encodeSave(source)],'legacy-bad-position.json',{type:'application/json'})]});
  await expect(h.call('change',{target:input})).rejects.toThrow(/world position/);
  expect(h.store.save).not.toHaveBeenCalled();
 });
 it('does not replace the stored drive before fixed-world restore validation succeeds',async()=>{
  const h=runtime(),source=snapshotFor(h.route),previous=h.call<GameSnapshot<VehicleState>>('snapshot');
  h.set('movingHandoff',false);h.set('saved',previous);
  h.set('hopeFinish',{validateRestore:()=>{throw new Error('The saved finish is inconsistent.');}});
  const input=document.createElement('input');input.type='file';input.id='import-save';
  Object.defineProperty(input,'files',{value:[new File([await encodeSave(source)],'bad-finish.json',{type:'application/json'})]});
  await expect(h.call('change',{target:input})).rejects.toThrow(/saved finish is inconsistent/);
  expect(h.store.save).not.toHaveBeenCalled();expect(h.get('saved')).toEqual(previous);
 });
 it('stores the actual restored checkpoint when an imported streamed pose cannot be placed',async()=>{
  const h=runtime(),recovery=snapshotFor(h.route),source=structuredClone(recovery);
  source.campaign.elapsedS=60;source.campaign.worldUtcMs+=60_000;source.campaign.progressM=30;source.campaign.validatedProgressM=30;
  h.set('movingHandoff',true);
  h.set('projectHandoffPose',vi.fn().mockImplementationOnce(()=>{throw new Error('Cannot place the imported pose');}));
  h.set('installHandoffPose',vi.fn(async()=>undefined));h.set('resume',vi.fn(async()=>undefined));
  const input=document.createElement('input');input.type='file';input.id='import-save';
  Object.defineProperty(input,'files',{value:[new File([await encodeSave(withRecovery(source,recovery))],'bad-pose.json',{type:'application/json'})]});
  try{
   await h.call('change',{target:input});
   expect(h.game.campaign.elapsedS).toBe(0);expect(h.store.save).toHaveBeenCalledOnce();
   expect(h.store.save.mock.calls[0]![0].campaign.elapsedS).toBe(0);
   expect(h.store.save.mock.calls[0]![0].recovery?.campaign.elapsedS).toBe(0);
   expect(document.querySelector('#toast')?.textContent).toMatch(/last checkpoint/);
  }finally{h.set('movingHandoff',false);}
 });
 async function delayedSaveImport(h:ReturnType<typeof runtime>){
  const source=snapshotFor(h.route);source.campaign.elapsedS=500;source.campaign.worldUtcMs+=500_000;
  const text=await encodeSave(source),file=new File([text],'delayed-save.json'),input=document.querySelector<HTMLInputElement>('#import-save')!;
  let release:(text:string)=>void=()=>undefined;vi.spyOn(file,'text').mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
  Object.defineProperty(input,'files',{value:[file]});const importing=h.call('change',{target:input});
  return {importing,release:()=>release(text)};
 }
 it('does not import a save over the present drive after a paused player resumes while reading the file',async()=>{
  const h=runtime();h.set('running',true);simulationTimerControl();h.game.campaign.elapsedS=60;h.game.campaign.worldUtcMs+=60_000;h.game.pause();
  const {importing,release}=await delayedSaveImport(h);
  try{
   await h.call('action','resume');expect(h.game.campaign.elapsedS).toBe(60);release();await importing;
   expect(h.game.campaign.elapsedS).toBe(60);expect(h.get('mode')).toBe('driving');expect(h.store.save).not.toHaveBeenCalled();
  }finally{release();}
 });
 it('does not import a save after the player closes its menu file dialog during reading',async()=>{
  const h=runtime();h.set('mode','menu');h.game.ui.setMode('menu');h.game.ui.saves();
  const {importing,release}=await delayedSaveImport(h);
  try{
   await h.call('action','close');expect(h.game.ui.modal).toBe('');release();await importing;
   expect(h.get('mode')).toBe('menu');expect(h.game.ui.modal).toBe('');expect(h.store.save).not.toHaveBeenCalled();
  }finally{release();}
 });
 it('ignores a late import conflict after the player has resumed the present drive',async()=>{
  const h=runtime();h.set('running',true);simulationTimerControl();h.game.pause();
  let release:(changed:boolean)=>void=()=>undefined;h.store.changedElsewhere.mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
  const source=snapshotFor(h.route),input=document.querySelector<HTMLInputElement>('#import-save')!;Object.defineProperty(input,'files',{value:[new File([await encodeSave(source)],'delayed-conflict.json')]});
  const importing=h.call('change',{target:input});try{
   await vi.waitFor(()=>expect(h.store.changedElsewhere).toHaveBeenCalledOnce());await h.call('action','resume');release(true);
   await expect(importing).resolves.toBeUndefined();expect(h.game.ui.modal).toBe('');expect(h.get('otherSave')).toBe(false);expect(h.store.save).not.toHaveBeenCalled();
  }finally{release(false);}
 });
 it('abandons a decoded import result if its file dialog closes before asynchronous preparation finishes',async()=>{
  const h=runtime();h.set('mode','menu');h.game.ui.setMode('menu');h.game.ui.saves();
  const decode=(h.get('decodeSaveFile') as (text:string)=>Promise<GameSnapshot<VehicleState>>).bind(h.game);
  let release:()=>void=()=>undefined;const gate=new Promise<void>(resolve=>{release=resolve;});let prepared=false;
  h.set('decodeSaveFile',async(text:string)=>{const decoded=await decode(text);prepared=true;await gate;return decoded;});
  const source=snapshotFor(h.route),input=document.querySelector<HTMLInputElement>('#import-save')!;Object.defineProperty(input,'files',{value:[new File([await encodeSave(source)],'prepared-save.json')]});
  const importing=h.call('change',{target:input});try{
   await vi.waitFor(()=>expect(prepared).toBe(true));await h.call('action','close');release();await importing;
   expect(h.get('mode')).toBe('menu');expect(h.store.changedElsewhere).not.toHaveBeenCalled();expect(h.store.save).not.toHaveBeenCalled();
  }finally{release();}
 });
 it('preserves an unseen other-tab save on first import and accepts an intentional retry',async()=>{
  const h=runtime();h.set('mode','menu');h.game.ui.setMode('menu');h.game.ui.saves();
  vi.stubGlobal('indexedDB',new FakeIDB());const store=new BrowserSaveStore<VehicleState>(),other=new BrowserSaveStore<VehicleState>(),original=h.call<GameSnapshot<VehicleState>>('snapshot');
  h.set('store',store);h.set('saved',original);await store.save(original);
  const newer=structuredClone(original);newer.campaign.elapsedS=500;newer.campaign.worldUtcMs+=500_000;await other.save(newer);
  const source=snapshotFor(h.route);source.campaign.elapsedS=200;source.campaign.worldUtcMs+=200_000;const file=new File([await encodeSave(source)],'chosen-save.json');
  const importing=()=>{const input=document.querySelector<HTMLInputElement>('#import-save')!;Object.defineProperty(input,'files',{value:[file]});return h.call('change',{target:input});};
  try{
   await expect(importing()).rejects.toThrow(/Not imported yet/);expect((await other.load())!.snapshot.campaign.elapsedS).toBe(500);expect(h.get('mode')).toBe('menu');
   await importing();expect(h.game.campaign.elapsedS).toBe(200);expect(h.get('mode')).toBe('driving');const saved=await other.load();expect(saved!.snapshot.campaign.elapsedS).toBe(200);
  }finally{other.close();}
 });
 it('leaves the safe recovery snapshot unchanged when saving manual progress and tolerates a save write failure',async()=>{
  const h=runtime(),checkpoint=h.call<GameSnapshot<VehicleState>>('snapshot');h.set('checkpoint',checkpoint);
  h.game.campaign.elapsedS=2;h.game.campaign.worldUtcMs+=2000;
  await h.call('action','save');const stored=h.store.save.mock.calls[0]![0] as unknown as GameSnapshot<VehicleState>;
  expect(stored.campaign.elapsedS).toBe(2);expect(stored.recovery?.campaign.elapsedS).toBe(0);
  h.store.save.mockRejectedValueOnce(new Error('Storage unavailable'));
  await expect(h.call('action','save')).resolves.toBeUndefined();expect(h.get('fatal')).toBe(false);expect(h.get('checkpoint')).toEqual(checkpoint);
 });
});
describe('lifecycle and reachable interactions',()=>{
 it('closing a replay restores normal paused controls and clears recorded scene overrides',async()=>{
  const h=runtime();h.set('mode','replay');h.set('replay',{frames:[]});h.set('replayPlaying',true);h.game.ui.replay(0,10,0);
  await h.call('action','close');expect(h.get('mode')).toBe('paused');expect(h.game.ui.modal).toBe('pause');expect(h.get('replay')).toBeNull();expect(h.get('replayPlaying')).toBe(false);
  expect(h.renderer.setReplayFrame).toHaveBeenCalledWith(null);expect(document.querySelector('#overlay')!.classList.contains('replay-overlay')).toBe(false);
 });
 it('Escape exits photo mode to a paused drive and camera choice survives pause/resume',async()=>{
  const h=runtime();h.set('mode','photo');await h.call('keyAction','pause');expect(h.get('mode')).toBe('paused');
  await h.call('action','camera');h.game.pause();await h.call('action','resume');
  expect(h.renderer.setCamera).toHaveBeenLastCalledWith('cockpit');expect(h.get('mode')).toBe('driving');
 });
 it('does not reopen photo controls after Escape while audio is still pausing',async()=>{
  const h=runtime();h.game.pause();let release:()=>void=()=>undefined;mocks.audioPause.mockImplementationOnce(()=>new Promise<void>(resolve=>{release=resolve;}));
  const entering=h.call('action','photo');expect(h.get('mode')).toBe('photo');
  await h.call('keyAction','pause');expect(h.get('mode')).toBe('paused');expect(h.game.ui.modal).toBe('pause');
  release();await entering;
  expect(h.get('mode')).toBe('paused');expect(h.game.ui.modal).toBe('pause');
  expect(document.querySelector<HTMLElement>('#photo-tools')!.hidden).toBe(true);expect(h.renderer.setCamera).toHaveBeenLastCalledWith('chase');
  expect((h.get('clock') as FixedClock).paused).toBe(true);expect(h.game.campaign.paused).toBe(true);
  // A subsequent intentional request still enters photo mode.
  await h.call('action','photo');expect(h.get('mode')).toBe('photo');expect(document.querySelector<HTMLElement>('#photo-tools')!.hidden).toBe(false);expect(h.renderer.setCamera).toHaveBeenLastCalledWith('photo');
 });
 it('returns to the menu without waiting for the browser’s audio device to suspend',async()=>{
  const h=runtime();h.set('running',true);simulationTimerControl();h.set('saved',h.call('snapshot'));h.game.pause();let release:()=>void=()=>undefined;mocks.audioPause.mockClear();mocks.audioPause.mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
  const home=h.call('action','home');try{
   await Promise.resolve();expect(h.get('mode')).toBe('menu');expect(h.game.ui.modal).toBe('');expect(h.renderer.setCamera).toHaveBeenLastCalledWith('menu');
   await home;expect(h.get('transitionBusy')).toBe(false);
   await h.call('action','continue');expect(h.get('mode')).toBe('driving');release();await Promise.resolve();expect(h.get('mode')).toBe('driving');
  }finally{release();await home;}
 });
 it('does not abandon returning home because suspending an interrupted audio device failed',async()=>{
  const h=runtime();h.game.pause();mocks.audioPause.mockRejectedValueOnce(new Error('Audio device interrupted'));
  await expect(h.call('action','home')).resolves.toBeUndefined();expect(h.get('mode')).toBe('menu');expect(h.get('fatal')).toBe(false);
 });
 it('focus loss while audio unlock is pending does not restart sound or driving afterwards',async()=>{
  const h=runtime();let unlock:()=>void=()=>undefined;mocks.audioUnlock.mockImplementationOnce(()=>new Promise<void>(resolve=>{unlock=resolve;}));
  const pending=h.call('action','resume');await Promise.resolve();h.game.pause('Focus lost');unlock();await pending;
  expect(h.get('mode')).toBe('paused');expect(h.game.campaign.paused).toBe(true);expect(mocks.audioPause).toHaveBeenCalled();
 });
 it('only emits one fatal error and stops future frame execution',()=>{
  const h=runtime();vi.spyOn(console,'error').mockImplementation(()=>undefined);h.set('running',true);
  h.call<void>('fail',new Error('GPU failed'));h.call<void>('fail',new Error('Repeated error'));h.call<void>('tick',1000);
  expect(h.get('running')).toBe(false);expect(h.get('ready')).toBe(false);expect(h.get('errorCount')).toBe(1);expect(h.renderer.update).not.toHaveBeenCalled();
  expect(document.querySelector('[data-action="retry"]')).not.toBeNull();expect(document.querySelector('#overlay [data-action="close"]')).toBeNull();
 });
 it('does not render the disposed engine during an asynchronous renderer replacement',async()=>{
  const h=runtime();let complete:(value:ReturnType<typeof rendererStub>)=>void=()=>undefined;mocks.createRenderer.mockImplementationOnce(()=>new Promise(resolve=>{complete=resolve;}));
  h.game.settings.api='webgl2';h.set('savedApi','auto');h.set('running',true);
  const transition=h.call('action','home');await Promise.resolve();await Promise.resolve();
  expect(h.get('ready')).toBe(false);expect(h.renderer.dispose).toHaveBeenCalled();h.call<void>('tick',1000);expect(h.renderer.update).not.toHaveBeenCalled();
  complete(rendererStub());await transition;expect(h.get('ready')).toBe(true);expect(h.get('mode')).toBe('menu');h.set('running',false);
 });
 it('synchronizes managed rival state before a save and clears old actors before replacing a vehicle',async()=>{
  const h=runtime(),agents=h.get('physicalAgents') as {synchronize:ReturnType<typeof vi.fn>;clear:ReturnType<typeof vi.fn>};
  const snapshot=h.call<GameSnapshot<VehicleState>>('snapshot');expect(agents.synchronize).toHaveBeenCalledWith(h.game.campaign.rivals);
  const oldRivals=h.game.campaign.rivals;await h.call('restore',snapshot);
  expect(agents.clear).toHaveBeenCalledWith(oldRivals);
  const setVehicle=h.game.physics.setVehicle as unknown as ReturnType<typeof vi.fn>;
  expect(agents.clear.mock.invocationCallOrder[0]).toBeLessThan(setVehicle.mock.invocationCallOrder[0]!);
 });
 it('drives the physical-agent coordinator once before and after the shared fixed physics tick',()=>{
  const h=runtime(),agents=h.get('physicalAgents') as {prepare:ReturnType<typeof vi.fn>;finish:ReturnType<typeof vi.fn>;synchronizeFar:ReturnType<typeof vi.fn>;physicalRivalIds:Set<string>};
  const rival=h.game.campaign.rivals[0]!;rival.status='racing';agents.physicalRivalIds.add(rival.id);
  h.set('mode','driving');h.game.campaign.paused=false;const elapsed=rival.vehicle.elapsedS;h.call<void>('step',1/120);
  const step=h.game.physics.step as unknown as ReturnType<typeof vi.fn>;
  expect(agents.prepare).toHaveBeenCalledTimes(1);expect(agents.finish).toHaveBeenCalledTimes(1);expect(agents.synchronizeFar).toHaveBeenCalledTimes(1);
  expect(agents.prepare.mock.invocationCallOrder[0]).toBeLessThan(step.mock.invocationCallOrder[0]!);
  expect(step.mock.invocationCallOrder[0]).toBeLessThan(agents.finish.mock.invocationCallOrder[0]!);
  expect(agents.finish.mock.invocationCallOrder[0]).toBeLessThan(agents.synchronizeFar.mock.invocationCallOrder[0]!);
  expect(rival.vehicle.elapsedS).toBe(elapsed); // The far integrator excludes a body already advanced by shared physics.
 });
 it('rejects stationary replenishment far beside the route even at a matching service chainage',async()=>{
  const h=runtime();h.game.vehicle.fuelL*=.5;h.game.vehicle.position.x+=100;
  await h.call('action','station-service');expect(h.game.vehicle.service.phase).toBe('idle');
 });
 it('reports a distinct resuming phase and does not count skipped warmup draws as presented frames',()=>{
  const h=runtime();h.set('mode','driving');h.game.campaign.paused=true;
  expect(h.game.diagnostics().mode).toBe('resuming');expect(h.game.diagnostics().readyToDrive).toBe(false);
  h.set('running',true);h.set('lastRender',10);h.renderer.render.mockReturnValueOnce(false);h.call<void>('tick',1000);
  expect(h.get('lastRender')).toBe(10);expect(h.get('metrics')).toEqual([]);
  h.renderer.render.mockReturnValueOnce(true);h.call<void>('tick',1017);expect(h.get('lastRender')).toBe(1017);h.set('running',false);
 });
 it('has a reachable stationary replenishment action with compatibility and location checks',async()=>{
  const h=runtime();expect(document.querySelector('[data-action="station-service"]')).not.toBeNull();h.game.vehicle.fuelL*=.5;
  await h.call('action','station-service');expect(h.game.vehicle.service.mode).toBe('stationary');expect(h.game.vehicle.service.phase).toBe('requested');
 });
 it.each(['loaded','failed','paused'] as const)('G03/G16 waits for required road coverage before advancing (%s)',async outcome=>{
  const h=runtime();h.set('running',true);const timers=simulationTimerControl();
  await h.call('action','resume');
  let ready=false,complete!:()=>void;
  const pending=new Promise<void>(resolve=>{complete=resolve;});
  const pilot={fitsOccupied:()=>true,hasInstalledCollision:()=>true,setOccupiedCollisionSpans:vi.fn(),dispose:vi.fn(),
   readiness:()=>({ready,requiredTileIds:['next']}),
   prepareCoverage:vi.fn(async()=>{await pending;if(outcome==='failed')throw new Error('Tile missing (404)');ready=true;return {ready};})};
  h.set('streamingPilot',pilot);
  const position=h.route.project(0,0,0,100);
  expect(h.call<boolean>('handoffCanStep',position,1)).toBe(false);
  expect(timers.callbacks.size).toBe(0);
  expect(h.get('mode')).toBe('driving');
  expect(pilot.prepareCoverage).toHaveBeenCalledWith(expect.objectContaining({latencySeconds:0}),expect.anything());
  if(outcome==='paused')h.game.pause('User pause');
  complete();
  await (h.get('handoffRequest') as {promise:Promise<unknown>}).promise;
  expect(timers.callbacks.size).toBe(outcome==='loaded'?1:0);
  expect(h.get('mode')).toBe(outcome==='loaded'?'driving':'paused');
  if(outcome==='failed')expect(h.get('pauseReason')).toContain('Tile missing (404)');
  if(outcome==='paused')expect(h.get('pauseReason')).toBe('User pause');
 });
 it('gets past road that could not be loaded: Continue asks again, and the drive can be saved meanwhile',async()=>{
  const h=runtime();h.set('running',true);const timers=simulationTimerControl();h.set('movingHandoff',true);
  let ready=true,attempts=0;
  const pilot={fitsOccupied:()=>true,hasInstalledCollision:()=>true,setOccupiedCollisionSpans:vi.fn(),dispose:vi.fn(),diagnostics:()=>({ids:[]}),
   readiness:()=>({ready,requiredTileIds:['next']}),
   prepareCoverage:vi.fn(async()=>{if(++attempts===1)throw new TypeError('Failed to fetch');ready=true;return {ready};})};
  h.set('streamingPilot',pilot);await h.call('action','resume');ready=false;
  const at=h.route.project(0,0,0,100);h.game.campaign.status='racing';
  expect(h.call<boolean>('handoffCanStep',at,1)).toBe(false);
  await vi.waitFor(()=>expect(h.get('mode')).toBe('paused'));
  expect(h.get('pauseReason')).toContain('Check your connection');expect(timers.callbacks.size).toBe(0);
  const wheels=Object.values(h.game.vehicle.wheels);for(const wheel of wheels)wheel.grounded=true;
  h.set('race',null);expect(h.call<boolean>('canSave')).toBe(true);
  // A hop over a crest at the moment of the pause does not take the save away; a car falling or on its roof does.
  for(const wheel of wheels)wheel.grounded=false;h.game.vehicle.position={...h.game.vehicle.position,y:at.sample.y+.9};
  expect(h.call<boolean>('canSave')).toBe(true);
  h.game.vehicle.rotation={x:0,y:0,z:1,w:0};expect(h.call<boolean>('canSave')).toBe(false);h.game.vehicle.rotation={x:0,y:0,z:0,w:1};
  h.game.vehicle.verticalSpeedMps=-20;expect(h.call<boolean>('canSave')).toBe(false);
  await h.call('action','resume');
  expect(attempts).toBe(2);expect(h.get('mode')).toBe('driving');expect(timers.callbacks.size).toBe(1);h.set('movingHandoff',false);
 });
 it('G03/G16 keeps a pending prefetch through a ready optional shrink and still requests missing safety coverage',async()=>{
  const h=runtime();h.set('running',true);const timers=simulationTimerControl();
  await h.call('action','resume');
  let optionalIds=['current','ahead'], safeIds=['current'];
  const installed=new Set(['current']);
  let installAhead!:()=>void;
  const pending=new Promise<void>(resolve=>{installAhead=resolve;});
  const pilot={fitsOccupied:()=>true,hasInstalledCollision:()=>true,installedBeyond:()=>false,setOccupiedCollisionSpans:vi.fn(),dispose:vi.fn(),
   readiness:({latencySeconds}:{latencySeconds:number})=>{
    const requiredTileIds=latencySeconds===0?safeIds:optionalIds;
    return {ready:requiredTileIds.every(id=>installed.has(id)),requiredTileIds};
   },
   prepareCoverage:vi.fn(async({latencySeconds}:{latencySeconds:number})=>{
    if(latencySeconds===4&&optionalIds.includes('ahead')){await pending;installed.add('ahead');}
    else if(latencySeconds===4)installed.delete('ahead');
    else installed.add('required');
    return {ready:true};
   })};
  h.set('streamingPilot',pilot);
  const position=h.route.project(0,0,0,100);
  const step=()=>h.call<boolean>('handoffCanStep',position,1);
  expect(step()).toBe(true);
  const prefetch=h.get('handoffRequest') as {promise:Promise<unknown>};
  optionalIds=['current'];expect(step()).toBe(true);
  optionalIds=['current','ahead'];expect(step()).toBe(true);
  expect(timers.callbacks.size).toBe(1);
  expect(pilot.prepareCoverage).toHaveBeenCalledTimes(1);
  installAhead();await prefetch.promise;
  optionalIds=['current'];expect(step()).toBe(true);
  expect(pilot.prepareCoverage).toHaveBeenCalledTimes(2);
  expect(installed.has('ahead')).toBe(false);
  safeIds=['current','required'];expect(step()).toBe(false);
  expect(timers.callbacks.size).toBe(0);
  expect(pilot.prepareCoverage).toHaveBeenCalledTimes(3);
  expect(pilot.prepareCoverage).toHaveBeenLastCalledWith(expect.objectContaining({latencySeconds:0}),expect.anything());
  await (h.get('handoffRequest') as {promise:Promise<unknown>}).promise;
  expect(timers.callbacks.size).toBe(1);
 });
 it('advances exactly 36 fixed steps through 300ms of timer pulses while slow live presentation continues',async()=>{
  const h=runtime();h.set('running',true);const timers=simulationTimerControl(),time=controlPerformanceNow(1000),clock=h.get('clock') as FixedClock;
  await h.call('action','resume');expect(timers.callbacks.size).toBe(1);const pulse=[...timers.callbacks.values()][0]!;
  for(let i=0;i<15;i++){
   time.advance(20);if(time.now===1020||time.now===1220)h.call<void>('tick',time.now);pulse();
  }
  expect(clock.totalSteps).toBe(36);expect(clock.stalls).toBe(0);expect(h.game.campaign.paused).toBe(false);
  const stepsAfterPulses=clock.totalSteps;time.advance(100);h.call<void>('tick',time.now);
  // A frame steps the simulation up to its own time before it is drawn (it no longer waits for the next timer pulse).
  expect(clock.totalSteps).toBe(stepsAfterPulses+12);expect(clock.stalls).toBe(0);
 });
 it('yields timed catch-up to presentation and advances all deferred driving steps',async()=>{
  const h=runtime();h.set('running',true);const timers=simulationTimerControl(),time=controlPerformanceNow(1000),clock=h.get('clock') as FixedClock;
  const physics=h.get('physics') as {step:ReturnType<typeof vi.fn>};
  physics.step.mockImplementation(()=>time.advance(4));
  await h.call('action','resume');
  const pulse=[...timers.callbacks.values()][0]!;
  time.set(1175);pulse();
  expect(clock.totalSteps).toBe(3);
  expect(clock.paused).toBe(false);
  h.renderer.render.mockReturnValue(true);
  h.call<void>('tick',time.now);
  expect(h.renderer.render).toHaveBeenCalled();
  const lastPulseMs=1595;
  for(let at=1190;at<=lastPulseMs;at+=15){time.set(at);pulse();h.call<void>('tick',time.now);}
  expect(clock.totalSteps).toBe(Math.floor((lastPulseMs-1000)*.12));
  expect(h.game.campaign.elapsedS).toBeCloseTo(clock.totalSteps/120,8);
  expect(clock.stalls).toBe(0);
 });
 it('keeps real time at 40 ms of drawing and 3 ms a step (the old single 12 ms slice ran at two thirds speed), and says so when it cannot',async()=>{
  const drive=async(drawMs:number,stepMs:number)=>{
   const h=runtime();h.set('running',true);simulationTimerControl();const time=controlPerformanceNow(1000),clock=h.get('clock') as FixedClock;
   (h.get('physics') as {step:ReturnType<typeof vi.fn>}).step.mockImplementation(()=>time.advance(stepMs));
   // The page is so busy that its timers never get a turn: only frames step the simulation.
   h.renderer.render.mockImplementation(()=>{time.advance(drawMs);return true;});
   await h.call('action','resume');const from=time.now;let longest=0;
   for(let i=0;i<200;i++){const at=time.now;h.call<void>('tick',time.now);longest=Math.max(longest,time.now-at);time.advance(1);}
   const rate=clock.totalSteps/120*1000/(time.now-from),said=(h.get('simulationRate') as {recent:number}).recent;vi.restoreAllMocks();
   expect(clock.stalls).toBe(0);
   return {rate,said,longest};
  };
  const slow=await drive(40,3);
  expect(slow.rate).toBeGreaterThan(.97);expect(slow.said).toBeGreaterThan(.95);
  // A fixed slice: 4 steps in each 53 ms frame.
  expect(4*(1000/120)/(40+4*3+1)).toBeCloseTo(.63,2);
  // Steps too dear for real time: the frame stays within twice its drawing time (plus one step) instead of spiralling, and the ratio shows the slow motion.
  const hopeless=await drive(40,9);
  expect(hopeless.longest).toBeLessThan(40*2+10);expect(hopeless.rate).toBeLessThan(.6);expect(hopeless.said).toBeCloseTo(hopeless.rate,1);
 });
 it('holds the car while the graphics device takes no frame, and drives on when it does',async()=>{
  const h=runtime();h.set('running',true);const timers=simulationTimerControl(),time=controlPerformanceNow(1000),clock=h.get('clock') as FixedClock;
  await h.call('action','resume');h.renderer.render.mockReturnValue(false);const pulse=[...timers.callbacks.values()][0]!;
  const run=(ms:number)=>{for(let t=0;t<ms;t+=20){time.advance(20);pulse();h.call<void>('tick',time.now);}};
  run(1000);const held=clock.totalSteps;run(5000);
  expect(clock.totalSteps-held).toBeLessThan(5);expect(h.get('mode')).toBe('driving');
  h.renderer.render.mockReturnValue(true);run(1000);
  expect(clock.totalSteps-held).toBeGreaterThan(110);expect(clock.stalls).toBe(0);
 });
 it('accepts an already queued first rAF timestamp before the post-warmup wall-clock anchor, then catches a backwards stamp',async()=>{
  const h=runtime();h.set('running',true);simulationTimerControl();const time=controlPerformanceNow(1000),clock=h.get('clock') as FixedClock;
  await h.call('action','resume');
  time.set(1002);h.call<void>('tick',995);
  expect(clock.stalls).toBe(0);expect(h.game.campaign.paused).toBe(false);expect(h.get('lastPresentationRafMs')).toBe(995);expect(h.get('lastPresentationSeenMs')).toBe(1002);
  time.advance(18);h.call<void>('tick',1000);
  expect(clock.stalls).toBe(0);expect(h.game.campaign.paused).toBe(false);
  time.advance(20);h.call<void>('tick',999);
  expect(clock).toMatchObject({stalls:1,paused:true,lastStall:{elapsedMs:-1,previousMs:1000,nowMs:999,source:'raf-interval'}});
  expect(h.game.campaign.paused).toBe(true);expect(h.get('mode')).toBe('paused');
 });
 it('attributes a stale wall-clock presentation observed during a fresh rAF interval separately',async()=>{
  const h=runtime();h.set('running',true);simulationTimerControl();const time=controlPerformanceNow(1000),clock=h.get('clock') as FixedClock;
  await h.call('action','resume');
  time.set(1002);h.call<void>('tick',995);
  time.set(3003);h.call<void>('tick',1000);
  expect(clock.lastStall).toMatchObject({elapsedMs:2001,source:'raf-presentation-age'});
 });
 it('uses wall-clock presentation age when an accepted queued rAF is followed by missing frames',async()=>{
  const h=runtime();h.set('running',true);const timers=simulationTimerControl(),time=controlPerformanceNow(1000),clock=h.get('clock') as FixedClock;
  await h.call('action','resume');const pulse=[...timers.callbacks.values()][0]!;
  time.set(1002);h.call<void>('tick',995);
  expect(clock.stalls).toBe(0);expect(h.game.campaign.paused).toBe(false);
  for(let i=0;i<12;i++){time.advance(20);pulse();}
  expect(clock.stalls).toBe(0);expect(h.game.campaign.paused).toBe(false);
  const driven=clock.totalSteps;for(let i=0;i<87;i++){time.advance(20);pulse();}
  expect(clock.stalls).toBe(0);expect(clock.totalSteps).toBe(driven);expect(h.game.campaign.paused).toBe(false);
  time.advance(21);pulse();
  expect(clock).toMatchObject({stalls:1,paused:true,lastStall:{elapsedMs:2001,previousMs:1002,nowMs:3003,source:'timer-presentation-age'}});
  expect(h.game.campaign.paused).toBe(true);expect(h.get('mode')).toBe('paused');expect(timers.callbacks.size).toBe(0);
 });
 it('goes on driving after a hitch without a pause or a jump',async()=>{
  const h=runtime();h.set('running',true);const timers=simulationTimerControl(),time=controlPerformanceNow(1000),clock=h.get('clock') as FixedClock;
  await h.call('action','resume');const pulse=[...timers.callbacks.values()][0]!;
  time.advance(20);pulse();h.call<void>('tick',time.now);const before=clock.totalSteps;
  time.advance(700);h.call<void>('tick',time.now);pulse();
  expect(clock.totalSteps-before).toBeLessThanOrEqual(12);expect(clock.stalls).toBe(0);expect(h.game.campaign.paused).toBe(false);expect(h.get('mode')).toBe('driving');
  time.advance(20);pulse();expect(clock.totalSteps-before).toBeLessThanOrEqual(15);expect(clock.totalSteps).toBeGreaterThan(before);
 });
 it('holds the car after 250ms without a presentation frame and pauses after two seconds',async()=>{
  const h=runtime();h.set('running',true);const timers=simulationTimerControl(),time=controlPerformanceNow(1000),clock=h.get('clock') as FixedClock;
  await h.call('action','resume');const pulse=[...timers.callbacks.values()][0]!;
  for(let i=0;i<12;i++){time.advance(20);pulse();}
  expect(clock.totalSteps).toBe(28);expect(clock.stalls).toBe(0);
  for(let i=0;i<88;i++){time.advance(20);pulse();}
  expect(clock.totalSteps).toBe(28);expect(clock.stalls).toBe(0);
  time.advance(20);pulse();
  expect(clock).toMatchObject({totalSteps:28,stalls:1,paused:true,lastStall:{elapsedMs:2020,previousMs:1000,nowMs:3020,source:'timer-presentation-age'}});
  expect(h.game.campaign.paused).toBe(true);expect(h.get('mode')).toBe('paused');expect(timers.callbacks.size).toBe(0);
  expect(document.querySelector('.pause-reason')?.textContent).toMatch(/^The game froze for 2\.0 seconds\. The game itself kept running, but the browser asked for no new picture\..*race clock stopped with it, so nothing is lost\. Choose Continue driving/);
  expect(document.querySelector('.stop-details pre')?.textContent).toMatch(/Froze: 2020 ms, noticed by timer-presentation-age; the page itself stood still for 0 ms/);
  for(let i=0;i<3;i++){time.advance(20);pulse();}
  expect(clock.totalSteps).toBe(28);
 });
 it('keeps driving on its frames when the simulation timer itself is starved',async()=>{
  const h=runtime();h.set('running',true);const timers=simulationTimerControl(),time=controlPerformanceNow(1000),clock=h.get('clock') as FixedClock;
  await h.call('action','resume');const pulse=[...timers.callbacks.values()][0]!;
  time.advance(10);pulse();for(let i=0;i<10;i++){time.advance(200);h.call<void>('tick',time.now);}time.advance(1);pulse();
  expect(clock.stalls).toBe(0);expect(clock.totalSteps).toBe(241);expect(h.game.campaign.paused).toBe(false);
 });
 it('adds what the browser says a moment later about a freeze, unless the drive has gone on',async()=>{
  const h=runtime();h.set('running',true);const timers=simulationTimerControl(),time=controlPerformanceNow(1000),said=()=>document.querySelector('.pause-reason')?.textContent??'';
  const freeze=async()=>{await h.call('action','resume');const pulse=[...timers.callbacks.values()][0]!;time.advance(10);pulse();const from=time.now;time.advance(3000);pulse();expect(said()).toContain('The cause is not known.');return from;};
  const log=h.get('stopLog') as {freeze(from:number,to:number,source:string):{longTaskMs:number|null}},look=log.freeze.bind(log);
  await freeze();vi.spyOn(log,'freeze').mockImplementation((...a)=>({...look(...a),longTaskMs:2900}));
  await vi.waitFor(()=>expect(said()).toMatch(/One task in the page took 2\.9 seconds/));expect(document.querySelector('.stop-details pre')?.textContent).toContain('Longest task the browser saw in it: 2900 ms');
  vi.mocked(log.freeze).mockRestore();await freeze();vi.spyOn(log,'freeze').mockImplementation((...a)=>({...look(...a),longTaskMs:2900}));
  await h.call('action','resume');h.game.pause();await new Promise(resolve=>setTimeout(resolve,500));expect(said()).toBe('Your journey is paused.');expect(document.querySelector('.stop-details')).toBeNull();
 });
 it('does not run delayed freeze diagnostics or redraw a pause dialog after game disposal',async()=>{
  const h=runtime();h.set('running',true);const timers=simulationTimerControl(),time=controlPerformanceNow(1000);
  await h.call('action','resume');const pulse=[...timers.callbacks.values()][0]!;time.advance(10);pulse();time.advance(3000);pulse();
  expect(h.get('mode')).toBe('paused');expect(document.querySelector('.pause-reason')?.textContent).toContain('The cause is not known.');
  const log=h.get('stopLog') as {freeze(from:number,to:number,source:string):unknown},freeze=vi.spyOn(log,'freeze'),redraw=vi.spyOn(h.game.ui,'pause');
  await h.game.dispose();await new Promise(resolve=>setTimeout(resolve,500));
  expect(freeze).not.toHaveBeenCalled();expect(redraw).not.toHaveBeenCalled();
 });
 it('preserves a two-second simulation stall and its timing evidence',async()=>{
  const h=runtime();h.set('running',true);h.set('diagnosticEnabled',true);const timers=simulationTimerControl(),time=controlPerformanceNow(1000),clock=h.get('clock') as FixedClock;
  await h.call('action','resume');const pulse=[...timers.callbacks.values()][0]!;
  time.advance(10);pulse();
  // Presentation reports as fresh although no frame stepped the clock.
  time.advance(2001);h.set('lastPresentationSeenMs',time.now);pulse();
  expect(clock).toMatchObject({stalls:1,paused:true,lastStall:{elapsedMs:2001,previousMs:1010,nowMs:3011,source:'simulation-clock'}});
  expect(h.game.diagnostics().stallContext?.recentCallbacks).toEqual([{startedMs:1010,finishedMs:1010,steps:1}]);
  expect(h.game.campaign.paused).toBe(true);expect(h.get('mode')).toBe('paused');expect(timers.callbacks.size).toBe(0);
  expect(document.querySelector('.pause-reason')?.textContent).toMatch(/^The game froze for 2\.0 seconds\. The cause is not known\./);
 });
 it('does not accumulate simulation timers across interrupted warmup, repeated resume or checkpoint restart',async()=>{
  const h=runtime();h.set('running',true);const timers=simulationTimerControl(),time=controlPerformanceNow(1000),clock=h.get('clock') as FixedClock;
  h.game.ui.pause('Preparing a drive');h.game.campaign.paused=false;
  let releaseWarmup:()=>void=()=>undefined;h.renderer.warmup.mockImplementationOnce(()=>new Promise<void>(resolve=>{releaseWarmup=resolve;}));
  const interrupted=h.call('action','resume');await vi.waitFor(()=>expect(h.renderer.warmup).toHaveBeenCalledOnce());expect(timers.callbacks.size).toBe(0);
  expect(document.querySelector<HTMLElement>('#overlay')?.hidden).toBe(true);
  expect(document.querySelector<HTMLElement>('#hud')?.hidden).toBe(false);
  expect(h.game.campaign.paused).toBe(true);
  h.game.pause('Focus lost');releaseWarmup();await interrupted;expect(timers.callbacks.size).toBe(0);expect(clock.paused).toBe(true);
  await h.call('action','resume');expect(timers.callbacks.size).toBe(1);h.game.pause('Manual pause');expect(timers.callbacks.size).toBe(0);
  await h.call('action','resume');expect(timers.callbacks.size).toBe(1);const active=[...timers.callbacks.values()][0]!;
  time.advance(20);active();expect(clock.totalSteps).toBeGreaterThan(0);
  h.game.pause('Before restart');const checkpoint=h.call<GameSnapshot<VehicleState>>('snapshot');h.set('checkpoint',checkpoint);
  await h.call('action','restart');expect(timers.callbacks.size).toBe(1);expect(timers.setIntervalSpy).toHaveBeenCalledTimes(3);
  expect((h.get('physics') as {mendSurroundings:unknown}).mendSurroundings).toHaveBeenCalledOnce();
 });
 it('clears the simulation interval on dispose',async()=>{
  const h=runtime();h.set('running',true);const timers=simulationTimerControl();controlPerformanceNow(1000);
  await h.call('action','resume');expect(timers.callbacks.size).toBe(1);
  await h.game.dispose();expect(timers.callbacks.size).toBe(0);expect((h.get('clock') as FixedClock).paused).toBe(true);
 });
 it('settles a hidden device-recovery waiter when the game is disposed instead of leaving it pending',async()=>{
  const descriptor=Object.getOwnPropertyDescriptor(document,'hidden');let hidden=true;Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden});
  const h=runtime();
  try{
   const waiting=h.call<Promise<boolean>>('whenVisible');
   (h.get('abort') as AbortController).abort();await Promise.resolve();
   expect(await Promise.race([waiting,Promise.resolve('still pending')])).toBe(false);
   hidden=false;document.dispatchEvent(new Event('visibilitychange'));
   expect(await h.call<Promise<boolean>>('whenVisible')).toBe(false);
  }finally{if(descriptor)Object.defineProperty(document,'hidden',descriptor);else Reflect.deleteProperty(document,'hidden');}
 });
 it('completes a hidden recovery waiter when the page really becomes visible',async()=>{
  const descriptor=Object.getOwnPropertyDescriptor(document,'hidden');let hidden=true;Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden});
  const h=runtime();
  try{
   const waiting=h.call<Promise<boolean>>('whenVisible');document.dispatchEvent(new Event('visibilitychange'));
   expect(await Promise.race([waiting,Promise.resolve('still pending')])).toBe('still pending');
   hidden=false;document.dispatchEvent(new Event('visibilitychange'));expect(await waiting).toBe(true);
   expect(await h.call<Promise<boolean>>('whenVisible')).toBe(true);
  }finally{if(descriptor)Object.defineProperty(document,'hidden',descriptor);else Reflect.deleteProperty(document,'hidden');}
 });
 it('does not rebuild after a hidden menu recovery is cancelled by disposal',async()=>{
  const descriptor=Object.getOwnPropertyDescriptor(document,'hidden');let hidden=true;Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden});
  const h=runtime();h.set('mode','menu');h.set('ready',true);const rebuild=vi.fn(async()=>undefined),fail=vi.fn();h.set('rebuildRenderer',rebuild);h.set('fail',fail);
  try{
   h.call('graphicsLost');await h.game.dispose();hidden=false;document.dispatchEvent(new Event('visibilitychange'));await Promise.resolve();
   expect(rebuild).not.toHaveBeenCalled();expect(fail).not.toHaveBeenCalled();
  }finally{if(descriptor)Object.defineProperty(document,'hidden',descriptor);else Reflect.deleteProperty(document,'hidden');}
 });
 it('rebuilds the hidden menu renderer only when the page has returned',async()=>{
  const descriptor=Object.getOwnPropertyDescriptor(document,'hidden');let hidden=true;Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden});
  const h=runtime();h.set('mode','menu');h.set('ready',true);const rebuild=vi.fn(async()=>undefined);h.set('rebuildRenderer',rebuild);
  try{
   h.call('graphicsLost');document.dispatchEvent(new Event('visibilitychange'));await Promise.resolve();expect(rebuild).not.toHaveBeenCalled();
   hidden=false;document.dispatchEvent(new Event('visibilitychange'));await vi.waitFor(()=>expect(h.renderer.setCamera).toHaveBeenLastCalledWith('menu'));expect(rebuild).toHaveBeenCalledOnce();
  }finally{if(descriptor)Object.defineProperty(document,'hidden',descriptor);else Reflect.deleteProperty(document,'hidden');}
 });
 it('closes a replacement graphics device created after game disposal without restoring the menu',async()=>{
  const h=runtime();h.set('mode','menu');h.set('ready',true);const next=rendererStub();let restore:(value:ReturnType<typeof rendererStub>)=>void=()=>undefined;
  mocks.createRenderer.mockReset();mocks.createRenderer.mockImplementationOnce(()=>new Promise(resolve=>{restore=resolve;}));
  const ready=vi.spyOn(h.game.ui,'ready'),failure=vi.spyOn(h.game.ui,'error');
  h.call('graphicsLost');await vi.waitFor(()=>expect(mocks.createRenderer).toHaveBeenCalledOnce());
  await h.game.dispose();restore(next);await vi.waitFor(()=>expect(next.dispose).toHaveBeenCalledOnce());
  expect(h.game.renderer).toBe(h.renderer);expect(next.setOrigin).not.toHaveBeenCalled();expect(next.setCamera).not.toHaveBeenCalled();expect(ready).not.toHaveBeenCalled();expect(failure).not.toHaveBeenCalled();
 });
 it('does not retry failed replacement creation after game disposal',async()=>{
  const h=runtime();let reject:(reason:Error)=>void=()=>undefined;mocks.createRenderer.mockReset();
  mocks.createRenderer.mockImplementationOnce(()=>new Promise((_resolve,fail)=>{reject=fail;}));
  const rebuilding=h.call('rebuildRenderer'),outcome=rebuilding.catch(error=>error);
  await h.game.dispose();reject(new Error('Device gone'));
  expect(await outcome).toMatchObject({name:'AbortError'});expect(mocks.createRenderer).toHaveBeenCalledOnce();h.call('fail',new Error('Late replacement failure'));expect(h.get('fatal')).toBe(false);
 });
 it('treats a lost graphics device as a pause and rebuilds it on a new canvas when the player continues',async()=>{
  const h=runtime();h.set('running',true);simulationTimerControl();controlPerformanceNow(1000);await h.call('action','resume');
  // The frame being drawn can fail before the browser's own event arrives.
  h.call('fail',new Error('WebGL context lost while presenting.'));h.call('graphicsLost');
  expect(h.get('fatal')).toBe(false);expect(h.get('mode')).toBe('paused');expect(document.querySelector('.dialog-body')!.textContent).toContain('Your drive is safe');
  const old=h.game.ui.canvas,next=rendererStub();mocks.createRenderer.mockReset();mocks.createRenderer.mockRejectedValueOnce(new Error('not yet')).mockResolvedValueOnce(next);
  await h.call('action','resume');
  expect(mocks.createRenderer).toHaveBeenCalledTimes(2);expect(h.game.ui.canvas).not.toBe(old);expect(old.isConnected).toBe(false);expect(h.game.renderer).toBe(next);
  expect(h.renderer.dispose).toHaveBeenCalledOnce();expect(next.setVertical).toHaveBeenCalled();expect(h.get('mode')).toBe('driving');expect(h.game.campaign.paused).toBe(false);
  h.call('fail',new Error('Something else'));expect(h.get('fatal')).toBe(true);
 });
 it('keeps the scene draggable behind the replay controls only',()=>{
  const ui=new GameUI(vi.fn());ui.replay(0,5,0);expect(ui.canvas.inert).toBeFalsy();ui.closeModal();ui.credits(manifestFor(routeFixture()));expect(ui.canvas.inert).toBe(true);
 });
 it('changes cameras immediately without interrupting input, the clock or the simulation timer',async()=>{
  const h=runtime();h.set('running',true);const timers=simulationTimerControl();controlPerformanceNow(1000);const clock=h.get('clock') as FixedClock,input=h.get('input') as object;
  await h.call('action','resume');expect(Reflect.get(input,'enabled')).toBe(true);
  const warmupCalls=h.renderer.warmup.mock.calls.length, timer=[...timers.callbacks.keys()][0];
  const transition=h.call('action','camera');
  expect(h.get('drivingCamera')).toBe('cockpit');expect(h.renderer.setCamera).toHaveBeenLastCalledWith('cockpit');
  expect(h.game.campaign.paused).toBe(false);expect(clock.paused).toBe(false);expect(Reflect.get(input,'enabled')).toBe(true);
  await h.call('action','camera');await transition;
  expect([...timers.callbacks.keys()]).toEqual([timer]);expect(timers.callbacks.size).toBe(1);
  expect(h.get('drivingCamera')).toBe('chase');expect(h.renderer.setCamera).toHaveBeenLastCalledWith('chase');expect(h.renderer.warmup.mock.calls.length).toBe(warmupCalls);expect(h.game.campaign.paused).toBe(false);
 });
 it('focus loss while switching to cockpit still pauses the drive',async()=>{
  const h=runtime();h.set('running',true);const timers=simulationTimerControl();controlPerformanceNow(1000);const clock=h.get('clock') as FixedClock,input=h.get('input') as object;
  await h.call('action','resume');let releaseWarmup:()=>void=()=>undefined;h.renderer.warmup.mockImplementationOnce(()=>new Promise<void>(resolve=>{releaseWarmup=resolve;}));
  const transition=h.call('action','camera');expect(h.get('drivingCamera')).toBe('cockpit');expect(h.renderer.setCamera).toHaveBeenLastCalledWith('cockpit');
  window.dispatchEvent(new Event('blur'));releaseWarmup();await transition;
  expect(h.get('mode')).toBe('paused');expect(h.game.campaign.paused).toBe(true);expect(clock.paused).toBe(true);expect(Reflect.get(input,'enabled')).toBe(false);expect(timers.callbacks.size).toBe(0);expect(h.renderer.warmup).toHaveBeenCalledOnce();
 });
});
describe('paused diagnostic integration without GPU acceptance',()=>{
 function deferredProfile(h:ReturnType<typeof runtime>){
  let release:()=>void=()=>undefined,reject:(error:Error)=>void=()=>undefined;
  const wait=new Promise<void>((resolve,rejectPromise)=>{release=resolve;reject=rejectPromise;});
  h.renderer.profile.mockImplementationOnce(async check=>{check();await wait;check();return {fixtureProfile:true};});
  return {release,reject};
 }
 for(const mode of ['menu','paused'] as const)it(`preserves the authoritative ${mode} snapshot and blocks resume/settings/ticks during profiling`,async()=>{
  const h=runtime();h.set('mode',mode);h.set('running',true);h.set('lastFrame',500);h.set('lastRender',500);h.set('metrics',[16,17]);
  vi.spyOn(globalThis,'requestAnimationFrame').mockReturnValue(123);
  const clock=h.get('clock') as FixedClock,resume=vi.spyOn(clock,'resume'),advance=vi.spyOn(clock,'advance');
  const before=h.call<GameSnapshot<VehicleState>>('snapshot'),settings=structuredClone(h.game.settings),gate=deferredProfile(h);
  const pending=h.game.profileRendering();expect(h.get('profileBusy')).toBe(true);
  await expect(h.game.profileRendering()).rejects.toThrow(/Pause the game/);expect(h.renderer.profile).toHaveBeenCalledOnce();
  for(const action of ['resume','pause','camera','home','reset-settings','service'])await h.call('action',action);
  await h.call('keyAction','pause');
  const quality=document.createElement('select');quality.dataset.setting='quality';quality.innerHTML='<option>Minimum</option>';quality.value='Minimum';
  await h.call('change',{target:quality});
  const tune=document.createElement('input');tune.dataset.tune='brakeBiasFront';tune.value='.2';await h.call('change',{target:tune});
  const paint=document.createElement('input');paint.dataset.cosmetic='paint';paint.value='#ff0011';await h.call('change',{target:paint});
  h.call<void>('tick',1000);h.call<void>('tick',1500);
  expect(h.game.settings).toEqual(settings);expect(h.call<GameSnapshot<VehicleState>>('snapshot')).toEqual(before);
  expect(advance).not.toHaveBeenCalled();expect(resume).not.toHaveBeenCalled();expect(h.game.physics.step).not.toHaveBeenCalled();
  expect(h.renderer.update).not.toHaveBeenCalled();expect(h.renderer.render).not.toHaveBeenCalled();expect(h.renderer.setQuality).not.toHaveBeenCalled();expect(h.renderer.setCamera).not.toHaveBeenCalled();expect(mocks.audioUnlock).not.toHaveBeenCalled();
  expect(h.get('metrics')).toEqual([16,17]);expect(h.get('mode')).toBe(mode);expect(clock.stalls).toBe(0);
  gate.release();await expect(pending).resolves.toEqual({fixtureProfile:true});
  expect(h.get('profileBusy')).toBe(false);expect(h.get('lastFrame')).toBe(0);expect(h.get('lastRender')).toBe(0);
  expect(clock.paused).toBe(true);expect(resume).not.toHaveBeenCalled();expect(h.call<GameSnapshot<VehicleState>>('snapshot')).toEqual(before);
  await expect(h.game.profileRendering()).resolves.toEqual({fixtureProfile:true});h.set('running',false);
 });
 it('releases the lock after a measurement error without resuming the clock or changing the save',async()=>{
  const h=runtime(),clock=h.get('clock') as FixedClock,resume=vi.spyOn(clock,'resume'),before=h.call<GameSnapshot<VehicleState>>('snapshot'),gate=deferredProfile(h);
  h.set('lastFrame',500);h.set('lastRender',500);const pending=h.game.profileRendering();const rejected=expect(pending).rejects.toThrow('completion probe failed');
  gate.reject(new Error('completion probe failed'));await rejected;
  expect(h.get('profileBusy')).toBe(false);expect(h.get('lastFrame')).toBe(0);expect(h.get('lastRender')).toBe(0);
  expect(clock.paused).toBe(true);expect(resume).not.toHaveBeenCalled();expect(h.call<GameSnapshot<VehicleState>>('snapshot')).toEqual(before);
  await expect(h.game.profileRendering()).resolves.toEqual({fixtureProfile:true});
 });
 it('cancels a stale measurement after a lifecycle interruption and remains paused',async()=>{
  const h=runtime(),clock=h.get('clock') as FixedClock,resume=vi.spyOn(clock,'resume'),gate=deferredProfile(h);
  const pending=h.game.profileRendering();const rejected=expect(pending).rejects.toThrow(/interrupted/);
  h.game.pause('Graphics device interrupted');gate.release();await rejected;
  expect(h.get('profileBusy')).toBe(false);expect(h.get('mode')).toBe('paused');expect(h.game.campaign.paused).toBe(true);expect(clock.paused).toBe(true);expect(resume).not.toHaveBeenCalled();
 });
 it('reports the exact rejected clock interval independently of rendered-frame metrics',()=>{
  const h=runtime(),clock=h.get('clock') as FixedClock;h.set('mode','driving');h.game.campaign.paused=false;
  clock.resume();clock.advance(1000);clock.advance(3001);
  expect(h.game.diagnostics()).toMatchObject({mode:'paused',readyToDrive:false,clockSteps:0,stalls:1,lastStall:{elapsedMs:2001,previousMs:1000,nowMs:3001,source:'simulation-clock'},simulationSeconds:0,frameMs:{samples:0}});
  expect(h.game.campaign.paused).toBe(true);expect(clock.paused).toBe(true);expect(h.game.physics.step).not.toHaveBeenCalled();
 });
 it('retains the pre-suspension driving frame trace after later paused frames overwrite the live ring',async()=>{
  window.history.replaceState(null,'','/?diagnostics');
  try{
   const h=runtime();h.set('running',true);const timers=simulationTimerControl(),time=controlPerformanceNow(1000),clock=h.get('clock') as FixedClock;
   await h.call('action','resume');const pulse=[...timers.callbacks.values()][0]!;
   for(let i=0;i<3;i++){time.advance(100);pulse();h.call<void>('tick',time.now);}
   const before=h.game.diagnostics().frameTrace;
   expect(before).toHaveLength(3);expect(before.every(frame=>frame.mode==='driving')).toBe(true);
   h.renderer.frameSubmissionDiagnostics.mockReturnValueOnce({frameQueue:undefined,drawTrace:[{mode:'chase',atMs:1000,cpuMs:3}]});
   time.advance(2010);pulse();expect(clock.stalls).toBe(1);
   for(let i=0;i<40;i++){time.advance(16);h.call<void>('tick',time.now);}
   const diagnostics=h.game.diagnostics(),retained=diagnostics.frameTrace;
   expect(retained).toEqual(before);expect(retained.length).toBeLessThanOrEqual(32);expect(retained.some(frame=>frame.mode==='paused')).toBe(false);
   expect(diagnostics.stallContext).toMatchObject({lastRafMs:1300,lastSeenMs:1300,submission:{frameQueue:undefined,drawTrace:[{mode:'chase',atMs:1000,cpuMs:3}]}});
   expect(h.renderer.frameSubmissionDiagnostics).toHaveBeenCalledTimes(1);
  }finally{window.history.replaceState(null,'','/');}
 });
 for(const invalid of ['not-ready','transition','driving','photo','replay','clock-running','campaign-running'] as const)it(`rejects profiling while ${invalid} before acquiring the renderer`,async()=>{
  const h=runtime(),clock=h.get('clock') as FixedClock;
  if(invalid==='not-ready')h.set('ready',false);
  else if(invalid==='transition')h.set('transitionBusy',true);
  else if(invalid==='clock-running')clock.resume();
  else if(invalid==='campaign-running')h.game.campaign.paused=false;
  else h.set('mode',invalid);
  const paused=clock.paused;await expect(h.game.profileRendering()).rejects.toThrow(/Pause the game/);
  expect(h.renderer.profile).not.toHaveBeenCalled();expect(h.get('profileBusy')).toBe(false);expect(clock.paused).toBe(paused);
 });
 it('blocks a pending raw key remap from reapplying settings under the profile lock',async()=>{
  const h=runtime();await h.call('action','remap','camera');const before=structuredClone(h.game.settings),gate=deferredProfile(h);
  const pending=h.game.profileRendering();
  document.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyZ',bubbles:true,cancelable:true}));
  try{expect(h.game.settings).toEqual(before);expect(h.renderer.setQuality).not.toHaveBeenCalled();}
  finally{gate.release();await pending;}
 });
 it('refuses to begin profiling during the awaited transition into photo mode',async()=>{
  const h=runtime();let release:()=>void=()=>undefined;mocks.audioPause.mockImplementationOnce(()=>new Promise<void>(resolve=>{release=resolve;}));
  const entering=h.call('action','photo');
  try{await expect(h.game.profileRendering()).rejects.toThrow(/Pause the game/);expect(h.renderer.profile).not.toHaveBeenCalled();}
  finally{release();await entering;}
  expect(h.get('mode')).toBe('photo');expect(h.get('profileBusy')).toBe(false);expect((h.get('clock') as FixedClock).paused).toBe(true);
 });
});

describe('menu DOM behavior',()=>{
 it('shows disabled recovery controls honestly and restores focus/inert state after a modal',()=>{
  const ui=new GameUI(vi.fn());const trigger=document.querySelector<HTMLButtonElement>('[data-action="settings"]')!;trigger.focus();
  ui.pause('No recovery exists',{canResume:false,canRestore:false,canSave:false});
  expect(document.querySelector<HTMLButtonElement>('#overlay [data-action="resume"]')!.disabled).toBe(true);
  expect(document.querySelector<HTMLButtonElement>('#overlay [data-action="restart"]')!.disabled).toBe(true);
  expect(document.querySelector<HTMLElement>('#menu')!.inert).toBe(true);ui.closeModal();
  expect(document.querySelector<HTMLElement>('#menu')!.inert).toBe(false);expect(document.activeElement).toBe(trigger);ui.dispose();
 });
 it('wraps modal Tab focus around visible controls, not hidden panel descendants',()=>{
  const ui=new GameUI(vi.fn()),trigger=document.querySelector<HTMLButtonElement>('[data-action="settings"]')!;trigger.focus();
  try{
   ui.pause('Test dialog',{canResume:true,canRestore:false,canSave:false});
   const overlay=document.querySelector<HTMLElement>('#overlay')!;
   overlay.innerHTML='<section hidden><button id="hidden-first">Hidden first</button></section><button id="visible-first">First</button><button tabindex="-1">Programmatic only</button><button id="visible-last">Last</button><section hidden><button id="hidden-last">Hidden last</button></section>';
   const first=overlay.querySelector<HTMLButtonElement>('#visible-first')!,last=overlay.querySelector<HTMLButtonElement>('#visible-last')!;
   for(const button of overlay.querySelectorAll('button'))vi.spyOn(button,'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
   last.focus();const forward=new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true});last.dispatchEvent(forward);
   expect(forward.defaultPrevented).toBe(true);expect(document.activeElement).toBe(first);
   const back=new KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true,cancelable:true});first.dispatchEvent(back);
   expect(back.defaultPrevented).toBe(true);expect(document.activeElement).toBe(last);
   ui.closeModal();expect(document.activeElement).toBe(trigger);
  }finally{ui.dispose();}
 });
 it('keeps the fullscreen button label in sync with prefixed and standard fullscreen changes',()=>{
  const beforeWebkit=Object.getOwnPropertyDescriptor(document,'webkitFullscreenElement'),beforeStandard=Object.getOwnPropertyDescriptor(document,'fullscreenElement');
  let webkit:Element|null=null,standard:Element|null=null;
  Object.defineProperty(document,'webkitFullscreenElement',{configurable:true,get:()=>webkit});Object.defineProperty(document,'fullscreenElement',{configurable:true,get:()=>standard});
  webkit=document.documentElement;const ui=new GameUI(vi.fn()),button=document.querySelector<HTMLElement>('#fullscreen-button')!;
  try{
   expect(button.textContent).toBe('Leave full screen');
   webkit=null;document.dispatchEvent(new Event('webkitfullscreenchange'));expect(button.textContent).toBe('Full screen');
   webkit=document.documentElement;document.dispatchEvent(new Event('webkitfullscreenchange'));expect(button.textContent).toBe('Leave full screen');
   webkit=null;document.dispatchEvent(new Event('webkitfullscreenchange'));expect(button.textContent).toBe('Full screen');
   standard=document.documentElement;document.dispatchEvent(new Event('fullscreenchange'));expect(button.textContent).toBe('Leave full screen');
   standard=null;document.dispatchEvent(new Event('fullscreenchange'));expect(button.textContent).toBe('Full screen');
  }finally{ui.dispose();if(beforeWebkit)Object.defineProperty(document,'webkitFullscreenElement',beforeWebkit);else Reflect.deleteProperty(document,'webkitFullscreenElement');if(beforeStandard)Object.defineProperty(document,'fullscreenElement',beforeStandard);else Reflect.deleteProperty(document,'fullscreenElement');}
 });
 it('reflects remapped driving shortcuts and clears replay-specific styling when another dialog opens',()=>{
  const ui=new GameUI(vi.fn()),settings=defaultSettings();settings.bindings.camera='KeyB';ui.updateBindings(settings);
  expect(document.querySelector('[data-action="camera"] kbd')!.textContent).toBe('B');
  ui.replay(0,10,2);expect(document.querySelector('#replay-camera')).not.toBeNull();ui.settings(settings);
  expect(document.querySelector('#overlay')!.classList.contains('replay-overlay')).toBe(false);ui.dispose();
 });
 it('builds a bounded minimap from large point collections without spread-argument overflow',()=>{
  const ui=new GameUI(vi.fn()),route=routeFixture(),original=route.points[0]!;
  route.points=Array.from({length:140_000},(_,i)=>({...original,x:i,z:i*.5}));
  expect(()=>ui.ready(route,manifestFor(route),'DOM fixture')).not.toThrow();
  expect(document.querySelector('#route-map')).toBeInstanceOf(HTMLCanvasElement);ui.dispose();
 });
 it('shows an entering sign with the municipality name and kind, then hides it',()=>{
  vi.useFakeTimers();
  try{
   const ui=new GameUI(vi.fn()),sign=document.querySelector<HTMLElement>('#place-sign')!;
   expect(sign.hidden).toBe(true);
   ui.placeSign({name:'Abbotsford',kind:'City'});
   expect(sign.hidden).toBe(false);expect(sign.textContent).toBe('ENTERINGAbbotsfordCITY');expect(sign.getAttribute('aria-live')).toBe('polite');
   vi.advanceTimersByTime(5000);expect(sign.hidden).toBe(true);
   ui.placeSign({name:'West Vancouver',kind:'District Municipality'});expect(sign.textContent).toContain('DISTRICT');ui.dispose();
  }finally{vi.useRealTimers();}
 });
 it('cycles the corner map between near, area and stage views',()=>{
  const ui=new GameUI(vi.fn()),start=ui.minimapZoom;
  ui.cycleMapZoom();ui.cycleMapZoom();ui.cycleMapZoom();expect(ui.minimapZoom).toBe(start);
  ui.cycleMapZoom();expect(ui.minimapZoom).not.toBe(start);ui.dispose();
 });
 it('escapes imported paint values in garage markup instead of creating arbitrary elements',()=>{
  const ui=new GameUI(vi.fn()),vehicle=createVehicleState(VEHICLES[0]!);vehicle.cosmetics.paint='"/><img id="injected" src=x>';
  ui.garage(vehicle);expect(document.querySelector('#injected')).toBeNull();ui.dispose();
 });
});

describe('runtime audio integration without browser sound acceptance',()=>{
 function recordDrive(h:ReturnType<typeof runtime>){h.game.vehicle.engineRpm=3100;h.game.campaign.pursuit.heat=25;h.call<void>('recordReplayFrame',{throttle:.7,brake:0,steer:0});h.game.campaign.elapsedS=1;h.game.campaign.worldUtcMs+=1000;h.game.vehicle.engineRpm=4100;h.call<void>('recordReplayFrame',{throttle:.9,brake:0,steer:0});}
 it('requests gesture unlock before awaited graphics warmup and keeps warmup silent',async()=>{
  const h=runtime();let warmed:()=>void=()=>undefined;h.renderer.warmup.mockImplementationOnce(()=>new Promise<void>(resolve=>{warmed=resolve;}));
  const pending=h.call('action','resume');expect(mocks.audioUnlock).toHaveBeenCalledOnce();expect(mocks.audioUnlock.mock.invocationCallOrder[0]).toBeLessThan(h.renderer.warmup.mock.invocationCallOrder[0]!);
  h.set('running',true);h.call<void>('tick',1000);const audio=h.get('audio') as {update:ReturnType<typeof vi.fn>};expect(audio.update).not.toHaveBeenCalled();warmed();await pending;h.set('running',false);
 });
 it('plays recorded sound values and pauses replay sound on seek/focus loss without changing the live drive',async()=>{
  const h=runtime();recordDrive(h);const authoritative=JSON.stringify({vehicle:h.game.vehicle,campaign:h.game.campaign});await h.call('action','replay');await h.call('action','replay-play');
  const audio=h.get('audio') as {update:ReturnType<typeof vi.fn>};h.game.vehicle.engineRpm=9999;h.game.campaign.pursuit.heat=99;h.call<void>('renderReplay',.016);
  expect(audio.update.mock.lastCall?.[0]).toMatchObject({rpm:3100,throttle:.7,pursuit:.25});
  expect(h.renderer.update.mock.lastCall?.[0]).toMatchObject({engineRpm:3100});
  h.game.vehicle.engineRpm=4100;h.game.campaign.pursuit.heat=25;expect(JSON.stringify({vehicle:h.game.vehicle,campaign:h.game.campaign})).toBe(authoritative);
  const cursor=document.createElement('input');cursor.id='replay-cursor';cursor.value='.5';await h.call('change',{target:cursor});expect(h.get('replayPlaying')).toBe(false);expect(mocks.audioPause).toHaveBeenCalled();
  await h.call('action','replay-play');window.dispatchEvent(new Event('blur'));expect(h.get('replayPlaying')).toBe(false);expect(h.get('mode')).toBe('replay');expect(h.game.campaign.paused).toBe(true);
 });

 it('keeps replayed airborne tyres silent and preserves each actual road contact',async()=>{
  const h=runtime(),v=h.game.vehicle,w=v.wheels;
  v.speedMps=25;
  for(const wheel of Object.values(w)){wheel.grounded=false;wheel.slipRatio=3;wheel.slipAngleRad=.3;}
  h.call<void>('recordReplayFrame',{throttle:.7,brake:0,steer:0});
  h.game.campaign.elapsedS=1;h.game.campaign.worldUtcMs+=1000;
  w.frontLeft.grounded=true;w.frontLeft.slipRatio=0;w.frontLeft.slipAngleRad=.3;
  h.call<void>('recordReplayFrame',{throttle:.7,brake:0,steer:0});
  const data=(h.get('recorder') as ReplayRecorder).snapshot();
  for(const wheel of Object.values(w))wheel.grounded=true; // The current paused drive is different.
  await h.call('action','replay');await h.call('action','replay-play');
  const audio=h.get('audio') as {update:ReturnType<typeof vi.fn>};
  const at=(time:number)=>{
   h.call<void>('renderReplay',.016,time);
   const sound=audio.update.mock.lastCall?.[0],display=h.renderer.update.mock.lastCall?.[0] as VehicleState;
   return {sound,display,rolling:rolling(sound.speedMps,sound.rain,sound.road),scrub:scrub(sound.road.slip,sound.slip,sound.speedMps)};
  };
  const air=at(0);
  expect.soft(air.sound.road.contact).toBe(0);
  expect.soft(air.rolling.level).toBe(0);expect.soft(air.rolling.spray).toBe(0);
  expect.soft(air.scrub.squeal).toBe(0);
  expect.soft(Object.values(air.display.wheels).map(w=>w.grounded)).toEqual([false,false,false,false]);
  const landed=at(1);
  expect.soft(landed.sound.road.contact).toBe(.25);expect.soft(landed.sound.road.slip).toEqual([.3,0,0,0]);
  expect.soft(landed.scrub.squeal).toBeCloseTo(.5,6);
  expect.soft(Object.values(landed.display.wheels).map(w=>w.grounded)).toEqual([true,false,false,false]);
  expect.soft(at(.5).sound.road.contact).toBe(0);
  // Recordings from before contact telemetry retain the old aggregate fallback.
  for(const frame of data.frames)for(const vehicle of frame.vehicles)delete vehicle.wheelSound;
  await h.call('openReplay',data);await h.call('action','replay-play');
  const legacy=at(0);expect(legacy.sound.road.slip).toBeUndefined();expect(legacy.sound.road.contact).toBe(1);
 });

 it('plays only actual recorded collision cues once as replay time crosses them',async()=>{
  const h=runtime(),v=h.game.vehicle,physics=h.get('physics') as {step:ReturnType<typeof vi.fn>;impactCount:number;lastImpact?:unknown},p=h.route.sample(100);
  v.position={x:p.x,y:p.y+.7,z:p.z};h.set('mode','driving');
  Object.assign(h.game.campaign,{paused:false,progressM:100,validatedProgressM:100});
  h.call<void>('recordReplayFrame',{throttle:0,brake:0,steer:0});
  physics.step.mockImplementationOnce(()=>{
   applyCollision(v,{deltaVMps:12,side:'left'});
   physics.impactCount++;
   physics.lastImpact={deltaVMps:12,side:'left',position:{...v.position},atFault:false,otherActorId:null};
  });
  h.call<void>('step',1/120);
  const hit=h.game.campaign.elapsedS;
  const audio=h.get('audio') as {playImpact:ReturnType<typeof vi.fn>;finishReplayImpact:ReturnType<typeof vi.fn>};
  expect(audio.playImpact).toHaveBeenCalledWith(12,'left',false);
  for(let i=0;i<14;i++)h.call<void>('step',1/120);
  h.game.pause();
  const data=(h.get('recorder') as ReplayRecorder).snapshot();
  expect.soft(data.frames.flatMap(f=>f.impacts??[])).toEqual([{timeS:hit,deltaVMps:12,side:'left'}]);
  audio.playImpact.mockClear();await h.call('action','replay');await h.call('action','replay-play');
  h.call('renderReplay',.016,hit/2);expect.soft(audio.playImpact).not.toHaveBeenCalled();
  let ready=false;
  h.set('loadReplayRoad',()=>{h.set('replayRoadIsReady',ready);return Promise.resolve();});
  expect(h.call<boolean>('renderReplay',.016,hit)).toBe(false);expect.soft(audio.playImpact).not.toHaveBeenCalled();
  ready=true;expect(h.call<boolean>('renderReplay',.016,hit)).toBe(true);
  expect.soft(audio.playImpact).toHaveBeenCalledExactlyOnceWith(12,'left',false);
  h.call('renderReplay',.016,hit);h.call('renderReplay',.016,hit+.02);expect.soft(audio.playImpact).toHaveBeenCalledTimes(1);
  const cursor=document.createElement('input');cursor.id='replay-cursor';cursor.value='0';
  await h.call('change',{target:cursor});h.call('renderReplay',.016,0);expect.soft(audio.playImpact).toHaveBeenCalledTimes(1);
  await h.call('action','replay-play');h.call('renderReplay',.016,hit+.02);expect.soft(audio.playImpact).toHaveBeenCalledTimes(2);
  const legacy=structuredClone(data);for(const f of legacy.frames)delete f.impacts;
  await h.call('openReplay',legacy);await h.call('action','replay-play');h.call('renderReplay',.016,hit+.02);
  expect(audio.playImpact).toHaveBeenCalledTimes(2);
 });

 it('flushes a last real impact when pausing before the periodic frame and preserves its terminal sound tail',async()=>{
  const h=runtime(),v=h.game.vehicle,p=h.route.sample(100);
  v.position={x:p.x,y:p.y+.7,z:p.z};h.set('mode','driving');
  Object.assign(h.game.campaign,{paused:false,progressM:100,validatedProgressM:100});
  h.call<void>('recordReplayFrame',{throttle:0,brake:0,steer:0});
  const physics=h.get('physics') as {step:ReturnType<typeof vi.fn>;impactCount:number;lastImpact?:unknown};
  physics.step.mockImplementationOnce(()=>{
   applyCollision(v,{deltaVMps:12,side:'rear'});physics.impactCount++;
   physics.lastImpact={deltaVMps:12,side:'rear',position:{...v.position},atFault:false,otherActorId:null};
  });
  h.call<void>('step',1/120);const hit=h.game.campaign.elapsedS;
  h.game.pause();
  const data=(h.get('recorder') as ReplayRecorder).snapshot();
  expect(data.frames).toHaveLength(2);expect(data.frames.at(-1)!.impacts).toEqual([{timeS:hit,deltaVMps:12,side:'rear'}]);
  await h.call('action','replay');await h.call('action','replay-play');
  const audio=h.get('audio') as {playImpact:ReturnType<typeof vi.fn>;finishReplayImpact:ReturnType<typeof vi.fn>};
  audio.playImpact.mockClear();mocks.audioPause.mockClear();h.set('running',true);h.set('lastFrame',1000);
  h.call<void>('tick',1016);
  h.set('running',false);
  expect(audio.playImpact).toHaveBeenCalledExactlyOnceWith(12,'rear',false);
  expect(audio.finishReplayImpact).toHaveBeenCalledOnce();expect(mocks.audioPause).not.toHaveBeenCalled();
  expect(h.get('replayPlaying')).toBe(false);
  // Scrub/exit still use the normal immediate audio pause; that cancels
  // any retained tail instead of leaving it to play into a new scene.
  const cursor=document.createElement('input');cursor.id='replay-cursor';cursor.value='0';
  await h.call('change',{target:cursor});expect(mocks.audioPause).toHaveBeenCalledOnce();
  mocks.audioUnlock.mockClear();await h.call('action','replay-play');expect(mocks.audioUnlock).toHaveBeenCalledOnce();
  mocks.audioPause.mockClear();await h.call('action','replay-exit');expect(mocks.audioPause).toHaveBeenCalled();
  const ordinary=structuredClone(data);for(const f of ordinary.frames)delete f.impacts;
  await h.call('openReplay',ordinary);await h.call('action','replay-play');
  audio.finishReplayImpact.mockClear();mocks.audioPause.mockClear();h.set('running',true);h.set('lastFrame',1100);
  h.call<void>('tick',1116);h.set('running',false);
  expect(audio.finishReplayImpact).not.toHaveBeenCalled();expect(mocks.audioPause).toHaveBeenCalledOnce();
 });
 it('cancels a delayed replay audio unlock after focus loss',async()=>{
  const h=runtime();recordDrive(h);await h.call('action','replay');let unlock:()=>void=()=>undefined;mocks.audioUnlock.mockImplementationOnce(()=>new Promise<void>(resolve=>{unlock=resolve;}));
  const pending=h.call('action','replay-play');window.dispatchEvent(new Event('blur'));unlock();await pending;expect(h.get('replayPlaying')).toBe(false);expect(mocks.audioPause).toHaveBeenCalled();
 });
 it('keeps the newer replay Play action audible after an older unlock resolves late',async()=>{
  const h=runtime();recordDrive(h);await h.call('action','replay');let unlock:()=>void=()=>undefined;
  mocks.audioUnlock.mockImplementationOnce(()=>new Promise<void>(resolve=>{unlock=resolve;}));
  const first=h.call('action','replay-play');expect(h.get('replayPlaying')).toBe(true);
  await h.call('action','replay-play');expect(h.get('replayPlaying')).toBe(false);
  await h.call('action','replay-play');expect(h.get('replayPlaying')).toBe(true);mocks.audioPause.mockClear();
  unlock();await first;expect(h.get('replayPlaying')).toBe(true);expect(mocks.audioPause).not.toHaveBeenCalled();
  await h.call('action','replay-play');expect(h.get('replayPlaying')).toBe(false);expect(mocks.audioPause).toHaveBeenCalledOnce();
 });
 it('exposes and persists independent sound controls without modifying pursuit detection',async()=>{
  const h=runtime(),pursuit=structuredClone(h.game.campaign.pursuit);h.game.ui.settings(h.game.settings);
  for(const key of ['master','engine','vehicles','environment','music','ui','siren'])expect(document.querySelector(`[data-setting="${key}"]`)).not.toBeNull();
  for(const key of ['muted','reducedAudio','audioCaptions']){const input=document.querySelector<HTMLInputElement>(`[data-setting="${key}"]`)!;input.checked=key!=='audioCaptions';await h.call('change',{target:input});}
  expect(h.game.settings).toMatchObject({muted:true,reducedAudio:true,audioCaptions:false});expect(JSON.parse(localStorage.getItem('transcanada-race:settings:v1')!)).toMatchObject({muted:true,reducedAudio:true,audioCaptions:false});expect(h.game.campaign.pursuit).toEqual(pursuit);
 });
});
describe('recorded finish and garage presentation',()=>{
 it('plays recorded cosmetics, component damage, service and season without borrowing paused live state',async()=>{
  const h=runtime();h.game.vehicle.cosmetics={paint:'#234567',metallic:.6,wheelColor:'#aaaaaa',stripe:true};h.game.vehicle.damage.wheels.frontLeft=.4;h.game.vehicle.service.phase='transferring';h.game.vehicle.accelerationMps2=-3;h.game.campaign.season='winter';h.game.campaign.scenery='christmas';
  h.call<void>('recordReplayFrame',{throttle:.2,brake:.4,steer:0});h.game.campaign.elapsedS=1;h.game.campaign.worldUtcMs+=1000;h.call<void>('recordReplayFrame',{throttle:.2,brake:.4,steer:0});
  await h.call('action','replay');h.game.vehicle.cosmetics.paint='#ffffff';h.game.vehicle.damage.wheels.frontLeft=0;h.game.vehicle.service.phase='idle';h.game.vehicle.accelerationMps2=0;h.game.campaign.season='summer';delete h.game.campaign.scenery;const before=h.call<GameSnapshot<VehicleState>>('snapshot');
  h.call<void>('renderReplay',.016);const [vehicle,campaign]=h.renderer.update.mock.lastCall!;
  expect(vehicle).toMatchObject({cosmetics:{paint:'#234567',metallic:.6,wheelColor:'#aaaaaa',stripe:true},damage:{wheels:{frontLeft:.4}},service:{phase:'transferring'},accelerationMps2:-3});expect(campaign).toMatchObject({season:'winter',scenery:'christmas',elapsedS:0});expect(h.call<GameSnapshot<VehicleState>>('snapshot')).toEqual(before);
 });
 it('exposes all finish controls and persists them through the actual save codec',async()=>{
  const h=runtime();h.game.ui.garage(h.game.vehicle);
  const values={paint:'#234567',metallic:'0.35',wheelColor:'#abcdef'};
  for(const [key,value] of Object.entries(values)){const input=document.querySelector<HTMLInputElement>(`[data-cosmetic="${key}"]`)!;expect(input).not.toBeNull();input.value=value;await h.call('change',{target:input});}
  const stripe=document.querySelector<HTMLInputElement>('[data-cosmetic="stripe"]')!;stripe.checked=true;await h.call('change',{target:stripe});
  const restored=await decodeSave<VehicleState>(await encodeSave(h.call<GameSnapshot<VehicleState>>('snapshot')));expect(restored.vehicle.cosmetics).toEqual({paint:'#234567',metallic:.35,wheelColor:'#abcdef',stripe:true});
 });
});
describe('portable replay controller integration',()=>{
 it('records only renderer-provided crew presentation for the matching recorded actors',()=>{
  const h=runtime(),cue={role:0,lead:[0,0,0,0,1,0,0,0,0,0]},vehicles=[{id:'seen',carId:'police-sedan',x:0,y:1,z:2,heading:0,speedMps:0,steer:0,wheelAngle:0,damage:0},{id:'other',carId:'police-sedan',x:0,y:1,z:3,heading:0,speedMps:0,steer:0,wheelAngle:0,damage:0}];
  const picture={base:{position:{x:0,y:1,z:2},heading:0},cue};
  const presented=vi.fn(()=>new Map([['seen',picture],['not-recorded',picture]]));
  Object.assign(h.get('worldActors') as object,{replayVehicles:()=>vehicles});
  Object.assign(h.renderer,{replayCrewPresentation:presented});
  h.call<void>('recordReplayFrame',{throttle:0,brake:0,steer:0});
  const frame=(h.get('recorder') as ReplayRecorder).snapshot().frames[0]!;
  expect(presented).toHaveBeenCalledWith(h.game.campaign.runId,h.game.campaign.elapsedS);
  expect(frame.vehicles.find(v=>v.id==='seen')!.crewVisual).toEqual(cue);
  expect(frame.vehicles.find(v=>v.id==='other')).not.toHaveProperty('crewVisual');
  expect(frame.vehicles.some(v=>v.id==='not-recorded')).toBe(false);
 });

 function recording(h:ReturnType<typeof runtime>){
  h.call<void>('recordReplayFrame',{throttle:.2,brake:0,steer:0});h.game.campaign.elapsedS=1;h.game.campaign.worldUtcMs+=1000;h.call<void>('recordReplayFrame',{throttle:.2,brake:0,steer:0});
  const data=(h.get('recorder') as ReplayRecorder).snapshot();
  // Explicit synthetic imported-car fixture, separate from the live Atlas.
  for(const frame of data.frames)frame.vehicles.find(v=>v.id==='player')!.carId='aurora-e';
  return data;
 }
 function inputFor(data:ReplayData){
  const input=document.createElement('input');input.type='file';input.id='import-replay';
  const file=new File([JSON.stringify(data)],'fixture-replay.json',{type:'application/json'});
  Object.defineProperty(input,'files',{value:[file]});return {input,file};
 }
 it('records the actual player water contact from the physical water sheet and leaves dry frames absent',async()=>{
  const {PhysicsWorld}=await import('../src/app/physics-world');const h=runtime(),def=VEHICLES[0]!,v=createVehicleState(def,{x:0,y:def.cogHeightM,z:0});
  const flat=(y:number)=>({positions:new Float32Array([-20,y,-20,20,y,-20,-20,y,20,20,y,20]),indices:new Uint32Array([0,2,1,1,2,3])});
  const world=await PhysicsWorld.create(null,flat(0),v);
  try{
   const remove=world.water.add(flat(.3),{x:0,y:0,z:0});world.step({throttle:0,brake:1,steer:0});expect(world.inWater).toBe(true);
   Object.defineProperty(h.get('physics') as object,'inWater',{get:()=>world.inWater});
   h.call<void>('recordReplayFrame',{throttle:0,brake:0,steer:0});remove();world.step({throttle:0,brake:1,steer:0});expect(world.inWater).toBe(false);
   h.game.campaign.elapsedS=1;h.game.campaign.worldUtcMs+=1000;h.call<void>('recordReplayFrame',{throttle:0,brake:0,steer:0});
   const data=(h.get('recorder') as ReplayRecorder).snapshot(),loaded=importReplay(JSON.stringify(data),data.datasetId,data.routeHash);
   expect(loaded.frames[0]!.waterContact).toBe(true);expect(loaded.frames[1]).not.toHaveProperty('waterContact');
   expect(await decodeReplayFile(new TextEncoder().encode(JSON.stringify(loaded)),data.datasetId,data.routeHash)).toEqual(loaded);
   expect(await decodeReplayFile(await encodeReplayFile(loaded),data.datasetId,data.routeHash)).toEqual(loaded);
   for(const invalid of [false,null,1,'yes',{}]){Object.assign(data.frames[0]!,{waterContact:invalid});expect(()=>importReplay(JSON.stringify(data),data.datasetId,data.routeHash)).toThrow(/water contact/);}
  }finally{world.dispose();}
 });
 it('converts recorded season-override precipitation exactly once in the replay',async()=>{
  const h=runtime(),c=h.game.campaign;
  c.season='winter';c.seasonNow='summer';c.weather={...c.weather,kind:'rain',intensity:.18,wetness:.12,temperatureC:7,fog:.03};
  const wet=structuredClone(drawnWeather(c)),audible=rainOf(c);expect(wet.kind).toBe('rain');expect(wet.intensity).toBeGreaterThan(0);expect(wet.intensity).toBeLessThan(c.weather.intensity);
  h.call<void>('recordReplayFrame',{throttle:0,brake:0,steer:0});
  c.elapsedS=1;c.worldUtcMs+=1000;c.sceneryNow='christmas';const christmas=structuredClone(drawnWeather(c));expect(christmas.kind).toBe('snow');h.call<void>('recordReplayFrame',{throttle:0,brake:0,steer:0});
  c.elapsedS=2;c.worldUtcMs+=1000;delete c.seasonNow;delete c.sceneryNow;const normal=structuredClone(drawnWeather(c));h.call<void>('recordReplayFrame',{throttle:0,brake:0,steer:0});
  const data=(h.get('recorder') as ReplayRecorder).snapshot();expect(data.frames[0]).toMatchObject({season:'summer',seasonNow:'summer',weather:{kind:'rain',intensity:.18}});expect(data.frames[1]).toMatchObject({season:'winter',seasonNow:'summer',scenery:'christmas'});expect(data.frames[2]).not.toHaveProperty('seasonNow');
  await h.call('action','replay');h.set('replayPlaying',true);
  const compare=(at:number,expected:typeof wet)=>{
   h.call<boolean>('renderReplay',0,at);const picture=h.renderer.update.mock.lastCall?.[1] as typeof c;const shown=drawnWeather(picture);
   expect.soft(shown.kind).toBe(expected.kind);expect.soft(shown.intensity).toBeCloseTo(expected.intensity,6);expect.soft(shown.wetness).toBeCloseTo(expected.wetness,6);
   const audio=Reflect.get(h.game,'audio');expect.soft(audio.update.mock.lastCall[0].rain).toBeCloseTo(expected.kind==='rain'?expected.intensity:0,6);
  };
  compare(0,wet);compare(.5,wet);compare(1,christmas);compare(2,normal);compare(0,wet);expect(audible).toBe(wet.intensity);
 });
 it('lets the timeline seek exactly to a terminal frame between ordinary sample ticks',async()=>{
  const h=runtime();h.call<void>('recordReplayFrame',{throttle:0,brake:0,steer:0});
  const end=1/120;h.game.campaign.elapsedS=end;h.game.campaign.worldUtcMs+=end*1000;h.game.vehicle.position.z+=.3;
  h.call<void>('recordReplayFrame',{throttle:0,brake:0,steer:0},true);
  await h.call('action','replay');const slider=document.querySelector<HTMLInputElement>('#replay-cursor')!;
  expect(Number(slider.max)).toBe(end);slider.value=slider.max;
  expect(slider.validity.stepMismatch).toBe(false);expect(slider.checkValidity()).toBe(true);
  await h.call('change',{target:slider});h.call<boolean>('renderReplay',0);
  expect(h.get('replayTime')).toBe(end);expect(h.renderer.setReplayFrame.mock.lastCall?.[0].timeS).toBe(end);expect(Number(slider.value)).toBe(end);
 });
 it('imports a different recorded car through the file control and restores the unchanged live car on exit',async()=>{
  const h=runtime(),data=recording(h),before=h.call<GameSnapshot<VehicleState>>('snapshot'),{input}=inputFor(data);
  h.game.ui.pause();expect(document.querySelector('#import-replay')).not.toBeNull();
  await h.call('change',{target:input});expect(h.get('mode')).toBe('replay');expect(h.renderer.setCar.mock.lastCall?.[0].id).toBe('aurora-e');
  expect(h.renderer.update.mock.lastCall?.[0].definitionId).toBe('aurora-e');expect(h.call<GameSnapshot<VehicleState>>('snapshot')).toEqual(before);
  await h.call('action','replay-exit');expect(h.get('mode')).toBe('paused');expect(h.renderer.setCar.mock.lastCall?.[0].id).toBe('atlas-v16');
  expect(h.renderer.setReplayFrame).toHaveBeenLastCalledWith(null);expect(h.call<GameSnapshot<VehicleState>>('snapshot')).toEqual(before);expect(h.store.save).not.toHaveBeenCalled();
 });

 function replayDamageFixture(h:ReturnType<typeof runtime>) {
  const scene=(at:number,wallX?:number):Surroundings=>({at,walls:wallX===undefined?[]:[{x:wallX,y:1,z:2,nx:1,nz:0,dv:12}],trees:[],land:[],props:[]});
  const live=scene(9,90);
  let current:Surroundings=structuredClone(live);
  const snapshot=vi.fn(()=>structuredClone(current)),restore=vi.fn((s:Surroundings|undefined)=>{current=structuredClone(s??scene(0));});
  Object.assign(h.get('physics') as object,{surroundings:snapshot,restoreSurroundings:restore});
  const prepare=vi.fn(),update=vi.fn();
  h.set('sceneSolids',{prepareRestore:prepare,update,clear:vi.fn()});
  return {scene,live,snapshot,restore,prepare,update,current:()=>current};
 }
 it('switches same-timestamp replay scenery and restores the original live damage only on exit',async()=>{
  const h=runtime(),a=recording(h),b=structuredClone(a),f=replayDamageFixture(h);
  a.frames[0]!.surroundings=f.scene(0,11);b.frames[0]!.surroundings=f.scene(0,22);
  await h.call('change',{target:inputFor(a).input});
  expect(f.current().walls[0]!.x).toBe(11);
  await h.call('change',{target:inputFor(b).input});
  expect(f.current().walls[0]!.x).toBe(22);
  expect(f.snapshot).toHaveBeenCalledOnce();
  expect(f.prepare).toHaveBeenCalledTimes(2);
  expect(f.update).toHaveBeenCalledTimes(2);
  await h.call('action','replay-exit');
  expect(f.current()).toEqual(f.live);
  expect(f.restore).toHaveBeenLastCalledWith(f.live,true);
 });
 it('starts a recording without scenery snapshots clean instead of leaking the paused drive',async()=>{
  const h=runtime(),data=recording(h),f=replayDamageFixture(h);
  for(const frame of data.frames)delete frame.surroundings;
  await h.call('change',{target:inputFor(data).input});
  expect(f.current().walls).toEqual([]);
  h.call('renderReplay',0,.5);
  expect(f.restore).toHaveBeenCalledTimes(1);
  await h.call('action','replay-exit');
  expect(f.current()).toEqual(f.live);
 });
 it('seeks before the first recorded scenery without retaining future damage or rebuilding every frame',async()=>{
  const h=runtime(),data=recording(h),f=replayDamageFixture(h);
  delete data.frames[0]!.surroundings;
  data.frames[1]!.surroundings=f.scene(1,33);
  await h.call('change',{target:inputFor(data).input});
  h.call('renderReplay',0,1);
  expect(f.current().walls[0]!.x).toBe(33);
  h.call('renderReplay',0,0);
  expect(f.current().walls).toEqual([]);
  h.call('renderReplay',0,.5);
  expect(f.restore).toHaveBeenCalledTimes(3);
  await h.call('action','replay-exit');
  expect(f.current()).toEqual(f.live);
 });
 for(const invalid of ['world','player-model','missing-player','changed-identity','unknown-npc','progress','short-recording'] as const)it(`rejects ${invalid} before replacing the scene or paused drive`,async()=>{
  const h=runtime(),data=recording(h),before=h.call<GameSnapshot<VehicleState>>('snapshot');
  if(invalid==='world')data.routeHash='another-world';
  if(invalid==='player-model')for(const frame of data.frames)frame.vehicles.find(v=>v.id==='player')!.carId='unknown-car';
  if(invalid==='missing-player')data.frames[1]!.vehicles=data.frames[1]!.vehicles.filter(v=>v.id!=='player');
  if(invalid==='changed-identity')data.frames[1]!.vehicles.find(v=>v.id==='player')!.carId='atlas-v16';
  if(invalid==='unknown-npc')data.frames[0]!.vehicles.push({...data.frames[0]!.vehicles[0]!,id:'unsupported-npc',carId:'unknown-car'});
  if(invalid==='progress')data.frames[1]!.progressM=h.route.length+1;
  if(invalid==='short-recording')data.frames.length=1;
  await expect(h.call('change',{target:inputFor(data).input})).rejects.toThrow();expect(h.get('mode')).toBe('paused');expect(h.get('replay')).toBeNull();
  expect(h.renderer.setCar).not.toHaveBeenCalled();expect(h.call<GameSnapshot<VehicleState>>('snapshot')).toEqual(before);expect(h.store.save).not.toHaveBeenCalled();expect(h.get('transitionBusy')).toBe(false);
 });
 it('rejects an oversized file before requesting its bytes',async()=>{
  const h=runtime(),{input,file}=inputFor(recording(h)),read=vi.spyOn(file,'arrayBuffer');Object.defineProperty(file,'size',{value:MAX_REPLAY_FILE_BYTES+1});
  await expect(h.call('change',{target:input})).rejects.toThrow(/size/);expect(read).not.toHaveBeenCalled();expect(h.renderer.setCar).not.toHaveBeenCalled();
 });
 it('cancels a delayed file read when the owner resumes the drive',async()=>{
  const h=runtime(),{input,file}=inputFor(recording(h)),bytes=await file.arrayBuffer(),toast=vi.spyOn(h.game.ui,'toast');let release:(bytes:ArrayBuffer)=>void=()=>undefined;
  vi.spyOn(file,'arrayBuffer').mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
  const pending=h.call('change',{target:input});await h.call('action','resume');release(bytes);await pending;
  expect(h.get('mode')).toBe('driving');expect(h.game.campaign.paused).toBe(false);expect(h.get('replay')).toBeNull();expect(h.renderer.setCar).not.toHaveBeenCalled();expect(h.get('transitionBusy')).toBe(false);
  expect(toast.mock.calls.some(([message])=>message.includes('Replay imported'))).toBe(false);
 });
 it('cancels replay entry during an interrupted audio pause without announcing a successful import',async()=>{
  const h=runtime(),{input}=inputFor(recording(h)),toast=vi.spyOn(h.game.ui,'toast');let release:()=>void=()=>undefined;
  mocks.audioPause.mockImplementationOnce(()=>new Promise<void>(resolve=>{release=resolve;}));
  const pending=h.call('change',{target:input});await vi.waitFor(()=>expect(mocks.audioPause).toHaveBeenCalledOnce());h.game.pause('Graphics interrupted');release();await pending;
  expect(h.get('mode')).toBe('paused');expect(h.get('replay')).toBeNull();expect(h.renderer.setCar).not.toHaveBeenCalled();expect(h.get('transitionBusy')).toBe(false);
  expect(toast.mock.calls.some(([message])=>message.includes('Replay imported'))).toBe(false);
 });
 it('exports the selected imported recording as a compressed file, not the rolling live recorder',async()=>{
  const h=runtime(),data=recording(h);await h.call('change',{target:inputFor(data).input});(h.get('recorder') as ReplayRecorder).clear();
  vi.stubGlobal('Blob',NodeBlob);let exported:Blob|null=null;
  vi.spyOn(URL,'createObjectURL').mockImplementation(blob=>{exported=blob as Blob;return 'blob:replay-test';});const clicked=vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>undefined);
  await h.call('action','replay-export');expect(clicked).toHaveBeenCalledOnce();expect((clicked.mock.instances[0] as HTMLAnchorElement).download).toBe('transcanada-race-replay.tcrreplay');
  expect(await decodeReplayFile(await exported!.arrayBuffer(),h.route.id,'fixturehash')).toEqual(data);expect(h.get('mode')).toBe('replay');expect(h.store.save).not.toHaveBeenCalled();
 });
 it('uses a deterministic legacy season instead of the live paused campaign season',async()=>{
  const h=runtime(),data=recording(h);for(const frame of data.frames)delete frame.season;h.game.campaign.season='winter';
  await h.call('change',{target:inputFor(data).input});expect(h.renderer.update.mock.lastCall?.[1].season).toBe('summer');expect(h.game.campaign.season).toBe('winter');
 });
});

describe('keyboard driving reaches the simulation (G08.01; DOM fixture, stub physics)',()=>{
 const key=(type:'keydown'|'keyup',code:string,shiftKey=false)=>window.dispatchEvent(new KeyboardEvent(type,{code,shiftKey,bubbles:true,cancelable:true}));
 function driving(){
  const h=runtime();const {x,y,z}=h.route.sample(30);h.game.vehicle.position={x,y:y+.7,z};h.game.vehicle.speedMps=0;
  h.set('mode','driving');h.set('ready',true);Object.assign(h.game.campaign,{paused:false,progressM:30,validatedProgressM:30});
  (h.get('input') as {setEnabled(v:boolean):void}).setEnabled(true);
  const physicsStep=(h.get('physics') as {step:ReturnType<typeof vi.fn>}).step;physicsStep.mockClear();
  const lastInput=()=>physicsStep.mock.calls.at(-1)![0] as Record<string,unknown>;
  return {...h,physicsStep,lastInput};
 }
 it('sends Shift+W as throttle with nitro, from either Shift key',()=>{
  const h=driving();
  for(const shift of ['ShiftLeft','ShiftRight']){
   key('keydown',shift,true);key('keydown','KeyW',true);h.call<void>('step',1/120);
   expect(h.lastInput()).toMatchObject({throttle:1,brake:0,nitro:true,reverse:false});
   key('keyup',shift);h.call<void>('step',1/120);
   expect(h.lastInput()).toMatchObject({throttle:1,nitro:false});
   key('keyup','KeyW');
  }
 });
 it('selects reverse after holding S at a standstill and shows R on the HUD',()=>{
  const h=driving();key('keydown','KeyS');
  for(let n=0;n<48;n++)h.call<void>('step',1/120);
  expect(h.lastInput()).toMatchObject({throttle:1,brake:0,reverse:true});
  h.game.ui.hudUpdate(h.game.vehicle,h.game.campaign,false,5000,true);
  expect(document.querySelector('#hud-gear')!.textContent).toBe('R');
  key('keyup','KeyS');key('keydown','KeyW');h.call<void>('step',1/120);
  expect(h.lastInput()).toMatchObject({throttle:1,brake:0,reverse:false});
  window.dispatchEvent(new Event('blur'));
 });
 it('shows the nitro state and every driving key on the HUD',()=>{
  const h=driving(),v=h.game.vehicle,hud=document.querySelector('#hud')!;
  h.game.ui.updateBindings(h.game.settings);
  const keys=document.querySelector('#drive-keys')!.textContent!;
  for(const part of ['W','S','A','D','Shift','+W','Nitro','Space','Handbrake','R','reverse'])expect(keys).toContain(part);
  v.nitroActive=true;v.nitro=60;h.game.ui.hudUpdate(v,h.game.campaign,false,10_000);
  expect(document.querySelector('#nitro-label')!.textContent).toBe('NITRO · BOOST');
  expect(document.querySelector('#nitro-gauge')!.classList.contains('nitro-active')).toBe(true);expect(hud.classList.contains('boosting')).toBe(true);
  v.nitroActive=false;v.nitro=0;v.nitroCooldownS=3.2;h.game.ui.hudUpdate(v,h.game.campaign,false,20_000);
  expect(document.querySelector('#nitro-label')!.textContent).toBe('NITRO · 4 S');expect(hud.classList.contains('boosting')).toBe(false);
  v.nitroCooldownS=0;v.nitro=6;h.game.ui.hudUpdate(v,h.game.campaign,false,30_000);
  expect(document.querySelector('#nitro-label')!.textContent).toBe('NITRO · LOW');
  v.nitro=80;h.game.ui.hudUpdate(v,h.game.campaign,false,40_000);
  expect(document.querySelector('#nitro-label')!.textContent).toBe('NITRO');expect(document.querySelector('#nitro-value')!.textContent).toBe('80%');
 });
 it('takes focus off a clicked HUD button so Space and Enter keep driving',()=>{
  const h=driving();const camera=document.querySelector<HTMLButtonElement>('#hud [data-action="camera"]')!;
  camera.focus();camera.click();expect(document.activeElement).not.toBe(camera);h.game.ui.setMode('driving');
 });
});

it('G07 shows a start speed cap and lets a paused driver set or remove it',async()=>{
 const h=runtime();
 h.game.ui.startOptions(h.game.vehicle);
 expect(document.querySelector<HTMLInputElement>('#start-speed')!.value).toBe('');
 h.game.pause();
 const field=document.querySelector<HTMLInputElement>('#pause-speed')!;
 field.value='85';field.dispatchEvent(new Event('change',{bubbles:true}));
 expect(h.game.vehicle.limiterEnabled).toBe(true);
 expect(h.game.vehicle.limiterTargetMps).toBeCloseTo(85/3.6);
 field.value='';field.dispatchEvent(new Event('change',{bubbles:true}));
 expect(h.game.vehicle.limiterEnabled).toBe(false);
});

it('G13 holds winter while Christmas scenery is chosen and starts that drive at noon on 24 December',async()=>{
 const h=runtime(),select=(id:string)=>document.querySelector<HTMLSelectElement>(id)!,choose=(id:string,value:string)=>{const field=select(id);field.value=value;field.dispatchEvent(new Event('change',{bubbles:true}));};
 h.game.ui.startOptions(h.game.vehicle);
 expect(select('#start-scenery').value).toBe('season');choose('#start-season','autumn');choose('#start-weather','rain');choose('#start-scenery','christmas');
 expect(select('#start-season').value).toBe('winter');expect(select('#start-season').disabled).toBe(true);expect(select('#start-weather').value).toBe('snow');expect(select('#start-weather').querySelector<HTMLOptionElement>('[value="rain"]')!.disabled).toBe(true);
 choose('#start-scenery','season');expect(select('#start-season').value).toBe('autumn');expect(select('#start-season').disabled).toBe(false);expect(select('#start-weather').querySelector<HTMLOptionElement>('[value="rain"]')!.disabled).toBe(false);
 choose('#start-scenery','christmas');choose('#start-weather','clear');h.set('mode','menu');h.set('metadataBase',h.get('routeMetadata'));await h.call('action','begin');
 expect(h.game.campaign).toMatchObject({scenery:'christmas',season:'winter',weather:{kind:'clear'},startUtcMs:Date.UTC(2026,11,24,20)});
 expect((h.get('physics') as {mendSurroundings:unknown}).mendSurroundings).toHaveBeenCalledOnce();
 h.game.ui.hudUpdate(h.game.vehicle,h.game.campaign,false,1e6);expect(document.querySelector('#hud-weather')!.textContent).toBe('CLEAR');
 h.game.ui.startOptions(h.game.vehicle);await h.call('action','begin');expect(h.game.campaign.scenery).toBeUndefined();expect(h.game.campaign.season).toBe('summer');
});

it('G03 allows off-road travel and restore beyond 250 metres without resetting',async()=>{
 const h=runtime();simulationTimerControl();
 await h.call('action','resume');
 h.game.vehicle.position.x+=350;
 const x=h.game.vehicle.position.x;
 h.call<void>('step',1/120);
 expect(h.game.vehicle.position.x).toBe(x);
 expect(h.game.physics.setVehicle).not.toHaveBeenCalled();
 expect(()=>h.call('projectHandoffPose',h.game.vehicle,h.game.campaign.progressM)).not.toThrow();
});

it('G07/G17 shows remaining durability and allows paid repair to be stopped',async()=>{
 const h=runtime();simulationTimerControl();
 await h.call('action','resume');
 h.game.vehicle.speedMps=10;
 h.game.vehicle.damage.loss=.5;
 h.game.vehicle.damage.structure=.8;
 h.game.campaign.wallet!.credits=500;
 await h.call('action','repair');
 h.call<void>('step',1/120);
 const after=h.game.vehicle.damage.loss;
 expect(after).toBeLessThan(.5);
 await h.call('action','repair');
 h.call<void>('step',1/120);
 expect(h.game.vehicle.damage.loss).toBe(after);
 h.game.ui.hudUpdate(h.game.vehicle,h.game.campaign,false,1000);
 expect(document.querySelector('#durability-bar')?.getAttribute('aria-valuenow')).toBe('50');
 h.game.vehicle.destroyed=true;
 h.game.ui.hudUpdate(h.game.vehicle,h.game.campaign,false,1200);
 expect(document.querySelector('#condition-value')?.textContent).toBe('0%');
});
describe('leaving a drive for the menu',()=>{
 it('keeps the drive as it stands, so Continue carries on from there',async()=>{
  const h=runtime();h.set('canSave',()=>true);h.game.campaign.elapsedS=90;h.game.campaign.worldUtcMs=h.game.campaign.startUtcMs+90_000;h.game.pause();
  await h.call('action','home');expect(h.get('mode')).toBe('menu');expect(h.store.save).toHaveBeenCalledOnce();expect(h.store.save.mock.calls[0]![0].campaign.elapsedS).toBe(90);
  await h.call('action','home');expect(h.store.save).toHaveBeenCalledOnce();
 });
 it('says so when the car cannot be saved where it stands',async()=>{
  const h=runtime();h.set('canSave',()=>true);await h.call('action','save');h.set('canSave',()=>false);h.game.campaign.elapsedS=90;h.game.campaign.worldUtcMs=h.game.campaign.startUtcMs+90_000;h.game.pause();
  await h.call('action','home');expect(h.store.save).toHaveBeenCalledOnce();expect(document.querySelector('#toast')!.textContent).toContain('last save');
 });
});
describe('two tabs and one saved drive',()=>{
 const drive=(h:ReturnType<typeof runtime>,seconds:number)=>{h.game.campaign.elapsedS=seconds;h.game.campaign.worldUtcMs=h.game.campaign.startUtcMs+seconds*1000;};
 /** What two BrowserSaveStores over one database do, one seen from this tab. */
 function shared(h:ReturnType<typeof runtime>){
  const box:{current:GameSnapshot<VehicleState>|null;known:GameSnapshot<VehicleState>|null}={current:null,known:null};
  h.set('store',{close:vi.fn(),changedElsewhere:async()=>box.current!==box.known,load:async()=>{box.known=box.current;return box.current&&{snapshot:structuredClone(box.current),usedBackup:false};},
   save:async(s:GameSnapshot<VehicleState>,{keepOthers=false}={})=>{if(keepOthers&&box.current!==box.known)throw new SaveError('conflict','Another tab has saved a drive since. Pause to choose which one to keep.');box.current=box.known=structuredClone(s);}});
  h.set('canSave',()=>true);h.set('checkpoint',h.call('snapshot'));return box;
 }
 it('keeps the other tab\'s newer drive, says so, and saves over it only when the player says so',async()=>{
  const h=runtime(),box=shared(h);await h.call('action','save');expect(box.current).not.toBeNull();
  const other=structuredClone(box.current!);other.campaign.elapsedS=500;other.campaign.worldUtcMs=other.campaign.startUtcMs+500_000;box.current=other;
  drive(h,60);h.game.pause();expect(document.querySelector('[data-action="save-here"]')).toBeNull();
  await h.call('action','save');
  expect(box.current).toBe(other);expect(document.querySelector('.dialog-pause')!.textContent).toContain('Another tab');
  expect(document.querySelector('[data-action="save-here"]')).not.toBeNull();expect(document.querySelector('[data-action="save-other"]')).not.toBeNull();
  await h.call('action','save-here');expect(box.current!.campaign.elapsedS).toBe(60);expect(document.querySelector('[data-action="save-here"]')).toBeNull();
  drive(h,70);await h.call('action','save');expect(box.current!.campaign.elapsedS).toBe(70);
 });
 it('opens the other tab\'s drive instead when the player chooses that',async()=>{
  const h=runtime(),box=shared(h);h.set('running',true);simulationTimerControl();await h.call('action','save');
  const other=structuredClone(box.current!);other.campaign.elapsedS=500;other.campaign.worldUtcMs=other.campaign.startUtcMs+500_000;box.current=other;
  h.game.pause();await h.call('action','save');await h.call('action','save-other');
  expect(h.get('mode')).toBe('driving');expect(h.game.campaign.elapsedS).toBe(500);
  h.game.pause();expect(document.querySelector('[data-action="save-other"]')).toBeNull();drive(h,510);await h.call('action','save');expect(box.current!.campaign.elapsedS).toBe(510);
 });
 async function delayedOtherChoice(){
  const h=runtime();h.set('running',true);simulationTimerControl();h.set('canSave',()=>true);vi.stubGlobal('indexedDB',new FakeIDB());
  const store=new BrowserSaveStore<VehicleState>(),other=new BrowserSaveStore<VehicleState>(),original=h.call<GameSnapshot<VehicleState>>('snapshot');
  h.set('store',store);h.set('saved',original);await store.save(original);
  const newer=structuredClone(original);newer.campaign.elapsedS=500;newer.campaign.worldUtcMs=newer.campaign.startUtcMs+500_000;await other.save(newer);
  drive(h,60);h.game.pause();await h.call('action','save');expect(h.get('otherSave')).toBe(true);
  const load=store.load.bind(store);let release:()=>void=()=>undefined;const gate=new Promise<void>(resolve=>{release=resolve;});
  const deferred=vi.spyOn(store,'load').mockImplementationOnce(async(...args)=>{await gate;return load(...args);});
  const selection=h.call('action','save-other');await vi.waitFor(()=>expect(deferred).toHaveBeenCalledOnce());
  return {h,store,other,original,selection,release};
 }
 it('cancels a pending other-drive choice if the player resumes their own drive first',async()=>{
  const {h,store,other,original,selection,release}=await delayedOtherChoice();
  try{
   await h.call('action','resume');expect(h.get('mode')).toBe('driving');expect(h.game.campaign.elapsedS).toBe(60);
   release();await selection;
   expect(h.game.campaign.elapsedS).toBe(60);expect(h.get('saved')).toBe(original);
   await expect(store.save(original,{keepOthers:true})).rejects.toMatchObject({code:'conflict'});expect((await other.load())!.snapshot.campaign.elapsedS).toBe(500);
  }finally{release();other.close();}
 });
 it('does not overwrite the shared save with a competing Save Here while opening another drive',async()=>{
  const {h,other,selection,release}=await delayedOtherChoice();
  try{
   await h.call('action','save-here');expect((await other.load())!.snapshot.campaign.elapsedS).toBe(500);
   release();await selection;expect(h.game.campaign.elapsedS).toBe(500);expect(h.get('mode')).toBe('driving');
  }finally{release();other.close();}
 });
 it('finishes an intentional Save Here without opening a pause dialog over a resumed drive',async()=>{
  const h=runtime(),box=shared(h);h.set('running',true);simulationTimerControl();await h.call('action','save');
  const newer=structuredClone(box.current!);newer.campaign.elapsedS=500;newer.campaign.worldUtcMs=newer.campaign.startUtcMs+500_000;box.current=newer;
  drive(h,60);h.game.pause();await h.call('action','save');expect(h.get('otherSave')).toBe(true);
  const store=h.get('store') as BrowserSaveStore<VehicleState>,save=store.save.bind(store);let release:()=>void=()=>undefined;const gate=new Promise<void>(resolve=>{release=resolve;});
  const pending=vi.spyOn(store,'save').mockImplementationOnce(async(...args)=>{await gate;return save(...args);});
  const keeping=h.call('action','save-here');await vi.waitFor(()=>expect(pending).toHaveBeenCalledOnce());
  try{
   await h.call('action','save-other');expect(h.game.campaign.elapsedS).toBe(60);
   await h.call('action','resume');expect(h.game.ui.modal).toBe('');
   release();await keeping;
   expect(box.current!.campaign.elapsedS).toBe(60);expect(h.get('mode')).toBe('driving');expect(h.game.ui.modal).toBe('');expect(h.game.campaign.paused).toBe(false);
  }finally{release();}
 });
 it('says in New drive when another tab is driving, without holding the dialog up',async()=>{
  const h=runtime();shared(h);let answer:(yes:boolean)=>void=()=>undefined;h.set('mode','menu');h.set('driveTab',{set:vi.fn(),another:()=>new Promise<boolean>(resolve=>{answer=resolve;})});
  const opened=h.call('action','new');expect(h.game.ui.modal).toBe('start');const notice=document.querySelector<HTMLElement>('#other-tab')!;expect(notice.hidden).toBe(true);
  await vi.waitFor(()=>{answer(true);expect(notice.hidden).toBe(false);});await opened;
  // Closed before the browser answered: it stays closed.
  h.game.ui.closeModal();const again=h.call('action','new');await h.call('action','close');await Promise.resolve();answer(true);await vi.waitFor(()=>answer(true));await again;expect(h.game.ui.modal).toBe('');
 });
 it('asks before it leaves a drive for the menu that another tab has saved over',async()=>{
  const h=runtime(),box=shared(h);await h.call('action','save');const other=structuredClone(box.current!);box.current=other;
  drive(h,60);h.game.pause();await h.call('action','home');
  expect(h.get('mode')).toBe('paused');expect(document.querySelector('[data-action="save-here"]')).not.toBeNull();expect(box.current).toBe(other);
  await h.call('action','home');expect(h.get('mode')).toBe('menu');expect(box.current).toBe(other);
 });
 it('never acknowledges another tab’s save from a menu read that finishes after a drive starts',async()=>{
  const h=runtime();vi.stubGlobal('indexedDB',new FakeIDB());const store=new BrowserSaveStore<VehicleState>(),other=new BrowserSaveStore<VehicleState>(),original=h.call<GameSnapshot<VehicleState>>('snapshot');
  h.set('store',store);h.set('mode','menu');h.set('saved',original);await store.save(original);
  const newer=structuredClone(original);newer.campaign.elapsedS=500;newer.campaign.worldUtcMs=newer.campaign.startUtcMs+500_000;await other.save(newer);
  const load=store.load.bind(store);let release:()=>void=()=>undefined;const gate=new Promise<void>(resolve=>{release=resolve;});
  const deferred=vi.spyOn(store,'load').mockImplementationOnce(async(...args)=>{await gate;return load(...args);});
  try{
   const reading=h.call('readOtherSave');await vi.waitFor(()=>expect(deferred).toHaveBeenCalledOnce());
   h.set('mode','driving');release();await reading;
   await expect(store.save(original,{keepOthers:true})).rejects.toMatchObject({code:'conflict'});
   expect(h.get('saved')).toBe(original);expect(await store.changedElsewhere()).toBe(true);
   expect((await other.load())!.snapshot.campaign.elapsedS).toBe(500);
  }finally{release();other.close();}
 });
 it('does not begin reading another tab’s save if the menu drive transition already started',async()=>{
  const h=runtime();h.set('mode','menu');let release:(changed:boolean)=>void=()=>undefined;
  h.store.changedElsewhere.mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
  const load=vi.fn(async()=>null);Object.assign(h.store,{load});
  const reading=h.call('readOtherSave');h.set('transitionBusy',true);release(true);await reading;expect(load).not.toHaveBeenCalled();
 });
 it('does not let an old queued Save Here overwrite a new tab after game disposal',async()=>{
  const h=runtime();vi.stubGlobal('indexedDB',new FakeIDB());const store=new BrowserSaveStore<VehicleState>(),other=new BrowserSaveStore<VehicleState>();
  h.set('store',store);h.set('canSave',()=>true);await h.call('persist');h.game.pause();drive(h,60);
  const save=store.save.bind(store);let release:()=>void=()=>undefined,written:()=>void=()=>undefined;
  const gate=new Promise<void>(resolve=>{release=resolve;}),receipt=new Promise<void>(resolve=>{written=resolve;});
  const delayed=vi.spyOn(store,'save').mockImplementationOnce(async(...args)=>{await save(...args);written();await gate;});
  const first=h.call('persist');await receipt;drive(h,80);const replacing=h.call('action','save-here'),continued=vi.spyOn(h.game.ui,'setContinue'),newer=h.call<GameSnapshot<VehicleState>>('snapshot');newer.campaign.elapsedS=500;newer.campaign.worldUtcMs=newer.campaign.startUtcMs+500_000;
  try{
   await h.game.dispose();await other.save(newer);
   release();await Promise.all([first,replacing]);expect((await other.load())!.snapshot.campaign.elapsedS).toBe(500);
   expect(delayed).toHaveBeenCalledOnce();expect(continued).not.toHaveBeenCalled();
  }finally{release();other.close();}
 });
 it('releases the app save queue when IndexedDB silently stops answering a readonly request',async()=>{
  const h=runtime(),idb=new FakeIDB();vi.stubGlobal('indexedDB',idb);const store=new BrowserSaveStore<VehicleState>();h.set('store',store);await h.call('persist');
  const db=idb.connections[0],transaction=db.transaction.bind(db);let reads=0;const hung={abort:vi.fn(),objectStore:()=>({get:()=>({})})};
  db.transaction=(name:string,mode:string)=>mode==='readonly'&&++reads===2?hung:transaction(name,mode);
  vi.useFakeTimers();const reading=h.call('readSave').catch(error=>error);drive(h,60);const saving=h.call('persist');try{
   await vi.advanceTimersByTimeAsync(10_001);expect(await reading).toMatchObject({code:'unavailable',message:expect.stringMatching(/timed out/i)});await saving;
   expect(hung.abort).toHaveBeenCalledOnce();expect((await store.load())!.snapshot.campaign.elapsedS).toBe(60);
  }finally{vi.useRealTimers();}
 });
 it('continues from the menu with what another tab has saved since',async()=>{
  const h=runtime(),box=shared(h);h.set('running',true);simulationTimerControl();await h.call('action','save');h.set('mode','menu');
  const other=structuredClone(box.current!);other.campaign.elapsedS=500;other.campaign.worldUtcMs=other.campaign.startUtcMs+500_000;box.current=other;
  await h.call('action','continue');expect(h.game.campaign.elapsedS).toBe(500);
 });
});
it('G07/G17 charges the player for fuel as it flows and shows the price, the most worn part and what a repair costs',async()=>{
 const h=runtime();simulationTimerControl();
 await h.call('action','resume');
 const v=h.game.vehicle,wallet=h.game.campaign.wallet!,text=(id:string)=>document.querySelector(id)!.textContent,hud=(at:number)=>h.game.ui.hudUpdate(v,h.game.campaign,false,at);
 wallet.credits=5000;v.fuelL=30;v.speedMps=0;h.game.ui.stationHint='FUEL 12 KM · EXIT 58';hud(1000);
 expect(text('#wear-label')).toBe('PARTS');expect(text('#wear-value')).toBe('100%');expect(text('#service-status')).toMatch(/^FUEL 12 KM · EXIT 58 · \$[\d,]+ TO FILL$/);
 Object.assign(h.get('physics') as object,{roadHeightAt:()=>undefined});Object.assign(v.service,{phase:'transferring',mode:'mobile',resource:'fuel'});h.call<void>('step',1/120);
 const physicsStep=(h.get('physics') as {step:ReturnType<typeof vi.fn>}).step,budget=(physicsStep.mock.calls.at(-1)![1] as {rough:boolean}).rough;expect(typeof budget).toBe('boolean');
 physicsStep.mockImplementationOnce(()=>{v.service.deliveredL+=10;v.fuelL+=10;return undefined;});h.call<void>('step',1/120);
 expect(wallet.credits).toBeCloseTo(4700,6);v.service.truck!.boom=1;hud(2000);expect(text('#service-status')).toMatch(/^TRUCK · FUEL \d+% · \$300$/);
 v.service.phase='complete';v.wear={engine:.2,brakes:.62,suspension:.1};hud(3000);
 expect(text('#wear-label')).toBe('BRAKES');expect(text('#wear-value')).toBe('38%');expect(text('#repair-text')).toBe(`Repair ${repairPriceText(v,h.game.ui.atStation)}`);expect(document.querySelector('#repair-button')!.classList.contains('repair-due')).toBe(true);
 v.damage.loss=.2;h.game.ui.atStation=true;hud(4000);expect(text('#repair-text')).toBe('Repair free');v.damage.loss=0;hud(5000);const atStation=text('#repair-text');h.game.ui.atStation=false;hud(6000);expect(text('#repair-text')).not.toBe(atStation);
 // An old save's car has no wear yet.
 delete v.wear;hud(7000);expect(text('#wear-label')).toBe('PARTS');
});
it('G06/G07/G17 says on the driving display what slows the car and what helps, and nothing when all is well',()=>{
 const h=runtime(),v=h.game.vehicle,wallet=h.game.campaign.wallet!,line=(id:string)=>{const el=document.querySelector<HTMLElement>(id)!;return el.hidden?null:el.textContent;};let at=1000;
 const hud=(driver={},repairing=false,later=1000)=>h.game.ui.hudUpdate(v,h.game.campaign,false,at+=later,false,driver,repairing);
 h.game.ui.updateBindings({...h.game.settings,bindings:{...h.game.settings.bindings,repair:'KeyJ'}});wallet.credits=100;hud({throttleHeld:true});expect(line('#slow-status')).toBeNull();expect(line('#hold-status')).toBeNull();
 // A response by the police is no reason.
 h.game.campaign.pursuit.heat=90;h.game.campaign.pursuit.stage='intense';hud({throttleHeld:true});expect(line('#pursuit-status')).toMatch(/LEVEL/);expect(line('#slow-status')).toBeNull();
 Object.assign(v.damage,{loss:.71,powertrain:.6,aero:1,structure:.5,body:.6});hud();expect(line('#slow-status')).toBe('SLOWED BY CRASH DAMAGE · PRESS J TO REPAIR');expect(document.querySelector('#condition-value')!.textContent).toBe('29%');
 hud({},true);expect(line('#slow-status')).toBe('SLOWED BY CRASH DAMAGE · REPAIRING');wallet.credits=0;hud();expect(line('#slow-status')).toMatch(/FREE REPAIR AT A FUEL STOP$/);
 v.temperatureC=207;hud();expect(line('#heat-status')).toBe('ENGINE OVERHEATED · 207°C');
 v.collapse={front:.5,rear:0,left:0,right:0,coolant:0};hud();expect(line('#slow-status')).toBe('ENGINE HAS NO COOLANT · FREE REPAIR AT A FUEL STOP');expect(line('#heat-status')).toBe('ENGINE OVERHEATED · 207°C · STOP TO COOL IT');delete v.collapse;v.temperatureC=60;
 // The corner assist's line stays a moment after the bend.
 hud({throttleHeld:true,cornerAssist:true});expect(line('#hold-status')).toBe('CORNER ASSIST · SLOWING FOR THE BEND');hud({throttleHeld:true});expect(line('#hold-status')).not.toBeNull();hud({throttleHeld:true});expect(line('#hold-status')).toBeNull();
});
describe('controls and modes that belong together while driving',()=>{
 const press=(code:string,type='keydown')=>window.dispatchEvent(new KeyboardEvent(type,{code,bubbles:true}));
 const settle=async()=>{for(let i=0;i<20;i++)await Promise.resolve();};
 /** `freeplay`: a drive the autopilot may take over. */
 async function driving(freeplay=false){const h=runtime();if(freeplay)h.game.campaign.mode='free-drive';h.set('running',true);simulationTimerControl();controlPerformanceNow(1000);await h.call('action','resume');expect(h.get('mode')).toBe('driving');return h;}
 const throttle=(h:ReturnType<typeof runtime>)=>(h.get('input') as {sample(dt:number):{throttle:number}}).sample(1/60).throttle;
 it('keeps a held throttle through a change of view and when taking over from the autopilot',async()=>{
  const h=await driving(true);press('KeyW');expect(throttle(h)).toBe(1);
  press('KeyV');await settle();expect(h.get('drivingCamera')).toBe('cockpit');expect(throttle(h)).toBe(1);
  press('KeyO');await settle();press('KeyO');await settle();expect(h.get('autopilotOn')).toBe(false);expect(throttle(h)).toBe(1);
  // Let go while the view was changing: it must not stick.
  press('KeyV');press('KeyV');press('KeyW','keyup');await settle();expect(throttle(h)).toBe(0);
  press('KeyW');h.game.pause();await h.call('action','resume');expect(throttle(h)).toBe(0);
 });
 it('drives on under the autopilot while another window has the focus, and pauses once the page is hidden',async()=>{
  const h=await driving(true),clock=h.get('clock') as FixedClock;press('KeyW');press('KeyO');await settle();expect(h.get('autopilotOn')).toBe(true);
  window.dispatchEvent(new Event('blur'));
  expect(h.get('mode')).toBe('driving');expect(clock.paused).toBe(false);expect(h.game.campaign.paused).toBe(false);
  // The key that was down when the player left does not come back with them.
  window.dispatchEvent(new Event('focus'));press('KeyO');await settle();
  expect(h.get('mode')).toBe('driving');expect(h.get('autopilotOn')).toBe(false);expect(throttle(h)).toBe(0);
  press('KeyO');await settle();window.dispatchEvent(new Event('blur'));
  const hidden=vi.spyOn(document,'hidden','get').mockReturnValue(true);document.dispatchEvent(new Event('visibilitychange'));
  expect(h.get('mode')).toBe('paused');hidden.mockRestore();
  await h.call('action','resume');expect(h.get('mode')).toBe('driving');window.dispatchEvent(new Event('pagehide'));expect(h.get('mode')).toBe('paused');
 });
 it('still pauses a car driven by hand when the window loses the focus, also when it was left while loading',async()=>{
  const h=await driving();window.dispatchEvent(new Event('blur'));expect(h.get('mode')).toBe('paused');
  window.dispatchEvent(new Event('focus'));
  let loaded:()=>void=()=>undefined;
  h.set('rendererNeedsRecovery',true);h.set('rebuildRenderer',()=>new Promise<void>(resolve=>{loaded=()=>{h.set('rendererNeedsRecovery',false);resolve();};}));
  const resumed=h.call('action','resume');window.dispatchEvent(new Event('blur'));loaded();await resumed;
  expect(h.get('mode')).toBe('paused');expect(h.game.campaign.paused).toBe(true);
  window.dispatchEvent(new Event('focus'));await h.call('action','resume');expect(h.get('mode')).toBe('driving');
 });
 it('does not leave the car without a driver when the autopilot ends while another window has the focus',async()=>{
  const h=await driving(true);press('KeyO');await settle();window.dispatchEvent(new Event('blur'));
  await h.call('setAutopilot',false);expect(h.get('mode')).toBe('paused');
  // "Take control" is a click, which brings the player back with it.
  await h.call('action','resume');window.dispatchEvent(new Event('focus'));await h.call('action','resume');press('KeyO');await settle();window.dispatchEvent(new Event('blur'));
  const button=document.querySelector<HTMLElement>('#watch-banner [data-action="autopilot"],#hud [data-action="autopilot"]')!;button.click();await settle();
  expect(h.get('autopilotOn')).toBe(false);expect(h.get('mode')).toBe('driving');
 });
 it('leaves the controller to the other window while the autopilot is watched from there',async()=>{
  const h=await driving(true),start=(h.game.ui as unknown as {gamepad:{host:{start():void}}}).gamepad.host;
  press('KeyO');await settle();window.dispatchEvent(new Event('blur'));start.start();await settle();expect(h.get('mode')).toBe('driving');
  window.dispatchEvent(new Event('focus'));start.start();await settle();expect(h.get('mode')).toBe('paused');
 });
 it('does not restart the countdown when the view changes',async()=>{
  const h=await driving();h.game.campaign.start={heldS:4.3};press('KeyV');await settle();expect(h.game.campaign.start.heldS).toBe(4.3);
 });
 it('steps cruise control from the speed it holds, and the limiter from its own',async()=>{
  const h=await driving(),v=h.game.vehicle;v.cruiseActive=true;v.cruiseTargetMps=200/3.6;v.limiterTargetMps=120/3.6;
  press('Equal');expect(v.cruiseTargetMps*3.6).toBeCloseTo(210,6);expect(v.limiterTargetMps*3.6).toBeCloseTo(120,6);
  v.cruiseActive=false;press('Minus');expect(v.limiterTargetMps*3.6).toBeCloseTo(110,6);
 });
 it('restores the saved limiter on retry until autopilot is requested again',async()=>{
  const h=await driving(true);h.game.vehicle.limiterEnabled=true;h.game.vehicle.limiterTargetMps=80/3.6;
  h.set('checkpoint',h.call('snapshot'));press('KeyO');await settle();expect(h.game.vehicle.limiterEnabled).toBe(false);
  expect(h.call<GameSnapshot<VehicleState>>('snapshot').vehicle.limiterEnabled).toBe(true);
  h.game.pause();await h.call('action','restart');await settle();expect(h.get('autopilotOn')).toBe(false);expect(h.game.vehicle.limiterEnabled).toBe(true);
  press('KeyO');await settle();expect(h.get('autopilotOn')).toBe(true);expect(h.game.vehicle.limiterEnabled).toBe(false);
  press('KeyO');await settle();expect(h.game.vehicle.limiterEnabled).toBe(true);
 });
 it('pays for worn parts while the autopilot drives, and stops spending when the player takes over',async()=>{
  const h=await driving(true),v=h.game.vehicle,wallet=h.game.campaign.wallet!;wallet.credits=50_000;v.wear={engine:.6,brakes:.2,suspension:.2};
  Object.assign(h.get('physicalAgents') as object,{obstacles:[]});Object.assign(h.get('worldActors') as object,{policeView:()=>({pursued:false,airborne:false,recent:false,units:[],patrols:[]})});v.limiterEnabled=true;press('KeyO');await settle();
  for(let i=0;i<30;i++)h.call<void>('step',1/120);
  expect(wallet.spent).toBeGreaterThan(100);expect(v.wear.engine).toBeLessThan(.6);
  press('KeyO');await settle();const spent=wallet.spent;for(let i=0;i<10;i++)h.call<void>('step',1/120);
  expect(wallet.spent).toBe(spent);expect(v.limiterEnabled).toBe(true);
 });
 it('uses a limit typed in the pause menu during watch mode once the player drives again',async()=>{
  const h=await driving(true);press('KeyO');await settle();h.game.pause();
  const field=document.querySelector<HTMLInputElement>('#pause-speed')!;field.value='100';field.dispatchEvent(new Event('change',{bubbles:true}));await settle();
  expect(field.value).toBe('100');await h.call('action','resume');expect(h.game.vehicle.limiterEnabled).toBe(false);
  press('KeyO');await settle();expect(h.game.vehicle.limiterEnabled).toBe(true);expect(h.game.vehicle.limiterTargetMps*3.6).toBeCloseTo(100,6);
 });
 it('says why it stopped when paused during the totalled sequence, and leaves no banner on the menu',async()=>{
  const h=await driving();(h.get('crash') as {startTotalled(cause:string):void}).startTotalled('violent-crash');h.game.campaign.status='restart-required';h.game.vehicle.destroyed=true;
  h.call<void>('tick',1016);const banner=document.querySelector<HTMLElement>('#crash-banner')!;expect(banner.hidden).toBe(false);
  press('Escape');await settle();expect(document.querySelector('.pause-reason')!.textContent).toContain('totalled');expect(banner.hidden).toBe(true);
  await h.call('action','photo');await h.call('action','photo-exit');expect(document.querySelector('.pause-reason')!.textContent).toContain('totalled');
 });
 it('closes the pause dialog with Escape while one of its fields has the focus',async()=>{
  const h=await driving();h.game.pause();const field=document.querySelector<HTMLInputElement>('#pause-speed')!;field.focus();
  field.dispatchEvent(new KeyboardEvent('keydown',{code:'Escape',key:'Escape',bubbles:true}));await settle();expect(h.get('mode')).toBe('driving');
 });
 it('plays the engine at the throttle that drives the car, whoever presses it',async()=>{
  const h=await driving();h.set('drivenThrottle',.8);h.call<void>('tick',1016);
  expect((h.get('audio') as {update:{mock:{calls:{throttle:number}[][]}}}).update.mock.calls.at(-1)![0]!.throttle).toBeCloseTo(.8,6);
 });
});

describe('ways into watch mode and the saved drive from the menus (G08/G24)',()=>{
 it('starts a drive with the autopilot at the wheel, and hands over and back from the pause menu',async()=>{
  const h=runtime();h.set('mode','menu');h.set('metadataBase',h.get('routeMetadata'));h.game.ui.startOptions(h.game.vehicle);
  document.querySelector<HTMLElement>('[data-for="start-mode"][data-choose="free-drive"]')!.click();
  await h.call('action','begin-autopilot');expect(h.get('mode')).toBe('driving');expect(h.get('autopilotOn')).toBe(true);expect(document.querySelector<HTMLElement>('#watch-banner')!.hidden).toBe(false);
  h.game.pause();expect(document.querySelector('[data-action="resume-autopilot"]')!.textContent).toBe('Take back control');
  await h.call('action','resume-autopilot');expect(h.get('mode')).toBe('driving');expect(h.get('autopilotOn')).toBe(false);
  h.game.pause();expect(document.querySelector('[data-action="resume-autopilot"]')!.textContent).toBe('Let the autopilot drive');
  await h.call('action','resume-autopilot');expect(h.get('autopilotOn')).toBe(true);
  // Only from a pause: a stray press while driving changes nothing.
  await h.call('action','resume-autopilot');expect(h.get('autopilotOn')).toBe(true);
 });
 it('keeps the autopilot out of a race: no key, button or menu line, and none that comes along into one',async()=>{
  const h=runtime();h.set('running',true);simulationTimerControl();await h.call('action','resume');expect(h.game.campaign.mode).toBe('campaign');
  const said=vi.spyOn(h.game.ui,'toast');await h.call('action','autopilot');expect(h.get('autopilotOn')).toBe(false);expect(said).toHaveBeenCalledWith(expect.stringContaining('Freeplay'));
  h.game.pause();for(const gone of ['[data-action="resume-autopilot"]','[data-action="map"]','#pause-police'])expect(document.querySelector('#overlay '+gone),gone).toBeNull();
  // A race that is opened while the autopilot drives a Freeplay: the player has the wheel, and their speed limit back.
  const race=h.call<GameSnapshot<VehicleState>>('snapshot');h.game.campaign.mode='free-drive';await h.call('action','resume');h.game.vehicle.limiterEnabled=true;await h.call('action','autopilot');expect(h.get('autopilotOn')).toBe(true);
  h.game.pause();await h.call('restore',withRecovery(race,race));expect(h.get('autopilotOn')).toBe(false);expect(h.get('autopilotLimiter')).toBeNull();expect(document.querySelector<HTMLElement>('#watch-banner')!.hidden).toBe(true);
 });
 it('exports the saved drive from the main menu, not the car waiting behind it',async()=>{
  const h=runtime(),saved=withRecovery(h.call<GameSnapshot<VehicleState>>('snapshot'),null);saved.campaign.runId='the-saved-run';h.set('saved',saved);h.set('mode','menu');
  const files:Blob[]=[];vi.spyOn(URL,'createObjectURL').mockImplementation(blob=>{files.push(blob as Blob);return 'blob:fixture';});
  await h.call('action','export');expect((await decodeSave<VehicleState>(await files[0]!.text())).campaign.runId).toBe('the-saved-run');
  h.set('mode','paused');await h.call('action','export');expect((await decodeSave<VehicleState>(await files[1]!.text())).campaign.runId).toBe(h.game.campaign.runId);
 });
 it('names the key being changed in words and marks its button until the new key is pressed',async()=>{
  const h=runtime();h.game.ui.controls(h.game.settings);await h.call('action','remap','camera');
  expect(document.querySelector('.binding.waiting')!.getAttribute('data-value')).toBe('camera');expect(document.querySelector('#toast')!.textContent).toContain('Change camera');
 });
});

it('says in Settings how far Automatic draws on this computer, and takes a distance by hand (G15/G24)',async()=>{
 const h=runtime();Object.assign(h.renderer,{viewDistanceM:3500});await h.call('action','settings');
 const row=document.querySelector<HTMLSelectElement>('[data-setting="renderDistanceM"]')!;expect(row.value).toBe('0');expect(row.closest('[data-panel]')!.getAttribute('data-panel')).toBe('graphics');
 expect(document.querySelector('#view-distance-now')!.textContent).toBe('Automatic has picked 3.5 km for this computer');
 row.value='8000';row.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(resolve=>setTimeout(resolve,5));
 expect(h.game.settings.renderDistanceM).toBe(8000);expect(document.querySelector('#view-distance-now')!.textContent).toContain('faster computer');
});

describe('scenery and time of day from the pause menu (G12/G17/G24)',()=>{
 const settle=async()=>{for(let i=0;i<40;i++)await Promise.resolve();};
 async function driving(){const h=runtime();h.set('running',true);simulationTimerControl();controlPerformanceNow(1000);await h.call('action','resume');return h;}
 const press=async(id:string,value:string)=>{document.querySelector<HTMLElement>(`[data-for="${id}"][data-choose="${value}"]`)!.click();await settle();};
 it('changes the drive as it stands, its checkpoint and its saved copy, and moves neither of them',async()=>{
  const h=await driving(),c=h.game.campaign;Object.assign(c.weather,{kind:'rain',target:'rain',intensity:.5,wetness:.4});h.set('checkpoint',h.call('snapshot'));await h.call('persist');c.elapsedS+=50;c.worldUtcMs+=50000;c.progressM+=700;
  h.game.pause();const before=structuredClone(c),kept=h.get('saved') as GameSnapshot<VehicleState>,savedAt=kept.campaign.elapsedS;h.store.save.mockClear();
  expect([...document.querySelectorAll('[data-for="pause-time"]')].map(b=>b.textContent)).toEqual(['Real time','Day and night','Always day','Always night']);
  await press('pause-scenery','christmas');await press('pause-time','night');
  expect(document.querySelector('[data-for="pause-scenery"][aria-pressed="true"]')!.textContent).toContain('Christmas');expect(document.querySelector('[data-for="pause-time"][aria-pressed="true"]')!.textContent).toBe('Always night');
  const {sceneryNow,timeOfDay,...rest}=c;expect(sceneryNow).toBe('christmas');expect(timeOfDay!.mode).toBe('night');expect(rest).toEqual(before);
  expect(h.store.save).toHaveBeenCalledTimes(2);const saved=await decodeSave<VehicleState>(await encodeSave(h.store.save.mock.calls.at(-1)![0]));
  for(const copy of [saved.campaign,saved.recovery!.campaign,(h.get('checkpoint') as GameSnapshot).campaign])expect(copy).toMatchObject({sceneryNow:'christmas',timeOfDay:{mode:'night'},elapsedS:savedAt});
  // Shown again as chosen, and given back.
  await h.call('action','resume');h.call<void>('tick',1016);expect(document.querySelector('#hud-clock')!.textContent).toBe('NIGHT');expect(document.querySelector('#hud-weather')!.textContent).toBe('SNOW');
  h.game.pause();expect(document.querySelectorAll('[data-for="pause-time"]')).toHaveLength(3);await press('pause-scenery','season');await press('pause-time','cycle');
  expect(c.sceneryNow).toBeUndefined();await h.call('action','resume');h.call<void>('tick',2032);expect(document.querySelector('#hud-weather')!.textContent).toBe('RAIN');expect(document.querySelector('#hud-clock')!.textContent).toMatch(/^\d\d:\d\d PT$/);
  await h.call('action','restart');await settle();expect(h.game.campaign.timeOfDay!.mode).toBe('cycle');
 });
 async function realSaveWithDelayedReceipt(h:ReturnType<typeof runtime>){
  vi.stubGlobal('indexedDB',new FakeIDB());const store=new BrowserSaveStore<VehicleState>();
  h.set('store',store);h.set('checkpoint',h.call('snapshot'));await h.call('persist');
  const save=store.save.bind(store);let release:()=>void=()=>undefined,receipt:()=>void=()=>undefined;const gate=new Promise<void>(resolve=>{release=resolve;}),written=new Promise<void>(resolve=>{receipt=resolve;});
  const delayed=vi.spyOn(store,'save').mockImplementationOnce(async(...args)=>{await save(...args);receipt();await gate;});
  return {store,release,delayed,written};
 }
 const change=(h:ReturnType<typeof runtime>,id:string,value:string)=>{const target=document.querySelector<HTMLSelectElement>('#'+id)!;target.value=value;return h.call('change',{target});};
 it('composes rapid different look choices on the same saved drive despite a delayed write receipt',async()=>{
  const h=await driving();h.game.pause();const {store,release,delayed}=await realSaveWithDelayedReceipt(h);
  const scenery=change(h,'pause-scenery','christmas');await vi.waitFor(()=>expect(delayed).toHaveBeenCalledOnce());
  const time=change(h,'pause-time','night');try{
   expect(h.game.campaign.sceneryNow).toBe('christmas');expect(h.game.campaign.timeOfDay!.mode).toBe('night');
   release();await Promise.all([scenery,time]);expect((await store.load())!.snapshot.campaign).toMatchObject({sceneryNow:'christmas',timeOfDay:{mode:'night'}});
  }finally{release();}
 });
 it('applies a look choice to the new checkpoint save instead of rolling back its progress while writing',async()=>{
  const h=await driving();const {store,release,delayed}=await realSaveWithDelayedReceipt(h);
  h.game.campaign.elapsedS=200;h.game.campaign.worldUtcMs+=200_000;const checkpoint=h.call<GameSnapshot<VehicleState>>('snapshot');h.set('checkpoint',checkpoint);
  const saving=h.call('persist',checkpoint);await vi.waitFor(()=>expect(delayed).toHaveBeenCalledOnce());
  h.game.pause();const look=change(h,'pause-scenery','christmas');try{
   release();await Promise.all([saving,look]);const saved=(await store.load())!.snapshot;
   expect(saved.campaign).toMatchObject({elapsedS:200,sceneryNow:'christmas'});expect(saved.recovery!.campaign).toMatchObject({elapsedS:200,sceneryNow:'christmas'});
   expect((h.get('saved') as GameSnapshot<VehicleState>).campaign.elapsedS).toBe(200);
  }finally{release();}
 });
 it('does not roll back a newer manual save to the previous saved position during a look change',async()=>{
  const h=await driving();const {store,release,delayed}=await realSaveWithDelayedReceipt(h);
  h.game.campaign.elapsedS=200;h.game.campaign.worldUtcMs+=200_000;
  const saving=h.call('persist');await vi.waitFor(()=>expect(delayed).toHaveBeenCalledOnce());
  h.game.pause();const look=change(h,'pause-time','night');try{
   release();await Promise.all([saving,look]);const saved=(await store.load())!.snapshot;
   expect(saved.campaign).toMatchObject({elapsedS:200,timeOfDay:{mode:'night'}});expect(saved.recovery!.campaign.elapsedS).toBe(0);
  }finally{release();}
 });
 it('keeps a queued look write from using a later other-tab read to authorize replacing that drive',async()=>{
  const h=await driving();const {store,release,written}=await realSaveWithDelayedReceipt(h),other=new BrowserSaveStore<VehicleState>();
  h.game.campaign.elapsedS=200;h.game.campaign.worldUtcMs+=200_000;const saving=h.call('persist');await written;
  const newer=structuredClone((await other.load())!.snapshot);newer.campaign.elapsedS=500;newer.campaign.worldUtcMs+=300_000;await other.save(newer);
  h.game.pause();const look=change(h,'pause-scenery','christmas'),choice=h.call('action','save-other');
  try{
   release();await Promise.all([saving,look,choice]);expect(h.game.campaign.elapsedS).toBe(500);
   const saved=(await other.load())!.snapshot;expect(saved.campaign.elapsedS).toBe(500);expect(saved.campaign.sceneryNow).toBeUndefined();
   expect(await store.changedElsewhere()).toBe(false);
  }finally{release();other.close();}
 });
 it('keeps the committed recovery when a newer checkpoint write failed before a look change',async()=>{
  const h=await driving();vi.stubGlobal('indexedDB',new FakeIDB());const store=new BrowserSaveStore<VehicleState>();h.set('store',store);h.set('checkpoint',h.call('snapshot'));await h.call('persist');
  h.game.campaign.elapsedS=200;h.game.campaign.worldUtcMs+=200_000;const checkpoint=h.call<GameSnapshot<VehicleState>>('snapshot');h.set('checkpoint',checkpoint);
  vi.spyOn(store,'save').mockRejectedValueOnce(new Error('Storage is full'));await expect(h.call('persist',checkpoint)).rejects.toThrow('Storage is full');
  h.game.pause();await change(h,'pause-scenery','christmas');const saved=(await store.load())!.snapshot;
  expect(saved.campaign).toMatchObject({elapsedS:0,sceneryNow:'christmas'});expect(saved.recovery!.campaign).toMatchObject({elapsedS:0,sceneryNow:'christmas'});expect(checkpoint.campaign).toMatchObject({elapsedS:200,sceneryNow:'christmas'});
 });
 it('leaves another drive\'s save alone, and keeps the change when the browser cannot save',async()=>{
  const h=await driving(),other=withRecovery(h.call<GameSnapshot<VehicleState>>('snapshot'),null);other.campaign.runId='another-drive';h.set('saved',other);h.set('checkpoint',null);h.game.pause();h.store.save.mockClear();
  await press('pause-scenery','christmas');expect(h.store.save).not.toHaveBeenCalled();expect(other.campaign.sceneryNow).toBeUndefined();
  h.set('saved',h.call('snapshot'));h.store.save.mockRejectedValueOnce(new Error('Storage is full'));await press('pause-time','day');
  expect(h.game.campaign.timeOfDay!.mode).toBe('day');expect(document.querySelector('#toast')!.textContent).toContain('Storage is full');
 });
 it('records what was drawn, so a replay shows the change too',async()=>{
  const h=await driving();h.game.campaign.elapsedS=1;h.call<void>('recordReplayFrame',{throttle:0});h.game.pause();await press('pause-scenery','christmas');await press('pause-time','night');
  h.game.campaign.elapsedS=2;h.game.campaign.worldUtcMs+=1000;h.call<void>('recordReplayFrame',{throttle:0});
  const [first,second]=(h.get('recorder') as {snapshot():{frames:{scenery?:string;skyUtcMs?:number}[]}}).snapshot().frames.slice(-2);
  expect(first!.scenery).toBeUndefined();expect(first!.skyUtcMs).toBeUndefined();expect(second!.scenery).toBe('christmas');expect(second!.skyUtcMs).toBe(h.game.campaign.timeOfDay!.utcMs);
 });
});

it('shows the actual battery progress when a hybrid is explicitly charging',()=>{
 const h=runtime(),def=VEHICLES.find(v=>v.propulsion==='hybrid')!,v=createVehicleState(def.id);
 v.fuelL=def.fuelCapacityL*.8;v.batteryKwh=def.batteryCapacityKwh*.25;
 Object.assign(v.service,{mode:'stationary',phase:'transferring',resource:'electric'});
 h.game.ui.hudUpdate(v,h.game.campaign,false,1000);
 expect(document.querySelector('#service-status')!.textContent).toMatch(/^CHARGING · 25%/);
 Object.assign(v.service,{mode:'mobile'});
 h.game.ui.hudUpdate(v,h.game.campaign,false,2000);
 expect(document.querySelector('#service-status')!.textContent).toMatch(/^TRUCK · CHARGE 25%/);
});

it('observes changing telemetry height without frame-by-frame layout reads and releases the observer',()=>{
 const instances:{cb:ResizeObserverCallback;target?:Element;disconnect:()=>void}[]=[];
 class Observer {
  private readonly record;
  constructor(cb:ResizeObserverCallback){this.record={cb,disconnect:vi.fn()} as typeof instances[number];instances.push(this.record);}
  observe(target:Element){this.record.target=target;}
  unobserve(){}
  disconnect(){this.record.disconnect();}
 }
 vi.stubGlobal('ResizeObserver',Observer);
 const ui=new GameUI(vi.fn());
 try{
  const hud=document.querySelector<HTMLElement>('#hud')!,telemetry=hud.querySelector<HTMLElement>('.telemetry')!,record=instances.find(r=>r.target===telemetry)!;
  expect(record).toBeDefined();
  const measure=vi.spyOn(telemetry,'getBoundingClientRect');
  const notify=(blockSize:number)=>record.cb([{target:telemetry,borderBoxSize:[{blockSize,inlineSize:200}]} as unknown as ResizeObserverEntry],{} as ResizeObserver);
  notify(123.2);expect(hud.style.getPropertyValue('--telemetry-height')).toBe('124px');
  notify(0);expect(hud.style.getPropertyValue('--telemetry-height')).toBe('124px');
  notify(149.1);expect(hud.style.getPropertyValue('--telemetry-height')).toBe('150px');
  expect(measure).not.toHaveBeenCalled();
  ui.dispose();expect(record.disconnect).toHaveBeenCalledOnce();
 }finally{ui.dispose();}
});

it('keeps replay frames and controls from evicting the live road while replay exit restores it',async()=>{
 const h=runtime();
 h.call<void>('recordReplayFrame',{throttle:.2,brake:0,steer:0});
 h.game.campaign.elapsedS=1;h.game.campaign.worldUtcMs+=1000;
 h.call<void>('recordReplayFrame',{throttle:.2,brake:0,steer:0});
 await h.call('action','replay');
 const request=vi.fn(async()=>undefined);h.set('loadReplayRoad',request);
 let finish:()=>void=()=>undefined;
 const restore=vi.fn(()=>new Promise<void>(resolve=>{finish=resolve;}));h.set('restoreDriveRoad',restore);
 const pending=h.call('action','replay-exit');
 await vi.waitFor(()=>expect(restore).toHaveBeenCalledOnce());
 // Real animation frames continue to arrive, and a queued slider input may
 // dispatch before the old replay overlay disappears.
 const cursor=document.createElement('input');cursor.id='replay-cursor';cursor.value='.5';
 const time=h.get('replayTime');
 h.call<void>('renderReplay',.016);
 await h.call('change',{target:cursor});
 await h.call('action','replay-play');
 finish();await pending;
 expect(request).not.toHaveBeenCalled();
 expect(h.get('replayTime')).toBe(time);
 expect(h.get('replayPlaying')).toBe(false);
 expect(h.get('mode')).toBe('paused');
 expect(h.get('replay')).toBeNull();
 expect(h.renderer.setReplayFrame).toHaveBeenLastCalledWith(null);
});

it('supersedes a pending replay tile request even when the newly scrubbed road is already installed',async()=>{
 const h=runtime();h.set('movingHandoff',true);
 let finishOld:()=>void=()=>undefined;
 const old=new Promise<void>(resolve=>{finishOld=resolve;});
 const prepare=vi.fn((d:{chainage:number})=>d.chainage===100?old:Promise.resolve());
 const pilot={fitsOccupied:()=>true,readiness:(d:{chainage:number})=>({ready:d.chainage===200,requiredTileIds:[d.chainage===100?'old':'new']}),prepareCoverage:prepare,setOccupiedCollisionSpans:vi.fn(),dispose:vi.fn()};
 h.set('streamingPilot',pilot);
 try{
  const a=h.call<Promise<void>>('loadReplayRoad',100,0);
  const b=h.call<Promise<void>>('loadReplayRoad',200,0);
  finishOld();await Promise.all([a,b]);
  // A newer generation must pin the new (already installed) tile rather
  // than simply waiting for the old generation to finish and evict it.
  expect(prepare.mock.calls.map(([d])=>d.chainage)).toEqual([100,200]);
  expect(h.get('replayRoad')).toBeNull();
 }finally{finishOld();h.set('movingHandoff',false);}
});

it('does not report an expected superseded replay download as a genuine road failure',async()=>{
 const h=runtime(),warn=vi.spyOn(console,'warn').mockImplementation(()=>undefined);h.set('movingHandoff',true);
 let rejectOld:(e:Error)=>void=()=>undefined;
 const old=new Promise<void>((_resolve,reject)=>{rejectOld=reject;});
 const pilot={fitsOccupied:()=>true,readiness:(d:{chainage:number})=>({ready:false,requiredTileIds:[String(d.chainage)]}),prepareCoverage:vi.fn((d:{chainage:number})=>d.chainage===100?old:d.chainage===300?Promise.reject(new Error('real network error')):Promise.resolve()),setOccupiedCollisionSpans:vi.fn(),dispose:vi.fn()};
 h.set('streamingPilot',pilot);
 try{
  const a=h.call<Promise<void>>('loadReplayRoad',100,0),b=h.call<Promise<void>>('loadReplayRoad',200,0);
  rejectOld(new Error('superseded generation'));await Promise.all([a,b]);
  expect(warn).not.toHaveBeenCalled();
  await h.call<Promise<void>>('loadReplayRoad',300,0);
  expect(warn).toHaveBeenCalledOnce();expect(warn.mock.calls[0]![0]).toMatch(/Replay road could not be loaded/);
 }finally{h.set('movingHandoff',false);}
});

it('backs off failed replay roads without blocking a different scrub target',async()=>{
 const h=runtime(),clock=controlPerformanceNow(),warn=vi.spyOn(console,'warn').mockImplementation(()=>undefined);h.set('movingHandoff',true);
 let ready=false;const coverage=(d:{chainage:number})=>({ready,requiredTileIds:[String(d.chainage)],generation:1,missingCollisionIds:[String(d.chainage)],blockers:{}});
 const prepare=vi.fn(async(d:{chainage:number})=>{if(d.chainage===100)throw new Error('offline replay road');return coverage(d);});
 h.set('streamingPilot',{fitsOccupied:()=>true,readiness:coverage,prepareCoverage:prepare,setOccupiedCollisionSpans:vi.fn(),dispose:vi.fn()});
 try{
  await h.call<Promise<void>>('loadReplayRoad',100,0);
  for(let frame=0;frame<30;frame++)await h.call<Promise<void>>('loadReplayRoad',100,0);
  expect(prepare).toHaveBeenCalledOnce();expect(warn).toHaveBeenCalledOnce();
  clock.advance(1999);await h.call<Promise<void>>('loadReplayRoad',100,0);expect(prepare).toHaveBeenCalledOnce();
  clock.advance(1);await h.call<Promise<void>>('loadReplayRoad',100,0);expect(prepare).toHaveBeenCalledTimes(2);
  // A new scrub target bypasses the failed old tile's cooldown; an incomplete
  // readiness result (not just a rejected network Promise) receives its own delay.
  await h.call<Promise<void>>('loadReplayRoad',200,0);expect(prepare).toHaveBeenCalledTimes(3);
  await h.call<Promise<void>>('loadReplayRoad',200,0);expect(prepare).toHaveBeenCalledTimes(3);
  ready=true;await h.call<Promise<void>>('loadReplayRoad',200,0);expect(prepare).toHaveBeenCalledTimes(3);
  ready=false;await h.call<Promise<void>>('loadReplayRoad',200,0);expect(prepare).toHaveBeenCalledTimes(4);
 }finally{h.set('movingHandoff',false);}
});

it('supersedes an intervening replay request when scrubbing back to a cooling road',async()=>{
 const h=runtime();controlPerformanceNow();vi.spyOn(console,'warn').mockImplementation(()=>undefined);h.set('movingHandoff',true);
 let finish:()=>void=()=>undefined;const pending=new Promise<void>(resolve=>{finish=resolve;});
 const prepare=vi.fn((d:{chainage:number})=>d.chainage===200?pending:Promise.reject(new Error('offline replay road')));
 h.set('streamingPilot',{fitsOccupied:()=>true,readiness:(d:{chainage:number})=>({ready:false,requiredTileIds:[String(d.chainage)]}),prepareCoverage:prepare,setOccupiedCollisionSpans:vi.fn(),dispose:vi.fn()});
 try{
  await h.call<Promise<void>>('loadReplayRoad',100,0);
  const away=h.call<Promise<void>>('loadReplayRoad',200,0),back=h.call<Promise<void>>('loadReplayRoad',100,0);
  finish();await Promise.all([away,back]);
  expect(prepare.mock.calls.map(([d])=>d.chainage)).toEqual([100,200,100]);
 }finally{finish();h.set('movingHandoff',false);}
});

it('accepts a replay station rounded within the permitted route-end tolerance',async()=>{
 const h=runtime();h.set('movingHandoff',true);const end=h.route.length;
 const readiness=vi.fn((d:{chainage:number;actorSpans:{startChainage:number;endChainage:number}[]})=>{
  if(d.chainage>end||d.actorSpans.some(span=>span.endChainage>end||span.startChainage<0||span.startChainage>span.endChainage))throw new Error('Invalid national streaming demand');
  return{ready:true,requiredTileIds:['finish']};
 });
 h.set('streamingPilot',{fitsOccupied:()=>true,readiness,prepareCoverage:vi.fn(),setOccupiedCollisionSpans:vi.fn(),dispose:vi.fn()});
 try{
  await h.call<Promise<void>>('loadReplayRoad',end+.005,50);
  expect(readiness).toHaveBeenCalledWith(expect.objectContaining({chainage:end,actorSpans:[{startChainage:Math.max(0,end-300),endChainage:end}]}));
 }finally{h.set('movingHandoff',false);}
});

it('holds replay playback and the last drawn car until its requested road is ready',async()=>{
 const h=runtime();
 h.call<void>('recordReplayFrame',{throttle:.2,brake:0,steer:0});
 h.game.campaign.elapsedS=1;h.game.campaign.worldUtcMs+=1000;
 h.call<void>('recordReplayFrame',{throttle:.2,brake:0,steer:0});
 await h.call('action','replay');
 let ready=false,finish:()=>void=()=>undefined;
 const load=new Promise<void>(resolve=>{finish=resolve;});
 const pilot={fitsOccupied:()=>true,readiness:()=>({ready,requiredTileIds:['next']}),prepareCoverage:vi.fn(()=>load),setOccupiedCollisionSpans:vi.fn(),dispose:vi.fn()};
 h.set('streamingPilot',pilot);h.set('movingHandoff',true);
 h.set('replayPlaying',true);h.set('running',true);h.set('lastFrame',1000);
 const raf=vi.spyOn(globalThis,'requestAnimationFrame').mockReturnValue(0);
 h.renderer.update.mockClear();h.renderer.render.mockClear();
 const audio=h.get('audio') as {setPlaybackHold:ReturnType<typeof vi.fn>};audio.setPlaybackHold.mockClear();
 try{
  h.call<void>('tick',1050);
  expect(audio.setPlaybackHold).toHaveBeenLastCalledWith(true);
  expect(h.get('replayTime')).toBe(0);
  expect(h.renderer.update).not.toHaveBeenCalled();expect(h.renderer.render).not.toHaveBeenCalled();
  expect(document.querySelector('#replay-time')?.textContent).toContain('Loading');
  h.call<void>('tick',1100);expect(h.get('replayTime')).toBe(0);
  ready=true;finish();await (h.get('replayRoad') as {promise:Promise<void>}|null)?.promise;
  h.call<void>('tick',1150);
  expect(h.get('replayTime')).toBeCloseTo(.05);
  expect(audio.setPlaybackHold).toHaveBeenLastCalledWith(false);
  expect(h.renderer.update).toHaveBeenCalledOnce();
  expect(document.querySelector('#replay-time')?.textContent).not.toContain('Loading');
 }finally{finish();raf.mockRestore();h.set('running',false);h.set('movingHandoff',false);}
});

it('takes ownership of an installed replay road from a pending gameplay prefetch',async()=>{
 const h=runtime();h.set('movingHandoff',true);
 const prepare=vi.fn(async(_d:{chainage:number})=>undefined),clearPins=vi.fn();
 h.set('streamingPilot',{fitsOccupied:()=>true,readiness:()=>({ready:true,requiredTileIds:['replay']}),prepareCoverage:prepare,setOccupiedCollisionSpans:clearPins,dispose:vi.fn()});
 h.set('handoffRequest',{key:'drive',tileIds:['drive'],inFlight:true,promise:new Promise(()=>undefined)});
 try{
  await h.call<Promise<void>>('loadReplayRoad',200,0);
  expect(prepare).toHaveBeenCalledOnce();
  expect(prepare.mock.calls[0]?.[0]).toMatchObject({chainage:200});
  expect(clearPins).toHaveBeenCalledWith([]);
  expect(h.get('handoffRequest')).toBeNull();
  await h.call<Promise<void>>('loadReplayRoad',200,0);
  expect(prepare).toHaveBeenCalledOnce();
 }finally{h.set('movingHandoff',false);}
});


it('attempts each game teardown once even when audio and streamed collision cleanup fail',async()=>{
 const h=runtime(),audioError=new Error('injected audio close'),roadError=new Error('injected collision retirement');
 const audio=h.get('audio') as {dispose():Promise<void>},originalAudioDispose=audio.dispose,audioDispose=vi.fn(async()=>{throw audioError;});audio.dispose=audioDispose;
 const streamingDispose=vi.fn().mockImplementationOnce(()=>{throw roadError;});h.set('streamingPilot',{dispose:streamingDispose});
 const physics=h.get('physics') as {dispose:ReturnType<typeof vi.fn>;releaseVehicle:ReturnType<typeof vi.fn>};physics.releaseVehicle=vi.fn();h.set('movingHandoff',true);
 const actors=h.get('worldActors') as {reset:ReturnType<typeof vi.fn>},agents=h.get('physicalAgents') as {clear:ReturnType<typeof vi.fn>},uiDispose=vi.spyOn(h.game.ui,'dispose');
 // This test owns a deliberately failing game disposal rather than the common successful afterEach.
 fixtures.splice(fixtures.indexOf(h.game),1);
 try{
  const failure=await h.game.dispose().then(()=>null,error=>error);
  expect(failure).toBeInstanceOf(AggregateError);expect((failure as AggregateError).errors).toEqual([audioError,roadError]);
  for(const [name,dispose] of Object.entries({audio:audioDispose,streaming:streamingDispose,physics:physics.dispose,vehicle:physics.releaseVehicle,actors:actors.reset,agents:agents.clear,store:h.store.close,renderer:h.renderer.dispose,ui:uiDispose}))expect(dispose,name).toHaveBeenCalledOnce();
  const repeated=await h.game.dispose().then(()=>null,error=>error);expect(repeated).toBe(failure);
  for(const [name,dispose] of Object.entries({audio:audioDispose,streaming:streamingDispose,physics:physics.dispose,vehicle:physics.releaseVehicle,actors:actors.reset,agents:agents.clear,store:h.store.close,renderer:h.renderer.dispose,ui:uiDispose}))expect(dispose,name).toHaveBeenCalledOnce();
 }finally{audio.dispose=originalAudioDispose;uiDispose.mockRestore();h.set('streamingPilot',null);h.set('movingHandoff',false);await h.game.dispose().catch(()=>undefined);}
});

it('retires the renderer, store, simulation and UI even while hardware audio close is stalled',async()=>{
 const h=runtime(),audio=h.get('audio') as {dispose():Promise<void>},original=audio.dispose;let release:()=>void=()=>undefined;
 const closing=new Promise<void>(resolve=>{release=resolve;});audio.dispose=vi.fn(()=>closing);
 const roadDispose=vi.fn();h.set('streamingPilot',{dispose:roadDispose});const physics=h.get('physics') as {dispose:ReturnType<typeof vi.fn>},uiDispose=vi.spyOn(h.game.ui,'dispose');
 const finished=vi.fn(),disposed=h.game.dispose();void disposed.then(finished,finished);
 try{await Promise.resolve();expect(audio.dispose).toHaveBeenCalledOnce();expect(h.store.close).toHaveBeenCalledOnce();expect(h.renderer.dispose).toHaveBeenCalledOnce();expect(roadDispose).toHaveBeenCalledOnce();expect(physics.dispose).toHaveBeenCalledOnce();expect(uiDispose).toHaveBeenCalledOnce();expect(finished).not.toHaveBeenCalled();}
 finally{release();await disposed;audio.dispose=original;}
 expect(finished).toHaveBeenCalledOnce();
});

it('does not show a stale other-tab warning on a newly opened drive-options dialog',async()=>{
 const h=runtime();h.set('mode','menu');h.game.ui.setMode('menu');let finish:(another:boolean)=>void=()=>undefined;
 const another=vi.fn().mockImplementationOnce(()=>new Promise<boolean>(resolve=>{finish=resolve;})).mockResolvedValue(false);
 h.set('driveTab',{another,set:vi.fn()});
 const old=h.call('action','new');await vi.waitFor(()=>expect(another).toHaveBeenCalledOnce());await h.call('action','close');await h.call('action','new');
 const notice=document.querySelector<HTMLElement>('#other-tab')!;expect(notice.hidden).toBe(true);finish(true);await old;expect(notice.hidden).toBe(true);
 another.mockResolvedValueOnce(true);await h.call('action','close');await h.call('action','new');expect(document.querySelector<HTMLElement>('#other-tab')!.hidden).toBe(false);
});
