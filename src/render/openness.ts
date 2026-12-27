import type {RenderPartition} from './mesh-geometry'

/** A local horizon estimate. No dependence on solar direction or season. */
export function bakeSky(part:RenderPartition,grid:boolean,tile?:SkyGrid,anchor?:Point){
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
  const heights=tile??new SkyGrid(),base=anchor??{x:0,y:0,z:0}
  if(!tile)heights.include(p,base)
  for(let i=0;i<p.length;i+=3){
   blocked[i/3]=Math.max(blocked[i/3]*.6,heights.smoothBlockage(p[i]+base.x,p[i+1]+base.y,p[i+2]+base.z))
  }
 }
 for(let i=0;i<count;i++){
  const value=1-.26*blocked[i]
  colors[4*i]=value;colors[4*i+1]=value;colors[4*i+2]=value+.018*blocked[i]
 }
 return colors
}

interface Point {x:number;y:number;z:number}
/** Eight metre cells shared by all partitions and all local origins of one tile. */
export class SkyGrid {
 private heights=new Map<number,number>()
 private cell(x:number,z:number){return x*16777216+z}
 include(vertices:ArrayLike<number>,base:Point){
  for(let i=0;i<vertices.length;i+=3){
   const x=base.x+vertices[i],y=base.y+vertices[i+1],z=base.z+vertices[i+2]
   if(!Number.isFinite(x+y+z))continue
   const cell=this.cell(Math.floor(x/8),Math.floor(z/8))
   if(y>(this.heights.get(cell)??-Infinity))this.heights.set(cell,y)
  }
 }
 /** Rasterize projected triangles at cell centres and along vertical edges.
  * Keep the highest interpolated elevation even where no vertex touches the cell. */
 surface(p:ArrayLike<number>,indices:ArrayLike<number>,base:Point){
  this.include(p,base)
  const store=(x:number,z:number,y:number)=>{
   const key=this.cell(x,z)
   if(y>(this.heights.get(key)??-Infinity))this.heights.set(key,y)
  }
  for(let n=0;n<indices.length;n+=3){
   const a=indices[n]*3,b=indices[n+1]*3,c=indices[n+2]*3
   const x=(base.x+p[a])/8,z=(base.z+p[a+2])/8,y=base.y+p[a+1]
   const u=(p[b]-p[a])/8,v=(p[b+2]-p[a+2])/8,h=p[b+1]-p[a+1]
   const r=(p[c]-p[a])/8,s=(p[c+2]-p[a+2])/8,k=p[c+1]-p[a+1]
   const det=u*s-v*r
   if(!Number.isFinite(x+y+z+h+k+det))continue
   const span=Math.max(Math.abs(u),Math.abs(v),Math.abs(r),Math.abs(s))
   if(span>512)continue
   if(Math.abs(det)<1e-6){
    for(let edge=0;edge<3;edge++){
     const i=indices[n+edge]*3,j=indices[n+(edge+1)%3]*3
     const count=Math.ceil(Math.max(Math.abs(p[j]-p[i]),Math.abs(p[j+2]-p[i+2]))/4)
     for(let m=1;m<count;m++){
      const t=m/count
      store(Math.floor((base.x+p[i]+t*(p[j]-p[i]))/8),Math.floor((base.z+p[i+2]+t*(p[j+2]-p[i+2]))/8),base.y+p[i+1]+t*(p[j+1]-p[i+1]))
     }
    }
    continue
   }
   const endX=x+Math.max(0,u,r),endZ=z+Math.max(0,v,s)
   for(let i=Math.ceil(x+Math.min(0,u,r)-.5);i+.5<=endX;i++){
    for(let j=Math.ceil(z+Math.min(0,v,s)-.5);j+.5<=endZ;j++){
     const dx=i+.5-x,dz=j+.5-z,l=(dx*s-dz*r)/det,m=(dz*u-dx*v)/det
     if(l>=0&&m>=0&&l+m<=1)store(i,j,y+l*h+m*k)
    }
   }
  }
 }
 private neighbors:ReadonlyMap<number,number>[]=[]
 // Link direct neighbours only. Do not recursively inherit earlier tiles.
 join(other:SkyGrid){this.neighbors.push(other.heights)}
 detach(){this.neighbors.length=0}
 smoothBlockage(x:number,y:number,z:number){
  const a=Math.floor(x/8-.5)*8+4,b=Math.floor(z/8-.5)*8+4
  const u=(x-a)/8,v=(z-b)/8
  return (1-v)*((1-u)*this.blockage(a,y,b)+u*this.blockage(a+8,y,b))+
   v*((1-u)*this.blockage(a,y,b+8)+u*this.blockage(a+8,y,b+8))
 }
 blockage(x:number,y:number,z:number){
  const a=Math.floor(x/8),b=Math.floor(z/8)
  let sum=0
  for(let u=-1;u<=1;u++)for(let v=-1;v<=1;v++){
   const key=this.cell(a+u,b+v)
   let roof=this.heights.get(key)??y
   for(const grid of this.neighbors)roof=Math.max(roof,grid.get(key)??y)
   const rise=roof-y
   sum+=Math.max(0,Math.min(1,rise/8))
  }
  return sum/9
 }
}
