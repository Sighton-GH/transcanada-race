import {LAND,STREETS} from './land-classes';
import type {ThingsInput} from './land-things';
import {walk} from './land-wires';

const town=new Set<number>([LAND.residential,LAND.commercial,LAND.civic,LAND.lawn,LAND.farmyard]);
/** Short walks only. Check the full strip, in section coordinates, before handing the endpoints to the renderer. */
export function walkways(input:ThingsInput){
 const {anchor,bounds:b,use,cells}=input,out:number[]=[];
 function tryPath(x:number,z:number,dx:number,dz:number,parking:boolean){
  if(out.length>=96||x<b.x0||x>b.x1||z<b.z0||z>b.z1)return;
  let first=0,last=0;
  const half=parking?3:6;
  for(let i=-half;i<=half;i++){
   const a=x+i*dx,c=z+i*dz,kind=use.at(a,c);
   if(parking?kind!==LAND.parking:!town.has(kind))return;
   if(input.beyondVerge(a,c)<8||input.taken(a,c)||input.built(a,c)||!input.clearing(a,c,0,.6))return;
   const y=input.sampler.sampleHeight(a-anchor.x,c-anchor.z);
   if(y===undefined||i!==-half&&Math.abs(last-y)>.12)return;
   if(i===-half)first=y;
   last=y;
  }
  out.push(x-half*dx-anchor.x,first,z-half*dz-anchor.z,x+half*dx-anchor.x,last,z+half*dz-anchor.z);
 }
 for(const cell of cells)cell.streets.forEach((street,i)=>{
  if(cell.data.streets[i]![0]!==STREETS.minor||street.x1<b.x0||street.x0>b.x1||street.z1<b.z0||street.z0>b.z1)return;
  for(const p of walk(street,62,19)){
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
