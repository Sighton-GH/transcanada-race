import { crossSection } from '../world/carriageway';
import { linkPavementAt } from '../world/road-links';
import type { RoadScene } from '../world/road-scenes';
import type { WorldRoute } from '../world/route';

// Leave 30 m straight alongside each end of the scene. Begin the
// lateral move only inside the continuous 300 m of checked approach.
const TRANSITION_M=300, STRAIGHT_M=30;
const clearance = new WeakMap<RoadScene,number>();
/** The outside paved shoulder is a candidate only opposite a left closure.
 * A missing or narrow shoulder, a deck, a junction or a shared road keeps
 * the ordinary open-lane plan. The traffic search still has final say. */
export function shoulderLine(route:WorldRoute,scenes:readonly RoadScene[],at:number,width:number){
  const scene=scenes.find(s=>at>=s.taperFromM-1400&&at<s.endM+350);
  if(!scene||scene.side!=='left'||scene.shared||!route.sections.length)return;
  let room=clearance.get(scene);
  if(room===undefined){
    room=Infinity;
    const start=scene.taperFromM-TRANSITION_M,end=scene.endM+TRANSITION_M;
    const steps=Math.ceil(end-start);
    for(let i=0;i<=steps;i++){
      const m=start+i*(end-start)/steps;
      if(m<0||m>route.length||route.undividedAt(m)){room=0;break;}
      const p=route.sample(m),c=crossSection(p.width);
      if(p.structure==='bridge'||p.structure==='tunnel'||Math.abs(p.grade)>.06){room=0;break;}
      const {route:part,offsetM}=route.sectionAt(m),q=part.sample(m-offsetM),d=c.pavedRightM-1.5;
      if(linkPavementAt(part,q.x+Math.cos(q.heading)*d,q.z-Math.sin(q.heading)*d,m-offsetM,1.5).length){room=0;break;}
      room=Math.min(room,c.pavedRightM-Math.max(c.rightEdgeM,scene.lineM+1));
    }
    clearance.set(scene,room);
  }
  return room>=width+.65?scene:undefined;
}

/** Smoothly blend to the usable pavement edge over the approach and back
 * after the scene. The line planner computes curvature and braking anew. */
export function shoulderWeight(scene:RoadScene,m:number){
  const t=Math.min(1,Math.max(0,Math.min(m-scene.taperFromM+TRANSITION_M,scene.endM+TRANSITION_M-m)/(TRANSITION_M-STRAIGHT_M)));
  return t*t*(3-2*t);
}

/** If the work is entirely outside the carriageway, the ordinary racing
 * line can stay on the pavement. Keep the line's grip, sight, curvature
 * and obstacle limits, including the ordinary car-following and queue
 * checks. Keep the work-zone approach for queues and shared lanes. Scene placement already excludes junctions,
 * deck ends, tunnel mouths and changes of width. */
export function openCarriageway(scenes:readonly RoadScene[],at:number,others:readonly {progressM:number;speedMps:number;standOffM?:number}[]){
  const scene=scenes.find(s=>s.taperFromM<=at+1400&&s.endM>at);
  if(!scene||scene.shared||scene.lanesClosed)return false;
  return !others.some(o=>o.standOffM===undefined&&o.speedMps<8&&o.progressM>at-20&&o.progressM<scene.endM+350);
}

/** Aim down the available lane ahead of the taper. Never plan through a
 * red signal or accelerate into the back of a queue. The ordinary line
 * search still checks moving traffic, debris, grip and stopping distance. */
export function clearLane(scenes:readonly RoadScene[],at:number,admitted:(s:RoadScene)=>boolean){
  const scene=scenes.find(s=>s.taperFromM<=at+1400&&s.endM>at);
  if(!scene?.lanesClosed||scene.shared&&!admitted(scene))return;
  return {...scene,laneTargetM:scene.openLaneM};
}

/** A line outside the lanes need not join a slow queue inside them.
 * Keep the queue plan if anyone could occupy that strip, including a
 * signalled move. The path search always receives all obstacles. */
export function besideQueue(route:WorldRoute,scene:RoadScene & {laneTargetM?:number},at:number,others:readonly {
  progressM:number;laneOffsetM:number;movingToM?:number;widthM:number;standOffM?:number
}[]){
  if(scene.shared||scene.laneTargetM!==undefined||at>=scene.endM)return false;
  const edge=crossSection(route.sample(scene.taperFromM).width).rightEdgeM;
  return !others.some(o=>o.standOffM===undefined&&o.progressM>=at-20&&o.progressM<scene.endM+330&&
    Math.max(o.laneOffsetM,o.movingToM??o.laneOffsetM)+o.widthM/2+.35>edge);
}
