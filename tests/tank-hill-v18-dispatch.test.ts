import {readFileSync} from 'node:fs';
import {expect,it,vi} from 'vitest';
import {WorldRoute,easeCorridor} from '../src/world/route';
import {joinRoutePackages} from '../src/world/race-world';
import {RACE_FRAME_ORIGIN} from '../src/race/legs';
import {TANK_HILL} from '../src/world/generated/tank-hill';
import {TANK_HILL_OWN_CORRECTED_SUPPORT_SHA256 as marker,TANK_HILL_OWN_PRIOR_SOURCE,ownTankHillSourceState} from '../src/world/tank-hill-historical-sources';
import {prepareCanyonSave,prepareCanyonReplay,migrateCanyonSave,migrateCanyonReplay} from '../src/world/canyon-migration';
import {decodeSave,encodeSave,ROAD_GEOMETRY_VERSION,type GameSnapshot} from '../src/storage/save';
import {decodeReplayFile,encodeReplayFile} from '../src/race/replay-file';
import {ReplayRecorder,REPLAY_NUMERIC_LIMITS} from '../src/race/replay';
import {BrowserSaveStore} from '../src/storage/browser-store';
import type {VehicleState} from '../src/vehicles/types';
const base='tests/fixtures/tank-hill-v17/tank-hill-v17',routeHash=TANK_HILL_OWN_PRIOR_SOURCE.joinedRouteSha256;
function routeFixture(){
 const raw=JSON.parse(readFileSync('assets/geodata/hwy1-hope-cache-creek/world/route-7a93ebd7e113db98.json','utf8'));easeCorridor(raw);
 const native=new WorldRoute(raw,undefined,[],TANK_HILL.sourceSha256),offset=171274.7337128037,part={route:native,startM:offset,endM:offset+native.length,offsetM:offset};
 const joined=joinRoutePackages([part],RACE_FRAME_ORIGIN,'Tank Hill exact native source fixture');delete joined.meshStationSpacingM;joined.meshVertexJoinsFromM=offset;return new WorldRoute(joined,undefined,[part]);
}
const read=()=>decodeSave<VehicleState>(readFileSync(base+'.save.json','utf8'));

it('requires original raw hash + true own v18 geometry marker, including dev builds with no source revision',async()=>{
 expect(ROAD_GEOMETRY_VERSION).toBe(18);
 for(const r of TANK_HILL_OWN_PRIOR_SOURCE.revisions){expect(ownTankHillSourceState(17,r,routeHash)).toBe('prior');expect(ownTankHillSourceState(18,r,routeHash,marker)).toBe('unknown');expect(ownTankHillSourceState(17,r,routeHash,marker)).toBe('unknown');}
 expect(ownTankHillSourceState(18,undefined,routeHash,marker)).toBe('corrected');
 expect(ownTankHillSourceState(18,undefined,routeHash)).toBe('unknown');expect(ownTankHillSourceState(18,undefined,'7d827560e710ad7724d5e2da3fd2832ea0393b2bdb0636231a859d3d77b9ac4c',marker)).toBe('unknown');
 expect(new ReplayRecorder('fixture','fixture-hash',10,1800,undefined,marker).snapshot().tankHillSupportSha256).toBe(marker);
 const route=routeFixture(),old=await read(),oldVehicle=old.vehicle,before=structuredClone(old),plan=await prepareCanyonSave(route,old);expect(plan).toEqual({primary:true,recovery:true});
 migrateCanyonSave(route,old,undefined,plan);expect(old.vehicle).toBe(oldVehicle);expect(old.canyonVersion).toBe(18);expect(old.tankHillSupportSha256).toBe(marker);expect(old.sourceRevision).toBeUndefined();expect(old.recovery!.tankHillSupportSha256).toBe(marker);
 expect(old.vehicle.position.y-before.vehicle.position.y).toBeGreaterThan(14);
 const current=await decodeSave<VehicleState>(await encodeSave(old)),unchanged=structuredClone(current),confirmed=await prepareCanyonSave(route,current);expect(confirmed).toEqual({primary:false,recovery:false});migrateCanyonSave(route,current,undefined,confirmed);expect(current).toEqual(unchanged);
 const noMarker=structuredClone(current);delete noMarker.tankHillSupportSha256;await expect(prepareCanyonSave(route,noMarker)).rejects.toThrow('Historical Tank Hill');
 const badHash=structuredClone(current);badHash.routeHash='7d827560e710ad7724d5e2da3fd2832ea0393b2bdb0636231a859d3d77b9ac4c';await expect(prepareCanyonSave(route,badHash)).rejects.toThrow('Historical Tank Hill');
});

