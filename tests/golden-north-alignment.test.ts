import {ROAD_GEOMETRY_VERSION} from '../src/storage/save';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {expect,it} from 'vitest';
import {raceWorld,drawnTiles} from './support/ground-tiles';
import {oldGoldenNorthRoad,migrateCanyonSave,migrateCanyonReplay} from '../src/world/canyon-migration';
import {westboundAt} from '../src/world/westbound';
import {carriagewayLayout} from '../src/world/carriageway';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {createVehicleState} from '../src/vehicles';
import {createCampaign} from '../src/race/campaign';
import {createWorldActors,type WorldGroundActor} from '../src/ai/world-actors';
import type {GameSnapshot} from '../src/storage/save';
import type {VehicleState} from '../src/vehicles/types';
import type {ReplayData,ReplayVehicle} from '../src/race/replay';

const ids=[-626889369,478881578,478881577,478881576,478998040];
const wayData=()=>JSON.parse(gunzipSync(readFileSync('tools/road-links/highway-1-roads.json.gz')).toString()) as {ways:{id:number;points:[number,number,number][];tags:Record<string,string>}[]};
function distance(p:{lat:number;lon:number},ways:{points:[number,number,number][]}[]){
 const c=111320*Math.cos(p.lat*Math.PI/180);
 return Math.min(...ways.flatMap(w=>w.points.flatMap((q,i)=>{
  if(!i)return [];const a=w.points[i-1]!,x=(a[1]-p.lon)*c,y=(a[0]-p.lat)*111200,dx=(q[1]-a[1])*c,dy=(q[0]-a[0])*111200,t=Math.max(0,Math.min(1,-(x*dx+y*dy)/(dx*dx+dy*dy)));
  return [Math.hypot(x+t*dx,y+t*dy)];
 })));
}
it('corrects the eastbound placement through the mapped Golden north highway while preserving their grade and stations',async()=>{
 const race=await raceWorld(),section=race.sections.find(s=>s.leg.id==='revelstoke-golden')!,r=race.route,old=oldGoldenNorthRoad(r,section.world.route.source);
 const raw=wayData(),ways=ids.map(id=>{const w=raw.ways.find(w=>w.id===Math.abs(id))!;if(id<0){expect(w.tags.oneway).not.toBe('yes');return {...w,points:w.points.slice().reverse()};}return w;});
 for(let i=1;i<ways.length;i++)expect(ways[i]!.points[0]!.slice(0,2)).toEqual(ways[i-1]!.points.at(-1)!.slice(0,2));
 expect(distance(r.frame.toGlobal(old.sample(802210-section.offsetM)),ways)).toBeGreaterThan(10);
 for(let s=802160;s<=802760;s+=50){
  const n=r.sample(s),o=old.sample(s-section.offsetM);
  expect(distance(r.frame.toGlobal(n),ways),String(s)).toBeLessThan(1.5);
  expect(Math.abs(r.frame.toGlobal(n).height-r.frame.toGlobal(o).height),String(s)).toBeLessThan(.3);
 }
 const opposing=raw.ways.filter(w=>[478881573,478881574,478881575,852263611].includes(w.id));
 for(let station=802410;station<=802760;station+=50){
  const before=westboundAt(old,station-section.offsetM,'golden-north-v8')!,after=westboundAt(r,station)!;
  expect(distance(r.frame.toGlobal(before),opposing),String(station)).toBeLessThan(2);
  expect(distance(r.frame.toGlobal(after),opposing),String(station)).toBeLessThan(2);
 }
 expect(old.length).toBe(section.world.route.length);
});
it('migrates v8 player, recovery, westbound actor and replay exactly once without moving unrelated v8 poses',async()=>{
 const race=await raceWorld(),r=race.route,section=race.sections.find(s=>s.leg.id==='revelstoke-golden')!,s=802410,local=s-section.offsetM,old=oldGoldenNorthRoad(r,section.world.route.source),a=old.sample(local),b=r.sample(s);
 const car=createVehicleState('atlas-v16',{x:a.x+Math.cos(a.heading),y:a.y+.8,z:a.z-Math.sin(a.heading)});car.heading=a.heading;
 const campaign=createCampaign({carId:car.definitionId});campaign.progressM=s;campaign.worldActors=createWorldActors(1);
 const prior=westboundAt(old,local,'golden-north-v8')!,next=westboundAt(r,s)!;
 const x=carriagewayLayout(prior.width).laneCentresM[0]!,y=carriagewayLayout(next.width).laneCentresM[0]!;
 const rig=createVehicleState('traffic-semi',{x:prior.x-Math.cos(prior.heading)*x,y:prior.y-.02*x+.8,z:prior.z+Math.sin(prior.heading)*x});rig.heading=prior.heading+Math.PI;
 const actor:WorldGroundActor={id:'west',kind:'civilian',model:'semi',status:'cruising',vehicle:rig,progressM:s,laneOffsetM:prior.centreM-x,direction:-1,targetSpeedMps:20,active:true,lane:0,bornS:0,emergencyLights:false,lightPhaseS:0,initialTargetSpeedMps:20,damageRecorded:0,lastImpactS:0,history:[]};
 campaign.worldActors.ground=[actor];
 const save:GameSnapshot<VehicleState>={canyonVersion:8,schemaVersion:1,releaseId:'v8',datasetId:r.id,routeHash:'v8',campaign,vehicle:car,globalPosition:r.frame.toGlobal(car.position),settingsRef:'settings'};save.recovery=structuredClone(save);
 const recorded:ReplayVehicle={id:'player',carId:car.definitionId,...car.position,heading:car.heading,speedMps:20,steer:0,wheelAngle:0,damage:0};
 const opponent:ReplayVehicle={id:'west',actorKind:'civilian',model:'semi',carId:rig.definitionId,...rig.position,heading:rig.heading,speedMps:20,steer:0,wheelAngle:0,damage:0};
 const replay={canyonVersion:8,frames:[{progressM:s,vehicles:[recorded,opponent]}]} as ReplayData;
 migrateCanyonSave(r,save);migrateCanyonReplay(r,replay);
 expect(save.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);expect(replay.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);
 for(const p of [car.position,save.recovery!.vehicle.position,recorded]){
  expect(p.x).toBeCloseTo(b.x+Math.cos(b.heading),5);expect(p.z).toBeCloseTo(b.z-Math.sin(b.heading),5);expect(p.y).toBeCloseTo(b.y+.8,5);
 }
 expect(rig.position.x).toBeCloseTo(next.x-Math.cos(next.heading)*y,5);expect(rig.position.z).toBeCloseTo(next.z+Math.sin(next.heading)*y,5);
 expect(actor.laneOffsetM).toBeCloseTo(next.centreM-y,5);
 expect(Math.hypot(opponent.x-rig.position.x,opponent.z-rig.position.z)).toBeLessThan(1);
 const once=structuredClone(save),onceReplay=structuredClone(replay);migrateCanyonSave(r,save);migrateCanyonReplay(r,replay);expect(save).toEqual(once);expect(replay).toEqual(onceReplay);
 const elsewhere=r.sample(800000),unrelated={...recorded,x:elsewhere.x,y:elsewhere.y+.8,z:elsewhere.z,heading:elsewhere.heading},untouched={...unrelated};
 migrateCanyonReplay(r,{canyonVersion:8,frames:[{progressM:800000,vehicles:[unrelated]}]} as ReplayData);expect(unrelated).toEqual(untouched);
});
it('streams both lanes on the corrected Golden north highway',async()=>{
 const {race,tiles}=await drawnTiles([[802150,802800]]);
 const road=tiles.flatMap(t=>t.surfaces.filter(s=>s.kind==='road').map(s=>({anchor:t.anchor,sampler:new SurfaceSampler([s],16)})));
 const misses:unknown[]=[];let checked=0;
 for(let station=802275;station<=802775;station+=25){
  const e=race.route.sample(station),w=westboundAt(race.route,station);if(!w)continue;
  for(const [p,sign] of [[e,1],[w,-1]] as const)for(const lateral of carriagewayLayout(p.width).laneCentresM){
   const off=sign*lateral,x=p.x+Math.cos(p.heading)*off,z=p.z-Math.sin(p.heading)*off;
   if(!road.some(r=>r.sampler.sampleHeight(x-r.anchor.x,z-r.anchor.z,p.y-r.anchor.y-.65,p.y-r.anchor.y+.65)!==undefined))misses.push({station,sign,lateral});
   checked++;
  }
 }
 console.log(JSON.stringify({checked,misses}));expect(misses).toEqual([]);expect(checked).toBeGreaterThan(70);
},240000);
