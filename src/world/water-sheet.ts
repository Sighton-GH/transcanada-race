import {cutLattice} from './water-lattice';
import {onTile} from './water-tile-cut';
import {mergedChannels} from './channel-union';
import type {LandUse} from './land-use';
import {LAND} from './land-classes';
import type {Bed} from './refine-ground';
import {SurfaceSampler} from './surface-sampler';
import type {Sheet} from '../app/inland-water';
type Point={x:number;z:number};
type Emit=(a:Point,b:Point,c:Point)=>void;
type Box={x0:number;x1:number;z0:number;z1:number};
type Level=(x:number,z:number,bed:number)=>{y:number;vx:number;vz:number}|undefined;

/** No edge changes order inside a band. Split at ring vertices as well as
 * grid rows, so a long thin island doesn't disappear between rows. */
export function fillOutline(e:Float64Array,box:Box,step:number,emit:Emit){
  const cuts=new Set<number>([box.z0,box.z1]);
  for(let z=Math.ceil(box.z0/step)*step;z<box.z1;z+=step)cuts.add(z);
  for(let j=1;j<e.length;j+=2)if(e[j]>box.z0&&e[j]<box.z1)cuts.add(e[j]);
  const rows=Array.from(cuts).sort((a,b)=>a-b);
  const at=(j:number,z:number)=>e[j]+(z-e[j+1])*(e[j+2]-e[j])/(e[j+3]-e[j+1]);
  const clamp=(x:number)=>Math.max(box.x0,Math.min(box.x1,x));
  const edges:number[]=[];
  for(let k=1;k<rows.length;k++){
    const lo=rows[k-1],hi=rows[k],mid=(lo+hi)/2;
    edges.length=0;
    for(let j=0;j<e.length;j+=4)if((e[j+1]>mid)!==(e[j+3]>mid))edges.push(j);
    edges.sort((a,b)=>at(a,mid)-at(b,mid));
    for(let j=1;j<edges.length;j+=2){
      const left=edges[j-1],right=edges[j];
      const l=clamp(at(left,lo)),r=clamp(at(right,lo)),L=clamp(at(left,hi)),R=clamp(at(right,hi));
      const n=Math.ceil(Math.max(r-l,R-L)/step);
      let a={x:l,z:lo},b={x:L,z:hi};
      for(let i=1;i<=n;i++){
        const c={x:l+(r-l)*i/n,z:lo},d={x:L+(R-L)*i/n,z:hi};
        emit(a,b,c);emit(c,b,d);a=c;b=d;
      }
    }
  }
}

/** Bisect adjacent tangents at a bend. Limit the mitre on hairpin turns. */
export function ribbon(x:Float64Array,z:Float64Array,r:number,step:number,emit:Emit){
  const normal=(i:number)=>{
    const dx=x[i+1]-x[i],dz=z[i+1]-z[i],d=Math.hypot(dx,dz)||1;
    return {x:-dz/d,z:dx/d};
  };
  const offset=(i:number)=>{
    const a=normal(Math.max(0,i-1)),b=normal(Math.min(i,x.length-2));
    const scale=r/Math.max(.55,1+a.x*b.x+a.z*b.z);
    return {x:(a.x+b.x)*scale,z:(a.z+b.z)*scale};
  };
  for(let i=1;i<x.length;i++){
    const a=offset(i-1),b=offset(i),dx=x[i]-x[i-1],dz=z[i]-z[i-1];
    const count=Math.ceil(Math.hypot(dx,dz)/step);
    const point=(t:number,side:number)=>({x:x[i-1]+t*dx+side*(a.x+t*(b.x-a.x)),z:z[i-1]+t*dz+side*(a.z+t*(b.z-a.z))});
    for(let k=0;k<count;k++){
      const u=k/count,v=(k+1)/count;
      for(const side of [-1,1]){
        const l=point(u,side),m=point(u,0),n=point(v,0),q=point(v,side);
        emit(l,m,n);emit(l,n,q);
      }
    }
  }
}

