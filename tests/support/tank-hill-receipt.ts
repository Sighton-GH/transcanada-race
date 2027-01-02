import {writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {expect} from 'vitest';
import {TANK_HILL} from '../../src/world/generated/tank-hill';
import type {RaceWorld} from '../../src/world/race-world';
import type {DrawnTile} from './ground-tiles';
export const TANK_HILL_RECEIPT_BOUNDS=[7530,8912,13901,14176] as const;
export function collectTankHillReceipt(race:RaceWorld,tiles:DrawnTile[],out:string){
 const section=race.sections.find(s=>s.world.route.id===TANK_HILL.routeId)!,route=section.world.route,offset=section.offsetM;
 const [from,to]=TANK_HILL.scope,lo=from-210,hi=to+210,move=race.route.frame.transformTo(route.frame);
 const full=process.env.TANK_HILL_FULL_RECEIPT==='1';
 const [x0,x1,z0,z1]=full?[6000,11500,12000,16000]:TANK_HILL_RECEIPT_BOUNDS;
 const tileDigests:Record<string,Record<string,string>>={};
 const surfaces:Record<string,{positions:number[];indices:number[]}>= {};
 const round=(n:number)=>Math.round(n*1000)/1000;
 for(const kind of ['terrain','road','shoulder']){
  const positions:number[]=[],indices:number[]=[];
  for(const tile of tiles)for(const surface of tile.surfaces.filter(s=>s.kind===kind)){
   const signatures=full?[] as string[]:undefined;
   const points=new Map<number,ReturnType<typeof move.point>>();
   const point=(i:number)=>{let p=points.get(i);if(!p){p=move.point({x:tile.anchor.x+surface.positions[i*3]!,y:tile.anchor.y+surface.positions[i*3+1]!,z:tile.anchor.z+surface.positions[i*3+2]!});points.set(i,p);}return p;};
   const remap=new Map<number,number>();
   const add=(i:number)=>{let k=remap.get(i);if(k===undefined){const p=point(i);k=positions.length/3;positions.push(round(p.x),round(p.y),round(p.z));remap.set(i,k);}return k;};
   for(let i=0;i<surface.indices.length;i+=3){
    const ids=[surface.indices[i]!,surface.indices[i+1]!,surface.indices[i+2]!],p=ids.map(point);
    if(signatures)signatures.push(p.map(v=>[Math.round(v.x*1000),Math.round(v.y*1000),Math.round(v.z*1000)].join(',')).sort().join(';'));
    if(!full&&(Math.max(...p.map(v=>v.x))<x0||Math.min(...p.map(v=>v.x))>x1||Math.max(...p.map(v=>v.z))<z0||Math.min(...p.map(v=>v.z))>z1))continue;
    indices.push(...ids.map(add));
   }
   if(signatures)(tileDigests[tile.id]??={})[kind]=createHash('sha256').update(signatures.sort().join('\n')).digest('hex');
  }
  expect(indices.length>0,kind).toBe(true);surfaces[kind]={positions,indices};
 }

 writeFileSync(out,JSON.stringify({routeId:route.id,routeSha256:section.world.manifest.route.sha256,origin:route.frame.origin,joinedSha256:race.manifest.route.sha256,offset,bounds:[x0,x1,z0,z1],...(full?{fullTileDigests:tileDigests}:{}),surfaces,rows:route.data.points.filter(p=>p.chainage>=lo&&p.chainage<=hi).map(p=>[p.chainage,p.lat,p.lon,p.height,p.width])}));
 console.log(out,Object.fromEntries(Object.entries(surfaces).map(([k,v])=>[k,[v.positions.length/3,v.indices.length/3]])));

}
