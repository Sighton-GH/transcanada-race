import { walls } from './generated/highway-walls';
import { roadside,strip } from './canyon';
import { linkPavementAt } from './road-links';
import type { MeshBuilder } from './interchanges';
import type { WorldRoute } from './route';

/** Fit to the actual slope, only on the recorded side. Check the midpoint
 * against a buffered link footprint large enough to cover the entire panel. */
export function buildWalls(route:WorldRoute,start:number,end:number,mesh:MeshBuilder,
  ground:(x:number,z:number)=>number|undefined) {
  for(const wall of walls[route.id]??[]){
    if(wall.to<=start || wall.from>=end) continue;
    for(let s=Math.max(start,wall.from);s<Math.min(end,wall.to);s+=5){
      const t=Math.min(s+5,end,wall.to), mid=(s+t)/2;
      const at=roadside(route,mid,wall.side);
      const [x,y,z]=at(1.5,0), probe=at(5,0), level=ground(probe[0],probe[2]);
      if(level===undefined || (wall.above?level-y:y-level)<1.2)continue;
      if(linkPavementAt(route,x,z,mid,5).length)continue;
      const height=Math.min(12,Math.abs(level-y));
      const a=roadside(route,s,wall.side), b=roadside(route,t,wall.side);
      const top=wall.above?height+.25:.1;
      strip(mesh,a,b,1.2,1.9,wall.above?-1:-height-1,top);
      strip(mesh,a,b,1.1,2,top,top+.2);
    }
  }
}
