import {expect,it} from 'vitest';
import {raceWorld} from './support/ground-tiles';
import {oldLakeLouiseRoad,oldLakeRailRoad,migrateCanyonReplay} from '../src/world/canyon-migration';
import {ROAD_GEOMETRY_VERSION} from '../src/storage/save';
import {westboundAt} from '../src/world/westbound';
import {carriagewayLayout} from '../src/world/carriageway';
import {railOverpassGrades} from '../src/world/generated/rail-overpass-grades';
import type {ReplayData,ReplayVehicle} from '../src/race/replay';

it('preserves the player height and position on both westbound overpasses across v9 and v10 migrations',async()=>{
 const {route,sections}=await raceWorld(),section=sections.at(-1)!,source=section.world.route.source;
 for(const profile of railOverpassGrades[section.world.route.id]!){
  const s=(profile.from+profile.to)/2+section.offsetM;
  for(const version of [9,10] as const){
   const old=version===9?oldLakeLouiseRoad(route,source):oldLakeRailRoad(route,source),legacy=version===9?'lake-louise-v9':false;
   const local=s-section.offsetM,west=westboundAt(old,local,legacy)!;
   const lane=carriagewayLayout(west.width).laneCentresM[0]!;
   const start={x:west.x-Math.cos(west.heading)*lane,y:west.y-.02*lane+.8,z:west.z+Math.sin(west.heading)*lane};
   const progressM=section.offsetM+old.project(start.x,start.z,local,100).chainage;
   const prior=westboundAt(old,progressM-section.offsetM,legacy)!,current=westboundAt(route,progressM)!;
   const pLane=carriagewayLayout(prior.width).laneCentresM[0]!,nLane=carriagewayLayout(current.width).laneCentresM[0]!;
   const px=start.x-(prior.x-Math.cos(prior.heading)*pLane),pz=start.z-(prior.z+Math.sin(prior.heading)*pLane);
   const turn=current.heading-prior.heading,c=Math.cos(turn),d=Math.sin(turn);
   const target={x:current.x-Math.cos(current.heading)*nLane+px*c+pz*d,y:start.y+current.y-.02*nLane-prior.y+.02*pLane,z:current.z+Math.sin(current.heading)*nLane+pz*c-px*d};
   const car:ReplayVehicle={id:'player',carId:'atlas-v16',...start,heading:west.heading+Math.PI,speedMps:20,steer:0,wheelAngle:0,damage:0};
   const replay={canyonVersion:version,frames:[{progressM,vehicles:[car]}]} as ReplayData;
   expect(Math.abs(current.y-prior.y)).toBeGreaterThan(1);
   migrateCanyonReplay(route,replay);
   expect(replay.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);
   expect(Math.hypot(car.x-target.x,car.y-target.y,car.z-target.z)).toBeLessThan(.001);
   expect(car.heading).toBeCloseTo(west.heading+Math.PI+turn,7);
   const once=structuredClone(replay);migrateCanyonReplay(route,replay);expect(replay).toEqual(once);
  }
 }
});
