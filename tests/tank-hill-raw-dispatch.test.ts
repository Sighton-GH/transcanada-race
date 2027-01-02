// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- actual private game import lifecycle */
import {readFileSync} from 'node:fs';
import {expect,it,vi} from 'vitest';
import {realGame,rendererStub,driver,drive} from './support/real-game';
import {decodeSave,encodeSave,ROAD_GEOMETRY_VERSION} from '../src/storage/save';
import {decodeReplayFile,encodeReplayFile} from '../src/race/replay-file';
import {prepareTankHillContextFor,migrateTankHillSavedPoses,migrateTankHillReplayPoses} from '../src/world/tank-hill-pose-migration';
import {TANK_HILL_OWN_CORRECTED_SUPPORT_SHA256 as marker} from '../src/world/tank-hill-historical-sources';
import {twoWayLaneCentres} from '../src/world/carriageway';
import {eastHasExtra} from '../src/world/lane-survey';
import type {VehicleState} from '../src/vehicles/types';
const mocks=vi.hoisted(()=>({create:vi.fn()}));
vi.mock('../src/render/renderer',()=>({GameRenderer:{create:mocks.create}}));
vi.mock('../src/audio/engine',()=>({GameAudio:class{nodeCount=0;unlock=async()=>undefined;pause=async()=>undefined;setPlaybackHold(){}update(){}playUI(){return false;}playImpact(){return false;}diagnostics(){return {};}updateSettings(){}async dispose(){}}}));
/** Enabled only after the coordinated version dispatcher is integrated.
 * The UI receives the original authentic old bytes, never pretransformed. */
