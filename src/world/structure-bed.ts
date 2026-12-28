import {SurfaceSampler,type IndexedSurface} from './surface-sampler';
/** A low step in the ground whose two sides both go under the concrete is as wide as this at most, metres. */
const STEP_M=.05;
/** Reveal a concrete face at its true elevation. Never lower a deck or the
 * terrain far beneath it. Sample once per shared vertex before decimation. */
export function cutStructureBed(p:Float32Array,concrete:IndexedSurface){
  if(!concrete.indices.length)return 0;
  const slabs=new SurfaceSampler([concrete],12);
  let cuts=0;
  // Both sides of a step come to one height, which leaves a strip no wider than a finger: they are one line then.
  const lines=new Map<string,number[]>(),known=new Map<string,number>();
  const line=(x:number,y:number,z:number,k:number)=>{
    const key=`${x},${y},${z}`,had=known.get(key);
    if(had!==undefined)return had;
    const u=Math.floor(x/STEP_M),v=Math.floor(z/STEP_M);
    let found=k,best=STEP_M;
    for(let i=u-1;i<=u+1;i++)for(let j=v-1;j<=v+1;j++)for(const at of lines.get(`${i},${j}`)??[]){
      const d=Math.hypot(p[at]!-x,p[at+2]!-z);
      if(d<best&&Math.abs(p[at+1]!-y)<STEP_M){best=d;found=at;}
    }
    if(found===k){const cell=`${u},${v}`,list=lines.get(cell);if(list)list.push(k);else lines.set(cell,[k]);}
    known.set(key,found);
    return found;
  };
  for(let k=0;k<p.length;k+=3){
    const h=slabs.sampleHeight(p[k],p[k+2],p[k+1]-.25,p[k+1]+.035);
    if(h===undefined)continue;
    p[k+1]=h-.055;
    const on=line(p[k]!,p[k+1]!,p[k+2]!,k);
    if(on!==k){p[k]=p[on]!;p[k+1]=p[on+1]!;p[k+2]=p[on+2]!;}
    cuts++;
  }
  return cuts;
}
