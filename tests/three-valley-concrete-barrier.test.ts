// G02/G23: province inventory reports a 690 mm shoulder barrier on the
// rising/cliff side of Three Valley Lake, where the drop heuristic omits it.
import {expect,it} from 'vitest';
import {gradeCorridor} from '../src/world/corridor-grading';
import {LocalFrame} from '../src/world/geodesy';
import {WorldRoute} from '../src/world/route';
it('retains the mapped cliff-side concrete barrier even without a high fill',()=>{
 const origin={lat:50.93,lon:-118.46,height:500},frame=new LocalFrame(origin);
 const route=new WorldRoute({schemaVersion:1,id:'hwy1-salmon-arm-revelstoke-dev-v1',title:'Three Valley source-station fixture',origin,sourceIds:['fixture'],fullRouteComplete:false,elevationStatus:'Synthetic local frame',points:Array.from({length:391},(_,i)=>i*200).map(chainage=>({...frame.toGlobal({x:chainage,y:0,z:0}),chainage,width:9,sourceId:'fixture'}))});
 const anchor={x:76300,y:0,z:0},xs=[76320,76350,76380,76410,76440,76460],zs=[-35,35];
 const surface=(x:number[],z:number[],y:number)=>{const positions=Float32Array.from(z.flatMap(b=>x.flatMap(a=>[a-anchor.x,y,b]))),tri:number[]=[];for(let i=0;i+1<z.length;i++)for(let j=0;j+1<x.length;j++){const a=i*x.length+j,b=a+x.length;tri.push(a,b,a+1,a+1,b,b+1);}return {positions,indices:Uint32Array.from(tri),uvs:z.flatMap(b=>x.flatMap(a=>[a,b]))};};
 const shoulder={positions:Float32Array.from(xs.flatMap(x=>[x-anchor.x,0,5,x-anchor.x,0,-5])),indices:new Uint32Array(),uvs:xs.flatMap(x=>[0,x,1,x])};
 const input={route,anchor,interval:[xs[0]!,xs.at(-1)!] as const,terrain:surface([76300,76500],zs,3),shoulder,undivided:true};
 const rightPoints=(result:ReturnType<typeof gradeCorridor>)=>Array.from({length:result.barrier.positions.length/3},(_,i)=>[result.barrier.positions[3*i]!,result.barrier.positions[3*i+1]!,result.barrier.positions[3*i+2]!]).filter(p=>p[2]!< -4);
 const right=rightPoints(gradeCorridor(input));
 expect(right.length).toBeGreaterThan(0);
 expect(Math.max(...right.map(p=>p[1]!))).toBeCloseTo(.69,3);
 expect(rightPoints(gradeCorridor({...input,openings:(_s,side)=>side===1}))).toHaveLength(0);
});

import {drawnTiles} from './support/ground-tiles';
import {threeValleyBarrierHeight,THREE_VALLEY_BARRIER_RUNS} from '../src/world/three-valley-barriers';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';

it('uses only recorded side and positive interval evidence for the Three Valley concrete',()=>{
 const id='hwy1-salmon-arm-revelstoke-dev-v1';
 expect(threeValleyBarrierHeight(id,76400,1)).toBe(.69);
 expect(threeValleyBarrierHeight(id,76480,1)).toBeUndefined();
 expect(threeValleyBarrierHeight(id,76480,0)).toBe(.69);
 expect(threeValleyBarrierHeight('unrelated',76400,1)).toBeUndefined();
});

it('uses exact duplicate provincial records once and retains their recorded side and length',()=>{
 const source=JSON.parse(gunzipSync(readFileSync('assets/geodata/bc-mot-three-valley-guardrails-source.geojson.gz')).toString()) as {features:{properties:{CHRIS_GUARDRAIL_ID:string;CROSS_SECTION_POSITION:string;GUARDRAIL_TYPE:string;FEATURE_LENGTH_M:number;CHRIS_ANCHOR_SECTION_ID:number};geometry:unknown}[]};
 expect(source.features).toHaveLength(46);
 expect(THREE_VALLEY_BARRIER_RUNS).toHaveLength(9);
 for(const row of THREE_VALLEY_BARRIER_RUNS){
  const pair=row.source.map(id=>source.features.find(f=>f.properties.CHRIS_GUARDRAIL_ID===id)!);
  expect(pair[0]).toBeDefined();expect(pair[1]).toBeDefined();expect(pair[0]!.geometry).toEqual(pair[1]!.geometry);
  for(const f of pair){
   expect(f.properties.CHRIS_ANCHOR_SECTION_ID).toBe(3284450);
   expect(f.properties.CROSS_SECTION_POSITION).toBe(row.side===0?'Shoulder - Left':'Shoulder - Right');
   expect(f.properties.GUARDRAIL_TYPE).toMatch(/^690mm NP (?:New|Old) Style$/);
   expect(Math.abs((row.to-row.from)-f.properties.FEATURE_LENGTH_M)).toBeLessThan(1);
  }
 }
});
it('draws the recorded concrete barriers on both sides of the actual Three Valley Lake corridor',async()=>{
 const sectionM=558990.9730922396,at=sectionM+76400;
 const {race,tiles}=await drawnTiles([[at-20,at+20]]);
 const found=[0,0];
 for(const t of tiles)for(const surface of t.surfaces){
  if(surface.kind!=='barrier')continue;
  for(let i=0;i<surface.positions.length;i+=3){
   const x=surface.positions[i]!+t.anchor.x,y=surface.positions[i+1]!+t.anchor.y,z=surface.positions[i+2]!+t.anchor.z;
   const q=race.route.project(x,z,at,200);
   if(Math.abs(q.chainage-at)<25&&Math.abs(q.lateral)>3&&Math.abs(q.lateral)<15&&y-q.sample.y>.45&&y-q.sample.y<.95)found[q.lateral<0?0:1]!++;
  }
 }
 expect(found[0],'mapped lake side').toBeGreaterThan(0);
 expect(found[1],'mapped cliff side').toBeGreaterThan(0);
},180000);
