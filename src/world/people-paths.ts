import {streetAxis} from './street-detail';import {THINGS} from './land-classes';import {LAND_STEP_M} from './land-map';import {pack4} from '../trials/pack-4';
import {PEOPLE_SITES} from './generated/people-sites';
import {LAND,STREETS} from './land-classes';
import type {ThingsInput} from './land-things';
import {walk} from './land-wires';

const town=new Set<number>([LAND.residential,LAND.commercial,LAND.civic,LAND.lawn,LAND.farmyard]);
/** Short walks only. Check the full strip, in section coordinates, before handing the endpoints to the renderer. */
export function walkways(input:ThingsInput,crossings:number[]=[],cycles:number[]=[]){
 const {anchor,bounds:b,use,cells}=input,out:number[]=[];
 function tryPath(x:number,z:number,dx:number,dz:number,parking:boolean,crossing=0,site=false){
  if(out.length>=96||x<b.x0||x>b.x1||z<b.z0||z>b.z1)return;
  let first=0,last=0;
  const half=crossing||(parking?3:6);
  for(let i=-half;i<=half;i++){
   const a=x+i*dx,c=z+i*dz,kind=use.at(a,c);
   if(crossing){
    // Minor streets only, with a continuous urban verge on both sides.
    if(Math.abs(i)===half?!town.has(kind):kind!==LAND.street&&!town.has(kind))return;
    if(i===0&&kind!==LAND.street)return;
    }else if(site){
    if(kind===LAND.street||kind===LAND.rail||kind===LAND.water||kind===LAND.railyard)return;
   }else if(parking?kind!==LAND.parking:!town.has(kind))return;
   if(input.beyondVerge(a,c)<8||input.taken(a,c)||input.built(a,c)||!input.clearing(a,c,0,.6))return;
   const y=input.sampler.sampleHeight(a-anchor.x,c-anchor.z);
   if(y===undefined||i!==-half&&Math.abs(last-y)>.12)return;
   if(i===-half)first=y;
   last=y;
  }
  if(crossing)crossings.push(out.length/6);
  out.push(x-half*dx-anchor.x,first,z-half*dz-anchor.z,x+half*dx-anchor.x,last,z+half*dz-anchor.z);
 }
 // The optional OSM supplement only proposes a site. It never overrides
 // terrain, access or pavement clearance. Never invent a missing bridge deck.
 for(const [type,x,z,X,Z] of PEOPLE_SITES[input.routeId??'']??[]){
  const run=Math.hypot(X-x,Z-z),u=(x+X)/2,v=(z+Z)/2;
  if(u<b.x0||u>b.x1||v<b.z0||v>b.z1)continue;
  const across=input.toRoad(u,v),dx=run?(X-x)/run:across.z,dz=run?(Z-z)/run:-across.x;
  const index=out.length/6;
  if(type==='crossing')tryPath(u,v,across.x,across.z,false,8);
  else if(type==='cycleway'||type==='shoulder'){
   if(run<12)continue;
   tryPath(u,v,dx,dz,false,0,true);
   if(out.length>index*6)cycles.push(index);
  }else if(type==='footway'){
   // The approach to the mapped bridge is solid ground.
   tryPath(x-dx*7,z-dz*7,dx,dz,false,0,true);
  }else tryPath(u,v,dx,dz,true,0,true);
 }
 if(pack4.streets==="a")for(const c of cells)for(const [k,u,v] of c.data.things)if(k===THINGS.crossing||k===THINGS.signal){const a=streetAxis(input,c.x+u*LAND_STEP_M,c.z+v*LAND_STEP_M);if(a)tryPath(a.x,a.z,a.nx,a.nz,false,Math.ceil(a.half+5));}
 for(const cell of cells)cell.streets.forEach((street,i)=>{
  if(cell.data.streets[i]![0]!==STREETS.minor||street.x1<b.x0||street.x0>b.x1||street.z1<b.z0||street.z0>b.z1)return;
  for(const p of walk(street,62,19)){
   if(p.n%5===0&&street.half<=4&&input.beyondVerge(p.x,p.z)>22){
    tryPath(p.x,p.z,p.dz,-p.dx,false,Math.ceil(street.half+5));
   }
   const off=(p.n%2?1:-1)*(street.half+2);
   tryPath(p.x+off*p.dz,p.z-off*p.dx,p.dx,p.dz,false);
   if(out.length>=72)break;
  }
 });
 // Between parking rows, whose centres are 8.6 metres apart.
 for(let a=Math.ceil(b.x0/8.6);a*8.6<b.x1&&out.length<96;a++)for(let k=Math.ceil(b.z0/18);k*18<b.z1&&out.length<96;k++){
  if((a+3*k)%5===0&&use.at(a*8.6,k*18)===LAND.parking)tryPath(a*8.6,k*18,0,1,true);
 }
 return Float32Array.from(out);
}
