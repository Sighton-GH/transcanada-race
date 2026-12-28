// A moving window over the height field. Sample only when crossing a grid line.
// Four directional horizons per probe are reduced to a sky visibility factor.
export class ValleyProbes {
 private grid=new Float32Array(9)
 private x=NaN
 private z=NaN
 sample(lat:number,lon:number,height:(lat:number,lon:number)=>number|null){
  const x=lon*600,z=lat*900,i=Math.floor(x),j=Math.floor(z)
  if(i!==this.x||j!==this.z){
   this.x=i;this.z=j
   for(let m=0;m<9;m++){
    const a=(j+Math.floor(m/3))/900,b=(i+m%3)/600,h=height(a,b)
    let blocked=0
    if(h!==null)for(let k=0;k<4;k++){
     const d=k*Math.PI/2
     let slope=0
     for(let r=1;r<=8;r*=2){
      const y=height(a+r*Math.sin(d)/900,b+r*Math.cos(d)/600)
      if(y!==null)slope=Math.max(slope,(y-h)/(124*r))
     }
     blocked+=slope/Math.hypot(1,slope)
    }
    this.grid[m]=1-blocked*.25
   }
  }
  const u=x-i,v=z-j,g=this.grid
  return (g[0]*(1-u)+g[1]*u)*(1-v)+(g[3]*(1-u)+g[4]*u)*v
 }
}
export const dawnMist=(sun:number,altitude:number)=>.00032*Math.exp(-((sun-.065)**2)/.009-Math.max(0,altitude)/550)

// Eight by eight window of world-locked 32 m cells. Keep integer sums so
// unloading a tile removes exactly its own contribution at a shared edge.
export const probeKey=(x:number,z:number)=>Math.floor(x/32)*1048576+Math.floor(z/32)
export class CanopyProbes {
 private cells=new Map<number,number>()
 private tiles=new Map<string,Map<number,number>>()
 version=0
 add(id:string,forest:Float32Array){
  this.remove(id)
  const tile=new Map<number,number>()
  for(let i=0;i+4<forest.length;i+=5){
   const key=probeKey(forest[i],forest[i+2]),h=Math.round(Math.max(0,forest[i+3]))
   tile.set(key,(tile.get(key)??0)+h)
  }
  this.tiles.set(id,tile)
  for(const [key,h] of tile)this.cells.set(key,(this.cells.get(key)??0)+h)
  this.version++
 }
 remove(id:string){
  const tile=this.tiles.get(id)
  if(!tile)return
  for(const [key,h] of tile){
   const left=(this.cells.get(key)??0)-h
   if(left>0)this.cells.set(key,left)
   else this.cells.delete(key)
  }
  this.tiles.delete(id);this.version++
 }
 openness(x:number,z:number){
  return .26+.74*Math.exp(-(this.cells.get(probeKey(x,z))??0)/210)
 }
}

/** Incidence on the slope from two centred 16 m elevation differences.
 * Divide by the level-ground reference only where the sun is high enough. */
export function slopeGain(dx:number,dz:number,sx:number,sy:number,sz:number){
 const up=Math.max(0,sy)
 const incidence=Math.max(0,(16*sy-dx*sx-dz*sz)/Math.hypot(16,dx,dz))
 return Math.min(1.85,(.22+incidence)/(.22+up))
}
export function diffuseReflectance(display:number){
 return .025+.72*Math.min(1,Math.max(0,display))**2.2
}

interface SurfaceSum {x:number;y:number;z:number;height:number;count:number}
interface TintSource {version:number;colourAt(x:number,y:number,z:number):readonly number[]|null}
/** Area-weighted normals keep the same response when a bank is subdivided.
 * Store per-install contributions so overlapping tiles can leave in any order. */