it('freezes mixed primary/recovery source plans and commits no earlier changes if a later Tank support fails',async()=>{
 const route=routeFixture(),old=await read(),current=structuredClone(old),p=await prepareCanyonSave(route,current);migrateCanyonSave(route,current,undefined,p);
 const primaryOld=structuredClone(old);primaryOld.recovery=structuredClone(current.recovery!);
 const primaryCurrent=structuredClone(current);primaryCurrent.recovery=structuredClone(old.recovery!);
 for(const [file,plan,untouched] of [[primaryOld,{primary:true,recovery:false},'recovery'],[primaryCurrent,{primary:false,recovery:true},'vehicle']] as const){
  const saved=structuredClone(file[untouched]);expect(await prepareCanyonSave(route,file)).toEqual(plan);migrateCanyonSave(route,file,undefined,plan);expect(file[untouched]).toEqual(saved);expect(file.canyonVersion).toBe(18);expect(file.recovery!.canyonVersion).toBe(18);
 }
 const bad=structuredClone(old),frozen=await prepareCanyonSave(route,bad);bad.recovery!.vehicle.position.y-=80;
 const before=structuredClone(bad);expect(()=>migrateCanyonSave(route,bad,undefined,frozen)).toThrow(/Tank Hill/);expect(bad).toEqual(before);
 const entered=structuredClone(old),enteredBefore=structuredClone(entered);expect(()=>migrateCanyonSave(route,entered,undefined,{primary:false,recovery:false})).toThrow(/entered Tank Hill/);expect(entered).toEqual(enteredBefore);
 const validationFailure=structuredClone(old),validationBefore=structuredClone(validationFailure),validationPlan=await prepareCanyonSave(route,validationFailure);expect(()=>migrateCanyonSave(route,validationFailure,undefined,validationPlan,()=>{throw Error('final validation rejected');})).toThrow('final validation rejected');expect(validationFailure).toEqual(validationBefore);
 const unknown=structuredClone(old);unknown.recovery!.sourceRevision='f'.repeat(40);const original=structuredClone(unknown);
 await expect(prepareCanyonSave(route,unknown)).rejects.toThrow(/recovery/);expect(unknown).toEqual(original);
});

it('retags an original actual legacy replay once and validates current own marker round-trip',async()=>{
 const route=routeFixture(),save=await read(),old=await decodeReplayFile(readFileSync(base+'.tcrreplay'),save.datasetId,save.routeHash),firstCar=old.frames[0]!.vehicles[0]!,before=structuredClone(old);
 expect(await prepareCanyonReplay(route,old)).toBe(true);migrateCanyonReplay(route,old,undefined,true);expect(old.frames[0]!.vehicles[0]).toBe(firstCar);expect(old.canyonVersion).toBe(18);expect(old.tankHillSupportSha256).toBe(marker);
 expect(old.frames[0]!.vehicles[0]!.y-before.frames[0]!.vehicles[0]!.y).toBeGreaterThan(14);
 const verified=await decodeReplayFile(await encodeReplayFile(old),save.datasetId,save.routeHash),copy=structuredClone(verified);expect(await prepareCanyonReplay(route,verified)).toBe(false);migrateCanyonReplay(route,verified,undefined,false);expect(verified).toEqual(copy);
 const entered=structuredClone(before),enteredBefore=structuredClone(entered);expect(()=>migrateCanyonReplay(route,entered,undefined,false)).toThrow(/entered Tank Hill/);expect(entered).toEqual(enteredBefore);
 const unknown=structuredClone(before);unknown.sourceRevision='f'.repeat(40);await expect(prepareCanyonReplay(route,unknown)).rejects.toThrow('Historical Tank Hill');expect(unknown.frames).toEqual(before.frames);
 // Bounded unwrapped input heading is legal before migration; the actual
 // corrected road yaw pushes the matching sign over the codec bound.
 const near=structuredClone(before),oldCar=near.frames[0]!.vehicles[0]!,delta=old.frames[0]!.vehicles[0]!.heading-oldCar.heading;expect(Math.abs(delta)).toBeGreaterThan(.001);
 oldCar.heading=Math.sign(delta)*REPLAY_NUMERIC_LIMITS.angleRad;
 const admitted=await decodeReplayFile(await encodeReplayFile(near),save.datasetId,save.routeHash),held=structuredClone(admitted);expect(await prepareCanyonReplay(route,admitted)).toBe(true);
 expect(()=>migrateCanyonReplay(route,admitted,undefined,true)).toThrow(/Invalid replay vehicle heading/);expect(admitted).toEqual(held);
});

