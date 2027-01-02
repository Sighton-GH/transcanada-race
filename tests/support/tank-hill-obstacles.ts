import {writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {expect} from 'vitest';
import type {RaceWorld} from '../../src/world/race-world';
import type {DrawnTile} from './ground-tiles';
import {TANK_HILL} from '../../src/world/generated/tank-hill';
import {TANK_HILL_RECEIPT_BOUNDS} from '../../src/world/generated/tank-hill-receipt-bounds';
import {moveThings,THING_STRIDE,TREE_STRIDE,trunkOf} from '../../src/world/solid-land';
/** Exact actual native geometry witnesses, preserving draw order. */
export function collectTankHillObstacles(race:RaceWorld,tiles:DrawnTile[],out:string,full=false){
 const route=race.sections.find(s=>s.world.route.id===TANK_HILL.routeId)!.world.route,move=race.route.frame.transformTo(route.frame);
 type Surface={positions:ArrayLike<number>;indices:ArrayLike<number>};
 const [x0,x1,z0,z1]=TANK_HILL_RECEIPT_BOUNDS,round=(n:number)=>Math.round(n*1000)/1000;
 const digests:Record<string,Record<string,string>>={};
 const digest=(id:string,kind:string,signatures:string[])=>{(digests[id]??={})[kind]=createHash('sha256').update(signatures.sort().join('\n')).digest('hex');};
 function collect(kind:string,select:(tile:DrawnTile)=>readonly Surface[]){
  const positions:number[]=[],indices:number[]=[];
  for(const tile of tiles){const signatures:string[]=[];for(const surface of select(tile)){
   const remap=new Map<number,number>(),points=new Map<number,ReturnType<typeof move.point>>();
   const point=(i:number)=>{let p=points.get(i);if(!p){p=move.point({x:tile.anchor.x+surface.positions[i*3]!,y:tile.anchor.y+surface.positions[i*3+1]!,z:tile.anchor.z+surface.positions[i*3+2]!});points.set(i,p);}return p;};
   const add=(i:number)=>{let k=remap.get(i);if(k===undefined){const p=point(i);k=positions.length/3;positions.push(round(p.x),round(p.y),round(p.z));remap.set(i,k);}return k;};
   for(let i=0;i<surface.indices.length;i+=3){
    const ids=[surface.indices[i]!,surface.indices[i+1]!,surface.indices[i+2]!],p=ids.map(point);
    if(full){signatures.push(p.map(v=>[Math.round(v.x*1000),Math.round(v.y*1000),Math.round(v.z*1000)].join(',')).sort().join(';'));}
    else if(Math.max(...p.map(v=>v.x))<x0-5||Math.min(...p.map(v=>v.x))>x1+5||Math.max(...p.map(v=>v.z))<z0-5||Math.min(...p.map(v=>v.z))>z1+5)continue;
    indices.push(...ids.map(add));
   }
  }if(full)digest(tile.id,kind,signatures);}
  return {positions,indices};
 }
 const structure=collect('structure',t=>t.surfaces.filter(s=>s.kind==='structure')),obstacles=collect('obstacles',t=>t.surfaces.filter(s=>['structure','barrier','rail'].includes(s.kind))),water=collect('water',t=>t.ground?.inland?[t.ground.inland]:[]);
 const solids:number[]=[],trunks:number[]=[];
 for(const t of tiles){const treeSigns:string[]=[],solidSigns:string[]=[];
  for(const list of [t.ground?.forest,t.ground?.solidLand?.close])if(list)for(let i=0;i<list.length/TREE_STRIDE;i++){
   const trunk=trunkOf(list,i);if(!trunk)continue;const at=i*TREE_STRIDE,p=move.point({x:list[at]!,y:list[at+1]!,z:list[at+2]!});
   const r=trunk.radiusM,record=[p.x,p.y,p.z,0,r,trunk.upM,0,0].map(round);
   if(full){treeSigns.push(record.map(v=>Math.round(v*1000)).join(','));}
   else if(p.x+r<x0-5||p.x-r>x1+5||p.z+r<z0-5||p.z-r>z1+5)continue;
   trunks.push(...record);
  }
  const original=t.ground?.solidLand?.things;
  const moved=original?moveThings(original,(x,y,z)=>move.point({x,y,z})):new Float32Array(0);
  for(let i=0;i<moved.length;i+=THING_STRIDE){
   const box=Array.from(moved.slice(i,i+THING_STRIDE)),r=Math.hypot(box[3]!,box[4]!);
   const record=box.map(round);if(full){solidSigns.push(record.map(v=>Math.round(v*1000)).join(','));}
   else if(box[0]!+r<x0-5||box[0]!-r>x1+5||box[2]!+r<z0-5||box[2]!-r>z1+5)continue;
   solids.push(...record);
  }
  if(full){digest(t.id,'trunks',treeSigns);digest(t.id,'solids',solidSigns);}
 }
 expect(structure.indices.length).toBeGreaterThan(100);expect(obstacles.indices.length).toBeGreaterThan(100);expect(water.indices.length).toBeGreaterThan(100);expect(solids.length).toBeGreaterThan(0);
 const receipt={routeId:route.id,routeSha256:route.verifiedPackageSha,origin:route.frame.origin,bounds:full?[6000,11500,12000,16000]:TANK_HILL_RECEIPT_BOUNDS,...(full?{fullObstructionTileDigests:digests}:{}),structure,obstacles,water,solids,trunks,tiles:tiles.map(t=>t.id)};
 writeFileSync(out,JSON.stringify(receipt));
 console.log({structure:structure.indices.length/3,obstacles:obstacles.indices.length/3,water:water.indices.length/3,solids:solids.length/THING_STRIDE,trunks:trunks.length/THING_STRIDE});
}
