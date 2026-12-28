import type {SurfaceMesh} from '../render/world';
import type {Vec3} from './geodesy';
export interface Bed {mesh:SurfaceMesh;anchor:Vec3;uvs?:readonly number[]}
/** Split shared edges once. Green triangles inherit the exact neighbouring edge. */
export function refine(tile:Bed,passes:number,split:(x:number,z:number,length:number,grade:number,ax:number,az:number,bx:number,bz:number,count:number)=>number,limit=65000,countFaces=false){
  const {anchor,mesh}=tile,p=Array.from(mesh.positions),uv=Array.from(tile.uvs??[]);
  let f=Array.from(mesh.indices);
  const start=p.length/3;
  // Ground cover lists are ordered subsequences of the source triangles.
  // A split may belong to more than one material pass.
  const cover=mesh.groundCover,keys=Object.keys(cover??{});
  let labels=keys.map(key=>{
    const faces=cover![key],bits=new Uint8Array(f.length/3);
    for(let i=0,j=0;i<f.length&&j<faces.length;i+=3){
      if(f[i]===faces[j]&&f[i+1]===faces[j+1]&&f[i+2]===faces[j+2]){bits[i/3]=1;j+=3;}
    }
    return bits;
  });
  // An edge that needs no point now needs none later, so a triangle with three of them is done.
  let ids=new Map<number,number>(),done=new Uint8Array(f.length/3);
  const wide=start+limit+3*f.length;
  for(let k=0;k<passes;k++){
    const n=p.length/3,next:number[]=[],finished:number[]=[];
    if(countFaces)ids=new Map();
    const costs=new Map<number,number>();
    if(countFaces)for(let i=0;i<f.length;i+=3)for(let j=0;j<3;j++){
      const a=f[i+j],b=f[i+(j+1)%3],key=Math.min(a,b)*n+Math.max(a,b);
      costs.set(key,(costs.get(key)??0)+1);
    }
    function edge(a:number,b:number){
      if(b<a)[a,b]=[b,a];
      const key=a*wide+b,known=ids.get(key);
      if(known!==undefined)return known;
      if(p.length/3-start>=limit)return -1;
      const u=3*a,v=3*b,ax=p[u]+anchor.x,az=p[u+2]+anchor.z,bx=p[v]+anchor.x,bz=p[v+2]+anchor.z;
      const len=Math.hypot(ax-bx,az-bz),dy=p[v+1]-p[u+1];
      const t=len>.15?split((ax+bx)/2,(az+bz)/2,len,Math.abs(dy)/len,ax,az,bx,bz,costs.get(key)??2):0;
      const i=t>0&&t<1?p.length/3:-1;
      ids.set(key,i);
      if(i>=0){
        for(let j=0;j<3;j++)p.push(p[u+j]+(p[v+j]-p[u+j])*t);
        if(uv.length)for(let j=0;j<2;j++)uv.push(uv[a*2+j]+(uv[b*2+j]-uv[a*2+j])*t);
      }
      return i;
    }
    const starts=keys.length?new Uint32Array(f.length/3+1):null;
    for(let j=0;j<f.length;j+=3){
      if(starts)starts[j/3]=next.length/3;
      let a=f[j],b=f[j+1],c=f[j+2];
      if(done[j/3]){finished.push(next.length/3);next.push(a,b,c);continue;}
      let d=edge(a,b),e=edge(b,c),g=edge(c,a);
      if(d<0&&e<0&&g<0){if(!countFaces)finished.push(next.length/3);next.push(a,b,c);continue;}
      if(d>=0&&e>=0&&g>=0){next.push(a,d,g,d,b,e,g,e,c,d,e,g);continue;}
      while(d<0||g>=0)[a,b,c,d,e,g]=[b,c,a,e,g,d];
      next.push(a,d,c);
      if(e<0)next.push(d,b,c);else next.push(d,b,e,d,e,c);
    }
    if(n===p.length/3)break;
    if(starts){
      starts[f.length/3]=next.length/3;
      labels=labels.map(old=>{
        const bits=new Uint8Array(next.length/3);
        for(let i=0;i<old.length;i++)if(old[i])bits.fill(1,starts[i],starts[i+1]);
        return bits;
      });
    }
    f=next;done=new Uint8Array(f.length/3);
    for(const t of finished)done[t]=1;
  }
  if(p.length/3===start)return false;
  mesh.positions=Float32Array.from(p);mesh.indices=Uint32Array.from(f);
  if(keys.length)mesh.groundCover=Object.fromEntries(keys.map((key,i)=>{
    const faces:number[]=[];
    for(let k=0;k<f.length;k+=3)if(labels[i][k/3])faces.push(f[k],f[k+1],f[k+2]);
    return [key,faces];
  }));
  if(tile.uvs)tile.uvs=uv;
  return true;
}
