import { westboundAt } from '../../world/westbound'
import { crossSection } from '../../world/carriageway'
import type {WorldRoute} from '../../world/route'
type Stations=Pick<WorldRoute,'stationAt'|'stationFrom'|'stationCount'|'stationStructure'>&Partial<Pick<WorldRoute,'addedBridges'|'sample'|'bridgeBoundaryStations'|'mappedBridgeAt'>>
export function expansionStations(route:Stations,centre:number){
 const ends=new Set<number>()
 // A route laid out by its line alone knows no stations, and so no bridges.
 if(!(route.stationCount>1))return []
 const changed=(s:number)=>!route.sample||((route.sample(s-.01).structure==='bridge')!==(route.sample(s+.01).structure==='bridge'))
 const spans=route.addedBridges??[]
 for(let i=Math.max(1,route.stationFrom(centre-150));i<route.stationCount;i++){
  const s=route.stationAt(i)
  if(s>centre+150)break
  if((route.stationStructure(i)==='bridge')!==(route.stationStructure(i-1)==='bridge')){
   // A mapped addition can extend this raw deck without a new joint.
   if((!spans.some(([a,b])=>s>=a-.01&&s<=b+.01)&&!route.mappedBridgeAt?.(s))||changed(s))ends.add(s)
  }
 }
 // Some mapped underpasses add bridges between the original source knots.
 // The actual span endpoints, not rounded station positions, are their joints.
 for(const [from,to] of spans)for(const s of [from,to])if(Math.abs(s-centre)<=150&&changed(s)&&!route.mappedBridgeAt?.(s))ends.add(s)
 for(const s of route.bridgeBoundaryStations?.(centre-150,centre+150)??[])ends.add(s)
 return [...ends].sort((a,b)=>Math.abs(a-centre)-Math.abs(b-centre)).slice(0,2)
}
type Joint=[number,number,number,number]
export class BridgeJoints {
 readonly a:Joint=[0,0,0,0]
 readonly b:Joint=[0,0,0,0]
 readonly c:Joint=[0,0,0,0]
 readonly d:Joint=[0,0,0,0]
 readonly widths:Joint=[10,10,10,10]
 /** Goes up when a joint has another place; 0 while there never was one, so that nothing need be sent. */
 version=0
 private cell=NaN
 private ends:({x:number;z:number;heading:number;width:number;precise:boolean}|undefined)[]=[]
 private lastRoute?:WorldRoute
 update(route:WorldRoute,s:number,origin:{x:number;z:number}){
  const cell=Math.round(s/12)
  if(cell!==this.cell||route!==this.lastRoute){
   this.cell=cell;this.lastRoute=route
   this.ends=expansionStations(route,cell*12).map(at=>({...route.sample(at),precise:!!route.mappedBridgeAt?.(at)}))
   while(this.ends.length<2)this.ends.push(undefined)
   const west=(route.bridgeBoundaryStations?.(cell*12-150,cell*12+150,'west')??[]).sort((a,b)=>Math.abs(a-cell*12)-Math.abs(b-cell*12)).slice(0,2)
   for(const s of west){const p=westboundAt(route,s);this.ends.push(p?{...p,precise:true}:undefined)}
  }
  for(let i=0;i<4;i++){
   const p=this.ends[i],v=[this.a,this.b,this.c,this.d][i]!
   const c=p?.precise?crossSection(p.width):undefined,width=c?Math.max(Math.abs(c.pavedLeftM),Math.abs(c.pavedRightM))+.25:10
   if(this.widths[i]!==width){this.widths[i]=width;this.version++}
   const x=p?p.x-origin.x:0,z=p?p.z-origin.z:0,sin=p?Math.sin(p.heading):0,cos=p?Math.cos(p.heading):0
   if(v[0]===x&&v[1]===z&&v[2]===sin&&v[3]===cos)continue
   v[0]=x;v[1]=z;v[2]=sin;v[3]=cos;this.version++
  }
 }
}
