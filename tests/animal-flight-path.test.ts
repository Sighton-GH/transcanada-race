import {expect,it} from 'vitest';
import {ANIMAL_STRIDE,FLIGHT_POINTS,placeAnimals} from '../src/world/wildlife';
import {LAND} from '../src/world/land-classes';
import type {ThingsInput} from '../src/world/land-things';

function paths(block?:Readonly<{x:number;z:number;r:number;kind:'water'|'taken'|'ground'|'verge'}>) {
 const inside=(x:number,z:number)=>!!block&&Math.hypot(x-block.x,z-block.z)<block.r;
 const input={use:{at:(x:number,z:number)=>block?.kind==='water'&&inside(x,z)?LAND.water:LAND.pasture,region:()=> 'valley'},bounds:{x0:0,z0:0,x1:1000,z1:1000},beyondVerge:(x:number,z:number)=>block?.kind==='verge'&&inside(x,z)?0:100,toRoad:()=>({x:-1,z:0}),taken:(x:number,z:number)=>block?.kind==='taken'&&inside(x,z),region:'valley',anchor:{x:0,y:0,z:0}} as unknown as ThingsInput;
 return placeAnimals(input,(x,z)=>block?.kind==='ground'&&inside(x,z)?undefined:5);
}
const records=(a:Float32Array)=>Array.from({length:a.length/ANIMAL_STRIDE},(_,i)=>Array.from(a.subarray(i*ANIMAL_STRIDE,(i+1)*ANIMAL_STRIDE)));
for(const [share,kind] of [[.5,'water'],[1,'taken'],[.5,'ground'],[.5,'verge']] as const)it('stops an animal flight at a '+kind+' obstruction '+(share===.5?'between sampled waypoints':'on a waypoint')+' without jumping past it',()=>{
 const baseline=records(paths()),a=baseline[0]!;
 expect(baseline.length).toBeGreaterThan(0);
 const [x,z]=[a[2]!,a[4]!],qx=x+(a[5]!-x)*share,qz=z+(a[7]!-z)*share;
 const blocked=records(paths({x:qx,z:qz,r:2.5,kind})).find(p=>p[0]===a[0]&&p[1]===a[1]&&p[2]===x&&p[4]===z)!;
 expect(blocked).toBeDefined();
 for(let k=0;k<FLIGHT_POINTS;k++)expect(blocked.slice(2+k*3,5+k*3)).toEqual(a.slice(2,5));
});

it('keeps every unobstructed flight segment at the intended 13 metres',()=>{
 for(const a of records(paths()))for(let k=1;k<FLIGHT_POINTS;k++){
  const i=2+k*3;
  expect(Math.hypot(a[i]!-a[i-3]!,a[i+2]!-a[i-1]!)).toBeCloseTo(13,3);
 }
});
