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
