import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {highwayWalls} from '../src/world/road-link-meshes';
import {MeshBuilder,frameAt} from '../src/world/interchanges';
import {highwaySide} from '../src/world/road-links';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {raceWorld} from './support/ground-tiles';

it('G03/G23 keeps source-backed highway walls across non-grid streamed tile boundaries',async()=>{
 const race=await raceWorld(),legs=JSON.parse(readFileSync('tools/legs/highway-1-legs.json','utf8')).legs as {world:string}[];
 const gaps:{route:string;s:number;side:number}[]=[];let checked=0;
 for(const [i,section] of race.sections.entries()){
  const route=section.world.route;
  const tiles=JSON.parse(readFileSync(join(legs[i]!.world,'stream-pilot/manifest.json'),'utf8')).tiles as {endChainage:number}[];
  const stations=tiles.slice(0,-1).map(t=>t.endChainage);
  // Also place a valid local tile split through an actual highway wall; the nominal
  // 2.2 km partition is not itself a geometric constraint.
  const witness:Record<number,number[]>={0:[2872.5,27707.5,38862.5,43357.5,43362.5,43367.5,48802.5],1:[6887.5],2:[79312.5,79317.5,79322.5],3:[54472.5,91717.5,91722.5,91727.5,92177.5],6:[22492.5,80677.5]};
  stations.push(...(witness[i]??[]));
  for(const s of stations){
   if(Math.abs(s/5-Math.round(s/5))<1e-6)continue;
   const c=route.sample(s),anchor={x:c.x,y:c.y,z:c.z};
   const whole=new MeshBuilder(anchor),a=new MeshBuilder(anchor),b=new MeshBuilder(anchor);
   highwayWalls(route,[s-14,s+14],whole);
   if(!whole.indices.length)continue;
   highwayWalls(route,[s-14,s],a);highwayWalls(route,[s,s+14],b);
   const full=new SurfaceSampler([whole.surface()],4),west=new SurfaceSampler([a.surface()],4),east=new SurfaceSampler([b.surface()],4);
   for(const at of [s-.25,s,s+.25])for(const side of [-1,1] as const){
    const f=frameAt(route,at),e=highwaySide(route,at,side),x=f.x+f.nx*(e.verge+.22*side)-anchor.x,z=f.z+f.nz*(e.verge+.22*side)-anchor.z;
    const y=full.sampleHeight(x,z);
    if(y===undefined)continue;
    checked++;
    const heights=[west.sampleHeight(x,z),east.sampleHeight(x,z)].filter((h):h is number=>h!==undefined);
    if(heights.length!==1)gaps.push({route:route.id,s:at,side});
    else expect(Math.abs(heights[0]!-y)).toBeLessThan(.05);
   }
  }
 }
 console.log({checked,gaps});
 expect(checked).toBeGreaterThan(0);
 expect(gaps).toEqual([]);
},240000);

it('uses identical retaining-wall joint rings when two independently streamed segments meet on a curved station',async()=>{
 const {retainingWallSection}=await import('../src/world/road-link-meshes');
 const {lowerRoadBeside}=await import('../src/world/road-links');
 const race=await raceWorld();
 // Witnessed wall regions near roadside underpasses on the built route.
 const witness:Record<number,number[]>={0:[2870,27710,38860,43355,43360,43365,43370,48805],1:[6885,6890],2:[79310,79315,79320,79325],3:[54470,91715,91720,91725,91730,92175],6:[22490,80675]};
 let checked=0;const mismatches:unknown[]=[];
 for(const [i,section] of race.sections.entries()){
  const route=section.world.route;
  for(const s of witness[i]??[]){
   const f=frameAt(route,s),anchor={x:f.x,y:f.y,z:f.z},before=new MeshBuilder(anchor),after=new MeshBuilder(anchor);
   highwayWalls(route,[s-5,s],before);highwayWalls(route,[s,s+5],after);
   const nearest=(m:MeshBuilder,p:readonly number[])=>{let d=Infinity;for(let i=0;i<m.positions.length;i+=3)d=Math.min(d,Math.hypot(m.positions[i]!+anchor.x-p[0]!,m.positions[i+1]!+anchor.y-p[1]!,m.positions[i+2]!+anchor.z-p[2]!));return d;};
   for(const side of [-1,1] as const){
    const e=highwaySide(route,s,side),low=lowerRoadBeside(route,s,side);if(low===undefined)continue;
    const ring=retainingWallSection([f.x+f.nx*e.verge,e.height-.05,f.z+f.nz*e.verge],[f.nx*side,f.nz*side],low);
    // Only count a true continuing joint, not a real end where another road opens.
    if(nearest(before,ring[0]!)>.005||nearest(after,ring[0]!)>.005)continue;
    checked++;
    for(const p of ring)if(nearest(before,p)>.00001||nearest(after,p)>.00001)mismatches.push({route:route.id,s,side,p,from:nearest(before,p),to:nearest(after,p)});
   }
  }
 }
 console.log({checked,mismatches});expect(checked).toBeGreaterThan(5);expect(mismatches).toEqual([]);
},120000);

it('keeps a retaining wall full height over a dangerous drop and transitions without a discontinuous lip',async()=>{
 const {retainingWallSection}=await import('../src/world/road-link-meshes');
 expect(retainingWallSection([0,2,0],[1,0],0)[2]![1]).toBeCloseTo(2.85,8);
 expect(retainingWallSection([0,2,0],[1,0],1.5)[2]![1]).toBeCloseTo(2.12,8);
 const transitional=retainingWallSection([0,2,0],[.6,.8],.8);
 expect(transitional[2]![1]).toBeGreaterThan(2.12);expect(transitional[2]![1]).toBeLessThan(2.85);
 expect(transitional[2]![0]).toBeCloseTo(.27,8);expect(transitional[2]![2]).toBeCloseTo(.36,8);
});
