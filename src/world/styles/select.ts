import {look} from './active.ts'
import type {Region} from './highway-1.ts'
const bands = new Map(look?.bands.map(b=>[b.id,b]))
export function local(id:string){return bands.get(id)}
export function base(id:Region){return (bands.get(id)?.base??id) as Region}

// A band carries its mapped outline and a representative point on the road.
// Use the closest representative outside all outlines, including offshore.
export function atPlace(lon:number,lat?:number){
 if(!look)return
 let closest=look.bands[0],best=Infinity
 for(const band of look.bands){
  const ring=band.ring
  if(ring&&lat!=null){
   let inside=false
   for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const a=ring[i],b=ring[j]
    if((a[1]>lat)!==(b[1]>lat)&&lon<(b[0]-a[0])*(lat-a[1])/(b[1]-a[1])+a[0])inside=!inside
   }
   if(inside)return band
  }
  const d=(lon-(band.lon??look.lon))**2+(lat==null?0:(lat-(band.lat??look.lat))**2)
  if(d<best){best=d;closest=band}
 }
 return closest
}