export class TerrainIrradiance {
 private cells=new Map<number,SurfaceSum>()
 version=0
 private sum(map:Map<number,SurfaceSum>,key:number){
  let v=map.get(key)
  if(!v){v={x:0,y:0,z:0,height:0,count:0};map.set(key,v)}
  return v
 }
 install(p:Float32Array,indices:Uint32Array,anchor:{x:number;y:number;z:number}){
  const tile=new Map<number,SurfaceSum>()
  for(let i=0;i+2<indices.length;i+=3){
   const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3
   const ux=p[b]-p[a],uy=p[b+1]-p[a+1],uz=p[b+2]-p[a+2]
   const vx=p[c]-p[a],vy=p[c+1]-p[a+1],vz=p[c+2]-p[a+2]
   const ny=uz*vx-ux*vz,sign=Math.sign(ny)
   if(!sign)continue
   const x=anchor.x+(p[a]+p[b]+p[c])/3,z=anchor.z+(p[a+2]+p[b+2]+p[c+2])/3
   const q=this.sum(tile,probeKey(x,z))
   q.x+=sign*(uy*vz-uz*vy);q.y+=Math.abs(ny);q.z+=sign*(ux*vy-uy*vx)
   q.height+=(anchor.y+(p[a+1]+p[b+1]+p[c+1])/3)*Math.abs(ny);q.count++
  }
  const merge=(factor:number)=>{
   for(const [key,q] of tile){
    const s=this.sum(this.cells,key)
    s.x+=q.x*factor;s.y+=q.y*factor;s.z+=q.z*factor;s.height+=q.height*factor;s.count+=q.count*factor
    if(!s.count)this.cells.delete(key)
   }
   this.version++
  }
  merge(1)
  return ()=>{merge(-1);tile.clear()}
 }
 paint(out:Float32Array,at:number,x:number,z:number,land:TintSource|null,sun:{x:number;y:number;z:number}){
  const q=this.cells.get(probeKey(x,z))
  if(!q||q.y<.001)return
  const gain=slopeGain(-16*q.x/q.y,-16*q.z/q.y,sun.x,sun.y,sun.z)
  const rgb=land?.colourAt(x,q.height/q.y,z)
  for(let k=0;k<3;k++){
   const base=out[at+k]
   out[at+k]=gain*(rgb?.length===3 ? .25*base+.75*diffuseReflectance(rgb[k]):base)
  }
 }
}

// Grid-free alternative. Reuse one terrain tangent until the car travels
// four metres. Re-evaluate incidence when the sun moves, even when parked.
export class GroundReturn {
 private x=Infinity
 private z=Infinity
 private dx=0
 private dz=0
 private colourVersion=-1
 private tint=[.13,.125,.085]
 readonly rgb:[number,number,number]=[0,0,0]
 update(p:{x:number;y:number;z:number},lat:number,lon:number,land:TintSource|null,height:(lat:number,lon:number)=>number|null,
  sun:{x:number;y:number;z:number},sky:readonly number[],beam:readonly number[],base:readonly number[],dt:number){
  const distance=Math.hypot(this.x-p.x,this.z-p.z)
  if(distance>=4||this.colourVersion!==(land?.version??0)){
   const north=8/111132,east=north/Math.max(.2,Math.cos(lat*Math.PI/180))
   const a=height(lat,lon-east),b=height(lat,lon+east),c=height(lat-north,lon),d=height(lat+north,lon)
   this.dx=a===null||b===null?0:b-a;this.dz=c===null||d===null?0:d-c
   this.x=p.x;this.z=p.z;this.colourVersion=land?.version??0
   const colour=land?.colourAt(p.x,p.y,p.z)
   for(let i=0;i<3;i++)this.tint[i]=colour?diffuseReflectance(colour[i]):i===2?.085:.13
  }
  const gain=slopeGain(this.dx,this.dz,sun.x,sun.y,sun.z)
  const alpha=distance>45||dt<0?1:1-Math.exp(-dt*6)
  for(let i=0;i<3;i++){
   const bounced=this.tint[i]*(sky[i]+beam[i]*Math.max(0,sun.y)*gain)
   this.rgb[i]+=alpha*(base[i]*.23+bounced*.77-this.rgb[i])
  }
  return this.rgb
 }
}
