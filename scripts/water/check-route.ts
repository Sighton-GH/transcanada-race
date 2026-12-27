/**
 * Checks every shipped road tile using the same inland surface builder as the worker.
 * This pass precedes generated ramps and buildings. tests/inland-water.test.ts checks
 * their final drawn buffers separately, using the more expensive streaming installer.
 */
import {readFileSync,readdirSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {inlandWater,clearStructures} from '../../src/app/inland-water';
import {moveIntoFrame} from '../../src/app/race-section-tiles';
import {boundsAlong,LAND_REACH_M} from '../../src/app/tile-land';
import type {SurfaceMesh} from '../../src/render/world';
import {LocalFrame} from '../../src/world/geodesy';
import {LandCells} from '../../src/world/land-cells';
import {LandUseMap} from '../../src/world/land-use';
import {loadRaceWorld} from '../../src/world/race-world';
import {SurfaceSampler} from '../../src/world/surface-sampler';
import {raceWorldFetch} from '../../tests/support/race-world-fetch';

const race=await loadRaceWorld(raceWorldFetch());
const folders=new Map(JSON.parse(readFileSync('tools/legs/highway-1-legs.json','utf8')).legs.map(
  (l:{routeId:string;world:string})=>[l.routeId,l.world]));
let conflicts=0;
for(const section of race.sections){
  const route=section.world.route,dir=folders.get(route.id)+'/stream-pilot/';
  const map=new LandUseMap(new LandCells(route.id,section.fetch));
  let count=0,wet=0,triangles=0,checked=0,above=0;
  const gaps:number[]=[];
  for(const file of readdirSync(dir).filter(s=>s.endsWith('.bin')).sort()){
    const tile=JSON.parse(gunzipSync(readFileSync(dir+file)).toString());
    const from=tile.startChainage,to=tile.endChainage;
    if(to+section.offsetM<section.startM||from+section.offsetM>section.endM)continue;
    const anchor={x:0,y:0,z:0};
    const parts:{kind:string;mesh:SurfaceMesh;anchor:typeof anchor;uvs:number[]}[]=tile.pilotSurfaces.map(
      (s:{kind:string;positions:number[];indices:number[];uvs:number[]})=>({kind:s.kind,anchor,uvs:s.uvs,
        mesh:{positions:Float32Array.from(s.positions),indices:Uint32Array.from(s.indices)}}));
    moveIntoFrame(parts,[],new LocalFrame(tile.pilotMeshOrigin).transformTo(route.frame));
    const ground=parts.find(p=>p.kind==='terrain')!;
    const b=boundsAlong(route,[from,to],LAND_REACH_M);
    const use=await map.read(b.x0,b.z0,b.x1,b.z1);
    count++;
    inlandWater(route,ground,use,[],from,to);
    clearStructures(ground,parts);
    const sheet=ground.mesh.inland;
    if(!sheet){gaps.push(Math.round(from+section.offsetM));continue;}
    wet++;
    triangles+=sheet.indices.length/3;
    const sample=new SurfaceSampler([sheet],24);
    for(const part of parts){
      if(part.kind!=='road'&&part.kind!=='shoulder')continue;
      const {positions:p,indices}=part.mesh;
      const check=(x:number,y:number,z:number)=>{
        checked++;
        const level=sample.sampleHeight(x,z);
        if(level!==undefined&&level>y+.05)above++;
      };
      for(let i=0;i<p.length;i+=3)check(p[i]!,p[i+1]!,p[i+2]!);
      for(let i=0;i<indices.length;i+=3){
        const a=indices[i]!*3,c=indices[i+1]!*3,d=indices[i+2]!*3;
        check((p[a]!+p[c]!+p[d]!)/3,(p[a+1]!+p[c+1]!+p[d+1]!)/3,(p[a+2]!+p[c+2]!+p[d+2]!)/3);
      }
    }
  }
  console.log(JSON.stringify({route:route.id,count,wet,triangles,checked,above,gaps}));
  conflicts+=above;
}
if(conflicts)throw Error('Investigate '+conflicts+' road samples under water');
