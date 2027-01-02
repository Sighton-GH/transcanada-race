import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {WorldRoute,easeCorridor,type RoutePackage} from '../src/world/route';
import {TANK_HILL} from '../src/world/generated/tank-hill';
import {TANK_HILL_MIGRATION_SCOPE,tankHillBridgeAt} from '../src/world/tank-hill';
import {eastHasExtra} from '../src/world/lane-survey';
import {twoWayLaneCentres} from '../src/world/carriageway';
import {withTankHillRails} from '../src/world/tank-hill-rail-cells';
import type {LandCell} from '../src/world/land-map';
import {tankHillLateral} from '../src/world/tank-hill-pose-migration';
it('retains every unaffected old native station and legally directed lane position',()=>{
 const raw:RoutePackage=JSON.parse(readFileSync('assets/geodata/hwy1-hope-cache-creek/world/route-7a93ebd7e113db98.json','utf8')),old=structuredClone(raw),next=structuredClone(raw);
 easeCorridor(old,'tank-hill-v17');easeCorridor(next);
 const [lo,hi]=TANK_HILL_MIGRATION_SCOPE,outside=(p:RoutePackage['points'][number])=>p.chainage<lo||p.chainage>hi;
 expect(next.points.filter(outside)).toEqual(old.points.filter(outside));
 const a=new WorldRoute(old),b=new WorldRoute(next),[from,to]=TANK_HILL.bridge;
 expect(to-from).toBeCloseTo(279,3);
 expect(tankHillBridgeAt(b,from-.05)).toBe(false);expect(tankHillBridgeAt(b,from+.05)).toBe(true);
 expect(tankHillBridgeAt(b,to-.05)).toBe(true);expect(tankHillBridgeAt(b,to+.05)).toBe(false);
 expect(a.data.tankHillModel).toBeUndefined();
 let grade=0;
 for(let s=TANK_HILL.scope[0]+.25;s<=TANK_HILL.scope[1];s+=.25){
  const x=b.sample(s-.25),y=b.sample(s);grade=Math.max(grade,Math.abs(y.y-x.y)/Math.hypot(y.x-x.x,y.z-x.z));
 }
 expect(grade).toBeLessThanOrEqual(.075);
 let railGrade=0;for(let i=1;i<TANK_HILL.railBed.length;i++){const a=TANK_HILL.railBed[i-1]!,b=TANK_HILL.railBed[i]!;railGrade=Math.max(railGrade,Math.abs(b[2]-a[2])/Math.hypot(b[0]-a[0],b[1]-a[1]));}expect(railGrade).toBeLessThan(.03);expect(TANK_HILL.railCulverts.length).toBe(3);for(const c of TANK_HILL.railCulverts){expect(c.opening[1]-c.opening[0]).toBeLessThanOrEqual(18);expect(c.sourceToPackedM).toBeLessThan(4);}
 const s=TANK_HILL.railCrossingM,oldLanes=twoWayLaneCentres(a.sample(s).width,eastHasExtra(a,s)),newLanes=twoWayLaneCentres(b.sample(s).width,eastHasExtra(b,s));
 expect(oldLanes.ours.length).toBe(2);expect(newLanes.ours.length).toBe(1);expect(newLanes.theirs.length).toBe(2);
 for(const l of oldLanes.ours)expect(tankHillLateral(l,a.sample(s).width,b.sample(s).width,eastHasExtra(a,s),eastHasExtra(b,s))).toBeGreaterThan(newLanes.centreLineM+.9);
 for(const l of oldLanes.theirs)expect(tankHillLateral(l,a.sample(s).width,b.sample(s).width,eastHasExtra(a,s),eastHasExtra(b,s))).toBeLessThan(newLanes.centreLineM-.9);
 expect(tankHillLateral(8,12.6,12.6,true,false)).toBe(8);
});

it('updates only the exact source railway cells and preserves all line identities and train distances',()=>{
 const folder='assets/geodata/hwy1-hope-cache-creek/world/land';
 for(const cellSpec of TANK_HILL.railCells){
  const name=`cell-${cellSpec.i}_${cellSpec.j}-${cellSpec.sha256.slice(0,12)}.json`,raw:LandCell=JSON.parse(readFileSync(folder+'/'+name,'utf8')),corrected=withTankHillRails(TANK_HILL.routeId,cellSpec.sha256,raw);
  expect(corrected.land).toBe(raw.land);expect(corrected.streets).toBe(raw.streets);expect(corrected.rivers).toBe(raw.rivers);
  expect(corrected.rails.length).toBe(raw.rails.length);expect(withTankHillRails('unrelated',cellSpec.sha256,raw)).toBe(raw);expect(withTankHillRails(TANK_HILL.routeId,'wrong',raw)).toBe(raw);
  for(let i=0;i<raw.rails.length;i++){
   const a=raw.rails[i]!,b=corrected.rails[i]!,change=cellSpec.changes.find(c=>c.index===i);
   if(!change){expect(b).toBe(a);continue;}
   expect([a[0],a[1],a[3],a[4],a[5]]).toEqual([b[0],b[1],b[3],b[4],b[5]]);
   expect(b[2]).not.toEqual(a[2]);expect(b[2].length%2).toBe(0);
   expect(change.maximumSourceShiftM).toBeLessThan(12);
  }
 }
});
