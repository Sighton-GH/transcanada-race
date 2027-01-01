import {ROAD_GEOMETRY_VERSION} from '../src/storage/save';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {expect,it} from 'vitest';
import {raceWorld,drawnTiles} from './support/ground-tiles';
import {oldLakeLouiseRoad,oldLakeRailRoad,migrateCanyonSave,migrateCanyonReplay} from '../src/world/canyon-migration';
import {westboundAt} from '../src/world/westbound';
import {WEST} from '../src/world/generated/westbound';
import {LAKE_LOUISE_V9_WEST,LAKE_LOUISE_MIGRATION_M,LAKE_LOUISE_ROUTE_ID} from '../src/world/generated/lake-louise-v9-westbound';
import {carriagewayLayout} from '../src/world/carriageway';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {createVehicleState} from '../src/vehicles';
import {createCampaign} from '../src/race/campaign';
import {createWorldActors,type WorldGroundActor} from '../src/ai/world-actors';
import type {GameSnapshot} from '../src/storage/save';
import type {VehicleState} from '../src/vehicles/types';
import type {ReplayData,ReplayVehicle} from '../src/race/replay';

const wayData=()=>JSON.parse(gunzipSync(readFileSync('tools/road-links/highway-1-roads.json.gz')).toString()) as {ways:{id:number;points:[number,number,number][];tags:Record<string,string>}[]};
function distance(p:{lat:number;lon:number},ways:{points:[number,number,number][]}[]){
 const c=111320*Math.cos(p.lat*Math.PI/180);
 return Math.min(...ways.flatMap(w=>w.points.flatMap((q,i)=>{
  if(!i)return [];const a=w.points[i-1]!,x=(a[1]-p.lon)*c,y=(a[0]-p.lat)*111200,dx=(q[1]-a[1])*c,dy=(q[0]-a[0])*111200,t=Math.max(0,Math.min(1,-(x*dx+y*dy)/(dx*dx+dy*dy)));
  return [Math.hypot(x+t*dx,y+t*dy)];
 })));
}
it('places the eastbound highway on all three mapped Lake Louise-area bridge centre lines while retaining grade and stationing',async()=>{
 const race=await raceWorld(),section=race.sections.at(-1)!,r=race.route,old=oldLakeLouiseRoad(r,section.world.route.source),raw=wayData();
 const pairs=[[1028559017,1028559015],[53026839,53026847],[269994566,269994543]] as const;
 const errors:unknown[]=[];let improvement=0;
 for(const [eastId,westId] of pairs){
  const east=[raw.ways.find(w=>w.id===eastId)!],west=[raw.ways.find(w=>w.id===westId)!];
  expect(east[0]!.tags.oneway).toBe('yes');expect(west[0]!.tags.oneway).toBe('yes');
  const a=east[0]!.points[0]!,b=east[0]!.points.at(-1)!;
  const point=r.frame.toLocal({lat:(a[0]+b[0])/2,lon:(a[1]+b[1])/2,height:(a[2]+b[2])/2});
  const s=r.project(point.x,point.z,section.offsetM+80000,15000).chainage;
  for(const t of [s-5,s,s+5]){
   const local=t-section.offsetM,n=r.sample(t),o=old.sample(local),before=distance(r.frame.toGlobal(o),east),after=distance(r.frame.toGlobal(n),east),w=westboundAt(r,t)!;
   errors.push({eastId,t,before,after,gapM:w.gapM});
   expect(after,String(eastId)).toBeLessThan(1.5);expect(Math.abs(r.frame.toGlobal(oldLakeRailRoad(r,section.world.route.source).sample(local)).height-r.frame.toGlobal(o).height)).toBeLessThan(.3);
   improvement+=before-after;expect(w.gapM).toBeGreaterThan(2.2);
  }
  const wa=west[0]!.points[0]!,wb=west[0]!.points.at(-1)!,wp=r.frame.toLocal({lat:(wa[0]+wb[0])/2,lon:(wa[1]+wb[1])/2,height:(wa[2]+wb[2])/2});
  const ws=r.project(wp.x,wp.z,s,250).chainage;
  for(const t of [ws-5,ws,ws+5]){const pos=westboundAt(r,t)!;expect(distance(r.frame.toGlobal(pos),west),String(westId)).toBeLessThan(1.5);}
 }
 console.log(errors);expect(improvement).toBeGreaterThan(12);expect(old.length).toBe(section.world.route.length);
});
it('keeps the archived westbound rows unchanged outside the reviewed intervals',()=>{
 const old=LAKE_LOUISE_V9_WEST,current=WEST[LAKE_LOUISE_ROUTE_ID]!.find(r=>r.first<=old.first&&r.last>=old.last)!;
 let changed=0;
 for(let i=0;i<old.apart.length;i++){
  const s=old.first+10*i,j=(s-current.first)/10;
  expect(current.width[j]).toBe(old.width[i]);expect(current.structure[j]).toBe(old.structure[i]);
  if(!LAKE_LOUISE_MIGRATION_M.some(([a,b])=>s>=a&&s<=b)){expect(current.apart[j]).toBe(old.apart[i]);expect(current.lift[j]).toBe(old.lift[i]);}
  else if(current.apart[j]!==old.apart[i])changed++;
 }
 expect(changed).toBeGreaterThan(500);
});
it('migrates v9 player, recovery, westbound actor and replay exactly once without moving unrelated v9 poses',async()=>{
 const race=await raceWorld(),r=race.route,section=race.sections.at(-1)!,s=879485,local=s-section.offsetM,old=oldLakeLouiseRoad(r,section.world.route.source),a=old.sample(local),b=r.sample(s);
 const car=createVehicleState('atlas-v16',{x:a.x+Math.cos(a.heading),y:a.y+.8,z:a.z-Math.sin(a.heading)});car.heading=a.heading;
 const campaign=createCampaign({carId:car.definitionId});campaign.progressM=s;campaign.worldActors=createWorldActors(1);
 const prior=westboundAt(old,local,'lake-louise-v9')!,next=westboundAt(r,s)!;
 const x=carriagewayLayout(prior.width).laneCentresM[0]!,y=carriagewayLayout(next.width).laneCentresM[0]!;
 const rig=createVehicleState('traffic-semi',{x:prior.x-Math.cos(prior.heading)*x,y:prior.y-.02*x+.8,z:prior.z+Math.sin(prior.heading)*x});rig.heading=prior.heading+Math.PI;
 const actor:WorldGroundActor={id:'west',kind:'civilian',model:'semi',status:'cruising',vehicle:rig,progressM:s,laneOffsetM:prior.centreM-x,direction:-1,targetSpeedMps:20,active:true,lane:0,bornS:0,emergencyLights:false,lightPhaseS:0,initialTargetSpeedMps:20,damageRecorded:0,lastImpactS:0,history:[]};
 campaign.worldActors.ground=[actor];
 const save:GameSnapshot<VehicleState>={canyonVersion:9,schemaVersion:1,releaseId:'v9',datasetId:r.id,routeHash:'v9',campaign,vehicle:car,globalPosition:r.frame.toGlobal(car.position),settingsRef:'settings'};save.recovery=structuredClone(save);
 const recorded:ReplayVehicle={id:'player',carId:car.definitionId,...car.position,heading:car.heading,speedMps:20,steer:0,wheelAngle:0,damage:0};
 const opponent:ReplayVehicle={id:'west',actorKind:'civilian',model:'semi',carId:rig.definitionId,...rig.position,heading:rig.heading,speedMps:20,steer:0,wheelAngle:0,damage:0};
 const replay={canyonVersion:9,frames:[{progressM:s,vehicles:[recorded,opponent]}]} as ReplayData;
 migrateCanyonSave(r,save);migrateCanyonReplay(r,replay);
 expect(save.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);expect(replay.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);
 for(const p of [car.position,save.recovery!.vehicle.position,recorded]){
  expect(p.x).toBeCloseTo(b.x+Math.cos(b.heading),5);expect(p.z).toBeCloseTo(b.z-Math.sin(b.heading),5);expect(p.y).toBeCloseTo(b.y+.8,5);
 }
 expect(rig.position.x).toBeCloseTo(next.x-Math.cos(next.heading)*y,5);expect(rig.position.z).toBeCloseTo(next.z+Math.sin(next.heading)*y,5);
 expect(actor.laneOffsetM).toBeCloseTo(next.centreM-y,5);
 expect(Math.hypot(opponent.x-rig.position.x,opponent.z-rig.position.z)).toBeLessThan(1);
 const once=structuredClone(save),onceReplay=structuredClone(replay);migrateCanyonSave(r,save);migrateCanyonReplay(r,replay);expect(save).toEqual(once);expect(replay).toEqual(onceReplay);
 const elsewhere=r.sample(877000),unrelated={...recorded,x:elsewhere.x,y:elsewhere.y+.8,z:elsewhere.z,heading:elsewhere.heading},untouched={...unrelated};
 migrateCanyonReplay(r,{canyonVersion:9,frames:[{progressM:877000,vehicles:[unrelated]}]} as ReplayData);expect(unrelated).toEqual(untouched);
});
it('also moves an older v4 replay at Lake Louise through the later v9 correction exactly once',async()=>{
 const race=await raceWorld(),r=race.route,sec=race.sections.at(-1)!,s=880000,old=oldLakeLouiseRoad(r,sec.world.route.source),a=old.sample(s-sec.offsetM),b=r.sample(s);
 const vehicle:ReplayVehicle={id:'player',carId:'atlas-v16',x:a.x,y:a.y+.8,z:a.z,heading:a.heading,speedMps:20,steer:0,wheelAngle:0,damage:0};
 const replay={canyonVersion:4,frames:[{progressM:s,vehicles:[vehicle]}]} as ReplayData;
 migrateCanyonReplay(r,replay);expect(replay.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);
 expect(vehicle.x).toBeCloseTo(b.x,5);expect(vehicle.y).toBeCloseTo(b.y+.8,5);expect(vehicle.z).toBeCloseTo(b.z,5);expect(vehicle.heading).toBeCloseTo(b.heading,5);
 const once=structuredClone(replay);migrateCanyonReplay(r,replay);expect(replay).toEqual(once);
});
it('streams both lanes on the corrected Lake Louise-area highway',async()=>{
 const {race,tiles}=await drawnTiles([[879450,879550],[887000,887090],[892450,892550]]);
 const road=tiles.flatMap(t=>t.surfaces.filter(s=>s.kind==='road').map(s=>({anchor:t.anchor,sampler:new SurfaceSampler([s],16)})));
 const misses:unknown[]=[];let checked=0;
 for(const station of [879470,879485,879500,879515,887015,887030,887045,887060,892475,892490,892505,892520]){
  const e=race.route.sample(station),w=westboundAt(race.route,station);if(!w)continue;
  for(const [p,sign] of [[e,1],[w,-1]] as const)for(const lateral of carriagewayLayout(p.width).laneCentresM){
   const off=sign*lateral,x=p.x+Math.cos(p.heading)*off,z=p.z-Math.sin(p.heading)*off;
   if(!road.some(r=>r.sampler.sampleHeight(x-r.anchor.x,z-r.anchor.z,p.y-r.anchor.y-.65,p.y-r.anchor.y+.65)!==undefined))misses.push({station,sign,lateral});
   checked++;
  }
 }
 console.log(JSON.stringify({checked,misses}));expect(misses).toEqual([]);expect(checked).toBeGreaterThan(40);
},240000);
