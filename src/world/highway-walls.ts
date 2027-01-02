import { walls } from './generated/active-inventory';
import { roadside,strip } from './canyon';
import { highwaySide,linkPavementAt } from './road-links';
import type { MeshBuilder } from './interchanges';
import type { WorldRoute } from './route';

/** The independently mapped west carriageway can be several metres above
 * or below the eastbound centreline. Fit its observed roadside wall to
 * the same pavement-edge elevation used by the other highway surfaces.
 * Keep the wall's existing horizontal offset and the other sides unchanged. */
function wallRoadside(route:WorldRoute,s:number,side:number){
  const at=roadside(route,s,side);
  if(side>=0||!route.hasOppositeCarriageway(s))return at;
  const shift=highwaySide(route,s,-1).height-at(0,0)[1];
  return (d:number,h:number)=>at(d,h+shift);
}

/** Fit to the actual slope, only on the recorded side. Check the midpoint
 * against a buffered link footprint large enough to cover the entire panel. */
export function buildWalls(route:WorldRoute,start:number,end:number,mesh:MeshBuilder,
  ground:(x:number,z:number)=>number|undefined) {
  for(const wall of walls[route.id]??[]){
    if(wall.to<=start || wall.from>=end) continue;
    for(let s=Math.max(start,wall.from);s<Math.min(end,wall.to);s+=5){
      const t=Math.min(s+5,end,wall.to), mid=(s+t)/2;
      const at=wallRoadside(route,mid,wall.side);
      const [x,y,z]=at(1.5,0), probe=at(5,0), level=ground(probe[0],probe[2]);
      if(level===undefined || (wall.above?level-y:y-level)<1.2)continue;
      if(linkPavementAt(route,x,z,mid,5).length)continue;
      const height=Math.min(12,Math.abs(level-y));
      const a=wallRoadside(route,s,wall.side), b=wallRoadside(route,t,wall.side);
      const tie=(f:typeof a)=>{
        const p=f(5,0),h=ground(p[0],p[2]);
        return h===undefined?height:Math.max(1.2,Math.min(12,h-p[1]));
      };
      const slope=(f:typeof a)=>{
        if(!wall.above)return f;
        const shift=tie(f)-height;
        return (d:number,h:number)=>f(d,h>0?h+shift:h);
      };
      const first=slope(a),last=slope(b);
      const top=wall.above?height+.25:.1;
      strip(mesh,first,last,1.2,1.9,wall.above?-1:-height-1,top);
      strip(mesh,first,last,1.1,2,top,top+.2);
      const base=wall.above?-1:-height-1;
      strip(mesh,first,last,1,2.35,base-.32,base+.24);
      const joint=wallRoadside(route,Math.min(t,s+.085),wall.side);
      strip(mesh,first,slope(joint),1.145,1.21,base,top);
      if(wall.above&&height>4){
        // A supported catch fence over tall cuts. Tie the net back to the cap.
        strip(mesh,first,slope(joint),1.33,1.45,top+.16,top+2.6);
        const terminal=wallRoadside(route,Math.max(s,t-.085),wall.side);
        strip(mesh,slope(terminal),last,1.33,1.45,top+.16,top+2.6);
        strip(mesh,first,last,1.325,1.46,top+2.52,top+2.62);
        for(let k=1;k<=6;k++)strip(mesh,first,last,1.37,1.405,top+.16+k*.39,top+.195+k*.39);
        for(let u=s+.5;u<t;u+=.5)
          strip(mesh,slope(wallRoadside(route,u,wall.side)),slope(wallRoadside(route,Math.min(t,u+.034),wall.side)),1.37,1.405,top+.17,top+2.53);
      }
    }
  }
}
