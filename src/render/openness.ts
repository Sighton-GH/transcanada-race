import type {RenderPartition} from './mesh-geometry'

/** A local horizon estimate. No dependence on solar direction or season. */
export function bakeSky(part:RenderPartition,grid:boolean){
 const {positions:p,indices}=part,count=p.length/3
 const colors=new Float32Array(count*4).fill(1)
 const blocked=new Float32Array(count)
 function edge(a:number,b:number){
  const i=a*3,j=b*3,dy=p[j+1]-p[i+1]
  if(dy<=0)return
  const d=Math.hypot(p[j]-p[i],dy,p[j+2]-p[i+2])
  blocked[a]=Math.max(blocked[a],dy/d*Math.min(1,16/d))
 }
 for(let i=0;i<indices.length;i+=3){
  const a=indices[i],b=indices[i+1],c=indices[i+2]
  edge(a,b);edge(b,a);edge(b,c);edge(c,b);edge(a,c);edge(c,a)
 }
 if(grid){
  // Eight metre cells, with a one-cell halo. Keep the highest occluder.
  const heights=new Map<string,number>()
  const key=(x:number,z:number)=>x+','+z
  for(let i=0;i<p.length;i+=3){
   const id=key(Math.floor(p[i]/8),Math.floor(p[i+2]/8))
   heights.set(id,Math.max(heights.get(id)??-Infinity,p[i+1]))
  }
  for(let i=0;i<p.length;i+=3){
   const x=Math.floor(p[i]/8),z=Math.floor(p[i+2]/8)
   let sum=0
   for(let u=-1;u<=1;u++)for(let v=-1;v<=1;v++){
    const rise=(heights.get(key(x+u,z+v))??p[i+1])-p[i+1]
    sum+=Math.max(0,Math.min(1,rise/8))
   }
   blocked[i/3]=Math.max(blocked[i/3]*.6,sum/9)
  }
 }
 for(let i=0;i<count;i++){
  const value=1-.26*blocked[i]
  colors[4*i]=value;colors[4*i+1]=value;colors[4*i+2]=value+.018*blocked[i]
 }
 return colors
}
