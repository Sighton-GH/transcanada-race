import type {MinimapMarker} from './minimap'

/** The map consumes one frame synchronously. Keep the high-water storage separate
 * from the visible list so a car leaving the race cannot linger on screen. */
export class MapMarkers {
 private pool:MinimapMarker[]=[]
 readonly visible:MinimapMarker[]=[]
 reset(){this.visible.length=0}
 add(lon:number,lat:number,kind:MinimapMarker['kind'],colour?:string){
  const i=this.visible.length
  const marker=this.pool[i]??(this.pool[i]={lon,lat,kind})
  marker.lon=lon;marker.lat=lat;marker.kind=kind
  if(colour===undefined){if(marker.colour!==undefined)delete marker.colour}
  else marker.colour=colour
  this.visible.push(marker)
 }
}
