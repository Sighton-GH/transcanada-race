import {expect,it} from 'vitest';
import old from '../src/world/generated/ir17-v15-surface.json';
import live from '../src/world/generated/ir17-live-v2-surface.json';
import next from '../src/world/generated/ir17-corrected-surface.json';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {migrateIr17Pose} from '../src/world/ir17-pose-migration';
import {raceWorld} from './support/ground-tiles';
const surfaces=(r:typeof old)=>[r.surfaces.terrain,r.surfaces.road,r.surfaces.shoulder];
it.each([['own',old],['live',live]] as const)('preserves exact %s pre-fix IR17 road and offroad support offsets across the bounded corrected area',async(origin,receipt)=>{
 const race=await raceWorld(),section=race.sections.find(s=>s.world.route.id===receipt.routeId)!.world.route,toJoined=section.frame.transformTo(race.route.frame),toNative=race.route.frame.transformTo(section.frame);
 const oldMesh=new SurfaceSampler(surfaces(receipt),8),newMesh=new SurfaceSampler(surfaces(next),8);
 expect(receipt.routeSha256).toBe(section.verifiedPackageSha);expect(next.routeSha256).toBe(receipt.routeSha256);
 let road=0,terrain=0,unchanged=0,categoryMismatch=0;
 const [x0,x1,z0,z1]=receipt.bounds;
 for(let x=x0!+.25;x<x1!;x+=1)for(let z=z0!+.25;z<z1!;z+=1){
  const a=oldMesh.sample(x,z),b=newMesh.sample(x,z);if(!a||!b)continue;
  const delta=b.height-a.height;
  if(x<x0!+2||x>x1!-2||z<z0!+2||z>z1!-2)expect(Math.abs(delta)).toBeLessThan(.01);
  if(Math.abs(Math.abs(delta)-.01)<1e-6)continue; // exact cutoff after frame round-trip
  if(Math.abs(delta)<.01){if(unchanged<200){const p=toJoined.point({x,y:a.height+.51,z}),was={...p};expect(migrateIr17Pose(race.route,p,{},origin)).toBe(false);expect(p).toEqual(was);unchanged++;}continue;}
  if((a.surfaceIndex===0)!==(b.surfaceIndex===0)){categoryMismatch++;continue;}
  if(a.surfaceIndex===0)terrain++;else road++;
  const offset=(road+terrain)%5===0?12:(road+terrain)%3===0?2.5:.51;
  const p=toJoined.point({x,y:a.height+offset,z});
  expect(migrateIr17Pose(race.route,p,{},origin),`source surface ${a.surfaceIndex} at ${x}, ${z}`).toBe(true);
  const moved=toNative.point(p);
  expect(moved.x).toBeCloseTo(x,5);expect(moved.z).toBeCloseTo(z,5);expect(moved.y-b.height).toBeCloseTo(offset,4);
 }
 expect(road).toBeGreaterThan(50);expect(terrain).toBeGreaterThan(50);expect(unchanged).toBe(200);expect(categoryMismatch).toBe(0);console.log({origin,road,terrain,unchanged,categoryMismatch});
 const far=toJoined.point({x:x0!-1,y:25,z:z0!}),copy={...far};expect(migrateIr17Pose(race.route,far,{},origin)).toBe(false);expect(far).toEqual(copy);
},60000);
