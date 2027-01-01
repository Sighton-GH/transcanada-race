import {ROAD_GEOMETRY_VERSION} from '../src/storage/save';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {expect,it} from 'vitest';
import {WorldRoute,prepareHopeCorridor,easeCorridor,type RoutePackage} from '../src/world/route';
import {oldRoad,migrateCanyonSave,migrateCanyonReplay} from '../src/world/canyon-migration';
import {westboundAt} from '../src/world/westbound';
import {carriagewayLayout} from '../src/world/carriageway';
import {createVehicleState} from '../src/vehicles';
import {createCampaign} from '../src/race/campaign';
import {createWorldActors,type WorldGroundActor} from '../src/ai/world-actors';
import type {VehicleState} from '../src/vehicles/types';
import type {GameSnapshot} from '../src/storage/save';
import type {ReplayData,ReplayVehicle} from '../src/race/replay';

function fixture(){
 const path='assets/geodata/hope-drive/world',m=JSON.parse(readFileSync(path+'/route-manifest.json','utf8')),data=JSON.parse(readFileSync(path+'/'+m.route.url.split('/').at(-1),'utf8')) as RoutePackage;
 const source=new WorldRoute(structuredClone(data));prepareHopeCorridor(data);easeCorridor(data);
 const route=new WorldRoute(data,source),old=oldRoad(route,source);return{route,old};
}
it('keeps stationing and follows the connected eastbound OSM carriageway where the NRN line crossed into westbound',()=>{
 const {route,old}=fixture(),raw=JSON.parse(gunzipSync(readFileSync('tools/road-links/highway-1-roads.json.gz')).toString()) as {ways:{id:number;points:[number,number,number][]}[]};
 const ids=[681785113,1276386786,1276386785,682010968,682010967,45337007,844479703,682010969],ways=ids.map(id=>raw.ways.find(w=>w.id===id)!);
 for(let i=1;i<ways.length;i++)expect(ways[i]!.points[0]!.slice(0,2)).toEqual(ways[i-1]!.points.at(-1)!.slice(0,2));
 const segments=ways.flatMap(w=>w.points.map(([lat,lon,height])=>route.frame.toLocal({lat,lon,height})).flatMap((b,i,ps)=>i?[[ps[i-1]!,b] as const]:[]));
 const distance=(p:{x:number;z:number})=>Math.min(...segments.map(([a,b])=>{const dx=b.x-a.x,dz=b.z-a.z,t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.z-a.z)*dz)/(dx*dx+dz*dz)));return Math.hypot(p.x-a.x-dx*t,p.z-a.z-dz*t);}));
 const before=distance(old.sample(20975));expect(before).toBeGreaterThan(9);
 expect(route.length).toBe(old.length);
 expect(distance(route.sample(20975))).toBeLessThan(.25);
 for(let s=19800;s<=21550;s+=25)expect(distance(route.sample(s)),String(s)).toBeLessThan(.6);
});
it('moves v2 player, recovery, oncoming traffic and replay exactly once, without moving an unrelated v2 save',()=>{
 const {route,old}=fixture(),station=20975,oldSample=old.sample(station),newSample=route.sample(station);
 const car=createVehicleState('atlas-v16',{x:oldSample.x+1.6*Math.cos(oldSample.heading),y:oldSample.y+.8,z:oldSample.z-1.6*Math.sin(oldSample.heading)});
 car.heading=oldSample.heading;
 const campaign=createCampaign({carId:car.definitionId});campaign.progressM=station;campaign.worldActors=createWorldActors(1);
 const before=westboundAt(old,station,true)!,after=westboundAt(route,station)!;
 const slowBefore=carriagewayLayout(before.width).laneCentresM[0]!,slowAfter=carriagewayLayout(after.width).laneCentresM[0]!;
 const rig=createVehicleState('traffic-semi',{x:before.x-Math.cos(before.heading)*slowBefore,y:before.y-.02*slowBefore+.8,z:before.z+Math.sin(before.heading)*slowBefore});
 rig.heading=before.heading+Math.PI;
 const actor:WorldGroundActor={id:'west',kind:'civilian',model:'semi',status:'cruising',vehicle:rig,progressM:station,laneOffsetM:before.centreM-slowBefore,direction:-1,targetSpeedMps:20,active:true,lane:0,bornS:0,emergencyLights:false,lightPhaseS:0,initialTargetSpeedMps:20,damageRecorded:0,lastImpactS:0,history:[]};
 campaign.worldActors.ground=[actor];
 const save:GameSnapshot<VehicleState>={canyonVersion:2,schemaVersion:1,releaseId:'v2-fixture',datasetId:route.id,routeHash:'v2',campaign,vehicle:car,globalPosition:old.frame.toGlobal(car.position),settingsRef:'settings'};
 save.recovery=structuredClone(save);
 const recorded:ReplayVehicle={id:'player',carId:car.definitionId,...car.position,heading:car.heading,speedMps:20,steer:0,wheelAngle:0,damage:0};
 const opponent:ReplayVehicle={id:'west',actorKind:'civilian',model:'semi',carId:rig.definitionId,...rig.position,heading:rig.heading,speedMps:20,steer:0,wheelAngle:0,damage:0};
 const replay={canyonVersion:2,frames:[{progressM:station,vehicles:[recorded,opponent]}]} as ReplayData;
 migrateCanyonSave(route,save);migrateCanyonReplay(route,replay);
 expect(save.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);expect(replay.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);
 for(const p of [car.position,save.recovery!.vehicle.position,recorded]){
  expect(p.x).toBeCloseTo(newSample.x+1.6*Math.cos(newSample.heading),5);expect(p.z).toBeCloseTo(newSample.z-1.6*Math.sin(newSample.heading),5);expect(p.y).toBeCloseTo(newSample.y+.8,5);
 }
 expect(rig.position.x).toBeCloseTo(after.x-Math.cos(after.heading)*slowAfter,5);
 expect(rig.position.z).toBeCloseTo(after.z+Math.sin(after.heading)*slowAfter,5);
 expect(actor.laneOffsetM).toBeCloseTo(after.centreM-slowAfter,5);
 // Replay has no per-actor station: the projection may differ slightly on a curve.
 expect(Math.hypot(opponent.x-rig.position.x,opponent.z-rig.position.z)).toBeLessThan(1);
 const once=structuredClone(save),onceReplay=structuredClone(replay);migrateCanyonSave(route,save);migrateCanyonReplay(route,replay);expect(save).toEqual(once);expect(replay).toEqual(onceReplay);
 const stable=route.sample(40_000),unrelated={...recorded,x:stable.x,y:stable.y+.8,z:stable.z,heading:stable.heading},r2={canyonVersion:2,frames:[{progressM:40_000,vehicles:[unrelated]}]} as ReplayData;
 const untouched={...unrelated};migrateCanyonReplay(route,r2);expect(unrelated).toEqual(untouched);
 const untouchedSave=structuredClone(once);delete untouchedSave.recovery;untouchedSave.canyonVersion=2;untouchedSave.campaign.progressM=40_000;untouchedSave.campaign.worldActors!.ground=[];untouchedSave.vehicle.position={x:stable.x,y:stable.y+.8,z:stable.z};untouchedSave.globalPosition=route.frame.toGlobal(untouchedSave.vehicle.position);
 const worldBefore={...untouchedSave.globalPosition},poseBefore={...untouchedSave.vehicle.position};migrateCanyonSave(route,untouchedSave);expect(untouchedSave.globalPosition).toEqual(worldBefore);expect(untouchedSave.vehicle.position).toEqual(poseBefore);
});
