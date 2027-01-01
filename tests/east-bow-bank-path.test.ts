import {expect,it} from 'vitest';
import {raceWorld,drawnTiles} from './support/ground-tiles';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {placed} from './support/link-clearance';
import {highwayFence} from '../src/app/tile-land';
// @ts-expect-error Pinned OSM source geometry.
import {roads} from '../scripts/east-structures.mjs';
// Eastern Bow River crossing, not the separate western Lake Louise structure. The
// Parks Canada Phase IIIB construction report and 2011 twinning paper describe a
// bank extension for wildlife; do not mistake its ~30m extension for total span.
// https://conf.tac-atc.ca/english/annualconference/tac2011/docs/aw1/eba.pdf#page=3
// This checks the game's modeled dry passage, not a surveyed wildlife clearance.
it('finds a traversable dry bank route through both Bow River decks and the highway fence gap',async()=>{
 const race=await raceWorld(),sec=race.sections.at(-1)!,r=sec.world.route,move=r.frame.transformTo(race.route.frame),ways=roads(),east=ways.find((w:{id:number})=>w.id===53026868),west=ways.find((w:{id:number})=>w.id===53026876);
 const q=(p:number[])=>r.frame.toLocal({lat:p[0]!,lon:p[1]!,height:p[2]!});const a=q(east.points[0]),b=q(east.points.at(-1)),w=q(west.points.at(-1)),l=Math.hypot(b.x-a.x,b.z-a.z),ux=(b.x-a.x)/l,uz=(b.z-a.z)/l,sign=Math.sign((w.x-a.x)*uz-(w.z-a.z)*ux),vx=uz*sign,vz=-ux*sign;
 const sep=(w.x-a.x)*vx+(w.z-a.z)*vz,at=r.project((a.x+b.x)/2,(a.z+b.z)/2,81000,300).chainage,s=at+sec.offsetM;
 const {tiles}=await drawnTiles([[s-100,s+100]]);
 const terrain=new SurfaceSampler(tiles.flatMap(t=>t.surfaces.filter(x=>x.kind==='terrain').map(x=>({positions:placed(x.positions,t.anchor),indices:x.indices}))),8);
 const structure=new SurfaceSampler(tiles.flatMap(t=>t.surfaces.filter(x=>x.kind==='structure').map(x=>({positions:placed(x.positions,t.anchor),indices:x.indices}))),8);
 const water=new SurfaceSampler(tiles.flatMap(t=>t.ground?.inland?[{positions:placed(t.ground.inland.positions,t.anchor),indices:t.ground.inland.indices}]:[]),8);
 const fences=highwayFence(r,[at-120,at+120],sec.offsetM),segments=fences.flatMap((f,i)=>{const prev=fences[i-1];return f.first||!prev||f.id?.split(':')[0]!==prev.id?.split(':')[0]?[]:[[prev,f] as const];});
 const nearFence=(x:number,z:number)=>segments.some(([a,b])=>{const dx=b.x-a.x,dz=b.z-a.z,t=Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz||1)));return Math.hypot(x-a.x-dx*t,z-a.z-dz*t)<.65;});
 const step=1.5,U=18,V=Math.ceil((sep+40)/step),cells=new Map<string,{y:number;clear:boolean;wet:boolean;fence:boolean;hit:boolean;u:number;v:number}>();
 for(let i=0;i<U;i++)for(let j=0;j<=V;j++){
  const u=3+i*step,v=-20+j*step,x=a.x+u*ux+v*vx,z=a.z+u*uz+v*vz,road=r.project(x,z,at,200).sample,p=move.point({x,y:road.y,z}),g=terrain.sampleHeight(p.x,p.z,p.y-100,p.y+50),wl=g===undefined?undefined:water.sampleHeight(p.x,p.z,g-2,g+20),wet=wl!==undefined&&g!==undefined&&wl>g+.05,hit=g!==undefined&&structure.sampleHeight(p.x,p.z,g+.12,g+2.5)!==undefined,fence=nearFence(x,z);
  cells.set(i+','+j,{y:g??0,clear:g!==undefined&&!wet&&!hit&&!fence,wet,fence,hit,u,v});
 }
 const queue=Array.from({length:U},(_,i)=>[i,0] as [number,number]).filter(([i,j])=>cells.get(i+','+j)!.clear),seen=new Set<string>();let reached=false;
 while(queue.length){const [i,j]=queue.shift()!,key=i+','+j;if(seen.has(key))continue;seen.add(key);if(j===V){reached=true;break;}const a=cells.get(key)!;
  for(const [di,dj] of [[-1,0],[1,0],[0,-1],[0,1]] as const){const u=i+di,v=j+dj,b=cells.get(u+','+v);if(b?.clear&&!seen.has(u+','+v)&&Math.abs(b.y-a.y)<=.7*step)queue.push([u,v]);}
 }
 console.log({s,sep,total:cells.size,clear:[...cells.values()].filter(x=>x.clear).length,wet:[...cells.values()].filter(x=>x.wet).length,fence:[...cells.values()].filter(x=>x.fence).length,hit:[...cells.values()].filter(x=>x.hit).length,reachable:seen.size,reached});expect(reached).toBe(true);
},120000);
