import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {raceWorld} from './support/ground-tiles';
import {SurfaceSampler} from '../src/world/surface-sampler';
import old from '../src/world/generated/ir17-v15-surface.json';
import live from '../src/world/generated/ir17-live-v2-surface.json';
import peer from '../src/world/generated/ir17-peer-corrected-v2-surface.json';
import next from '../src/world/generated/ir17-corrected-surface.json';
import {decodeSave,encodeSave,ROAD_GEOMETRY_VERSION} from '../src/storage/save';
import {decodeReplayFile,encodeReplayFile} from '../src/race/replay-file';
import {migrateCanyonSave,migrateCanyonReplay} from '../src/world/canyon-migration';
import type {VehicleState} from '../src/vehicles/types';
import type {Vec3} from '../src/world/geodesy';
const path='tests/fixtures/ir17-pose/',newRevision='98bce122d7ca99680763d0fcaea5f8b69a73cea5',portRevision='88285b1b9d3a35d82f7a5b2a38cfff5bcddf482f';
const mesh=(r:typeof old)=>new SurfaceSampler([r.surfaces.terrain,r.surfaces.road,r.surfaces.shoulder],8);
it('dispatches exact live v2 and published own v15/v16 IR17 poses once, without guessing a source-less corrected peer alias',async()=>{
 const race=await raceWorld(),route=race.route,section=race.sections.find(s=>s.world.route.id===old.routeId)!.world.route;
 const toNative=route.frame.transformTo(section.frame),toJoined=section.frame.transformTo(route.frame);
 const support=[mesh(live),mesh(old),mesh(peer),mesh(next)],hash=race.manifest.route.sha256,datasetId=route.id;
 const saved=async(name:string)=>decodeSave<VehicleState>(readFileSync(path+name+'.save.json','utf8'),{datasetId,routeHash:hash});
 const recorded=async(name:string)=>decodeReplayFile(readFileSync(path+name+'.tcrreplay'),datasetId,hash);
 const check=(before:Vec3,after:Vec3,source:number)=>{
  const a=toNative.point(before),b=toNative.point(after),h=support[source]!.sampleHeight(a.x,a.z)!,k=support[3]!.sampleHeight(b.x,b.z)!;
  expect(Number.isFinite(h)&&Number.isFinite(k)).toBe(true);
  expect(b.x).toBeCloseTo(a.x,5);expect(b.z).toBeCloseTo(a.z,5);
  expect(b.y-k).toBeCloseTo(a.y-h,4);
 };
 const checkGlobal=(p:Vec3,g:{lat:number;lon:number;height:number})=>{const q=route.frame.toGlobal(p);expect(g.lat).toBeCloseTo(q.lat,9);expect(g.lon).toBeCloseTo(q.lon,9);expect(g.height).toBeCloseTo(q.height,5);};
 expect(ROAD_GEOMETRY_VERSION).toBeGreaterThanOrEqual(17);
 for(const [name,source] of [['pre-fix-v15',1],['published-v15',1],['pre-fix-v16',1],['live-v2-crop',0]] as const){
  const s=await saved(name),r=await recorded(name),was=structuredClone(s),recs=structuredClone(r);
  migrateCanyonSave(route,s,newRevision);migrateCanyonReplay(route,r,newRevision);
  expect(s.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);expect(r.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);expect(s.sourceRevision).toBe(newRevision);expect(r.sourceRevision).toBe(newRevision);
  check(was.vehicle.position,s.vehicle.position,source);checkGlobal(s.vehicle.position,s.globalPosition);
  if(was.recovery){expect(s.recovery!.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);expect(s.recovery!.sourceRevision).toBe(newRevision);check(was.recovery.vehicle.position,s.recovery!.vehicle.position,source);checkGlobal(s.recovery!.vehicle.position,s.recovery!.globalPosition);}
  for(let i=0;i<r.frames.length;i++)for(let j=0;j<r.frames[i]!.vehicles.length;j++)check(recs.frames[i]!.vehicles[j]!,r.frames[i]!.vehicles[j]!,source);
  const s2=await decodeSave<VehicleState>(await encodeSave(s),{datasetId,routeHash:hash}),r2=await decodeReplayFile(await encodeReplayFile(r),datasetId,hash);
  const unchangedS=JSON.stringify(s2),unchangedR=JSON.stringify(r2);
  migrateCanyonSave(route,s2,newRevision);migrateCanyonReplay(route,r2,newRevision);
  expect(JSON.stringify(s2)).toBe(unchangedS);expect(JSON.stringify(r2)).toBe(unchangedR);
 }
 // An actual peer-corrected v2 has no source metadata; preserve its poses
 // rather than incorrectly applying the live-old correction a second time.
 const peerSave=await saved('peer-corrected-v2'),peerReplay=await recorded('peer-corrected-v2');
 const beforePeer=structuredClone(peerSave),beforePeerReplay=structuredClone(peerReplay);
 expect(peerSave.sourceRevision).toBeUndefined();expect(peerReplay.sourceRevision).toBeUndefined();
 migrateCanyonSave(route,peerSave,newRevision);migrateCanyonReplay(route,peerReplay,newRevision);
 expect(peerSave.vehicle.position).toEqual(beforePeer.vehicle.position);
 expect(peerSave.recovery!.vehicle.position).toEqual(beforePeer.recovery!.vehicle.position);
 expect(peerReplay.frames).toEqual(beforePeerReplay.frames);
 // Real live v2 outside the crop has a source-less recovery alias with
 // exactly the same support as the private peer. The separate recovery is
 // ambiguous; no shift is safer. The same replay has 20 frames of clear
 // live-road contact, identifying one recording source for its offroad car.
 const alias=await saved('live-v2-alias'),aliasReplay=await recorded('live-v2-alias'),beforeAlias=structuredClone(alias),beforeAliasReplay=structuredClone(aliasReplay);
 migrateCanyonSave(route,alias,newRevision);migrateCanyonReplay(route,aliasReplay,newRevision);
 check(beforeAlias.vehicle.position,alias.vehicle.position,0);
 expect(alias.recovery!.vehicle.position).toEqual(beforeAlias.recovery!.vehicle.position);
 for(let i=0;i<aliasReplay.frames.length;i++)for(let j=0;j<aliasReplay.frames[i]!.vehicles.length;j++)check(beforeAliasReplay.frames[i]!.vehicles[j]!,aliasReplay.frames[i]!.vehicles[j]!,0);
 // Actual Port v16 dispatcher had previously stamped this fixture's live
 // v2 poses as v16 without moving them. A clearly live-height grounded
 // recovery must not be buried just because of that relabel.
 const relabel=await saved('live-v2-alias'),rr=await recorded('live-v2-alias'),beforeRelabel=structuredClone(relabel),beforeRR=structuredClone(rr);
 for(const p of [relabel,relabel.recovery!]){p.canyonVersion=16;p.sourceRevision=portRevision;}rr.canyonVersion=16;rr.sourceRevision=portRevision;
 migrateCanyonSave(route,relabel,newRevision);migrateCanyonReplay(route,rr,newRevision);
 check(beforeRelabel.vehicle.position,relabel.vehicle.position,0);check(beforeRelabel.recovery!.vehicle.position,relabel.recovery!.vehicle.position,0);
 for(let i=0;i<rr.frames.length;i++)for(let j=0;j<rr.frames[i]!.vehicles.length;j++)check(beforeRR.frames[i]!.vehicles[j]!,rr.frames[i]!.vehicles[j]!,0);
 // Unchanged highway apron, same support in both own receipts. Avoid
 // changing the pose merely because it lies inside the capture rectangle.
 const control=await saved('pre-fix-v16'),row=old.rows[0]!,x=row[1]!,z=row[3]!,h=support[1]!.sampleHeight(x,z)!;
 expect(Math.abs(h-support[3]!.sampleHeight(x,z)!)).toBeLessThan(.01);
 control.vehicle.position=toJoined.point({x,y:h+.51,z});control.globalPosition=route.frame.toGlobal(control.vehicle.position);
 const beforeControl={...control.vehicle.position};migrateCanyonSave(route,control,newRevision);expect(control.vehicle.position).toEqual(beforeControl);
},60000);