it('awaits async source acceptance for fallback and cancellation without acknowledging an abandoned save',async()=>{
 const route=routeFixture(),valid=await read(),bad=structuredClone(valid);bad.sourceRevision='f'.repeat(40);
 const current=await encodeSave(bad),backup=await encodeSave(valid),store=new BrowserSaveStore<VehicleState>('tank-hill-v18-fixture');
 const state=store as unknown as {pair:()=>Promise<{current:string;backup:string}>;known?:string;refused?:string};state.pair=async()=>({current,backup});
 const accepted=await store.load({datasetId:valid.datasetId},async s=>{const plan=await prepareCanyonSave(route,s);migrateCanyonSave(route,s,undefined,plan);return s;});
 expect(accepted?.usedBackup).toBe(true);expect(accepted?.snapshot.tankHillSupportSha256).toBe(marker);expect(state.known).toBe(current);expect(state.refused).toBe(current);
 const abandoned=new BrowserSaveStore<VehicleState>('tank-hill-v18-abandoned'),x=abandoned as unknown as typeof state;x.pair=async()=>({current:backup,backup});let alive=true;let release!:()=>void,started!:()=>void;const begin=new Promise<void>(r=>started=r),hold=new Promise<void>(r=>release=r),accept=vi.fn(async(s:GameSnapshot<VehicleState>)=>{started();await hold;return s;});
 const pending=abandoned.load({datasetId:valid.datasetId},accept,()=>alive);await begin;alive=false;release();expect(await pending).toBeNull();expect(accept).toHaveBeenCalledOnce();expect(x.known).toBeUndefined();
 const beforeAccept=vi.fn((s:GameSnapshot<VehicleState>)=>s);let checks=0;expect(await abandoned.load({datasetId:valid.datasetId},beforeAccept,()=>++checks===1)).toBeNull();expect(beforeAccept).not.toHaveBeenCalled();expect(x.known).toBeUndefined();
 const closing=new BrowserSaveStore<VehicleState>('tank-hill-v18-closing'),closed=closing as unknown as typeof state;closed.pair=async()=>({current:backup,backup});let finish!:()=>void,began!:()=>void;const entering=new Promise<void>(r=>began=r),waiting=new Promise<void>(r=>finish=r);
 const closingLoad=closing.load({datasetId:valid.datasetId},async s=>{began();await waiting;return s;});await entering;closing.close();finish();expect(await closingLoad).toBeNull();expect(closed.known).toBeUndefined();
 store.close();abandoned.close();
});

it('rejects corrected marker with any exact known pre-model revision without widening prior admission',async()=>{
 const oldRevision='be0b886e1ad89acf48375664b51107f91d0354ec',currentRevision='f80a5274111156f05a31a6567f0b7582a0d0de21';
 expect(TANK_HILL_OWN_PRIOR_SOURCE.revisions).not.toContain(oldRevision);
 expect(ownTankHillSourceState(17,oldRevision,routeHash)).toBe('unknown');
 expect(ownTankHillSourceState(18,oldRevision,routeHash,marker)).toBe('unknown');
 expect(ownTankHillSourceState(18,'cb4db0f5ce2281da162eeef8fc5ba7c5368aa2ae',routeHash,marker)).toBe('unknown');
 expect(ownTankHillSourceState(18,currentRevision,routeHash,marker)).toBe('corrected');
 expect(ownTankHillSourceState(18,'14a74a7d0a738ee502e149844f3e1d9d3b65ccb8',routeHash,marker)).toBe('corrected');
 expect(ownTankHillSourceState(18,undefined,routeHash,marker)).toBe('corrected');
 expect(ownTankHillSourceState(18,'f'.repeat(40),routeHash,marker)).toBe('corrected');
 for(const revision of TANK_HILL_OWN_PRIOR_SOURCE.revisions)expect(ownTankHillSourceState(17,revision,routeHash)).toBe('prior');
 const route=routeFixture(),seed=await read(),replay=await decodeReplayFile(readFileSync(base+'.tcrreplay'),seed.datasetId,routeHash);
 const bad=structuredClone(seed);bad.canyonVersion=18;bad.sourceRevision=oldRevision;bad.tankHillSupportSha256=marker;
 const original=structuredClone(bad);await expect(prepareCanyonSave(route,bad)).rejects.toThrow(/Historical Tank Hill/);expect(()=>migrateCanyonSave(route,bad)).toThrow(/Historical Tank Hill/);expect(bad).toEqual(original);
 const mixed=structuredClone(seed);mixed.recovery!.canyonVersion=18;mixed.recovery!.sourceRevision=oldRevision;mixed.recovery!.tankHillSupportSha256=marker;
 const held=structuredClone(mixed);await expect(prepareCanyonSave(route,mixed)).rejects.toThrow(/recovery/);expect(()=>migrateCanyonSave(route,mixed)).toThrow(/recovery/);expect(mixed).toEqual(held);
 replay.canyonVersion=18;replay.sourceRevision=oldRevision;replay.tankHillSupportSha256=marker;const film=structuredClone(replay);await expect(prepareCanyonReplay(route,replay)).rejects.toThrow(/Historical Tank Hill/);expect(()=>migrateCanyonReplay(route,replay)).toThrow(/Historical Tank Hill/);expect(replay).toEqual(film);
});
