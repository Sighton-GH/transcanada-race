import {LAND} from './land-classes';
import type {LandUse} from './land-use';
import {refine,type Bed} from './refine-ground';

export function insideWater(e:Float64Array,x:number,z:number){
  let odd=false;
  for(let j=0;j<e.length;j+=4)if((e[j+1]>z)!==(e[j+3]>z)&&
    x<e[j]+(z-e[j+1])*(e[j+2]-e[j])/(e[j+3]-e[j+1]))odd=!odd;
  return odd;
}
type Hit=((x:number,z:number)=>boolean)&{river?:boolean};
/** A mapped sheet of water this long is a river or a lake, never a pond on a terrace beside one. */
const RIVER_M=250;
export function outline(use:LandUse){
  const grid=new Map<number,Hit[]>(),key=(i:number,j:number)=>i*1048576+j;
  function add(x0:number,z0:number,x1:number,z1:number,hit:Hit){
    for(let i=Math.floor(x0/32);i<=x1/32;i++)for(let j=Math.floor(z0/32);j<=z1/32;j++){
      const k=key(i,j),old=grid.get(k);
      if(old)old.push(hit);else grid.set(k,[hit]);
    }
  }
  for(const cell of use.cells){
    for(const a of cell.areas)if(a.kind===LAND.water){
      const hit:Hit=(x,z)=>insideWater(a.edges,x,z);
      hit.river=Math.max(a.x1-a.x0,a.z1-a.z0)>=RIVER_M;
      add(a.x0,a.z0,a.x1,a.z1,hit);
    }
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
  const river=(x:number,z:number)=>!!grid.get(key(Math.floor(x/32),Math.floor(z/32)))?.some(fn=>fn.river&&fn(x,z));
  const nearby=(x:number,z:number,r:number)=>{
    for(let i=Math.floor((x-r)/32);i<=(x+r)/32;i++)for(let j=Math.floor((z-r)/32);j<=(z+r)/32;j++)
      if(grid.has(key(i,j)))return true;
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
  return {hit,river,nearby,samples};
}
/** Corners that banks may add to the ground of one piece of road. A long shore gets a coarser bank instead of more. */
const BANK_CORNERS=16000;
export function bankGrid(tile:Bed,map:ReturnType<typeof outline>,distance:(x:number,z:number)=>number,mode:string){
  if(mode!=='c')return bankPass(tile,map,distance,mode);
  const {positions,indices,groundCover}=tile.mesh,uvs=tile.uvs,steps=[1,1.35,1.8,2.4,3.2,4.2];
  for(const coarse of steps){
    const made=shorePass(tile,map,distance,coarse);
    if((tile.mesh.positions.length-positions.length)/3<=BANK_CORNERS||coarse===steps.at(-1))return made;
    Object.assign(tile.mesh,{positions,indices,groundCover});tile.uvs=uvs;
  }
}
/** Cuts the ground along the shoreline itself. Only the strip beside a shore gets small triangles, and most of them near the road. */
function shorePass(tile:Bed,map:ReturnType<typeof outline>,distance:(x:number,z:number)=>number,coarse:number){
  return refine(tile,7,(x,z,len,_grade,ax,az,bx,bz)=>{
    if(!map.nearby(x,z,len*.5+4))return 0;
    const start=map.hit(ax,az),end=map.hit(bx,bz);
    if(len>.6&&len<12&&start!==end){
      let l=0,h=1;
      for(let i=0;i<9;i++){const t=(l+h)/2;if(map.hit(ax+(bx-ax)*t,az+(bz-az)*t)===start)l=t;else h=t;}
      const t=start?l:h;
      // An end that lies on the shore already needs no second corner beside it.
      if(Math.min(t,1-t)*len>.3)return Math.min(.92,Math.max(.08,t));
    }
    const away=distance(x,z),shore=(away>180?12:away>60?6:3.5)*coarse;
    if(len<=shore)return 0;
    const ux=(bx-ax)/len,uz=(bz-az)/len,middle=map.hit(x,z),n=Math.ceil(len/3);
    let mixed=start!==middle||end!==middle;
    for(let i=0;i<=n&&!mixed;i++)for(const side of [-4,0,4]){
      const px=ax+(bx-ax)*i/n-uz*side,pz=az+(bz-az)*i/n+ux*side;
      if(map.hit(px,pz)!==middle){mixed=true;break;}
    }
    // Open water is flat, and dry ground has its shape already: large triangles do.
    return mixed||middle&&len>(away>180?40:16)*coarse?.5:0;
  });
}
function bankPass(tile:Bed,map:ReturnType<typeof outline>,distance:(x:number,z:number)=>number,mode:string){
  return refine(tile,7,(x,z,len,_grade,ax,az,bx,bz)=>{
    if(!map.nearby(x,z,len*.5+2))return 0;
    const cut=mode==="f"||mode==="g"||mode==="h"||mode==="i"||mode==="j";
    if((mode==="b"||cut)&&len>1.25&&map.nearby(x,z,2)&&(!map.hit(x-10,z)||!map.hit(x+10,z)||!map.hit(x,z-10)||!map.hit(x,z+10)))return .5;
    if(cut&&len>.6&&len<12){
      const start=map.hit(ax,az);
      if(start!==map.hit(bx,bz)){
        let l=0,h=1;
        for(let i=0;i<9;i++){const t=(l+h)/2;if(map.hit(ax+(bx-ax)*t,az+(bz-az)*t)===start)l=t;else h=t;}
        return Math.min(.92,Math.max(.08,start?l:h));
      }
      if(map.hit(x,z)!==start)return .5;
    }
    return len>(distance(x,z)>180?10:3)?.5:0;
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
