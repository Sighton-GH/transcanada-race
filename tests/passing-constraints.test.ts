import {expect,it} from 'vitest';
import {PASSING_CELL_M,PASSING_SIGHT_M,passingZones} from '../src/world/passing-zones';
import {raceWorld} from './support/ground-tiles';
import {twoWayLayout} from '../src/world/carriageway';
import type {WorldRoute} from '../src/world/route';
const road=(structures:(s:number)=>'road'|'tunnel'|'bridge',width:(s:number)=>number=()=>8,joins:number[]=[])=>({
 length:1500,data:{sectionJoins:joins},undividedAt:()=>true,sample:(s:number)=>({x:0,y:0,z:s,width:width(s),structure:structures(s)})
} as unknown as WorldRoute);
it('does not advertise a passing opportunity that must continue through a tunnel or bridge',()=>{
 for(const kind of ['tunnel','bridge'] as const){
  const route=road(s=>s>=600&&s<=660?kind:'road'),zones=passingZones(route);
  expect(zones.ours(360)).toBe(true);
  expect(zones.theirs(900)).toBe(true);
  expect(zones.ours(120)).toBe(false);
  expect(zones.theirs(1200)).toBe(false);
 }
});
it('does not advertise passing through a wide road or a section join',()=>{
 const wide=passingZones(road(()=> 'road',s=>s>=600&&s<=660?12:8));
 expect(wide.ours(360)).toBe(true);expect(wide.theirs(900)).toBe(true);
 const join=passingZones(road(()=> 'road',()=>8,[750]));
 expect(join.ours(430)).toBe(true);expect(join.theirs(1056)).toBe(true);
});
it('keeps a fully visible straight ordinary road open away from either end',()=>{
 const zones=passingZones(road(()=> 'road'));
 expect(zones.ours(500)).toBe(false);expect(zones.theirs(500)).toBe(false);
});

it('only marks opportunities whose whole 300 m stretch is ordinary road on the actual race route',async()=>{
 const {route}=await raceWorld(),zones=passingZones(route),n=Math.floor(route.length/PASSING_CELL_M)+1,ahead=PASSING_SIGHT_M/PASSING_CELL_M,joins=route.data.sectionJoins??[];
 const open=Array.from({length:n},(_,i)=>{
  const s=i*PASSING_CELL_M,p=route.sample(s);
  return route.undividedAt(s)&&p.structure!=='tunnel'&&p.structure!=='bridge'&&twoWayLayout(p.width).lanes===2&&p.width<10&&!joins.some(j=>Math.abs(j-s)<300);
 });
 let opportunities=0;
 const bad:string[]=[];
 for(let i=0;i<n;i++)for(const [direction,closed,sign] of [['ours',zones.ours(i*PASSING_CELL_M+1),1],['theirs',zones.theirs(i*PASSING_CELL_M+1),-1]] as const){
  if(closed)continue;opportunities++;
  for(let k=0;k<=ahead;k++)if(!open[i+sign*k]){bad.push(direction+' at '+i*PASSING_CELL_M+' m');break;}
 }
 expect(opportunities).toBeGreaterThan(100);
 expect(bad).toEqual([]);
},60000);
