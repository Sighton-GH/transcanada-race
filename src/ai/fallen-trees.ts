import type { SolidTrunk } from '../app/tree-colliders';
import type { Fall } from '../world/tree-fall';
import type { WorldRoute } from '../world/route';
import type { RouteFollowerObstacle } from './physical-agents';

const cache=new WeakMap<Fall,RouteFollowerObstacle[]>();
/** Short sections preserve space around diagonal trunks. Start avoiding
 * the landing area as soon as the trunk starts falling. */
export function fallenTrees(route:WorldRoute,progressM:number,down:ReadonlyMap<SolidTrunk,Fall>){
  const result:RouteFollowerObstacle[]=[];
  for(const [tree,fall] of down){
    let pieces=cache.get(fall);
    if(!pieces){
      pieces=[];
      for(let d=0;d<(tree.fullHeightM??tree.heightM)*.76;d+=1.5){
        const p=route.project(tree.x+d*fall.dx,tree.z+d*fall.dz,progressM,300);
        if(Math.abs(p.lateral)<p.sample.width/2+4&&Math.abs(tree.y-p.sample.y)<3)
          pieces.push({id:'log-'+tree.x+'-'+tree.z+'-'+d,progressM:p.chainage,laneOffsetM:p.lateral,
            direction:1,speedMps:0,lengthM:1.8,widthM:1.8,standOffM:3});
      }
      cache.set(fall,pieces);
    }
    result.push(...pieces);
  }
  return result;
}
