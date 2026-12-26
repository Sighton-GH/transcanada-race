import { crossSection } from '../world/carriageway';
import { linkPavementAt } from '../world/road-links';
import type { RoadScene } from '../world/road-scenes';
import type { WorldRoute } from '../world/route';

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
    for(let m=scene.taperFromM-300;m<scene.endM+300;m+=8){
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
  const t=Math.min(1,Math.max(0,Math.min(m-scene.taperFromM+330,scene.endM+330-m)/300));
  return t*t*(3-2*t);
}
