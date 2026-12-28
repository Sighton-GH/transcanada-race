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
const CELL=32,key=(i:number,j:number)=>i*1048576+j;
/** The mapped water as it is drawn on the map: lakes and rivers by their banks, brooks by their middle and width. */
export function outline(use:LandUse){
  const grid=new Map<number,Hit[]>(),
    /** Banks and middles by square: x and z of both ends, and half the width (0 for a bank). */
    lines=new Map<number,number[]>();
  function add(x0:number,z0:number,x1:number,z1:number,hit:(j:number)=>Hit|undefined){
    for(let j=Math.floor(z0/CELL);j<=z1/CELL;j++){
      const own=hit(j);
      if(own)for(let i=Math.floor(x0/CELL);i<=x1/CELL;i++){
        const k=key(i,j),old=grid.get(k);
        if(old)old.push(own);else grid.set(k,[own]);
      }
    }
  }
  function line(ax:number,az:number,bx:number,bz:number,half:number){
    for(let i=Math.floor((Math.min(ax,bx)-half)/CELL);i<=(Math.max(ax,bx)+half)/CELL;i++)
      for(let j=Math.floor((Math.min(az,bz)-half)/CELL);j<=(Math.max(az,bz)+half)/CELL;j++){
        const k=key(i,j),old=lines.get(k);
        if(old)old.push(ax,az,bx,bz,half);else lines.set(k,[ax,az,bx,bz,half]);
      }
  }
  for(const cell of use.cells){
    for(const a of cell.areas)if(a.kind===LAND.water){
      // A point asks only the banks at its own height on the map.
      const rows=new Map<number,number[]>(),e=a.edges;
      for(let k=0;k<e.length;k+=4){
        for(let j=Math.floor(Math.min(e[k+1],e[k+3])/CELL);j<=Math.max(e[k+1],e[k+3])/CELL;j++){
          const row=rows.get(j);
          if(row)row.push(e[k],e[k+1],e[k+2],e[k+3]);else rows.set(j,[e[k],e[k+1],e[k+2],e[k+3]]);
        }
        line(e[k],e[k+1],e[k+2],e[k+3],0);
      }
      add(a.x0,a.z0,a.x1,a.z1,j=>{
        const row=rows.get(j);if(!row)return;
        const own=Float64Array.from(row),hit:Hit=(x,z)=>insideWater(own,x,z);
        hit.river=Math.max(a.x1-a.x0,a.z1-a.z0)>=RIVER_M;
        return hit;
      });
    }
    for(const {x,z,half:r} of cell.brooks)for(let j=1;j<x.length;j++){
      const u=x[j-1],v=z[j-1],dx=x[j]-u,dz=z[j]-v,d=dx*dx+dz*dz||1,own:Hit=(a,b)=>{
        const t=Math.max(0,Math.min(1,((a-u)*dx+(b-v)*dz)/d));
        return (a-u-t*dx)**2+(b-v-t*dz)**2<=r*r;
      };
      add(Math.min(u,x[j])-r,Math.min(v,z[j])-r,Math.max(u,x[j])+r,Math.max(v,z[j])+r,()=>own);
      line(u,v,x[j],z[j],r);
    }
  }
  const hit=(x:number,z:number)=>{
    const list=grid.get(key(Math.floor(x/CELL),Math.floor(z/CELL)));
    if(list)for(const fn of list)if(fn(x,z))return true;
    return false;
  };
  const river=(x:number,z:number)=>!!grid.get(key(Math.floor(x/CELL),Math.floor(z/CELL)))?.some(fn=>fn.river&&fn(x,z));
  /** Whether a bank, or a brook, runs within r of a point. */
  const bank=(x:number,z:number,r:number)=>{
    for(let i=Math.floor((x-r)/CELL);i<=(x+r)/CELL;i++)for(let j=Math.floor((z-r)/CELL);j<=(z+r)/CELL;j++){
      const own=lines.get(key(i,j));
      if(own)for(let k=0;k<own.length;k+=5){
        const u=own[k]!,v=own[k+1]!,dx=own[k+2]!-u,dz=own[k+3]!-v,reach=own[k+4]!+r;
        const t=Math.max(0,Math.min(1,((x-u)*dx+(z-v)*dz)/(dx*dx+dz*dz||1)));
        if((x-u-t*dx)**2+(z-v-t*dz)**2<=reach*reach)return true;
      }
    }
    return false;
  };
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
  return {hit,river,nearby,bank,samples};
}
/** Corners that banks may add to the ground of one piece of road, and triangles it may have with them. */
const BANK_CORNERS=16000,GROUND_FACES=58000;
export function bankGrid(tile:Bed,map:ReturnType<typeof outline>,distance:(x:number,z:number)=>number,mode:string,
  /** Whether a point lies where two road pieces meet. Both must cut the ground there alike, however long their own shores are. */
  joint:(x:number,z:number)=>boolean=()=>false){
  if(mode!=='c')return bankPass(tile,map,distance,mode);
  // A long shore gets a coarser bank instead of more corners.
  const room=Math.max(4000,Math.min(BANK_CORNERS,(GROUND_FACES-tile.mesh.indices.length/3)/2));
  for(const coarse of [1,1.2,1.45,1.8,2.4,3.2]){
    const made=shoreCut(tile,map,distance,joint,coarse,room);
    if(made!==undefined)return made;
  }
  return shoreCut(tile,map,distance,joint,4.5,room,false);
}
/** Cuts the ground at the banks. Only an edge that a bank or a brook can cross needs a corner of its own: open water is flat, and
 * dry ground has its shape already. */
function shoreCut(tile:Bed,map:ReturnType<typeof outline>,distance:(x:number,z:number)=>number,joint:(x:number,z:number)=>boolean,
  wanted:number,room:number,whole=true){
  return refine(tile,7,(x,z,len,_grade,ax,az,bx,bz)=>{
    if(len<=1.5||!map.bank(x,z,len*.5))return 0;
    const away=distance(x,z),coarse=wanted>1&&joint(x,z)?1:wanted;
    // From the road nobody sees two metres of bank at the foot of the valley.
    if(len<(away>180?6:away>60?3:1.5)*coarse)return 0;
    if(len<12*coarse){
      // The corner goes where the bank is. Both road pieces at a joint ask from the same end.
      const turned=ax>bx||ax===bx&&az>bz;
      if(turned)[ax,az,bx,bz]=[bx,bz,ax,az];
      const start=map.hit(ax,az);
      if(start!==map.hit(bx,bz)){
        let l=0,h=1;
        for(let i=0;i<9;i++){const t=(l+h)/2;if(map.hit(ax+(bx-ax)*t,az+(bz-az)*t)===start)l=t;else h=t;}
        // A bank that already has a corner is not cut out again and again.
        const t=start?l:h,side=Math.min(t,1-t);
        if(side>.08&&side*len>.4*coarse)return turned?1-t:t;
      }
      else if(map.hit(x,z)!==start)return .5;
    }
    return len>(away>180?12:away>60?7:4)*coarse?.5:0;
  },room,false,whole);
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
