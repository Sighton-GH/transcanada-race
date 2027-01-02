import { SCREEN_SECONDS } from '../ai/incident';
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

/** The same eligibility rules for live equipment and recorded equipment. */
export function recoveryCue(actor: WorldGroundActor, ground: ReadonlyMap<string, WorldGroundActor>): RecoveryCue | undefined {
  const {crew,incident,vehicle}=actor;
  const wreck=crew?.job?ground.get(crew.job):undefined;
  const cones=crew?.slot===0&&actor.emergencyLights&&wreck&&!wreck.incident?.clear&&Math.abs(vehicle.speedMps)<=1&&Math.abs(wreck.progressM-actor.progressM)<=55;
  const work=incident?.recovery?.work;
  const anchor=incident&&!incident.clear?incident.anchor:undefined;
  const hookedTo=crew?.hooked&&wreck?wreck.id:undefined;
  const offset=anchor?{
    x:(anchor.x-vehicle.position.x)*Math.cos(vehicle.heading)-(anchor.z-vehicle.position.z)*Math.sin(vehicle.heading),
    z:(anchor.x-vehicle.position.x)*Math.sin(vehicle.heading)+(anchor.z-vehicle.position.z)*Math.cos(vehicle.heading),
  }:undefined;
  if(!cones&&!work&&!anchor&&!hookedTo)return undefined;
  return {...(cones?{cones:true as const}:{}),...(work?{screenFraction:Math.min(1,work/SCREEN_SECONDS)}:{}),...(offset?{anchorOffset:offset}:{}),...(hookedTo?{hookedTo}:{})};
}
