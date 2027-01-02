import {LAND} from './land-classes';
import type {LandUse} from './land-use';
import {refine,type Bed} from './refine-ground';

export function insideWater(e:Float64Array,x:number,z:number){
  let odd=false,incomplete=false;
  for(let j=0;j<e.length;j+=4)if((e[j+1]>z)!==(e[j+3]>z)){
    incomplete=!incomplete;
    if(x<e[j]+(z-e[j+1])*(e[j+2]-e[j])/(e[j+3]-e[j+1]))odd=!odd;
  }
  // Land-map's painter and filledArea both skip a scanline with a
  // missing bank. The exact water sheet must too: an unpaired crossing
  // otherwise floods the whole dry side of a partial OSM multipolygon.
  // Closed outer rings and holes have even total crossings, so their
  // ordinary even-odd classification is unchanged.
  return odd&&!incomplete;
}
type Hit=((x:number,z:number)=>boolean)&{river?:boolean};
/** A mapped sheet of water this long and, on average, this wide is a river or a lake: never a pond on a terrace beside one, nor a creek
 * that is mapped by its banks. */
const RIVER_M=250,RIVER_WIDE_M=12;
/** A land cell's shapes run on this far past its rim. One cut off there goes on in the next cell, however little of it lies here. */
const PAD_M=32,LAND_CELL_M=4096;
const atRim=(v:number)=>Math.abs(Math.abs(v-LAND_CELL_M*Math.round(v/LAND_CELL_M))-PAD_M)<.6;
const CELL=32,key=(i:number,j:number)=>i*1048576+j;
/** Square metres inside an outline by the even-odd rule, from a row every few metres: its banks may be mapped in parts that run
 * either way, so the usual sum along a ring says nothing. */
