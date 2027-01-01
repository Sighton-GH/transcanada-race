import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {expect,it} from 'vitest';
import {cutRumbleSpans,threeValleyRumbleSpans,THREE_VALLEY_RUMBLE_RUNS} from '../src/world/three-valley-rumble';
import {rumbleMarkingLines,rumbleStrip,RUMBLE_WIDTH_M,RUMBLE_PERIOD_M} from '../src/render/road-markings';
import {laidPaint} from '../src/render/pavement-paint';
import {rumbleCoverage} from '../src/render/paint-texture';
import {WorldRoute,type RoutePackage} from '../src/world/route';
import type {RoadMeshSample} from '../src/world/road-surface';
import {twoWayLayout} from '../src/world/carriageway';

const fixture=()=> {
 const root='assets/geodata/hwy1-salmon-arm-revelstoke/world';
 const m=JSON.parse(readFileSync(root+'/route-manifest.json','utf8'));
 return new WorldRoute(JSON.parse(readFileSync(root+'/'+m.route.url.split('/').at(-1),'utf8')) as RoutePackage);
};
it('keeps all five positive inventory runs and never treats unmapped spans as confirmed',()=>{
 const raw=JSON.parse(gunzipSync(readFileSync('assets/geodata/bc-mot-three-valley-rumble-source.geojson.gz')).toString());
 expect(raw.features.map((f:{properties:{CHRIS_LINEAR_SAFETY_FEATURE_ID:string}})=>f.properties.CHRIS_LINEAR_SAFETY_FEATURE_ID)).toEqual(THREE_VALLEY_RUMBLE_RUNS.map(r=>r.id));
 const route=fixture(),spans=threeValleyRumbleSpans(route);
 expect(spans.length).toBeGreaterThan(0);
 for(const [a,b] of spans){
  expect(THREE_VALLEY_RUMBLE_RUNS.some(r=>a>=r.from&&b<=r.to)).toBe(true);
  for(const p of route.data.points)if(p.structure==='bridge'||p.structure==='tunnel')expect(p.chainage>a&&p.chainage<b).toBe(false);
 }
 expect(cutRumbleSpans([[1,20]],[[3,4],[6,10],[18,22]])).toEqual([[1,3],[4,6],[10,18]]);
 const other=new WorldRoute({...route.data,id:'different-road'});expect(threeValleyRumbleSpans(other)).toEqual([]);
});
const rows=(s:number[])=>s.map(chainage=>({chainage,x:0,y:0,z:chainage-70000,width:12.8,heading:0,miterScale:1} as RoadMeshSample));
it('uses one continuous 300 mm strip, phases meet across a seam and the centre follows extra lanes',()=>{
 const span=[[70000.1,70020.2]] as const, left=rumbleMarkingLines(rows([70000,70008,70010]),span,undefined,()=>true);
 const right=rumbleMarkingLines(rows([70010,70014,70022]),span,undefined,()=>true);
 expect(left).toHaveLength(1);expect(right).toHaveLength(1);
 const ends=[left[0]!.rows.at(-1)!,right[0]!.rows[0]!];expect(ends[0]).toEqual(ends[1]);
 const r=ends[0]!;expect(r.right[0]-r.left[0]).toBeCloseTo(RUMBLE_WIDTH_M,8);
 expect((r.right[0]+r.left[0])/2).toBeCloseTo(twoWayLayout(12.8,true).centreLineM,8);
 const a=rumbleStrip(left),b=rumbleStrip(right);
 const delta=a.uvs.at(-1)!-b.uvs[1]!;expect(delta).toBeCloseTo(Math.round(delta),8);
 expect(a.positions[1]).toBeCloseTo(.128,8);
 expect((a.uvs.at(-1)!-a.uvs[1]!)*RUMBLE_PERIOD_M).toBeCloseTo(9.9,6);
 expect(a.indices.length).toBeLessThan(30);
});
it('lays visual grooves below paint on supported real-height pavement and packs them separately',()=>{
 const r=rows([70000,70010,70020]),plan=rumbleMarkingLines(r,[[70002,70018]],'later');
 const positions=[-6,1,0,6,1,0,-6,2,20,6,2,20],indices=[0,2,1,1,2,3];
 const prepared=laidPaint(plan,{positions,indices});
 expect(prepared.center).toEqual([]);expect(prepared.edges).toEqual([]);expect(prepared.rumble?.length).toBeGreaterThan(0);
 for(const part of prepared.rumble!)for(let i=0;i<part.positions.length;i+=3)expect(part.positions[i+1]).toBeCloseTo(1+part.positions[i+2]!/20+.008,5);
 const texture=rumbleCoverage(),alpha=(x:number,y:number)=>texture[(y*64+x)*4+3]!;
 expect(alpha(32,0)).toBe(0);expect(alpha(32,32)).toBeGreaterThan(150);expect(alpha(0,32)).toBeLessThan(alpha(32,32));
});

import {raceWorld,pilotSections} from './support/ground-tiles';
import {WorldStreamingPilot} from '../src/app/world-streaming-pilot';
import {nullScene,nullWorld} from './support/null-scene';
import {QUALITY} from '../src/render/quality';
import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
it('installs and releases real joined-route groove meshes through the streamed renderer',async()=>{
 const race=await raceWorld(),zone=threeValleyRumbleSpans(race.route);
 expect(zone.length).toBeGreaterThan(0);
 const longest=zone.reduce((a,b)=>a[1]-a[0]>b[1]-b[0]?a:b),at=(longest[0]+longest[1])/2;
 const {engine,scene,restore}=nullScene(),world=nullWorld(scene,race.route,race.terrain,QUALITY.High,'streamed');
 const physics={addSurface:()=>({}),removeSurface:()=>{},trees:{addTile:()=>{},removeTile:()=>{}}} as unknown as Parameters<typeof WorldStreamingPilot.install>[3];
 let pilot:WorldStreamingPilot|undefined;
 try{
  pilot=await WorldStreamingPilot.install(race.route,race.manifest.route.sha256,race.manifest.terrain!.sha256,physics,world,new AbortController().signal,undefined,'handoff',undefined,{waterLevelLocal:race.terrain.waterLevelLocal},undefined,pilotSections(race));
  pilot.resetCoverage();
  expect((await pilot.prepareCoverage({chainage:at,velocityMps:0,latencySeconds:0,brakingDecelerationMps2:6})).ready).toBe(true);
  const grooves=scene.meshes.filter(m=>m instanceof Mesh&&m.name.startsWith('road-marking-rumble')) as Mesh[];
  expect(grooves.length).toBeGreaterThan(0);
  for(const g of grooves){
   expect(g.getTotalVertices()).toBeGreaterThan(0);expect(g.alphaIndex).toBe(0);expect(g.material?.name).toBe('centreline-rumble-strips');
   const uv=g.getVerticesData(VertexBuffer.UVKind)!;expect(uv.length).toBe(g.getTotalVertices()*2);expect([...uv].every(Number.isFinite)).toBe(true);
  }
  pilot.resetCoverage();expect(scene.meshes.filter(m=>m.name.startsWith('road-marking-rumble'))).toHaveLength(0);
 }finally{pilot?.dispose();world.dispose();restore();scene.dispose();engine.dispose();}
},180000);
