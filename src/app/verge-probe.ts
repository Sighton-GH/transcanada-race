import { Cuboid } from '@dimforge/rapier3d-compat';
import {localTreeWater} from '../render/roadside-trees';
import type {WorldRoute} from '../world/route';
import type {PhysicsWorld} from './physics-world';
import {roadSpot} from '../world/road-scenes';

/** Test both wheel tracks against installed collision, including camber
 * and water. A vehicle-height swept box catches even a narrow post. */
export function clearVerge(world:PhysicsWorld,route:WorldRoute,sea:number,m:number,x:number,half:number){
  const p=roadSpot(route,m,x),part=route.sectionAt(m),at=m-part.offsetM;
  const local=roadSpot(part.route,at,x);
  const water=localTreeWater(part.route,part.offsetM===0?sea:undefined,[at-5,at+5]);
  if(water(local.x,local.z,local.y))return false;
  const c=Math.cos(p.heading),s=Math.sin(p.heading);
  let previous:number|undefined;
  for(const side of [-half,0,half]){
    const y=world.roadHeightAt(p.x+side*c,p.z-side*s,p.y,.4);
    if(y===undefined||Math.abs(y-p.y)>.21||previous!==undefined&&Math.abs(y-previous)>.13)return false;
    previous=y;
  }
  const wide=Math.hypot(half,1.6);
  if(world.trees.nearTrunk(p.x,p.z,wide)||world.land.near(p.x,p.z,wide))return false;
  const centre={x:p.x-world.origin.x,y:p.y+1.25-world.origin.y,z:p.z-world.origin.z};
  const rotation={x:0,y:Math.sin(p.heading/2),z:0,w:Math.cos(p.heading/2)};
  return !world.world.intersectionWithShape(centre,rotation,new Cuboid(half,.95,1.6),undefined,undefined,undefined,world.body);
}
