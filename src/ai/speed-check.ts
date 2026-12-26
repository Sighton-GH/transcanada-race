import type { RouteFollowerObstacle } from "./physical-agents";
import { crossSection } from '../world/carriageway';
import { linkPavementAt } from '../world/road-links';
import type { WorldRoute } from '../world/route';

// Extra tolerance in km/h for the fictional difficulty presets.
export const speedMarginKmh = { relaxed: 3, balanced: .5, relentless: 0 };

/** Signed distances relative to the patrol, measured on the route before and after one step.
 * Include arrival but exclude departure so a pass on a step boundary counts once. */
export function measuredSpeed(from:number,to:number,before:number,after:number,limit:number){
  if(from>=0||to<0||limit<=0)return;
  const speed=before+(after-before)*(-from/(to-from));
  if(speed>limit)return speed;
}

export function policeMarker(actor:{kind:string;status:string;parked?:boolean}){
  return actor.kind==='police'&&!actor.parked&&actor.status!=='disabled'&&actor.status!=='withdrawing';
}

/** Stay on a full paved shoulder with room to pull away, outside junctions and tapers. */
export function speedCheckOffset(route:WorldRoute,m:number,width:number){
  const offset=crossSection(route.sample(m).width).pavedRightM-width/2-.35;
  for(const d of [-30,-4,0,4,15,30,45,60,90,120]){
    const at=m+d;
    if(at<0||at>route.length||route.dividedShare(at)<1)return;
    const p=route.sample(at),c=crossSection(p.width);
    if(!['road','unknown'].includes(p.structure??'road')||Math.abs(p.grade)>.06||
       offset-width/2<c.rightEdgeM+.25||offset+width/2>c.pavedRightM-.2)return;
    const {route:part,offsetM}=route.sectionAt(at),q=part.sample(at-offsetM);
    if(linkPavementAt(part,q.x+Math.cos(q.heading)*offset,q.z-Math.sin(q.heading)*offset,at-offsetM,width/2+.3).length)return;
  }
  return offset;
}


/** Comply only on a clear outside shoulder. Do not cross another lane of
 * fast traffic to get there. Brake to rest only once out of the travel lane. */
export function pullOver(car:RouteFollowerObstacle, offset:number, edge:number, traffic:readonly RouteFollowerObstacle[]){
  if(car.direction!==1 || car.laneOffsetM<edge-4 || car.speedMps>40)return;
  for(const other of traffic){
    if(other.id===car.id || other.laneOffsetM+other.widthM/2<Math.min(car.laneOffsetM,offset)-car.widthM/2-.3)continue;
    const gap=other.progressM-car.progressM;
    if(gap> -12-2*Math.max(0,other.speedMps-car.speedMps) && gap<12+car.speedMps*2 &&
       other.laneOffsetM+other.widthM/2>=edge) return;
  }
  return {offset, speedMps:car.laneOffsetM-car.widthM/2>edge+.05?0:14};
}
