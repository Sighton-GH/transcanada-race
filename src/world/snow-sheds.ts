import {pack4} from '../trials/pack-4';
import type { MeshBuilder } from './interchanges';
import type { WorldRoute } from './route';
import { passRoute, sheds } from './generated/active-inventory';
import { roadside, strip } from './canyon';

/** The wall follows the uphill shoulder. The valley side has a header over
 * separate columns, leaving daylight between them. All pieces use concrete. */
export function buildSheds(route: WorldRoute,start:number,end:number,mesh:MeshBuilder) {
  if(route.id!==passRoute) return;
  for(const {from,to,open} of sheds) {
    if(to<=start || from>=end) continue;
    const count=Math.ceil((to-from)/8), step=(to-from)/count;
    for(let i=0;i<count;i++){
      const a=from+i*step, b=from+(i+1)*step;
      if(a>=end || b<=start) continue;
      const s=Math.max(start,a), t=Math.min(end,b);
      const l=roadside(route,s,-open), r=roadside(route,s,open);
      const m=roadside(route,t,-open), n=roadside(route,t,open);
      mesh.box([l(1,6.35),m(1,6.35),n(1.6,6.35),r(1.6,6.35),
        l(1,7.6),m(1,7.6),n(1.6,7.2),r(1.6,7.2)]);
      strip(mesh,l,m,.1,1,-1,6.35);
      if(pack4.protection==='a'){
        strip(mesh,l,m,.18,1,7.55,8.25);
        strip(mesh,r,n,1.35,1.63,7.15,7.46);
        // Snow arrestors and broad return footings at the two exposed ends.
        if(i===0||i===count-1){
          strip(mesh,l,m,1,2.1,-1.8,.8);
          strip(mesh,l,m,.55,1.28,8.24,8.45);
        }
        if(a>=start){
          const cap=roadside(route,Math.min(t,a+.9),open);
          strip(mesh,r,cap,.06,1.04,-1.35,.48);
          strip(mesh,r,cap,.06,1.04,5.35,5.69);
        }
      }
      strip(mesh,r,n,.1,1,5.65,6.35);
      for(const x of i===count-1?[a,b-.8]:[a]) {
        if(x>=start && x<end) strip(mesh,roadside(route,x,open),roadside(route,x+.8,open),.15,.95,-1,5.65);
      }
    }
  }
}
