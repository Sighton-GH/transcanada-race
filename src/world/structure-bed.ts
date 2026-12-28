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
