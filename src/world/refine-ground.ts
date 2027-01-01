import type {SurfaceMesh} from '../render/world';
import type {Vec3} from './geodesy';
export interface Bed {mesh:SurfaceMesh;anchor:Vec3;uvs?:readonly number[]}
/** Split shared edges once. Green triangles inherit the exact neighbouring edge. */
export function refine(tile:Bed,passes:number,split:(x:number,z:number,length:number,grade:number,ax:number,az:number,bx:number,bz:number,count:number)=>number,limit=65000,countFaces=false,/** Leaves the ground as it is instead of stopping half way at the limit. */whole=false){
  const {anchor,mesh}=tile,p=Array.from(mesh.positions),uv=Array.from(tile.uvs??[]);
  let f=Array.from(mesh.indices);
  const start=p.length/3;
  /** The triangle of the ground that each one is a part of. */
  let origin=Uint32Array.from({length:f.length/3},(_,i)=>i);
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
  let full=false;
  for(let k=0;k<passes;k++){
    const n=p.length/3,next:number[]=[],finished:number[]=[];
    if(countFaces)ids=new Map();
    const costs=new Map<number,number>();
    if(countFaces)for(let i=0;i<f.length;i+=3)for(let j=0;j<3;j++){
      const a=f[i+j],b=f[i+(j+1)%3],key=Math.min(a,b)*wide+Math.max(a,b);
      costs.set(key,(costs.get(key)??0)+1);
    }
    function edge(a:number,b:number){
      if(b<a)[a,b]=[b,a];
      const key=a*wide+b,known=ids.get(key);
      if(known!==undefined)return known;
      if(p.length/3-start>=limit){full=true;return -1;}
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
    const starts=new Uint32Array(f.length/3+1);
    for(let j=0;j<f.length;j+=3){
      if(whole&&full)return undefined;
      starts[j/3]=next.length/3;
      let a=f[j],b=f[j+1],c=f[j+2];
      if(done[j/3]){finished.push(next.length/3);next.push(a,b,c);continue;}
      let d=edge(a,b),e=edge(b,c),g=edge(c,a);
      if(d<0&&e<0&&g<0){if(!countFaces)finished.push(next.length/3);next.push(a,b,c);continue;}
      if(d>=0&&e>=0&&g>=0){next.push(a,d,g,d,b,e,g,e,c,d,e,g);continue;}
      while(d<0||g>=0)[a,b,c,d,e,g]=[b,c,a,e,g,d];
      if(e<0){next.push(a,d,c,d,b,c);continue;}
      // Two cut sides leave a four-cornered rest: its shorter diagonal keeps slivers away.
      const across=(u:number,v:number)=>(p[3*u]-p[3*v])**2+(p[3*u+2]-p[3*v+2])**2;
      if(across(d,c)<=across(a,e))next.push(a,d,c,d,b,e,d,e,c);else next.push(a,d,e,d,b,e,a,e,c);
    }
    if(whole&&p.length/3-start>=limit)return undefined;
    if(n===p.length/3)break;
    starts[f.length/3]=next.length/3;
    const from=new Uint32Array(next.length/3);
    for(let i=0;i<origin.length;i++)from.fill(origin[i]!,starts[i],starts[i+1]);
    origin=from;
    if(keys.length){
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
  widen(f,p,origin);
  for(const [thin,beside] of takeIn(f,p,start))for(const bits of labels)bits[thin]=bits[beside]!;
  mesh.positions=Float32Array.from(p);mesh.indices=Uint32Array.from(f);
  if(keys.length)mesh.groundCover=Object.fromEntries(keys.map((key,i)=>{
    const faces:number[]=[];
    for(let k=0;k<f.length;k+=3)if(labels[i][k/3])faces.push(f[k],f[k+1],f[k+2]);
    return [key,faces];
  }));
  if(tile.uvs)tile.uvs=uv;
  return true;
}

/** A corner this near to the side of its triangle lies on it, metres. */
const ON_SIDE_M=.05;
/**
 * Where a long thin triangle was cut, what is left can be a sliver: two corners and a new one all but on the line between them. The triangle on the
 * other side of that line takes the corner in and the sliver goes. Returns the places of both, whose triangles are now the halves of the latter.
 */
export function takeIn(f:number[],p:ArrayLike<number>,/** Corners from here on are new. */ start:number):[number,number][]{
  const n=p.length/3,out:[number,number][]=[],thin:number[]=[],sides=new Map<number,number>(),touched=new Set<number>();
  const at=(v:number,k:number)=>p[3*v+k]!;
  const normal=(a:number,b:number,c:number)=>{
    const ux=at(b,0)-at(a,0),uy=at(b,1)-at(a,1),uz=at(b,2)-at(a,2),vx=at(c,0)-at(a,0),vy=at(c,1)-at(a,1),vz=at(c,2)-at(a,2);
    return [uy*vz-uz*vy,uz*vx-ux*vz,ux*vy-uy*vx] as const;
  };
  for(let i=0;i<f.length;i+=3)for(let j=0;j<3;j++){
    const b=f[i+j]!;if(b<start)continue;
    const c=f[i+(j+1)%3]!,a=f[i+(j+2)%3]!,dx=at(c,0)-at(a,0),dy=at(c,1)-at(a,1),dz=at(c,2)-at(a,2),l=dx*dx+dy*dy+dz*dz;
    if(l<4)continue;
    const t=((at(b,0)-at(a,0))*dx+(at(b,1)-at(a,1))*dy+(at(b,2)-at(a,2))*dz)/l;
    if(t>.02&&t<.98&&Math.hypot(at(a,0)+t*dx-at(b,0),at(a,1)+t*dy-at(b,1),at(a,2)+t*dz-at(b,2))<ON_SIDE_M){thin.push(i+j);sides.set(a*n+c,-1);break;}
  }
  if(!thin.length)return out;
  // The neighbour runs along that side the other way.
  for(let i=0;i<f.length;i+=3)for(let j=0;j<3;j++){const key=f[i+j]!*n+f[i+(j+1)%3]!;if(sides.has(key))sides.set(key,i+j);}
  for(const place of thin){
    const i=place-place%3,j=place%3,b=f[place]!,c=f[i+(j+1)%3]!,a=f[i+(j+2)%3]!,other=sides.get(a*n+c)!;
    if(other<0)continue;
    const h=other-other%3,d=f[h+(other%3+2)%3]!;
    if(h===i||d===b||touched.has(i)||touched.has(h)||f[other]!==a||f[h+(other%3+1)%3]!==c)continue;
    const was=normal(a,c,d),one=normal(a,b,d),two=normal(b,c,d);
    if([one,two].some(m=>m[0]*was[0]+m[1]*was[1]+m[2]*was[2]<=0))continue;
    touched.add(i);touched.add(h);
    f[i]=a;f[i+1]=b;f[i+2]=d;f[h]=b;f[h+1]=c;f[h+2]=d;out.push([i/3,h/3]);
  }
  return out;
}

/** Turns the side between two parts of one triangle where that makes the thinner of them wider. Both lie in the same plane, so the
 * ground stays where it is, and they have the same cover, so the lists keep their order. */
export function widen(f:number[],p:ArrayLike<number>,origin:ArrayLike<number>){
  const n=p.length/3,twice=(a:number,b:number,c:number)=>(p[3*b]!-p[3*a]!)*(p[3*c+2]!-p[3*a+2]!)-(p[3*b+2]!-p[3*a+2]!)*(p[3*c]!-p[3*a]!);
  const side=(a:number,b:number)=>Math.hypot(p[3*a]!-p[3*b]!,p[3*a+2]!-p[3*b+2]!);
  /** Height over the longest side. */
  const height=(a:number,b:number,c:number)=>twice(a,b,c)/(Math.max(side(a,b),side(b,c),side(c,a))||1);
  for(let pass=0;pass<4;pass++){
    const sides=new Map<number,number>();let turned=0;
    for(let i=0;i<f.length;i+=3){
      const split=origin[i/3-1]===origin[i/3]||origin[i/3+1]===origin[i/3];
      if(!split){sides.clear();continue;}
      if(i&&origin[i/3-1]!==origin[i/3])sides.clear();
      for(let j=0;j<3;j++){
        const a=f[i+j]!,b=f[i+(j+1)%3]!,c=f[i+(j+2)%3]!,pair=sides.get(b*n+a);
        if(pair===undefined){sides.set(a*n+b,i+j);continue;}
        const h=pair-pair%3;
        // Turned in this pass already.
        if(f[pair]!==b||f[h+(pair%3+1)%3]!==a)continue;
        const d=f[h+(pair%3+2)%3]!,sign=Math.sign(twice(a,b,c)),now=Math.min(height(a,b,c)*sign,height(b,a,d)*sign);
        if(!sign||now>=1||Math.min(height(c,a,d)*sign,height(c,d,b)*sign)<=now*1.05+1e-4)continue;
        f[i]=c;f[i+1]=a;f[i+2]=d;f[h]=c;f[h+1]=d;f[h+2]=b;turned++;break;
      }
    }
    if(!turned)break;
  }
}
