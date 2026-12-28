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
  function add(x0:number,z0:number,x1:number,z1:number,hit:Hit){
    for(let i=Math.floor(x0/32);i<=x1/32;i++)for(let j=Math.floor(z0/32);j<=z1/32;j++){
      const k=key(i,j),old=grid.get(k);
      if(old)old.push(hit);else grid.set(k,[hit]);
    }
  }
  for(const cell of use.cells){
    for(const a of cell.areas)if(a.kind===LAND.water)add(a.x0,a.z0,a.x1,a.z1,(x,z)=>insideWater(a.edges,x,z));
    for(const {x,z,half:r} of cell.brooks)for(let j=1;j<x.length;j++){
      const u=x[j-1],v=z[j-1],dx=x[j]-u,dz=z[j]-v,d=dx*dx+dz*dz||1;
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
  const nearby=(x:number,z:number,r:number)=>{
    for(let i=Math.floor((x-r)/32);i<=(x+r)/32;i++)for(let j=Math.floor((z-r)/32);j<=(z+r)/32;j++)
      if(grid.has(key(i,j)))return true;
    return false;
  };
  return {hit,nearby};
}
export function bankGrid(tile:Bed,map:ReturnType<typeof outline>,distance:(x:number,z:number)=>number,mode:string){
  return refine(tile,7,(x,z,len,grade,ax,az,bx,bz)=>{
    if(!map.nearby(x,z,len*.5+2))return 0;
    if((mode==="b"||mode==="f")&&len>1.25&&map.nearby(x,z,2)&&(!map.hit(x-10,z)||!map.hit(x+10,z)||!map.hit(x,z-10)||!map.hit(x,z+10)))return .5;
    if((mode==="c"||mode==="f")&&len>.6&&len<12){
      const start=map.hit(ax,az);
      if(start!==map.hit(bx,bz)){
        let l=0,h=1;
        for(let i=0;i<9;i++){const t=(l+h)/2;if(map.hit(ax+(bx-ax)*t,az+(bz-az)*t)===start)l=t;else h=t;}
        return Math.min(.92,Math.max(.08,start?l:h));
      }
      if(map.hit(x,z)!==start)return .5;
    }
    const far=distance(x,z)>180;
    if(len>(far?10:3))return .5;
    return 0;
  });
}

import {SurfaceSampler} from './surface-sampler';
/** Enabled only by the offline audit. Count after clearance, including fully missing sheets. */
export const coverage=new Map<string,{mapped:number;drawn:number}>();
export function measureWater(id:string,tile:Bed,use:LandUse){
  const {mesh,anchor}=tile,map=outline(use),bed=new SurfaceSampler([mesh],24);
  const sheet=mesh.inland&&new SurfaceSampler([mesh.inland],24);
  const count=coverage.get(id)??{mapped:0,drawn:0};
  coverage.set(id,count);
  let l=Infinity,r=-Infinity,b=Infinity,t=-Infinity;
  const p=mesh.positions;
  for(let i=0;i<p.length;i+=3){
    l=Math.min(l,p[i]);r=Math.max(r,p[i]);b=Math.min(b,p[i+2]);t=Math.max(t,p[i+2]);
  }
  for(let x=Math.ceil((l+anchor.x)/2)*2;x<=r+anchor.x;x+=2)
    for(let z=Math.ceil((b+anchor.z)/2)*2;z<=t+anchor.z;z+=2){
      if(!map.hit(x,z))continue;
      const y=bed.sampleHeight(x-anchor.x,z-anchor.z);
      if(y===undefined)continue;
      count.mapped++;
      if((sheet?.sampleHeight(x-anchor.x,z-anchor.z)??-Infinity)>=y-.02)count.drawn++;
    }
}