it.skipIf(ROAD_GEOMETRY_VERSION===17)('imports actual unmodified old road/offroad save, recovery and replay; rejects unknown source atomically',async()=>{
 mocks.create.mockImplementation(async(_canvas:unknown,route:unknown)=>rendererStub(route));
 vi.spyOn(globalThis.crypto,'getRandomValues').mockImplementation((a:any)=>a.fill(20261226));
 localStorage.clear();const made=await realGame(),game=made.game;
 const choose=async(id:string,content:string|Uint8Array,name:string)=>{const field=document.querySelector<HTMLInputElement>(`#${id}`)!;Object.defineProperty(field,'files',{value:[new File([content as BlobPart],name)],configurable:true});await game.change({target:field});};
 const wheels=()=>Object.values(game.vehicle.wheels).filter((w:any)=>w.grounded).length;
 // Actual Rapier body round-trip quantizes race-frame values via float32
 // local origins. Retain the game's strict 2cm world-position tolerance.
 const samePhysicalPosition=(expected:{x:number;y:number;z:number})=>expect(Math.hypot(game.vehicle.position.x-expected.x,game.vehicle.position.y-expected.y,game.vehicle.position.z-expected.z)).toBeLessThan(.02);
 try{
  for(const offroad of [false,true]){
   const name=offroad?'tank-hill-offroad-v17':'tank-hill-v17',prefix='tests/fixtures/tank-hill-v17/'+name,raw=readFileSync(prefix+'.save.json','utf8'),old=await decodeSave<VehicleState>(raw),expected=structuredClone(old);
   expect(old.canyonVersion).toBe(17);expect(old.sourceRevision).toBe('e1c9185c4619b16c0b46c9059da9fca11ee487bc');
   const context=await prepareTankHillContextFor(game.route,[old.vehicle.position]);expect(context).toBeDefined();if(!context)throw Error('Missing actual old source context');
   expect(migrateTankHillSavedPoses(game.route,context,expected)).toBeGreaterThanOrEqual(2);
   document.querySelector<HTMLElement>('[data-action="saves"]')!.click();
   // Unknown source near historically changed support is rejected before
   // original saved/paused state or storage can be modified.
   const unknown=structuredClone(old);unknown.sourceRevision='f'.repeat(40);const storeBefore=made.store.current,mode=game.mode;
   await expect(choose('import-save',await encodeSave(unknown),'unknown-source.json')).rejects.toThrow(/Historical Tank Hill/);
   expect(made.store.current).toBe(storeBefore);expect(game.mode).toBe(mode);
   // Known original support family but an impossible recovery support must
   // refuse the whole file, after the valid primary has been examined.
   const unsupported=structuredClone(old);unsupported.recovery!.vehicle.position.y-=80;unsupported.recovery!.globalPosition=game.route.frame.toGlobal(unsupported.recovery!.vehicle.position);
   const held=structuredClone(game.vehicle.position);await expect(choose('import-save',await encodeSave(unsupported),'unsupported-recovery.json')).rejects.toThrow(/Tank Hill/);
   expect(made.store.current).toBe(storeBefore);expect(game.mode).toBe(mode);expect(game.vehicle.position).toEqual(held);
   await choose('import-save',raw,'old-original.json');expect(game.mode,game.pauseReason).toBe('driving');
   samePhysicalPosition(expected.vehicle.position);expect(game.checkpoint.vehicle.position).toEqual(expected.recovery!.vehicle.position);
   expect(game.checkpoint.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);expect(game.snapshot().canyonVersion).toBe(ROAD_GEOMETRY_VERSION);expect(game.snapshot().tankHillSupportSha256).toBe(marker);expect(game.checkpoint.tankHillSupportSha256).toBe(marker);
   expect(game.campaign.validatedProgressM).toBe(old.campaign.validatedProgressM);expect(game.campaign.stats.distanceM).toBe(old.campaign.stats.distanceM);expect(game.campaign.elapsedS).toBe(old.campaign.elapsedS);
   const currentRaw=made.store.current!,imported=await decodeSave<VehicleState>(currentRaw);expect(imported.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);expect(imported.recovery?.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);expect(imported.tankHillSupportSha256).toBe(marker);
   // Real current dev output has no clean source revision, but exact marker
   // still makes its own same-raw-world save safe and idempotent on reload.
   await game.action('pause');document.querySelector<HTMLElement>('[data-action="saves"]')!.click();await choose('import-save',currentRaw,'current-marker-roundtrip.json');expect(game.mode).toBe('driving');samePhysicalPosition(expected.vehicle.position);
   game.campaign.traffic.nextSpawnS=1e9;game.input.sample=()=>({throttle:0,brake:1,steer:0,nitro:false});await drive(game,120);expect(wheels()).toBe(4);expect(game.vehicle.damage.body).toBeLessThan(.01);
   if(!offroad){const at=game.campaign.progressM;driver(game,12,s=>twoWayLaneCentres(game.route.sample(s).width,eastHasExtra(game.route,s)).ours[0]!,undefined,true);await drive(game,120*30);expect(game.campaign.progressM).toBeGreaterThan(at+260);expect(game.vehicle.damage.body).toBeLessThan(.05);}
   else{await drive(game,120);expect(wheels()).toBe(4);expect(game.vehicle.damage.body).toBeLessThan(.01);}
   await game.action('pause');
   const replayBytes=Uint8Array.from(readFileSync(prefix+'.tcrreplay')),oldReplay=await decodeReplayFile(replayBytes,game.route.id,game.manifest.route.sha256),expectedReplay=structuredClone(oldReplay);
   const moved=migrateTankHillReplayPoses(context,expectedReplay);expect(moved).toBeGreaterThan(5);
   const unknownReplay=structuredClone(oldReplay);unknownReplay.sourceRevision='f'.repeat(40);const paused=structuredClone(game.vehicle.position);
   await expect(choose('import-replay',await encodeReplayFile(unknownReplay),'unknown-replay.tcrreplay')).rejects.toThrow(/Historical Tank Hill/);
   expect(game.mode).toBe('paused');expect(game.vehicle.position).toEqual(paused);
   const unsupportedReplay=structuredClone(oldReplay);unsupportedReplay.frames[0]!.vehicles[0]!.y-=80;
   await expect(choose('import-replay',await encodeReplayFile(unsupportedReplay),'unsupported-replay.tcrreplay')).rejects.toThrow(/Tank Hill/);
   expect(game.mode).toBe('paused');expect(game.vehicle.position).toEqual(paused);
   await choose('import-replay',replayBytes,'old-original.tcrreplay');expect(game.mode).toBe('replay');expect(game.replay.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);expect(game.replay.tankHillSupportSha256).toBe(marker);
   for(let i=0;i<expectedReplay.frames.length;i++)for(let j=0;j<expectedReplay.frames[i]!.vehicles.length;j++)expect(game.replay.frames[i].vehicles[j].y).toBeCloseTo(expectedReplay.frames[i]!.vehicles[j]!.y,4);
   await game.action('replay-exit');await game.action('home');expect(made.errors).toEqual([]);
  }
 }finally{await game.dispose();}
},240000);
