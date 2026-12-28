import {MeshBuilder,type TileSurface,type Vec} from './interchanges';
import {SurfaceSampler} from './surface-sampler';
import {pack4} from '../trials/pack-4';

type Lease={mesh:{positions:Float32Array;indices:Uint32Array};uvs:readonly number[]};
type Corner={x:number;y:number;z:number;id:number};
const bucket=(x:number,z:number)=>x*1048576+z;
const width=.05;
/** Collect one plan for all materials. Split a host edge wherever a side
 * lane ends on it, retaining separate UVs at each material boundary. */
export function stitchPlan(parts:Lease[],structure?:TileSurface,mode=pack4.junction){
  if(mode==='now'||!parts.at(-1)?.mesh.indices.length)return;
  const grid=new Map<number,Corner[]>(),corners:Corner[]=[],references:Corner[][]=[];
  for(const part of parts){
    const p=part.mesh.positions,refs:Corner[]=[];
    for(let i=0;i<p.length;i+=3){
      const x=p[i],y=p[i+1],z=p[i+2],u=Math.floor(x/4),v=Math.floor(z/4);
      let closest:Corner|undefined,best=width;
      for(let j=Math.floor((x-width)/4);j<=Math.floor((x+width)/4);j++)
        for(let k=Math.floor((z-width)/4);k<=Math.floor((z+width)/4);k++){
          const list=grid.get(bucket(j,k));
          if(list)for(const c of list){
            const d=Math.hypot(c.x-x,c.z-z);
            if(d<best&&Math.abs(y-c.y)<.33){closest=c;best=d;}
          }
        }
      if(!closest){
        closest={x,y,z,id:corners.length};corners.push(closest);
        const key=bucket(u,v),list=grid.get(key);
        if(list)list.push(closest);else grid.set(key,[closest]);
      }
      refs.push(closest);
    }
    references.push(refs);
  }
  // Collapse a needle onto its longest edge by moving its shared apex.
  // The edge pass inserts that apex into the opposite face too.
  const pinned=new Set(references.slice(0,-1).flat()),side=references.at(-1)!,faces=parts.at(-1)!.mesh.indices;
  for(let i=0;i<faces.length;i+=3){
    for(let j=0;j<3;j++){
      const a=side[faces[i+j]],b=side[faces[i+(j+1)%3]],c=side[faces[i+(j+2)%3]];
      if(pinned.has(c)||c===a||c===b)continue;
      const dx=b.x-a.x,dz=b.z-a.z,L=dx*dx+dz*dz;
      if(L<width*width)continue;
      const t=((c.x-a.x)*dx+(c.z-a.z)*dz)/L;
      if(t<=0||t>=1||Math.hypot(c.x-a.x-t*dx,c.z-a.z-t*dz)>=width)continue;
      c.x=a.x+t*dx;c.z=a.z+t*dz;c.y=a.y+t*(b.y-a.y);
      pinned.add(c);break;
    }
  }
  grid.clear();
  for(const c of corners){
    const key=bucket(Math.floor(c.x/4),Math.floor(c.z/4)),list=grid.get(key);
    if(list)list.push(c);else grid.set(key,[c]);
  }
  const border=new Map<number,[Corner,Corner]>(),n=corners.length;
  const trace=(a:Corner,b:Corner)=>{
    const key=Math.min(a.id,b.id)*n+Math.max(a.id,b.id);
    if(!border.delete(key))border.set(key,[a,b]);
  };
  parts.forEach((part,which)=>{
    const refs=references[which],p:number[]=[],uv=Array.from(part.uvs),ix:number[]=[],f=part.mesh.indices;
    for(const c of refs)p.push(c.x,c.y,c.z);
    function edge(i:number,j:number,ring:number[]){
      const a=refs[i],b=refs[j],dx=b.x-a.x,dz=b.z-a.z,L=dx*dx+dz*dz;
      if(L<width*width)return;
      const cuts:{c:Corner;t:number}[]=[];
      for(let u=Math.floor(Math.min(a.x,b.x)/4);u<=Math.floor(Math.max(a.x,b.x)/4);u++)
        for(let v=Math.floor(Math.min(a.z,b.z)/4);v<=Math.floor(Math.max(a.z,b.z)/4);v++){
          const list=grid.get(bucket(u,v));if(!list)continue;
          for(const c of list){
            if(c===a||c===b)continue;
            const t=((c.x-a.x)*dx+(c.z-a.z)*dz)/L;
            if(t<=0||t>=1||Math.abs(c.y-a.y-t*(b.y-a.y))>.33)continue;
            if(Math.hypot(c.x-a.x-t*dx,c.z-a.z-t*dz)<.002)cuts.push({c,t});
          }
        }
      ring.push(i);
      let last=a;
      for(const {c,t} of cuts.sort((l,r)=>l.t-r.t)){
        trace(last,c);last=c;
        ring.push(p.length/3);p.push(c.x,c.y,c.z);
        for(let k=0;k<2;k++)uv.push(uv[2*i+k]+t*(uv[2*j+k]-uv[2*i+k]));
      }
      trace(last,b);
    }
    for(let k=0;k<f.length;k+=3){
      const a=f[k],b=f[k+1],c=f[k+2],A=refs[a],B=refs[b],C=refs[c];
      if(A===B||B===C||C===A||Math.abs((B.x-A.x)*(C.z-A.z)-(C.x-A.x)*(B.z-A.z))<1e-7)continue;
      const ring:number[]=[];
      edge(a,b,ring);edge(b,c,ring);edge(c,a,ring);
      if(ring.length===3){ix.push(a,b,c);continue;}
      const centre=p.length/3;
      for(let j=0;j<3;j++)p.push((p[a*3+j]+p[b*3+j]+p[c*3+j])/3);
      for(let j=0;j<2;j++)uv.push((uv[a*2+j]+uv[b*2+j]+uv[c*2+j])/3);
      for(let j=0;j<ring.length;j++)ix.push(centre,ring[j],ring[(j+1)%ring.length]);
    }
    part.mesh={...part.mesh,positions:Float32Array.from(p),indices:Uint32Array.from(ix)};
    part.uvs=uv;
  });
  if(!structure)return;
  // Only closed inner loops are traffic islands. Outer tile edges stay open
  // for the next tile and never acquire a transverse concrete curb.
  const outgoing=new Map<number,Corner[]>(),used=new Set<number>();
  for(const [a,b] of border.values()){
    const list=outgoing.get(a.id)??[];list.push(b);outgoing.set(a.id,list);
  }
  const builder=new MeshBuilder({x:0,y:0,z:0}),top=new SurfaceSampler(parts.map(p=>p.mesh),8);
  for(const [start] of border.values()){
    if(used.has(start.id))continue;
    let p=start,area=0;
    const loop:Corner[]=[];
    do{
      const next=outgoing.get(p.id);
      if(next?.length!==1||used.has(p.id))break;
      loop.push(p);used.add(p.id);
      const q=next[0];area+=p.x*q.z-p.z*q.x;p=q;
    }while(p!==start&&loop.length<=256);
    if(p!==start||area<3||area>600||loop.length<3)continue;
    for(let i=0;i<loop.length;i++){
      const a=loop[i],b=loop[(i+1)%loop.length],dx=b.x-a.x,dz=b.z-a.z,L=Math.hypot(dx,dz);
      if(L<.16)continue;
      const u=-.16*dz/L,v=.16*dx/L;
      if(top.sampleHeight((a.x+b.x)/2+u,(a.z+b.z)/2+v,a.y-.3,a.y+.3)!==undefined)continue;
      const at=(c:Corner,t:number,h:number):Vec=>[c.x+u*t,c.y+h,c.z+v*t];
      builder.box([at(a,0,-.25),at(b,0,-.25),at(b,1,-.25),at(a,1,-.25),at(a,0,.12),at(b,0,.12),at(b,1,.12),at(a,1,.12)]);
    }
  }
  const base=structure.positions.length/3;
  structure.positions=Float32Array.from([...structure.positions,...builder.positions]);
  structure.indices=Uint32Array.from([...structure.indices,...builder.indices.map(i=>i+base)]);
  structure.uvs=structure.uvs.concat(builder.uvs);
}
