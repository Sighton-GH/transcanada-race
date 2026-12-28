import {LAND} from './land-classes';
import type {LandUse} from './land-use';
import {refine,type Bed} from './refine-ground';

export function insideWater(e:Float64Array,x:number,z:number){
  let odd=false;
  for(let j=0;j<e.length;j+=4)if((e[j+1]>z)!==(e[j+3]>z)&&
    x<e[j]+(z-e[j+1])*(e[j+2]-e[j])/(e[j+3]-e[j+1]))odd=!odd;
  return odd;
}
type Hit=(x:number,z:number)=>boolean;
export function outline(use:LandUse){
  const grid=new Map<number,Hit[]>(),key=(i:number,j:number)=>i*1048576+j;
  // Pieces of bank by square. The box round a river holds a whole valley of dry land, so only the line itself counts as near.
  const banks=new Map<number,number[]>();
  function bank(ax:number,az:number,bx:number,bz:number,r:number){
    const n=Math.ceil(Math.hypot(bx-ax,bz-az)/16)||1;
    for(let k=0;k<n;k++){
      const x=ax+(bx-ax)*k/n,z=az+(bz-az)*k/n,u=ax+(bx-ax)*(k+1)/n,v=az+(bz-az)*(k+1)/n;
      const id=key(Math.floor((x+u)/64),Math.floor((z+v)/64)),old=banks.get(id);
      if(old)old.push(x,z,u,v,r);else banks.set(id,[x,z,u,v,r]);
    }
  }
  function add(x0:number,z0:number,x1:number,z1:number,hit:Hit){
    for(let i=Math.floor(x0/32);i<=x1/32;i++)for(let j=Math.floor(z0/32);j<=z1/32;j++){
      const k=key(i,j),old=grid.get(k);
      if(old)old.push(hit);else grid.set(k,[hit]);
    }
  }
  for(const cell of use.cells){
    for(const a of cell.areas)if(a.kind===LAND.water){
      add(a.x0,a.z0,a.x1,a.z1,(x,z)=>insideWater(a.edges,x,z));
      for(let k=0;k<a.edges.length;k+=4)bank(a.edges[k],a.edges[k+1],a.edges[k+2],a.edges[k+3],0);
    }
    for(const {x,z,half:r} of cell.brooks)for(let j=1;j<x.length;j++){
      const u=x[j-1],v=z[j-1],dx=x[j]-u,dz=z[j]-v,d=dx*dx+dz*dz||1;
      bank(u,v,x[j],z[j],r);
      add(Math.min(u,x[j])-r,Math.min(v,z[j])-r,Math.max(u,x[j])+r,Math.max(v,z[j])+r,(a,b)=>{
        const t=Math.max(0,Math.min(1,((a-u)*dx+(b-v)*dz)/d));
        return (a-u-t*dx)**2+(b-v-t*dz)**2<=r*r;
      });
    }
  }
  const hit=(x:number,z:number)=>{
    const list=grid.get(key(Math.floor(x/32),Math.floor(z/32)));
    if(list)for(const fn of list)if(fn(x,z))return true;
    return false;
  };
  /** Whether a bank passes within `r` metres. */
  const nearby=(x:number,z:number,r:number)=>{
    const q=r+24;
    for(let i=Math.floor((x-q)/32);i<=(x+q)/32;i++)for(let j=Math.floor((z-q)/32);j<=(z+q)/32;j++){
      const list=banks.get(key(i,j));
      if(list)for(let k=0;k<list.length;k+=5){
        const u=list[k]!,v=list[k+1]!,dx=list[k+2]!-u,dz=list[k+3]!-v,reach=r+list[k+4]!;
        const t=Math.max(0,Math.min(1,((x-u)*dx+(z-v)*dz)/(dx*dx+dz*dz||1)));
        if((x-u-t*dx)**2+(z-v-t*dz)**2<=reach*reach)return true;
      }
    }
    return false;
  };
  function* samples(l:number,b:number,r:number,t:number){
    for(const code of grid.keys()){
      const i=Math.round(code/1048576),j=code-i*1048576;
      for(let x=Math.max(i*32,Math.ceil(l/2)*2);x<i*32+32&&x<=r;x+=2)
        for(let z=Math.max(j*32,Math.ceil(b/2)*2);z<j*32+32&&z<=t;z+=2)
          if(hit(x,z))yield [x,z] as const;
    }
  }
  return {hit,nearby,samples};
}
export function bankGrid(tile:Bed,map:ReturnType<typeof outline>,distance:(x:number,z:number)=>number,mode:string){
  return refine(tile,7,(x,z,len,grade,ax,az,bx,bz)=>{
    if(!map.nearby(x,z,len*.5+2))return 0;
    const away=distance(x,z);
    if((mode==="b"||mode==="f"||mode==="g"||mode==="h"||mode==="i"||mode==="j")&&len>1.25&&map.nearby(x,z,2)&&(!map.hit(x-10,z)||!map.hit(x+10,z)||!map.hit(x,z-10)||!map.hit(x,z+10)))return .5;
    if((mode==="c"||mode==="f"||mode==="g"||mode==="h"||mode==="i"||mode==="j")&&len>.6&&len<(mode==="c"?(away>400?36:away>180?20:12):12)){
      const start=map.hit(ax,az);
      if(start!==map.hit(bx,bz)){
        let l=0,h=1;
        for(let i=0;i<9;i++){const t=(l+h)/2;if(map.hit(ax+(bx-ax)*t,az+(bz-az)*t)===start)l=t;else h=t;}
        return Math.min(.92,Math.max(.08,start?l:h));
      }
      if(map.hit(x,z)!==start)return .5;
    }
    if(mode==="c"){
      // The bank needs the detail, and most of all beside the road. Open water is flat: large triangles do.
      const r=len*.5+1, open=[[r,0],[-r,0],[0,r],[0,-r]].every(([dx,dz])=>map.hit(x+dx!,z+dz!));
      return len>(open?away>180?40:16:away>400?32:away>180?16:away>60?6:3.5)?.5:0;
    }
    if(len>(away>180?10:3))return .5;
    return 0;
  });
}

