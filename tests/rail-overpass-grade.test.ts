import {expect,it} from 'vitest';
import {raceWorld} from './support/ground-tiles';
import {railOverpassGrades} from '../src/world/generated/rail-overpass-grades';
import {railOverpassRise} from '../src/world/rail-overpass-grade';
import {oldLakeRailRoad,oldLakeLouiseRoad,migrateCanyonReplay} from '../src/world/canyon-migration';
import {ROAD_GEOMETRY_VERSION} from '../src/storage/save';
import type {ReplayData,ReplayVehicle} from '../src/race/replay';
it('raises only the reviewed overpass approaches with a smooth bounded profile and a gentle rail bed',async()=>{
 const race=await raceWorld(),sec=race.sections.at(-1)!,r=sec.world.route,old=oldLakeRailRoad(r,r.source),profiles=railOverpassGrades[r.id]!;
 expect(profiles).toHaveLength(2);
 for(const p of profiles){
  expect(p.rise).toBeGreaterThan(2);expect(p.rise).toBeLessThan(12);
  expect(railOverpassRise(r.id,p.from-p.taper-1)).toBe(0);expect(railOverpassRise(r.id,p.to+p.taper+1)).toBe(0);
  for(let s=p.from-p.taper-10;s<=p.to+p.taper+10;s+=10){
   const a=old.sample(s),b=r.sample(s);expect(Math.hypot(a.x-b.x,a.z-b.z)).toBeLessThan(.1);
   expect(Math.abs(b.grade)).toBeLessThan(.07);
   expect(Math.abs(b.y-a.y-railOverpassRise(r.id,s))).toBeLessThan(.15);
  }
  for(const bed of p.beds)for(let i=1;i<bed.length;i++){const a=bed[i-1]!,b=bed[i]!;expect(Math.abs(b[2]-a[2])/Math.hypot(b[0]-a[0],b[1]-a[1])).toBeLessThan(.027);}
 }
});
it('migrates v9 horizontal and v10 vertical changes as separate steps in the same place',async()=>{
 const race=await raceWorld(),sec=race.sections.at(-1)!,r=race.route,p=railOverpassGrades[sec.world.route.id]![0]!,s=(p.from+p.to)/2+sec.offsetM,local=s-sec.offsetM;
 const final=r.sample(s),a=oldLakeLouiseRoad(r,sec.world.route.source).sample(local),b=oldLakeRailRoad(r,sec.world.route.source).sample(local);
 expect(final.y-b.y).toBeGreaterThan(3);
 for(const [v,old] of [[9,a],[10,b]] as const){
  const car:ReplayVehicle={id:'player',carId:'atlas-v16',x:old.x,y:old.y+.8,z:old.z,heading:old.heading,speedMps:20,steer:0,wheelAngle:0,damage:0};
  const replay={canyonVersion:v,frames:[{progressM:s,vehicles:[car]}]} as ReplayData;migrateCanyonReplay(r,replay);
  expect(replay.canyonVersion).toBe(ROAD_GEOMETRY_VERSION);expect(car.x).toBeCloseTo(final.x,5);expect(car.z).toBeCloseTo(final.z,5);expect(car.y).toBeCloseTo(final.y+.8,5);expect(car.heading).toBeCloseTo(final.heading,5);
  const done=structuredClone(replay);migrateCanyonReplay(r,replay);expect(replay).toEqual(done);
 }
});
