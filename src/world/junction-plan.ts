import {MeshBuilder,type TileSurface,type Vec} from './interchanges';
import {SurfaceSampler} from './surface-sampler';

type Lease={mesh:{positions:Float32Array;indices:Uint32Array};uvs:readonly number[]};
type Corner={x:number;y:number;z:number;id:number};
const bucket=(x:number,z:number)=>x*1048576+z;
const width=.05;
/** A step at a joint lower than this is left to the snap alone; a higher one is spread over the pavement behind it. */
const EVEN_M=.02,SPREAD_M=9;
/** A traffic island has no pavement so close over or under its curb. */
const CURB_CLEAR_M=1.2;
/** Where a road meets another at a step, its own pavement comes up or down to it over some metres instead of at once. */
function spread(lifted:ReadonlyMap<Corner,number>,refs:Corner[],faces:ArrayLike<number>,pinned:ReadonlySet<Corner>){
  const beside=new Map<Corner,Set<Corner>>();
  for(let i=0;i<faces.length;i+=3)for(let j=0;j<3;j++){
    const a=refs[faces[i+j]],b=refs[faces[i+(j+1)%3]];
    if(a===b)continue;
    for(const [from,to] of [[a,b],[b,a]] as const){const set=beside.get(from);if(set)set.add(to);else beside.set(from,new Set([to]));}
  }
  // The nearest joint counts, as far as one gets over the pavement itself.
  const reach=new Map<Corner,{far:number;by:number}>();
  let front=[...lifted].map(([c,by])=>{reach.set(c,{far:0,by});return c;});
  while(front.length){
    const next=new Set<Corner>();
    for(const c of front){
      const {far,by}=reach.get(c)!;
      for(const q of beside.get(c)??[]){
        const d=far+Math.hypot(q.x-c.x,q.z-c.z);
        if(d>=SPREAD_M||pinned.has(q)||d>=(reach.get(q)?.far??Infinity))continue;
        reach.set(q,{far:d,by});next.add(q);
      }
    }
    front=[...next];
  }
  for(const [c,{far,by}] of reach)if(!lifted.has(c)){const t=1-far/SPREAD_M;c.y+=by*t*t*(3-2*t);}
}
/** Earth as far as this from a corner of the pavement that moves goes along, less and less from 12 cm on, metres. */
const FOLLOW_M=1.5;
/** Earth that hung on a corner of the pavement still does after that has moved. */
function moveAlong(p:Float32Array,/** Where the pavement's corners were. */ was:ArrayLike<number>,corners:readonly Corner[]){
  const cells=new Map<number,number[]>();
  corners.forEach((c,i)=>{
    const x=was[3*i]!,z=was[3*i+2]!;
    if(Math.abs(c.y-was[3*i+1]!)<=.002&&Math.hypot(c.x-x,c.z-z)<=.002)return;
    const key=bucket(Math.floor(x),Math.floor(z)),list=cells.get(key);
    if(list)list.push(i);else cells.set(key,[i]);
  });
  if(cells.size)for(let i=0;i<p.length;i+=3){
    const x=p[i]!,y=p[i+1]!,z=p[i+2]!;
    let near=FOLLOW_M,on=-1;
    for(let u=Math.floor(x-near);u<=Math.floor(x+near);u++)for(let v=Math.floor(z-near);v<=Math.floor(z+near);v++)
      for(const k of cells.get(bucket(u,v))??[]){
        const d=Math.hypot(was[3*k]!-x,was[3*k+2]!-z);
        if(d<near&&Math.abs(y-was[3*k+1]!)<.33){near=d;on=k;}
      }
    if(on<0)continue;
    const share=Math.min(1,(FOLLOW_M-near)/(FOLLOW_M-.12)),c=corners[on]!;
    p[i]=x+(c.x-was[3*on]!)*share;p[i+1]=y+(c.y-was[3*on+1]!)*share;p[i+2]=z+(c.z-was[3*on+2]!)*share;
  }
}
/** Collect one plan for all materials. Split a host edge wherever a side
 * lane ends on it, retaining separate UVs at each material boundary. */
