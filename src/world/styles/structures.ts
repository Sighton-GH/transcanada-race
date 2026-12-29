import {look} from './active'
import {frameAt,type MeshBuilder,type Vec} from '../interchanges'
import type {WorldRoute} from '../route'
import {member} from '../river-spans'

// Panel ownership is half open. The same frame serves both adjoining tiles.
export function buildPanels(route:WorldRoute,start:number,end:number,concrete:MeshBuilder,steel:MeshBuilder){
 const panels=look?.panels?.[route.id]
 if(!panels)return
 for(const {s,t,k,n,width:w,left,right,kind,rock} of panels){
  if(s<start||s>=end)continue
  const a=frameAt(route,s),b=frameAt(route,t)
  function at(f:typeof a,d:number,h:number):Vec{return [f.x+d*f.nx,f.y+h,f.z+d*f.nz]}
  if(kind==='culvert'){
   for(const f of [a,b])member(concrete,at(f,-w-2,-1.6),at(f,w+2,-1.6),.55)
   continue
  }
  if(kind==='tunnel'){
   for(const f of [a,b]){
    if(f===a?k!==0:k!==n-1)continue
    for(const side of [-w,w])member(concrete,at(f,side,-2),at(f,side,6.8),1)
    member(concrete,at(f,-w-.5,6.8),at(f,w+.5,6.8),1)
   }
   continue
  }
  for(const side of [-1,1]){
   const d=w*side,h=side<0?left:right
   if(kind==='wall'){
    if(h<0)member(rock?concrete:steel,at(a,d,-.14),at(b,d,-.14),.23)
    if(h<4)continue
   }
   const A=at(a,d,-.65),B=at(b,d,-.65)
   member(concrete,A,B,kind==='slab'?.42:.85)
   if(h>2&&k%4===0&&['wall','girder'].includes(kind))member(concrete,A,at(a,d,-h-1),1.2)
   if(kind==='arch'||kind==='truss'){
    const rise=(i:number)=>kind==='arch'?Math.sin(Math.PI*i/n)*14:9
    const C=at(a,d,rise(k)),D=at(b,d,rise(k+1))
    member(steel,C,D,.64);member(steel,A,C,.32)
    if(kind==='truss')member(steel,k%2?A:C,k%2?D:B,.38)
    if(k===n-1)member(steel,B,D,.32)
   }
   if(kind==='cable-stayed'){
    const tower=Math.round(n*(k<n/2?.24:.76)),f=frameAt(route,Math.max(0,Math.min(route.length,s+(tower-k)*(t-s))))
    const top=at(f,d,Math.min(85,n*1.3))
    if(k===tower)member(concrete,A,top,1.8)
    else if(k%2===0)member(steel,A,top,.15)
   }
  }
 }
}
