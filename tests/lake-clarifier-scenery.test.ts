import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {raceWorld,drawnTiles} from './support/ground-tiles';
import {placed} from './support/link-clearance';
import {SurfaceSampler} from '../src/world/surface-sampler';

it('draws the three existing mapped circular basins as low outdoor scenery rather than tall drums',async()=>{
 const race=await raceWorld(),sec=race.sections.at(-1)!,r=sec.world.route,move=r.frame.transformTo(race.route.frame);
 const source=(JSON.parse(readFileSync('tools/surroundings/thing-style-supplements.json','utf8')) as {ways:{wayId:number;points:[number,number,number][]}[]}[])[0]!;
 const tanks=source.ways.map(w=>{
  const p=w.points.map(([,lat,lon])=>r.frame.toLocal({lat,lon,height:r.frame.origin.height}));
  const x0=Math.min(...p.map(a=>a.x)),x1=Math.max(...p.map(a=>a.x)),z0=Math.min(...p.map(a=>a.z)),z1=Math.max(...p.map(a=>a.z)),x=(x0+x1)/2,z=(z0+z1)/2,at=r.project(x,z,80750,1500);
  return {way:w.wayId,centre:move.point({x,y:at.sample.y,z}),r:Math.max(x1-x0,z1-z0)/2,s:at.chainage+sec.offsetM};
 });
 const mid=tanks[0]!.s,{tiles}=await drawnTiles([[mid-120,mid+120]]);
 const ground=new SurfaceSampler(tiles.flatMap(t=>t.surfaces.filter(s=>s.kind==='terrain').map(s=>({positions:placed(s.positions,t.anchor),indices:s.indices}))),8);
 const parts=tiles.flatMap(t=>(t.ground?.things?.parts??[]).map(p=>({p,anchor:t.anchor})));const results=[];
 for(const tank of tanks){
  const q=tank.centre,g=ground.sampleHeight(q.x,q.z,q.y-100,q.y+100);expect(g).toBeDefined();
  const radii:number[]=[],tops:number[]=[],walls:number[]=[],perimeter:{x:number;y:number;z:number}[]=[],wallVertices:{x:number;y:number;z:number}[]=[];
  for(const {p,anchor} of parts)for(let i=0;i<p.positions.length;i+=3){
   const x=p.positions[i]!+anchor.x,z=p.positions[i+2]!+anchor.z,y=p.positions[i+1]!+anchor.y,d=Math.hypot(x-q.x,z-q.z);if(d>tank.r+.8)continue;
   const k=i/3*4,R=p.colours[k],G=p.colours[k+1],B=p.colours[k+2];
   if(R===80&&G===92&&B===86){radii.push(d);tops.push(y);expect(p.normals[k+1]).toBeGreaterThan(120);if(d>tank.r-1)perimeter.push({x,y,z});}
   if(R===184&&G===182&&B===173){walls.push(y);wallVertices.push({x,y,z});}
  }
  results.push({way:tank.way,vertices:tops.length,rad:Math.max(...radii),top:Math.max(...tops)-g!,wall:Math.max(...walls)-g!});
  expect(tops.length).toBeGreaterThan(30);expect(Math.max(...radii)).toBeCloseTo(tank.r-.35,0);expect(Math.max(...tops)-g!).toBeLessThan(1.6);
  // Compare corresponding points, not maxima at different bearings in the tilted joined race frame.
  expect(perimeter.length).toBeGreaterThan(30);
  for(const p of perimeter){const ring=wallVertices.filter(w=>Math.hypot(w.x-p.x,w.z-p.z)<.02);expect(ring.length).toBeGreaterThan(0);expect(Math.max(...ring.map(w=>w.y))-p.y).toBeCloseTo(.2,2);}
 }
 console.log(results);expect(results).toHaveLength(3);
},150000);
