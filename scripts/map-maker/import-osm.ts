import type {Props,XY} from './types.ts'
import {dist} from './geometry.ts'
function attrs(s:string){
 const a:Props={}
 for(const m of s.matchAll(/([\w:]+)\s*=\s*(['"])(.*?)\2/g))a[m[1]]=m[3].replaceAll('&amp;','&').replaceAll('&quot;','"').replaceAll('&apos;',"'")
 return a
}
export function elements(s:string):Props[]{
 if(!s.trimStart().startsWith('<'))return JSON.parse(s).elements
 return Array.from(s.matchAll(/<(node|way|relation)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/g),m=>{
 const body=m[3]??'',tags:Props={}
 for(const t of body.matchAll(/<tag\b([^>]*)>/g)){const a=attrs(t[1]);tags[a.k]=a.v}
 return {type:m[1],...attrs(m[2]),tags,nodes:Array.from(body.matchAll(/<nd\b([^>]*)>/g),n=>attrs(n[1]).ref)}
 })
}
export function osm(s:string,ref:string,from:XY,to:XY,project:(p:XY)=>XY){
 const list=elements(s),nodes=new Map<string,XY>(),unknown:string[]=[],layers:Record<string,Props[]>={roads:[]}
 const graph=new Map<string,string[]>()
 for(const e of list)if(e.type==='node')nodes.set(String(e.id),project([+e.lon,+e.lat]))
 for(const e of list){
 const t=e.tags??{}
 if(e.type==='relation'){unknown.push('relation '+e.id);continue}
 if(e.type==='node'&&!t.place)continue
 const ids:string[]=e.type==='node'?[String(e.id)]:(e.nodes??[]).map(String)
 const path=ids.map(id=>nodes.get(id)!)
 if(!path.length||path.some(p=>!p)){unknown.push('incomplete '+e.id);continue}
 if(t.highway&&t.ref?.split(/;\s*/).includes(ref)){
 for(let i=1;i<ids.length;i++)for(const [a,b] of [[ids[i-1],ids[i]],[ids[i],ids[i-1]]]){
 if(!graph.has(a))graph.set(a,[]);graph.get(a)!.push(b)
 }
 continue
 }
 const layer=t.highway?'streets':t.building?'buildings':t.railway?'railways':t.waterway||t.natural==='water'?'water':t.place?'places':t.landuse?'land-use':null
 if(!layer){unknown.push('unmapped '+e.id);continue}
 const type=path.length===1?'Point':ids[0]===ids.at(-1)&&!t.highway?'Polygon':'LineString'
 ;(layers[layer]??=[]).push({type:'Feature',properties:{...t,id:e.type+e.id,kind:t.highway??t.waterway??t.place,use:t.landuse??t.building,widthM:parseFloat(t.width)||undefined,population:Number(t.population)||undefined},geometry:{type,coordinates:type==='Polygon'?[path]:type==='Point'?path[0]:path}})
 }
 const snap=(p:XY)=>[...graph.keys()].reduce((a,b)=>dist(nodes.get(a)!,p)<dist(nodes.get(b)!,p)?a:b)
 if(!graph.size)throw Error('No road ref '+ref)
 const start=snap(project(from)),end=snap(project(to)),cost=new Map([[start,0]]),prev=new Map<string,string>(),open=new Set([start])
 while(open.size){
 const a=[...open].reduce((x,y)=>cost.get(x)!<cost.get(y)!?x:y);open.delete(a)
 if(a===end)break
 for(const b of graph.get(a)!){
 const c=cost.get(a)!+dist(nodes.get(a)!,nodes.get(b)!)
 if(c<(cost.get(b)??Infinity)){prev.set(b,a);cost.set(b,c);open.add(b)}
 }
 }
 if(!prev.has(end))throw Error('Choose distinct ends on a connected road')
 const path:XY[]=[]
 for(let a:string|undefined=end;a;a=prev.get(a))path.push(nodes.get(a)!)
 layers.roads.push({type:'Feature',properties:{id:'main',ref,class:'national'},geometry:{type:'LineString',coordinates:path.reverse()}})
 unknown.push('Selected shortest connected branch of '+ref+' without direction restrictions')
 return {layers,unknown,road:'main',licences:['© OpenStreetMap contributors, ODbL 1.0']}
}