function filledArea(a:{z0:number;z1:number},rows:ReadonlyMap<number,readonly number[]>){
  const step=Math.max(2,Math.min(CELL/4,(a.z1-a.z0)/12)),cuts:number[]=[];let sum=0;
  for(let z=a.z0+step/2;z<a.z1;z+=step){
    const row=rows.get(Math.floor(z/CELL));if(!row)continue;
    cuts.length=0;
    for(let k=0;k<row.length;k+=4)if((row[k+1]!>z)!==(row[k+3]!>z))cuts.push(row[k]!+(row[k+2]!-row[k]!)*(z-row[k+1]!)/(row[k+3]!-row[k+1]!));
    if(cuts.length%2)continue; // an outline with a part missing
    cuts.sort((p,q)=>p-q);
    for(let k=0;k<cuts.length;k+=2)sum+=cuts[k+1]!-cuts[k]!;
  }
  return sum*step;
}
/** The mapped water as it is drawn on the map: lakes and rivers by their banks, brooks by their middle and width. */
export function outline(use:LandUse){
  const grid=new Map<number,Hit[]>(),
    /** Banks and middles by square: x and z of both ends, and half the width (0 for a bank). */
    lines=new Map<number,number[]>(),
    /** The banks of rivers and lakes alone. */
    shores=new Map<number,number[]>();
  function add(x0:number,z0:number,x1:number,z1:number,hit:(j:number)=>Hit|undefined){
    for(let j=Math.floor(z0/CELL);j<=z1/CELL;j++){
      const own=hit(j);
      if(own)for(let i=Math.floor(x0/CELL);i<=x1/CELL;i++){
        const k=key(i,j),old=grid.get(k);
        if(old)old.push(own);else grid.set(k,[own]);
      }
    }
  }
  function line(ax:number,az:number,bx:number,bz:number,half:number,into=lines){
    for(let i=Math.floor((Math.min(ax,bx)-half)/CELL);i<=(Math.max(ax,bx)+half)/CELL;i++)
      for(let j=Math.floor((Math.min(az,bz)-half)/CELL);j<=(Math.max(az,bz)+half)/CELL;j++){
        const k=key(i,j),old=into.get(k);
        if(old)old.push(ax,az,bx,bz,half);else into.set(k,[ax,az,bx,bz,half]);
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
      let round=0;
      // What runs along the cell's rim is no bank.
      for(let k=0;k<e.length;k+=4)if(!(e[k]===e[k+2]&&atRim(e[k])||e[k+1]===e[k+3]&&atRim(e[k+1])))round+=Math.hypot(e[k+2]-e[k],e[k+3]-e[k+1]);
      const river=(Math.max(a.x1-a.x0,a.z1-a.z0)>=RIVER_M||[a.x0,a.x1,a.z0,a.z1].some(atRim))&&filledArea(a,rows)*2/round>=RIVER_WIDE_M;
      if(river)for(let k=0;k<e.length;k+=4)line(e[k],e[k+1],e[k+2],e[k+3],0,shores);
      add(a.x0,a.z0,a.x1,a.z1,j=>{
        const row=rows.get(j);if(!row)return;
        const own=Float64Array.from(row),hit:Hit=(x,z)=>insideWater(own,x,z);
        hit.river=river;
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
  /** Metres to the bank of a river or a lake, where it is nearer than `limit`. */
  const shore=(x:number,z:number,limit:number)=>{
    let best=limit*limit;
    for(let i=Math.floor((x-limit)/CELL);i<=(x+limit)/CELL;i++)for(let j=Math.floor((z-limit)/CELL);j<=(z+limit)/CELL;j++){
      const own=shores.get(key(i,j));
      if(own)for(let k=0;k<own.length;k+=5){
        const u=own[k]!,v=own[k+1]!,dx=own[k+2]!-u,dz=own[k+3]!-v;
        const t=Math.max(0,Math.min(1,((x-u)*dx+(z-v)*dz)/(dx*dx+dz*dz||1)));
        best=Math.min(best,(x-u-t*dx)**2+(z-v-t*dz)**2);
      }
    }
    return best<limit*limit?Math.sqrt(best):undefined;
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
  return {hit,river,nearby,bank,shore,samples};
}
/** Corners that banks may add to the ground of one piece of road, and triangles it may have with them. */
const BANK_CORNERS=16000,GROUND_FACES=58000;
export function bankGrid(tile:Bed,map:ReturnType<typeof outline>,distance:(x:number,z:number)=>number,
  /** Whether a point lies where two road pieces meet. Both must cut the ground there alike, however long their own shores are. */
  joint:(x:number,z:number)=>boolean=()=>false,
  /** Checked narrow waterways below mapped bridges require a finer shoreline. */
  detail?:(x:number,z:number)=>boolean){
  // A long shore gets a coarser bank instead of more corners.
  const room=Math.max(4000,Math.min(BANK_CORNERS,(GROUND_FACES-tile.mesh.indices.length/3)/2));
  const edges=shoreEdges(tile,map,distance);
  for(const [coarse,each] of COARSER){
    // Not even tried where it can't be expected to fit: every try costs as much as the cut itself.
    if(edges*each>room)continue;
    const made=shoreCut(tile,map,distance,joint,detail,coarse,room);
    if(made!==undefined)return made;
  }
  return shoreCut(tile,map,distance,joint,detail,4.5,room,false);
}
/** How much coarser a long shore may be cut, and the corners it then takes for every length of `shoreEdges` (measured over 24 pieces of the highway). */
const COARSER=[[1,1.65],[1.2,1.38],[1.45,1.1],[1.8,.9],[2.4,.68],[3.2,.42]] as const;
/** How much there is to cut: the ground's edges at a bank, each counted by how many of the wanted lengths it is. */
function shoreEdges(tile:Bed,map:ReturnType<typeof outline>,distance:(x:number,z:number)=>number){
  const {positions:p,indices:f}=tile.mesh,o=tile.anchor;
  let sum=0;
  for(let i=0;i<f.length;i++){
    const a=f[i]!*3,b=f[i%3===2?i-2:i+1]!*3;
    // Every inner edge comes twice, once each way round.
    if(a>b)continue;
    const x=(p[a]!+p[b]!)/2+o.x,z=(p[a+2]!+p[b+2]!)/2+o.z,len=Math.hypot(p[a]!-p[b]!,p[a+2]!-p[b+2]!);
    if(len<=1.5||!map.bank(x,z,len*.5))continue;
    const away=distance(x,z);
    sum+=len/(away>180?12:away>60?7:4);
  }
  return sum;
}
/** Cuts the ground at the banks. Only an edge that a bank or a brook can cross needs a corner of its own: open water is flat, and
 * dry ground has its shape already. */
function shoreCut(tile:Bed,map:ReturnType<typeof outline>,distance:(x:number,z:number)=>number,joint:(x:number,z:number)=>boolean,
  detail:((x:number,z:number)=>boolean)|undefined,wanted:number,room:number,whole=true){
  return refine(tile,7,(x,z,len,_grade,ax,az,bx,bz)=>{
    if(len<=(detail ? .75 : 1.5)||!map.bank(x,z,len*.5))return 0;
    const fine=detail?.(x,z)??false;if(!fine&&len<=1.5)return 0;
    const away=distance(x,z),coarse=fine ? .5 : wanted>1&&joint(x,z)?1:wanted;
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