export function stitchPlan(parts:Lease[],structure?:TileSurface,/** The verges and banks of the last part: where its edge moves they go along. */ earth?:{positions:Float32Array}){
  if(!parts.at(-1)?.mesh.indices.length)return;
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
  // A clipped junction corner can be shared by several pieces. Collapsing
  // one needle must not push its apex through a neighbouring valid face and
  // fold that face back over the road (the c35 junction near km428).
  const incident=new Map<Corner,Array<readonly [Corner,Corner,Corner]>>();
  for(let i=0;i<faces.length;i+=3){
    const tri=[side[faces[i]],side[faces[i+1]],side[faces[i+2]]] as const;
    if(tri[0]===tri[1]||tri[1]===tri[2]||tri[2]===tri[0])continue;
    for(const c of tri){const list=incident.get(c);if(list)list.push(tri);else incident.set(c,[tri]);}
  }
  const area=([a,b,c]:readonly [Corner,Corner,Corner])=>(b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x);
  const place=(c:Corner,x:number,z:number)=>{
    const before=incident.get(c)??[],areas=before.map(area),oldX=c.x,oldZ=c.z;
    c.x=x;c.z=z;
    if(before.some((tri,i)=>Math.abs(areas[i])>1e-7&&area(tri)*Math.sign(areas[i])< -1e-7)){c.x=oldX;c.z=oldZ;return false;}
    return true;
  };
  // Snap the side to exposed host edges, never to arbitrary internal diagonals.
  const exposed=new Map<number,[Corner,Corner]>(),stride=corners.length;
  // Side roads end on one another as well: the last part counts its own edges too.
  for(let m=0;m<parts.length;m++){
    const f=parts[m].mesh.indices,refs=references[m];
    for(let k=0;k<f.length;k+=3)for(let j=0;j<3;j++){
      const a=refs[f[k+j]],b=refs[f[k+(j+1)%3]];
      if(a===b)continue;
      const key=Math.min(a.id,b.id)*stride+Math.max(a.id,b.id);
      if(!exposed.delete(key))exposed.set(key,[a,b]);
    }
  }
  const targets=new Map<Corner,{a:Corner;b:Corner;t:number;distance:number}>();
  for(const [a,b] of exposed.values()){
    const dx=b.x-a.x,dz=b.z-a.z,length=dx*dx+dz*dz;
    if(length<4*width*width)continue;
    for(let i=Math.floor((Math.min(a.x,b.x)-width)/4);i<=Math.floor((Math.max(a.x,b.x)+width)/4);i++)
      for(let j=Math.floor((Math.min(a.z,b.z)-width)/4);j<=Math.floor((Math.max(a.z,b.z)+width)/4);j++){
        const candidates=grid.get(bucket(i,j));
        if(!candidates)continue;
        for(const c of candidates){
          if(pinned.has(c)||c===a||c===b)continue;
          const t=((c.x-a.x)*dx+(c.z-a.z)*dz)/length;
          if(Math.min(t,1-t)*Math.sqrt(length)<width)continue;
          const y=a.y+t*(b.y-a.y),distance=Math.hypot(a.x+t*dx-c.x,a.z+t*dz-c.z);
          if(distance<(targets.get(c)?.distance??width)&&Math.abs(y-c.y)<.33)targets.set(c,{a,b,t,distance});
        }
      }
  }
  // An edge that itself still has to move waits its turn.
  // The road that it ends on stays as it is: raised along, it would go on standing over the other as far as before.
  const lifted=new Map<Corner,number>(),hosts=new Set<Corner>();
  for(const {a,b} of targets.values()){hosts.add(a);hosts.add(b);}
  for(let pass=0;pass<6&&targets.size;pass++)for(const [c,{a,b,t}] of targets){
    if(pass<5&&(targets.has(a)||targets.has(b)))continue;
    const y=a.y+t*(b.y-a.y);
    if(Math.abs(y-c.y)>EVEN_M)lifted.set(c,y-c.y);
    c.x=a.x+t*(b.x-a.x);c.y=y;c.z=a.z+t*(b.z-a.z);
    pinned.add(c);targets.delete(c);
  }
  if(lifted.size)spread(lifted,side,faces,new Set([...pinned,...[...hosts].filter(c=>!lifted.has(c))]));
  for(let i=0;i<faces.length;i+=3){
    for(let j=0;j<3;j++){
      const a=side[faces[i+j]],b=side[faces[i+(j+1)%3]],c=side[faces[i+(j+2)%3]];
      if(pinned.has(c)||c===a||c===b)continue;
      const dx=b.x-a.x,dz=b.z-a.z,L=dx*dx+dz*dz;
      if(L<width*width)continue;
      const t=((c.x-a.x)*dx+(c.z-a.z)*dz)/L;
      if(t<=0||t>=1||Math.hypot(c.x-a.x-t*dx,c.z-a.z-t*dz)>=width)continue;
      if(!place(c,a.x+t*dx,a.z+t*dz))continue;
      c.y=a.y+t*(b.y-a.y);
      pinned.add(c);break;
    }
  }
  if(earth)moveAlong(earth.positions,parts.at(-1)!.mesh.positions,side);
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
  const occupied=new Set<string>(),joining=new Set(side);
  parts.forEach((part,which)=>{
    // A road lies in sheets, one over the other: lanes, the wider pavement under them, the gravel under both. With the corners of
    // one in the edges of the next, the lower came up through the lanes at every row. So what stood here takes only the corners of the part that joins it.
    const host=which<parts.length-1;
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
            if(c===a||c===b||host&&!joining.has(c))continue;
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
      const face=[A.id,B.id,C.id].sort((a,b)=>a-b).join("/");
      if(occupied.has(face))continue;
      occupied.add(face);
      const ring:number[]=[];
      edge(a,b,ring);edge(b,c,ring);edge(c,a,ring);
      if(ring.length===3){ix.push(a,b,c);continue;}
      if(ring.length<=64){
        const plan=laneTriangles(ring,p);
        if(plan.indices.length===3*(ring.length-2)){ix.push(...plan.indices);continue;}
      }
      const centre=p.length/3;
      for(let j=0;j<3;j++)p.push((p[a*3+j]+p[b*3+j]+p[c*3+j])/3);
      for(let j=0;j<2;j++)uv.push((uv[a*2+j]+uv[b*2+j]+uv[c*2+j])/3);
      for(let j=0;j<ring.length;j++)ix.push(centre,ring[j],ring[(j+1)%ring.length]);
    }
    improveDiagonals(ix,p);
    repairFans(ix,p,uv);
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
      // Nor where another road lies on the inner side, a step lower or higher: the curb would stand in its lane.
      if([.15,.5,.85].some(t=>{const y=a.y+t*(b.y-a.y);return top.sampleHeight(a.x+t*dx+u,a.z+t*dz+v,y-CURB_CLEAR_M,y+CURB_CLEAR_M)!==undefined;}))continue;
      const at=(c:Corner,t:number,h:number):Vec=>[c.x+u*t,c.y+h,c.z+v*t];
      builder.box([at(a,0,-.25),at(b,0,-.25),at(b,1,-.25),at(a,1,-.25),at(a,0,.12),at(b,0,.12),at(b,1,.12),at(a,1,.12)]);
    }
  }
  const base=structure.positions.length/3;
  structure.positions=Float32Array.from([...structure.positions,...builder.positions]);
  structure.indices=Uint32Array.from([...structure.indices,...builder.indices.map(i=>i+base)]);
  structure.uvs=structure.uvs.concat(builder.uvs);
}

