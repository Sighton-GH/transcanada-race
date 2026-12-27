import {refine,type Bed} from './refine-ground';
import {pack4} from '../trials/pack-4';
import {SurfaceSampler,type IndexedSurface} from './surface-sampler';
/** Reveal a concrete face at its true elevation. Never lower a deck or the
 * terrain far beneath it. Sample once per shared vertex before decimation. */
export function cutStructureBed(p:Float32Array,concrete:IndexedSurface){
  if(!concrete.indices.length)return 0;
  const slabs=new SurfaceSampler([concrete],12);
  let cuts=0;
  for(let k=0;k<p.length;k+=3){
    const h=slabs.sampleHeight(p[k],p[k+2],p[k+1]-.25,p[k+1]+.035);
    if(h===undefined)continue;
    p[k+1]=h-.055;
    cuts++;
  }
  return cuts;
}

export function seatConcrete(tile:Bed,concrete:IndexedSurface){
  if(pack4.review==='a'&&concrete.indices.length){
    const slab=new SurfaceSampler([concrete],12);
    refine(tile,4,(x,z,len)=>len>1&&slab.sampleHeight(x-tile.anchor.x,z-tile.anchor.z)!==undefined?.5:0,6000);
  }
  return cutStructureBed(tile.mesh.positions,concrete);
}
