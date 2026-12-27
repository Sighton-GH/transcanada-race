import type { WorldRoute } from '../world/route';
import type { RouteFollowerObstacle } from './physical-agents';
import type { WorldGroundActor } from './world-actors';
import { twoWayLaneCentres } from '../world/carriageway';
import { linkPavementAt } from '../world/road-links';
import { eastHasExtra } from '../world/lane-survey';

export type Turn='slow'|'across'|'back'|'finish';
export function canTurn(route:WorldRoute,m:number,id:string,others:readonly RouteFollowerObstacle[]){
  if(m<100||m>route.length-30)return false;
  for(const car of others){
    if(car.id===id)continue;
    const gap=(m-car.progressM)*car.direction;
    if(gap> -18&&gap<95+10*Math.abs(car.speedMps))return false;
  }
  for(let d=-85;d<=15;d+=5){
    const s=m+d,p=route.sample(s);
    if(!route.undividedAt(s)||p.width<7||Math.abs(p.grade)>.045||
       !['road','unknown'].includes(p.structure??'road')||Math.cos(p.heading-route.sample(m).heading)<.995)return false;
    const part=route.sectionAt(s),at=s-part.offsetM,q=part.route.sample(at);
    if(linkPavementAt(part.route,q.x,q.z,at,p.width/2+1).length)return false;
  }
  return true;
}

/** Three-point turn under ordinary tyre forces. Change the route follower's
 * direction only once the physical car faces the outbound lane. */
export function advanceTurn(a:WorldGroundActor,route:WorldRoute){
  const v=a.vehicle,road=route.project(v.position.x,v.position.z,a.progressM,50);
  const angle=Math.acos(Math.cos(v.heading-road.sample.heading));
  a.laneOffsetM=road.lateral;
  if(a.turn==='slow'&&Math.abs(v.speedMps)<2.8)a.turn='across';
  if(a.turn==='across'&&road.lateral>1.45)a.turn='back';
  if(a.turn==='back'&&road.lateral<-1.55)a.turn='finish';
  if(a.turn==='finish'&&angle<.28){
    a.direction=1;
    a.laneOffsetM=twoWayLaneCentres(road.sample.width,eastHasExtra(route,road.chainage)).ours.at(-1)!;
    delete a.turn;
  }
}
export function turnInput(turn:Turn,speed:number){
  const reverse=turn==='back',v=reverse?-speed:speed;
  const brake=turn==='slow'||v<-.1||v>2.6;
  return {steer:turn==='slow'?0:reverse?1:-1,throttle:brake?0:Math.min(.7,(2.7-v)*.55),brake:brake?1:0,reverse};
}
