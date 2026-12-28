import {SurfaceSampler,type IndexedSurface} from './surface-sampler';
import type {LandCardPart} from './land-scatter';
import type {Bed} from './refine-ground';
import {pack4} from '../trials/pack-4';
/** Cards face the eye. The whole swept footprint needs room even on the
 * inside of an interchange curve, and only on the same level as the road. */
export function overAsphalt(part:LandCardPart,j:number,sampler:SurfaceSampler){
  const p=part.positions,shape=part.shape,code=part.kind[j*4+1];
  if(code!==3&&code!==2&&part.kind[j*4]!==8)return false;
  const x=p[3*j],y=p[3*j+1],z=p[3*j+2];
  const near=(a:number,b:number)=>sampler.sampleHeight(a,b,y-.55,y+1.3)!==undefined;
  if(near(x,z))return true;
  if(code===2){
    const u=p[3*j+3]-x,v=p[3*j+5]-z,n=Math.ceil(Math.hypot(u,v));
    for(let k=1;k<=n;k++)if(near(x+u*k/n,z+v*k/n))return true;
    return false;
  }
  const r=Math.abs(shape[4*j])+.15;
  for(let i=0;i<12;i++)if(near(x+r*Math.cos(i*Math.PI/6),z+r*Math.sin(i*Math.PI/6)))return true;
  return false;
}
export function clearCover(tile:Bed,leases:readonly (Bed&{kind:string})[]){
  if(pack4.review!=='a'||!tile.mesh.cards?.length)return;
  const roads:IndexedSurface[]=[];
  for(const part of leases){
    if(part.kind!=='road'&&part.kind!=='shoulder')continue;
    const dx=part.anchor.x-tile.anchor.x,dy=part.anchor.y-tile.anchor.y,dz=part.anchor.z-tile.anchor.z;
    if(!dx&&!dy&&!dz){roads.push(part.mesh);continue;}
    const p=part.mesh.positions.slice();
    for(let i=0;i<p.length;i+=3){p[i]+=dx;p[i+1]+=dy;p[i+2]+=dz;}
    roads.push({positions:p,indices:part.mesh.indices});
  }
  if(!roads.length)return;
  const sampler=new SurfaceSampler(roads,12);
  tile.mesh.cards=tile.mesh.cards.map(part=>{
    const f=part.indices;
    let n=0;
    for(let i=0;i<f.length;i+=6)if(!overAsphalt(part,f[i],sampler)){
      if(i!==n)f.copyWithin(n,i,i+6);
      n+=6;
    }
    return n===f.length?part:{...part,indices:f.slice(0,n)};
  }).filter(part=>part.indices.length>0);
}
