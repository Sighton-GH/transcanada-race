import { frameAt, type MeshBuilder, type Vec } from './interchanges';
import { crossSection } from './carriageway';
import { oppositeAt } from './medians';
import { closedSnowShed,slattedSnowShed } from './snow-shed-design';
import type { WorldRoute } from './route';
import { passRoute, sheds } from './generated/active-inventory';
import { roadside, strip } from './canyon';

// The five eastern Parks Canada galleries have a row of central concrete
// supports separating opposing lanes (2021 DOT snow-shed synthesis, §7.3).
// Keep the three western BC MoTI galleries open across their centre.
const PARKS_GALLERIES_FROM_M=70_000;
const SUPPORT_HALF_WIDTH_M=.3, SUPPORT_LENGTH_M=.7;
function medianSupport(route:WorldRoute,mesh:MeshBuilder,from:number,to:number,start:number,end:number){
  const a=Math.max(from,start),b=Math.min(to,end);if(a>=b)return;
  const section=(s:number)=>{
    if(!route.hasOppositeCarriageway(s))return;
    const f=frameAt(route,s),east=crossSection(f.width).pavedLeftM,west=oppositeAt(route,s,f.width).pavedInnerM;
    // The reconstructed column fits wholly within the model's median.
    if(east-west<2*SUPPORT_HALF_WIDTH_M+.2)return;
    const middle=(east+west)/2;
    return (d:number,h:number):Vec=>[f.x+(middle+d)*f.nx,f.y+h,f.z+(middle+d)*f.nz];
  };
  const l=section(a),r=section(b);if(!l||!r||!section((a+b)/2))return;
  const w=SUPPORT_HALF_WIDTH_M;
  // Clip the bay's column on both neighbouring tiles without a second end face.
  mesh.box([l(-w,-.65),r(-w,-.65),r(w,-.65),l(w,-.65),l(-w,6.36),r(-w,6.36),r(w,6.36),l(w,6.36)],{near:a>from,far:b<to});
}

/** The wall follows the uphill shoulder. The valley side has a header over
 * separate columns, leaving daylight between them. All pieces use concrete. */
export function buildSheds(route: WorldRoute,start:number,end:number,mesh:MeshBuilder,timber:MeshBuilder) {
  if(route.id!==passRoute) return;
  for(const {from,to,open,ids} of sheds) {
    if(to<=start || from>=end) continue;
    const closed=closedSnowShed(ids),slatted=slattedSnowShed(ids),count=Math.ceil((to-from)/8), step=(to-from)/count;
    for(let i=0;i<count;i++){
      const a=from+i*step, b=from+(i+1)*step;
      if(a>=end || b<=start) continue;
      const s=Math.max(start,a), t=Math.min(end,b);
      const l=roadside(route,s,-open), r=roadside(route,s,open);
      const m=roadside(route,t,-open), n=roadside(route,t,open);
      mesh.box([l(1,6.35),m(1,6.35),n(1.6,6.35),r(1.6,6.35),
        l(1,7.6),m(1,7.6),n(1.6,7.2),r(1.6,7.2)]);
      strip(mesh,l,m,.1,1,-1,6.35);
      strip(mesh,l,m,.18,1,7.55,8.25);
      strip(mesh,r,n,1.35,1.63,7.15,7.46);
      // Snow arrestors and broad return footings at the two exposed ends.
      if(i===0||i===count-1){
        strip(mesh,l,m,1,2.1,-1.8,.8);
        strip(mesh,l,m,.55,1.28,8.24,8.45);
      }
      if(!closed&&a>=start){
        const cap=roadside(route,Math.min(t,a+.9),open);
        strip(mesh,r,cap,.06,1.04,-1.35,.48);
        strip(mesh,r,cap,.06,1.04,5.35,5.69);
      }
      // Unlike the other seven galleries, Single Bench closes the downhill wall.
      if(closed)mesh.box([r(.1,-1),n(.1,-1),n(1,-1),r(1,-1),r(.1,6.35),n(.1,6.35),n(1,6.35),r(1,6.35)],{near:s>from,far:t<to});
      else strip(mesh,r,n,.1,1,5.65,6.35);
      if(slatted){
        // Weathered timber ventilation screens between the existing concrete
        // posts. Anchor them to the gallery's physical bay, not each tile.
        const first=a+.8,last=i===count-1?b-.8:b,lo=Math.max(start,first),hi=Math.min(end,last);
        if(lo<hi){
          const left=roadside(route,lo,open),right=roadside(route,hi,open);
          for(let row=0;row<8;row++){
            const low=.68+row*.59,high=low+.30;
            timber.box([left(.18,low),right(.18,low),right(.32,low),left(.32,low),left(.18,high),right(.18,high),right(.32,high),left(.32,high)],{near:lo>first,far:hi<last});
          }
        }
      }
      if(from>=PARKS_GALLERIES_FROM_M)for(const x of i===count-1?[a,b-SUPPORT_LENGTH_M]:[a])
        medianSupport(route,mesh,x,x+SUPPORT_LENGTH_M,start,end);
      if(!closed)for(const x of i===count-1?[a,b-.8]:[a]) {
        if(x>=start && x<end) strip(mesh,roadside(route,x,open),roadside(route,x+.8,open),.15,.95,-1,5.65);
      }
    }
  }
}