/** Maximise the smallest altitude across a convex clipped lane face. All
 * original constraints survive, even when a kerb adds collinear vertices. */
export function laneTriangles(ring:number[],p:ArrayLike<number>){
  const n=ring.length,score=new Float64Array(n*n),pivot=new Int32Array(n*n);
  const x=(i:number)=>p[3*ring[i]],z=(i:number)=>p[3*ring[i]+2];
  const length=(i:number,j:number)=>Math.hypot(x(i)-x(j),z(i)-z(j));
  let sign=0;
  for(let i=0;i<n;i++){
    const j=(i+1)%n;sign+=x(i)*z(j)-z(i)*x(j);
    if(j)score[i*n+j]=Infinity;
  }
  for(let span=2;span<n;span++)for(let a=0;a+span<n;a++){
    const b=a+span,at=a*n+b;
    for(let k=a+1;k<b;k++){
      const area=((x(k)-x(a))*(z(b)-z(a))-(z(k)-z(a))*(x(b)-x(a)))*Math.sign(sign);
      if(area<1e-8)continue;
      const alt=area/Math.max(length(a,k),length(k,b),length(b,a));
      const value=Math.min(alt,score[a*n+k],score[k*n+b]);
      if(value>score[at]){score[at]=value;pivot[at]=k;}
    }
  }
  const indices:number[]=[];
  function add(a:number,b:number){
    if(b<=a+1)return;
    const k=pivot[a*n+b];
    if(k<=a||k>=b)return;
    indices.push(ring[a],ring[k],ring[b]);add(a,k);add(k,b);
  }
  add(0,n-1);
  return {indices,altitude:score[n-1]};
}

