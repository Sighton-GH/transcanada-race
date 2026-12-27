import type {SurfaceMesh} from '../render/world';
import type {Vec3} from './geodesy';
export interface Bed {mesh:SurfaceMesh;anchor:Vec3;uvs?:readonly number[]}
/** Split shared edges once. Green triangles inherit the exact neighbouring edge. */
export function refine(tile:Bed,passes:number,split:(x:number,z:number,length:number,grade:number,ax:number,az:number,bx:number,bz:number)=>number,limit=65000){
  const {anchor,mesh}=tile,p=Array.from(mesh.positions),uv=Array.from(tile.uvs??[]);
  let f=Array.from(mesh.indices);
  const start=p.length/3;
  for(let k=0;k<passes;k++){
    const ids=new Map<number,number>(),n=p.length/3,next:number[]=[];
    function edge(a:number,b:number){
      if(b<a)[a,b]=[b,a];
      const key=a*n+b,known=ids.get(key);
      if(known!==undefined)return known;
      if(p.length/3-start>=limit)return -1;
      const u=3*a,v=3*b,ax=p[u]+anchor.x,az=p[u+2]+anchor.z,bx=p[v]+anchor.x,bz=p[v+2]+anchor.z;
      const len=Math.hypot(ax-bx,az-bz),dy=p[v+1]-p[u+1];
      const t=len>.15?split((ax+bx)/2,(az+bz)/2,len,Math.abs(dy)/len,ax,az,bx,bz):0;
      const i=t>0&&t<1?p.length/3:-1;
      ids.set(key,i);
      if(i>=0){
        for(let j=0;j<3;j++)p.push(p[u+j]+(p[v+j]-p[u+j])*t);
        if(uv.length)for(let j=0;j<2;j++)uv.push(uv[a*2+j]+(uv[b*2+j]-uv[a*2+j])*t);
      }
      return i;
    }
    for(let j=0;j<f.length;j+=3){
      let a=f[j],b=f[j+1],c=f[j+2],d=edge(a,b),e=edge(b,c),g=edge(c,a);
      if(d<0&&e<0&&g<0){next.push(a,b,c);continue;}
      if(d>=0&&e>=0&&g>=0){next.push(a,d,g,d,b,e,g,e,c,d,e,g);continue;}
      while(d<0||g>=0)[a,b,c,d,e,g]=[b,c,a,e,g,d];
      next.push(a,d,c);
      if(e<0)next.push(d,b,c);else next.push(d,b,e,d,e,c);
    }
    if(n===p.length/3)break;
    f=next;
  }
  if(p.length/3===start)return false;
  mesh.positions=Float32Array.from(p);mesh.indices=Uint32Array.from(f);
  if(tile.uvs)tile.uvs=uv;
  return true;
}
