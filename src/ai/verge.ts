import type {WorldRoute} from '../world/route';
import type {RoadScene} from '../world/road-scenes';
import {crossSection} from '../world/carriageway';
import {linkPavementAt} from '../world/road-links';
import {shoulderWeight} from './scene-line';

export type VergeProbe=(m:number,offset:number,halfWidth:number)=>boolean;
export type Bypass=RoadScene & {vergeM?:number;laneTargetM?:number};

/** Never cross the median or cut across a taper. On right closures the
 * entire outside path has to be beyond the work area before the taper.
 * Unknown terrain is treated as blocked. Cache only for this approach. */
export class VergePlanner {
  private checked?:RoadScene;
  private result?:Bypass;
  private nextM=0;
  choose(route:WorldRoute,scenes:readonly RoadScene[],at:number,width:number,probe:VergeProbe){
    const scene=scenes.find(s=>at>=s.taperFromM-900&&at<s.endM+330);
    if(!scene||scene.shared)return;
    if(this.checked===scene&&(this.result||at<this.nextM))return this.result;
    if(at>scene.taperFromM-335)return;
    this.checked=scene;this.result=undefined;this.nextM=at+125;
    const half=width/2+.45,edge=crossSection(route.sample(scene.taperFromM).width).pavedRightM;
    const goal=Math.max(edge+half+.2,scene.side==='right'?scene.outerM+half+.6:0);
    for(let m=scene.taperFromM-330;m<=scene.endM+330;m+=3){
      if(m<0||m>route.length||route.dividedShare(m)<1)return;
      const p=route.sample(m),road=crossSection(p.width);
      if(Math.abs(p.grade)>.05||Math.abs(road.pavedRightM-edge)>.2||
          !['road','unknown'].includes(p.structure??'road'))return;
      const part=route.sectionAt(m),q=part.route.sample(m-part.offsetM);
      const outside=edge-half+(goal-edge+half)*shoulderWeight(scene,m);
      if(linkPavementAt(part.route,q.x+Math.cos(q.heading)*outside,q.z-Math.sin(q.heading)*outside,m-part.offsetM,half).length)return;
      // Check the whole strip on the approach and exit so a line adjustment
      // cannot drive between two tested tracks over a ditch.
      for(let x=outside;x>edge-half;x-=half)if(!probe(m,x,half))return;else if(m>=scene.taperFromM-30&&m<=scene.endM+30)break;
    }
    return this.result={...scene,vergeM:goal};
  }
}
