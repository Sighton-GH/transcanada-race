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
