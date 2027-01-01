import {expect,it} from 'vitest';
import {raceWorld,drawnTiles} from './support/ground-tiles';
import {placed} from './support/link-clearance';
import {mappedOuterCapRail} from '../src/world/directional-bridges';
import {directionalBridges} from '../src/world/generated/river-structures';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {BARRIER_WIDTH_M} from '../src/world/corridor-grading';
import {crossSection} from '../src/world/carriageway';
import {westboundAt} from '../src/world/westbound';
import {BRIDGE_CAP,railRunSteps,type RailRow} from '../src/world/median-rails';

it('caps the outside of both observed railway decks with fitted metal rails, leaving their inner parapets unchanged',async()=>{
 const race=await raceWorld(),sec=race.sections.at(-1)!,route=sec.world.route,r=race.route,pair=directionalBridges[route.id]!.find(p=>p.east.way===53026839)!;
 for(const side of ['east','west'] as const){
  const p=pair[side];expect(mappedOuterCapRail(route,p.from,side)).toBe(true);expect(mappedOuterCapRail(r,p.to+sec.offsetM,side)).toBe(true);
  expect(mappedOuterCapRail(route,p.from-.1,side)).toBe(false);expect(mappedOuterCapRail(route,p.to+.1,side)).toBe(false);
 }
 for(const p of directionalBridges[route.id]!.filter(p=>p!==pair))expect(mappedOuterCapRail(route,(p.east.from+p.east.to)/2,'east')).toBe(false);
 const {tiles}=await drawnTiles([[pair.from+sec.offsetM-30,pair.to+sec.offsetM+30]]);
 const mesh=(kind:string)=>new SurfaceSampler(tiles.flatMap(t=>t.surfaces.filter(s=>s.kind===kind).map(s=>({positions:placed(s.positions,t.anchor),indices:s.indices}))),8);
 const steel=mesh('rail'),concrete=mesh('barrier'),probes:unknown[]=[],missing:unknown[]=[],inner:unknown[]=[];
 for(const side of ['east','west'] as const){
  const p=pair[side],sign=side==='east'?1:-1;
  for(const local of [p.from+4,(p.from+p.to)/2,p.to-4]){
   const s=local+sec.offsetM,c=side==='east'?r.sample(s):westboundAt(r,s)!,cross=crossSection(c.width);
   const offset=sign*(cross.vergeRightM+BARRIER_WIDTH_M/2),nx=Math.cos(c.heading),nz=-Math.sin(c.heading);
   let found=false,best=-Infinity;
   for(let d=-1;d<=1.001;d+=.025){const x=c.x+nx*(offset+d),z=c.z+nz*(offset+d),top=concrete.sampleHeight(x,z,c.y+.45,c.y+1.6),rail=steel.sampleHeight(x,z,c.y+.6,c.y+1.7);if(top!==undefined&&rail!==undefined){best=Math.max(best,rail-top);if(rail-top>.20&&rail-top<.4)found=true;}}
   if(!found)missing.push({side,local,best});probes.push({side,local,best});
   const median=sign*(cross.vergeLeftM-BARRIER_WIDTH_M/2);
   for(let d=-.5;d<=.501;d+=.05){const x=c.x+nx*(median+d),z=c.z+nz*(median+d),top=concrete.sampleHeight(x,z,c.y+.45,c.y+1.6),rail=steel.sampleHeight(x,z,c.y+.6,c.y+1.7);if(top!==undefined&&rail!==undefined&&rail-top>.2)inner.push({side,local,d});}
  }
 }
 console.log({probes,missing,inner});expect(probes).toHaveLength(6);expect(missing).toEqual([]);expect(inner).toEqual([]);
},180000);


it('fits the cap rail to its modeled height and keeps its collision mesh bounded at a tile seam',()=>{
 const rows=Array.from({length:5},(_,i):RailRow=>({chainage:i*2.5,base:[0,0,i*2.5],across:[1,0]}));
 const make=(run:RailRow[],preceding=false,following=false)=>{const p:number[]=[],u:number[]=[],i:number[]=[],solid:number[]=[];for(const _ of railRunSteps('bridge-cap',run,p,u,i,solid,{preceding,following})){/* drain */}return {p,u,i,solid}};
 const left=make(rows.slice(0,3),false,true),right=make(rows.slice(2),true,false);
 for(const mesh of [left,right]){
  expect(mesh.solid.length).toBeGreaterThan(0);expect(mesh.solid.every(i=>i>=0&&i<mesh.p.length/3)).toBe(true);expect(mesh.i.every(i=>i>=0&&i<mesh.p.length/3)).toBe(true);
  expect(Math.max(...mesh.p.filter((_,i)=>i%3===1))).toBeCloseTo(BRIDGE_CAP.heightM,6);
  expect(Math.max(...mesh.p.filter((_,i)=>i%3===0).map(Math.abs))).toBeLessThanOrEqual(BRIDGE_CAP.depthM/2+.00001);
 }
 const triangles=(mesh:ReturnType<typeof make>)=>{const keys=new Set<string>();for(let j=0;j<mesh.i.length;j+=3){const points=mesh.i.slice(j,j+3).map(v=>mesh.p.slice(3*v,3*v+3));keys.add(points.map(p=>p.map(n=>n.toFixed(5)).join(',')).sort().join('|'));}return keys;};
 const a=triangles(left),b=triangles(right);expect([...a].filter(x=>b.has(x))).toEqual([]);
});
