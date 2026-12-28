import type {Bed} from './refine-ground';
type P={x:number;z:number};
type Emit=(a:P,b:P,c:P)=>void;
const side=(a:P,b:P,c:P)=>(b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x);
/** Intersect a wet triangle with the actual tile footprint. In particular
 * a sliver can cross a tile without any of its three corners lying inside.
 * The caller samples grade only after clipping. */
export function onTile({mesh,anchor}:Bed,emit:Emit):Emit{
  const p=mesh.positions,ix=mesh.indices,step=24;
  const grid=new Map<number,number[]>(),stamp=new Uint32Array(ix.length/3);
  const key=(x:number,z:number)=>x*1048576+z;
  const at=(i:number)=>({x:p[3*ix[i]]+anchor.x,z:p[3*ix[i]+2]+anchor.z});
  function cells(a:P,b:P,c:P,visit:(id:number)=>void){
    const x0=Math.floor(Math.min(a.x,b.x,c.x)/step),x1=Math.floor(Math.max(a.x,b.x,c.x)/step);
    const z0=Math.floor(Math.min(a.z,b.z,c.z)/step),z1=Math.floor(Math.max(a.z,b.z,c.z)/step);
    for(let x=x0;x<=x1;x++)for(let z=z0;z<=z1;z++)visit(key(x,z));
  }
  for(let j=0;j<ix.length;j+=3){
    const a=at(j),b=at(j+1),c=at(j+2);
    if(Math.abs(side(a,b,c))<1e-8)continue;
    cells(a,b,c,id=>{
      const bucket=grid.get(id);
      if(bucket)bucket.push(j);else grid.set(id,[j]);
    });
  }
  let serial=0;
  return (a,b,c)=>{
    if(Math.abs(side(a,b,c))<1e-8)return;
    serial++;
    cells(a,b,c,id=>{
      const bucket=grid.get(id);
      if(!bucket)return;
      for(const j of bucket){
        if(stamp[j/3]===serial)continue;
        stamp[j/3]=serial;
        const clip=[at(j),at(j+1),at(j+2)],sign=Math.sign(side(clip[0],clip[1],clip[2]));
        let ring=[a,b,c];
        for(let k=0;k<3&&ring.length>=3;k++){
          const A=clip[k],B=clip[(k+1)%3],out:P[]=[];
          let u=ring.at(-1)!,d=sign*side(A,B,u);
          for(const v of ring){
            const e=sign*side(A,B,v);
            if((d<0)!==(e<0)){
              const t=d/(d-e);
              out.push({x:u.x+t*(v.x-u.x),z:u.z+t*(v.z-u.z)});
            }
            if(e>=0)out.push(v);
            u=v;d=e;
          }
          ring=out;
        }
        for(let i=2;i<ring.length;i++)
          if(Math.abs(side(ring[0],ring[i-1],ring[i]))>1e-7)emit(ring[0],ring[i-1],ring[i]);
      }
    });
  };
}
