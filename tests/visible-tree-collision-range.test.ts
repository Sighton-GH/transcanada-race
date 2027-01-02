import {expect,it} from 'vitest';
import {drawnTiles} from './support/ground-tiles';
import {trunkFor} from '../src/render/roadside-trees';
import {VegetationSelection,PLANTED_RESERVE_M,VEGETATION_REFRESH_M,PLANTED_WHOLE,plantedReach} from '../src/render/vegetation-selection';
import {TREE_COLLIDER_RADIUS_M,TREE_COLLIDER_REFRESH_M} from '../src/world/tree-fall';

it('G06/G15/G29 keeps active trunks opaque on source-backed Minimum drives and roadside excursions',async()=>{
 let checked=0,previousMissed=0,previousFaded=0,peak=0;
 for(const at of [46630,195700,701780]){
  const {race,tiles}=await drawnTiles([[at,at+300]]);
  const population=tiles.flatMap(tile=>(tile.ground?.trees??[]).filter(tree=>!tree.grown));
  const trunks=population.map(tree=>trunkFor(tree)!);
  const prior=new VegetationSelection(population),updated=new VegetationSelection(population,VEGETATION_REFRESH_M,PLANTED_RESERVE_M);
  let old:readonly number[]=[],visible:readonly number[]=[];
  const dense=population.map(p=>({p,n:population.filter(t=>Math.hypot(t.x-p.x,t.z-p.z)<=200).length})).sort((a,b)=>b.n-a.n)[0];
  for(let step=0;step<65;step++){
   const p=race.route.sample(at+5*step),lateral=step<30?0:(step%2===0?-1:1)*70;
   const focus=step>=60&&dense?{x:dense.p.x+5*(step-60),z:dense.p.z}:{x:p.x+Math.cos(p.heading)*lateral,z:p.z-Math.sin(p.heading)*lateral};
   old=prior.update(focus,150)??old;visible=updated.update(focus,150)??visible;
   const drawn=new Set(visible),oldDrawn=new Set(old);
   const farthest=Math.max(0,...visible.map(i=>Math.hypot(population[i]!.x-focus.x,population[i]!.z-focus.z)));
   const opaque=visible.length===population.length?Infinity:plantedReach(farthest)*PLANTED_WHOLE;
   const oldEdge=old.length===population.length?Infinity:Math.max(40,Math.max(0,...old.map(i=>Math.hypot(population[i]!.x-focus.x,population[i]!.z-focus.z)))-36)*PLANTED_WHOLE;
   trunks.forEach((tree,i)=>{
    if(!tree||Math.hypot(tree.x-focus.x,tree.z-focus.z)>TREE_COLLIDER_RADIUS_M+TREE_COLLIDER_REFRESH_M)return;
    checked++;expect(drawn.has(i)).toBe(true);
    expect(Math.hypot(tree.x-focus.x,tree.z-focus.z)+40).toBeLessThanOrEqual(opaque);
    if(!oldDrawn.has(i))previousMissed++;
    else if(Math.hypot(tree.x-focus.x,tree.z-focus.z)>oldEdge)previousFaded++;
   });
   peak=Math.max(peak,visible.length);
  }
 }
 expect(checked).toBeGreaterThan(100);
 console.log({checked,previousMissed,previousFaded,peak});
},180000);
