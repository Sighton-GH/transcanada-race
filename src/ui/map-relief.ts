import {LocalFrame} from '../world/geodesy'
import type {TerrainGrid} from '../world/terrain'
import type {MapPlane} from './minimap-data'

export function hillLight(eastSlope:number,northSlope:number){
 return Math.tanh((eastSlope-northSlope)*2.8)
}
// North-up jump map only. Leave unmapped ground transparent.
export class MapRelief {
 private readonly frame:LocalFrame
 private readonly raster=document.createElement('canvas')
 private readonly side=96
 private readonly heights=new Float32Array(this.side**2)
 constructor(private grid:TerrainGrid){
  this.frame=new LocalFrame(grid.data.origin)
  this.raster.width=this.raster.height=this.side
 }
 draw(ctx:CanvasRenderingContext2D,plane:MapPlane,x:number,y:number,w:number,h:number){
  const n=this.side,z=this.heights,dx=w/n,dy=h/n
  const raster=this.raster.getContext('2d')
  if(!raster)return
  const image=raster.createImageData(n,n)
  for(let j=0;j<n;j++){
   const lat=plane.lat(y-(j+.5)*dy)
   for(let i=0;i<n;i++){
    const lon=plane.lon0+(x+(i+.5)*dx)/plane.kx
    const p=this.frame.toLocal({lon,lat,height:0})
    const elevation=this.grid.sampleHeight(p.x,p.z)
    z[j*n+i]=elevation===undefined?NaN:elevation-p.y
   }
  }
  for(let j=1;j<n-1;j++)for(let i=1;i<n-1;i++){
   const k=j*n+i,light=hillLight((z[k+1]-z[k-1])/(2*dx),(z[k-n]-z[k+n])/(2*dy))
   if(!Number.isFinite(light)||!Number.isFinite(z[k]))continue
   const snow=Math.max(0,Math.min(1,(z[k]-700)/1400))
   image.data[4*k]=63+96*light+102*snow
   image.data[4*k+1]=103+93*light+68*snow
   image.data[4*k+2]=91+86*light+86*snow
   image.data[4*k+3]=110
  }
  raster.putImageData(image,0,0)
  ctx.save();ctx.translate(x,y);ctx.scale(1,-1);ctx.drawImage(this.raster,0,0,w,h);ctx.restore()
 }
}