import {SurfaceSampler} from './surface-sampler';
/** Enabled only by the offline audit. Count after clearance, including fully missing sheets. */
export const coverage=new Map<string,{mapped:number;drawn:number}>();
export const tileCoverage=new Map<string,{leg:string;mapped:number;drawn:number}>();
export function measureWater(leg:string,tile:Bed,use:LandUse,id=leg,back?:import('./geodesy').RigidFrameTransform){
  if(!coverage.size)tileCoverage.clear();
  if(tileCoverage.has(id))return;
  const {mesh,anchor}=tile,map=outline(use);
  // Clearance happens in the joined race frame. Transform audit copies only.
  const origin=back?.point(anchor)??anchor;
  function local(part:{positions:Float32Array;indices:Uint32Array}){
    if(!back)return part;
    const m=back.matrix,p=part.positions.slice();
    for(let i=0;i<p.length;i+=3){
      const x=p[i],y=p[i+1],z=p[i+2];
      p[i]=m[0]*x+m[1]*y+m[2]*z;p[i+1]=m[3]*x+m[4]*y+m[5]*z;p[i+2]=m[6]*x+m[7]*y+m[8]*z;
    }
    return {positions:p,indices:part.indices};
  }
  const ground=local(mesh),bed=new SurfaceSampler([ground],24);
  const sheet=mesh.inland&&new SurfaceSampler([local(mesh.inland)],24);
  const count={leg,mapped:0,drawn:0};
  tileCoverage.set(id,count);
  let l=Infinity,r=-Infinity,b=Infinity,t=-Infinity;
  const p=ground.positions;
  for(let i=0;i<p.length;i+=3){
    l=Math.min(l,p[i]);r=Math.max(r,p[i]);b=Math.min(b,p[i+2]);t=Math.max(t,p[i+2]);
  }
  for(const [x,z] of map.samples(l+origin.x,b+origin.z,r+origin.x,t+origin.z)){
    const X=x-origin.x,Z=z-origin.z,y=bed.sampleHeight(X,Z);
    if(y===undefined)continue;
    count.mapped++;
    if((sheet?.sampleHeight(X,Z)??-Infinity)>=y-.02)count.drawn++;
  }
  const sums=coverage.get(leg)??{mapped:0,drawn:0};
  sums.mapped+=count.mapped;sums.drawn+=count.drawn;
  coverage.set(leg,sums);
}
