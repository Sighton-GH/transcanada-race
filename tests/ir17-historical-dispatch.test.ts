import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {raceWorld} from './support/ground-tiles';
import {SurfaceSampler} from '../src/world/surface-sampler';
import early from '../src/world/generated/ir17-early-historical-surface.json';
import old from '../src/world/generated/ir17-v15-surface.json';
import next from '../src/world/generated/ir17-corrected-surface.json';
import {decodeSave,encodeSave,ROAD_GEOMETRY_VERSION} from '../src/storage/save';
import {decodeReplayFile,encodeReplayFile} from '../src/race/replay-file';
import {migrateCanyonSave,migrateCanyonReplay} from '../src/world/canyon-migration';
import type {VehicleState} from '../src/vehicles/types';
import type {Vec3} from '../src/world/geodesy';
const dir='tests/fixtures/ir17-pose/',revision='e27aceb7c52a53270c1844ab3dbbd6c98a2197ed';
const mesh=(r:typeof old)=>new SurfaceSampler([r.surfaces.terrain,r.surfaces.road,r.surfaces.shoulder],8);
it('migrates actual historical v3, both v12 same-version families and v14 source fixtures exactly once',async()=>{
 const race=await raceWorld(),route=race.route,section=race.sections.find(s=>s.world.route.id===old.routeId)!.world.route,toNative=route.frame.transformTo(section.frame);
 const support=[mesh(early),mesh(old),mesh(next)],hash=race.manifest.route.sha256,datasetId=route.id;
 const check=(before:Vec3,after:Vec3,source:number)=>{
  const a=toNative.point(before),b=toNative.point(after),h=support[source]!.sampleHeight(a.x,a.z)!,k=support[2]!.sampleHeight(b.x,b.z)!;
  expect(Number.isFinite(h)&&Number.isFinite(k)).toBe(true);
  expect(b.x).toBeCloseTo(a.x,5);expect(b.z).toBeCloseTo(a.z,5);expect(b.y-k).toBeCloseTo(a.y-h,4);
  return Math.abs(k-h);
 };
 const checkGlobal=(p:Vec3,g:{lat:number;lon:number;height:number})=>{const q=route.frame.toGlobal(p);expect(g.lat).toBeCloseTo(q.lat,9);expect(g.lon).toBeCloseTo(q.lon,9);expect(g.height).toBeCloseTo(q.height,5);};
 for(const [name,version,source] of [['historical-v3',3,0],['historical-v12-before',12,0],['historical-v12-after',12,1],['historical-v14',14,1]] as const){
  const s=await decodeSave<VehicleState>(readFileSync(dir+name+'.save.json','utf8'),{datasetId,routeHash:hash}),r=await decodeReplayFile(readFileSync(dir+name+'.tcrreplay'),datasetId,hash),was=structuredClone(s),recs=structuredClone(r);
  expect(s.canyonVersion).toBe(version);expect(r.canyonVersion).toBe(version);expect(s.sourceRevision).toBeDefined();expect(r.sourceRevision).toBe(s.sourceRevision);
  migrateCanyonSave(route,s,revision);migrateCanyonReplay(route,r,revision);
  expect(s.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);expect(r.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);expect(s.sourceRevision).toBe(revision);expect(r.sourceRevision).toBe(revision);
  expect(check(was.vehicle.position,s.vehicle.position,source)).toBeGreaterThan(.1);checkGlobal(s.vehicle.position,s.globalPosition);
  expect(s.recovery!.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);const recoveryDelta=check(was.recovery!.vehicle.position,s.recovery!.vehicle.position,source);if(source===0)expect(recoveryDelta).toBeGreaterThan(1.2);else expect(recoveryDelta).toBeLessThan(.01);checkGlobal(s.recovery!.vehicle.position,s.recovery!.globalPosition);
  for(let i=0;i<r.frames.length;i++)for(let j=0;j<r.frames[i]!.vehicles.length;j++)check(recs.frames[i]!.vehicles[j]!,r.frames[i]!.vehicles[j]!,source);
  const s2=await decodeSave<VehicleState>(await encodeSave(s),{datasetId,routeHash:hash}),r2=await decodeReplayFile(await encodeReplayFile(r),datasetId,hash);
  const a=JSON.stringify(s2),b=JSON.stringify(r2);migrateCanyonSave(route,s2,revision);migrateCanyonReplay(route,r2,revision);expect(JSON.stringify(s2)).toBe(a);expect(JSON.stringify(r2)).toBe(b);
 }
},60000);
it('preflights unresolved affected historical player/recovery/replay and preserves the entire original object, while unaffected old imports proceed',async()=>{
 const race=await raceWorld(),route=race.route,section=race.sections.find(s=>s.world.route.id===old.routeId)!.world.route,toJoined=section.frame.transformTo(route.frame);
 const hash=race.manifest.route.sha256,datasetId=route.id;
 const load=()=>decodeSave<VehicleState>(readFileSync(dir+'historical-v12-before.save.json','utf8'),{datasetId,routeHash:hash});
 const raw=await load();
 // A known main pose plus unknown recovery must reject before even moving
 // the main pose, changing metadata or prior-version migrations elsewhere.
 const unknownRecovery=structuredClone(raw);delete unknownRecovery.recovery!.sourceRevision;
 const beforeRecovery=JSON.stringify(unknownRecovery);
 expect(()=>migrateCanyonSave(route,unknownRecovery,revision)).toThrow(/Historical IR 17 geometry for the recovery.*original save is retained/);
 expect(JSON.stringify(unknownRecovery)).toBe(beforeRecovery);
 const unknownPlayer=structuredClone(raw);delete unknownPlayer.sourceRevision;
 const beforePlayer=JSON.stringify(unknownPlayer);expect(()=>migrateCanyonSave(route,unknownPlayer,revision)).toThrow(/Historical IR 17 geometry for the player/);expect(JSON.stringify(unknownPlayer)).toBe(beforePlayer);
 const mismatch=structuredClone(raw);mismatch.canyonVersion=13;
 const beforeMismatch=JSON.stringify(mismatch);expect(()=>migrateCanyonSave(route,mismatch,revision)).toThrow(/Historical IR 17/);expect(JSON.stringify(mismatch)).toBe(beforeMismatch);
 const replay=await decodeReplayFile(readFileSync(dir+'historical-v12-before.tcrreplay'),datasetId,hash);delete replay.sourceRevision;
 const beforeReplay=JSON.stringify(replay);expect(()=>migrateCanyonReplay(route,replay,revision)).toThrow(/Historical IR 17 replay geometry.*original recording is retained/);expect(JSON.stringify(replay)).toBe(beforeReplay);
 // Unchanged support inside the capture rectangle, not merely a remote point.
 const control=structuredClone(raw);delete control.sourceRevision;delete control.recovery;
 const row=old.rows[0]!,x=row[1]!,z=row[3]!,h=mesh(early).sampleHeight(x,z)!;
 expect(Math.abs(h-mesh(next).sampleHeight(x,z)!)).toBeLessThan(.01);
 control.vehicle.position=toJoined.point({x,y:h+.51,z});control.globalPosition=route.frame.toGlobal(control.vehicle.position);
 const prior={...control.vehicle.position};migrateCanyonSave(route,control,revision);expect(control.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);expect(control.vehicle.position).toEqual(prior);
 const replayControl=await decodeReplayFile(readFileSync(dir+'historical-v12-before.tcrreplay'),datasetId,hash);delete replayControl.sourceRevision;
 for(const frame of replayControl.frames)for(const car of frame.vehicles)Object.assign(car,prior);
 const beforeControlFrames=JSON.stringify(replayControl.frames);migrateCanyonReplay(route,replayControl,revision);
 expect(replayControl.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);expect(JSON.stringify(replayControl.frames)).toBe(beforeControlFrames);
},60000);
