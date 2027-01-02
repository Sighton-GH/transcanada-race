import { SCREEN_SECONDS, TOW } from '../ai/incident';
import type { Vec3 } from '../vehicles';
import type { WorldGroundActor } from '../ai/world-actors';

/** Only the visible equipment, not the authoritative incident or crew state. */
export interface RecoveryCue {
  cones?: true;
  screenFraction?: number;
  /** Horizontal offset in the vehicle's frame, so a route migration carries
   * the anchor with the recorded vehicle instead of leaving it at the old site. */
  anchorOffset?: { x: number; z: number };
  hookedTo?: string;
}

/** A picture-only ceiling, not a physics limit: four times the modeled tow
 * cable leaves ample room for vehicle length, a shoulder anchor and imperfect
 * migrated positions, but never renders a cable across a distant scene. */
export const MAX_RECOVERY_VISUAL_CABLE_M=TOW.cableM*4;
export function recoveryCableLength(x:number,z:number,y=0):number|undefined {
  const length=Math.hypot(x,z,y);
  return Number.isFinite(length)&&length<=MAX_RECOVERY_VISUAL_CABLE_M?length:undefined;
}
export function recoveryTowLength(a:Vec3,b:Vec3):number|undefined {
  return recoveryCableLength(b.x-a.x,b.z-a.z,b.y-a.y+.55);
}

/** The same eligibility rules for live equipment and recorded equipment. */
export function recoveryCue(actor: WorldGroundActor, ground: ReadonlyMap<string, WorldGroundActor>): RecoveryCue | undefined {
  const {crew,incident,vehicle}=actor;
  const wreck=crew?.job?ground.get(crew.job):undefined;
  const cones=crew?.slot===0&&actor.emergencyLights&&wreck&&!wreck.incident?.clear&&Math.abs(vehicle.speedMps)<=1&&Math.abs(wreck.progressM-actor.progressM)<=55;
  const work=incident?.recovery?.work;
  const anchor=incident&&!incident.clear?incident.anchor:undefined;
  const hookedTo=crew?.hooked&&wreck&&wreck.id!==actor.id&&recoveryTowLength(vehicle.position,wreck.vehicle.position)!==undefined?wreck.id:undefined;
  const rawOffset=anchor?{
    x:(anchor.x-vehicle.position.x)*Math.cos(vehicle.heading)-(anchor.z-vehicle.position.z)*Math.sin(vehicle.heading),
    z:(anchor.x-vehicle.position.x)*Math.sin(vehicle.heading)+(anchor.z-vehicle.position.z)*Math.cos(vehicle.heading),
  }:undefined;
  const offset=rawOffset&&recoveryCableLength(rawOffset.x,rawOffset.z)!==undefined?rawOffset:undefined;
  if(!cones&&!work&&!offset&&!hookedTo)return undefined;
  return {...(cones?{cones:true as const}:{}),...(work?{screenFraction:Math.min(1,work/SCREEN_SECONDS)}:{}),...(offset?{anchorOffset:offset}:{}),...(hookedTo?{hookedTo}:{})};
}