/** Repair narrow internal diagonals only within a single UV chart. */
export function improveDiagonals(ix:number[],p:number[]){
  const n=p.length/3;
  function quality(a:number,b:number,c:number){
    const u=p[3*b]-p[3*a],v=p[3*b+2]-p[3*a+2],x=p[3*c]-p[3*a],z=p[3*c+2]-p[3*a+2];
    return (u*z-v*x)/(Math.max(Math.hypot(u,v),Math.hypot(x,z),Math.hypot(x-u,z-v))||1);
  }
  for(let pass=0;pass<4;pass++){
    const faces=new Map<number,number>(),used=new Set<number>();
    let flips=0;
    for(let i=0;i<ix.length;i+=3)for(let j=0;j<3;j++){
      const a=ix[i+j],b=ix[i+(j+1)%3],c=ix[i+(j+2)%3],pair=faces.get(b*n+a);
      faces.set(a*n+b,i+j);
      if(pair===undefined)continue;
      const h=pair-pair%3;
      if(used.has(h)||used.has(i))continue;
      const d=ix[h+(pair%3+2)%3],s=quality(a,b,c),t=quality(b,a,d);
      const min=Math.min(Math.abs(s),Math.abs(t));
      if(s*t<=0||min>=.05||Math.min(quality(c,a,d)*Math.sign(s),quality(c,d,b)*Math.sign(s))<=min+1e-6)continue;
      ix[i]=c;ix[i+1]=a;ix[i+2]=d;ix[h]=c;ix[h+1]=d;ix[h+2]=b;
      used.add(i);used.add(h);flips++;break;
    }
    if(!flips)break;
  }
}

/** Remove an interior Steiner vertex only when its complete fan belongs to
 * one chart and replacing it preserves road height and paint coordinates. */
export function repairFans(ix:number[],p:number[],uv:number[]){
 const seen=new Set<string>(),incident=new Map<number,number[]>(),bad=new Set<number>();
 let size=0;
 for(let i=0;i<ix.length;i+=3){
   const ids=ix.slice(i,i+3),key=ids.slice().sort((a,b)=>a-b).join('/');
   if(seen.has(key))continue;
   seen.add(key);
   const [a,b,c]=ids.map(v=>3*v);
   const dx=p[b]-p[a],dz=p[b+2]-p[a+2],ex=p[c]-p[a],ez=p[c+2]-p[a+2];
   const area=Math.abs(dx*ez-dz*ex);
   if(area<1e-9)continue;
   const thin=area<width*Math.max(Math.hypot(dx,dz),Math.hypot(ex,ez),Math.hypot(dx-ex,dz-ez));
   for(const v of ids){
     if(thin)bad.add(v);
     const list=incident.get(v);
     if(list)list.push(size);else incident.set(v,[size]);
     ix[size++]=v;
   }
 }
 ix.length=size;
 const removed=new Set<number>();
 for(const v of bad){
   const fan=incident.get(v)!;
   if(fan.length<3||fan.length>32||fan.some(k=>removed.has(k-k%3)))continue;
   const next=new Map<number,number>();
   for(const k of fan)next.set(ix[k-k%3+(k%3+1)%3],ix[k-k%3+(k%3+2)%3]);
   if(next.size!==fan.length)continue;
   const ring:number[]=[];
   let a=next.keys().next().value!;
   while(next.has(a)){ring.push(a);const b=next.get(a)!;next.delete(a);a=b;}
   if(a!==ring[0]||next.size)continue;
   const plan=laneTriangles(ring,p);
   if(plan.altitude<width||plan.indices.length!==3*(ring.length-2))continue;
   let matches=false;
   for(let j=0;j<plan.indices.length;j+=3){
     const [i,k,l]=plan.indices.slice(j,j+3);
     const cross=(b:number,c:number)=>(p[b*3]-p[i*3])*(p[c*3+2]-p[i*3+2])-(p[c*3]-p[i*3])*(p[b*3+2]-p[i*3+2]);
     const u=cross(v,l)/cross(k,l),w=cross(k,v)/cross(k,l);
     if(Math.min(u,w,1-u-w)<-1e-7)continue;
     const error=(data:number[],stride:number,d:number)=>Math.abs(data[v*stride+d]-(1-u-w)*data[i*stride+d]-u*data[k*stride+d]-w*data[l*stride+d]);
     matches=error(p,3,1)<.002&&error(uv,2,0)<.001&&error(uv,2,1)<.001;
     break;
   }
   if(!matches)continue;
   for(const k of fan)removed.add(k-k%3);
   ix.push(...plan.indices);
 }
 size=0;
 for(let i=0;i<ix.length;i+=3)if(!removed.has(i))for(let j=0;j<3;j++)ix[size++]=ix[i+j];
 ix.length=size;
}
