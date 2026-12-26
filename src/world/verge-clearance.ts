import { SurfaceSampler, type IndexedSurface } from './surface-sampler';

/** Check verge edges against the finished carriageways. A ramp can cross
 * between two rows of the highway, missing the original formation probes.
 * Settle only shallow intrusions, leaving decks and tunnel roofs alone.
 * Use the maximum correction per vertex so the order of triangles and
 * winding cannot change the resulting bank. */
export function settleVerges(terrain:IndexedSurface & {positions:Float32Array},from:number,paving:readonly IndexedSurface[]){
  const {positions:p,indices}=terrain;
  const roads=new SurfaceSampler(paving,8),drop=new Float32Array((p.length-from)/3);
  const edge=(a:number,b:number)=>{
    const x=p[a]!,z=p[a+2]!,y=p[a+1]!,dx=p[b]!-x,dz=p[b+2]!-z,dy=p[b+1]!-y;
    const steps=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.25));
    let most=0;
    for(let k=0;k<=steps;k++){
      const f=k/steps,h=y+dy*f,road=roads.sample(x+dx*f,z+dz*f,h-.32,h-.002)?.height;
      if(road!==undefined&&h-road>.002&&h-road<.32)most=Math.max(most,h-road+.035);
    }
    if(most){
      const i=(a-from)/3,j=(b-from)/3;
      drop[i]=Math.max(drop[i]!,most);drop[j]=Math.max(drop[j]!,most);
    }
  };
  for(let t=0;t<indices.length;t+=3){
    const a=indices[t]!*3,b=indices[t+1]!*3,c=indices[t+2]!*3;
    if(Math.min(a,b,c)<from)continue;
    edge(a,b);edge(b,c);edge(c,a);
  }
  for(let i=0;i<drop.length;i++)p[from+i*3+1]!-=drop[i]!;
}
