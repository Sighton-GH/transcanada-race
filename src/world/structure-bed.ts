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
    refine(tile,5,(x,z,len,_s,ax,az,bx,bz)=>{
      if(len<=.5)return 0;
      const hit=(u:number,v:number)=>slab.sampleHeight(u-tile.anchor.x,v-tile.anchor.z)!==undefined;
      const start=hit(ax,az),end=hit(bx,bz);
      if(start!==end){
        let lo=0,hi=1;
        for(let k=0;k<10;k++){
          const t=(lo+hi)/2;
          if(hit(ax+t*(bx-ax),az+t*(bz-az))===start)lo=t;else hi=t;
        }
        const t=start?lo:hi;
        return t>.025&&t<.975?t:.5;
      }
      if(hit(x,z))return .5;
      if(len>2)for(const t of [.25,.75])if(hit(ax+t*(bx-ax),az+t*(bz-az)))return t;
      return 0;
    },6000);
  }
  return cutStructureBed(tile.mesh.positions,concrete);
}