export function sourceSheet(tile:Bed,use:LandUse,level:Level,step:number,distance?:(x:number,z:number)=>number,exact=false,lattice=false,partial=false):Sheet|undefined{
  const {mesh,anchor}=tile,bed=new SurfaceSampler([mesh],24),p=mesh.positions;
  let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
  for(let i=0;i<p.length;i+=3){
    const x=p[i]+anchor.x,z=p[i+2]+anchor.z;
    x0=Math.min(x0,x);x1=Math.max(x1,x);z0=Math.min(z0,z);z1=Math.max(z1,z);
  }
  const positions:number[]=[],indices:number[]=[],flow:number[]=[],shore:number[]=[];
  const ids=new Map<number,number>(),height=(a:Point)=>bed.sampleHeight(a.x-anchor.x,a.z-anchor.z);
  function vertex(a:Point){
    const key=Math.round((a.x-x0)*1000)*67108864+Math.round((a.z-z0)*1000);
    const known=ids.get(key);
    if(known!==undefined)return known;
    const h=height(a);
    if(h===undefined)return -1;
    const data=level(a.x,a.z,h+anchor.y);
    if(!data||!Number.isFinite(data.y))return -1;
    const id=positions.length/3;
    ids.set(key,id);
    positions.push(a.x-anchor.x,data.y-anchor.y,a.z-anchor.z);
    flow.push(data.vx,data.vz);
    shore.push(Math.max(0,Math.min(32,Math.round((data.y-anchor.y-h)*4))));
    return id;
  }
  function boundary(a:Point,b:Point){
    let l=0,r=1;
    for(let i=0;i<12;i++){
      const t=(l+r)/2;
      if(height({x:a.x+t*(b.x-a.x),z:a.z+t*(b.z-a.z)})===undefined)r=t;else l=t;
    }
    return {x:a.x+l*(b.x-a.x),z:a.z+l*(b.z-a.z)};
  }
  const write=(poly:Point[])=>{
    if(partial)poly=clipClearance(poly,a=>{
      const h=height(a);
      if(h===undefined)return false;
      const water=level(a.x,a.z,h+anchor.y);
      return !!water&&Number.isFinite(water.y);
    });
    for(let i=2;i<poly.length;i++){
      const A=poly[0],B=poly[i-1],C=poly[i];
      const signed=(B.x-A.x)*(C.z-A.z)-(B.z-A.z)*(C.x-A.x);
      if(Math.abs(signed)<1e-6)continue;
      const u=vertex(A),v=vertex(B),w=vertex(C);
      if(u<0||v<0||w<0||u===v||u===w||v===w)continue;
      if(signed<0)indices.push(u,v,w);else indices.push(u,w,v);
    }
  };
  const emit:Emit=exact?onTile(tile,(a,b,c)=>lattice?cutLattice([a,b,c],write):write([a,b,c])):(a,b,c)=>{
    const points=[a,b,c],poly:Point[]=[];
    for(let j=0;j<3;j++){
      const u=points[j],v=points[(j+1)%3],inside=height(u)!==undefined;
      if(inside)poly.push(u);
      if(inside!==(height(v)!==undefined))poly.push(inside?boundary(u,v):boundary(v,u));
    }
    write(poly);
  };
  if(distance)mergedChannels(use,{x0,x1,z0,z1},step,emit,distance);
  else for(const cell of use.cells){
    for(const a of cell.areas){
      if(a.kind!==LAND.water||a.x1<x0||a.x0>x1||a.z1<z0||a.z0>z1)continue;
      fillOutline(a.edges,{x0,x1,z0:Math.max(z0,a.z0),z1:Math.min(z1,a.z1)},step,emit);
    }
    for(const a of cell.brooks){
      if(a.x1+a.half<x0||a.x0-a.half>x1||a.z1+a.half<z0||a.z0-a.half>z1)continue;
      ribbon(a.x,a.z,a.half,Math.min(step,2),emit);
    }
  }
  if(indices.length)return {positions:Float32Array.from(positions),indices:Uint32Array.from(indices),flow:Float32Array.from(flow),shore:Uint8Array.from(shore)};
}

/** Walk the valid part of the rim. Always bisect from the usable side,
 * so two faces traversing their common edge in reverse get the same cut. */
export function clipClearance(poly:Point[],valid:(p:Point)=>boolean){
 const inside=poly.map(valid);
 if(inside.every(Boolean))return poly;
 const out:Point[]=[];
 for(let i=0;i<poly.length;i++){
   const j=(i+1)%poly.length;
   if(inside[i])out.push(poly[i]);
   if(inside[i]===inside[j])continue;
   let a=inside[i]?poly[i]:poly[j],b=inside[i]?poly[j]:poly[i];
   for(let k=0;k<13;k++){
     const m={x:(a.x+b.x)/2,z:(a.z+b.z)/2};
     if(valid(m))a=m;else b=m;
   }
   out.push(a);
 }
 return out;
}
