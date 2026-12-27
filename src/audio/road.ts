import type { VehicleDefinition, WheelState, WheelId } from '../vehicles/types';
import { crossSection, undividedSection } from '../world/carriageway';
import type { WorldRoute } from '../world/route';
import { clamp, smoothstep, tyreMix } from './timbre';

export interface RoadSound {
  gravel:number; strip:number; bridge:boolean; wheelbase:number;
  slip?:readonly number[]; wet:number; snow:number; contact:number;
}
export function wheelSlip(w:WheelState):number{
  return w.grounded?Math.max(Math.abs(w.slipAngleRad),Math.abs(w.slipRatio)*.3):0;
}
export function surface(route:WorldRoute,at:number,position:{x:number;z:number},car:VehicleDefinition,
  wet:number,snow:number,wheels?:Record<WheelId,WheelState>):RoadSound{
  const p=route.sample(at),width=p.width;
  const lateral=(position.x-p.x)*Math.cos(p.heading)-(position.z-p.z)*Math.sin(p.heading);
  const cross=route.undividedAt(at)?undividedSection(width):crossSection(width);
  const tyres=wheels?[wheels.frontLeft,wheels.frontRight,wheels.rearLeft,wheels.rearRight]:undefined;
  let gravel=0,strip=0,contact=0;
  for(let i=0;i<4;i++){
    if(tyres&&!tyres[i]!.grounded)continue;
    contact+=.25;
    const x=lateral+(i%2?1:-1)*car.trackM*.5;
    if(p.structure==='bridge'||p.structure==='tunnel')continue;
    if(x<cross.pavedLeftM||x>cross.pavedRightM)gravel+=.25;
    // Model a narrow textured band on the shoulder side of the edge paint.
    else if(Math.abs(x-cross.leftEdgeM+.2)<.16||Math.abs(x-cross.rightEdgeM-.2)<.16)strip+=.25;
  }
  return {gravel,strip,contact,bridge:p.structure==='bridge',wheelbase:car.wheelbaseM,wet,snow,slip:tyres?.map(wheelSlip)};
}

export function axleDelay(wheelbase:number,speed:number):number{
  return wheelbase/Math.max(.1,Math.abs(speed));
}

/** Each contact contributes power. Old replays carry just one peak slip. */
export function scrub(wheels:readonly number[]|undefined,fallback:number,speed:number){
  if(!wheels?.length)return tyreMix(fallback,speed);
  let rub=0,sing=0,pitch=0;
  for(let i=0;i<wheels.length;i++){
    const v=tyreMix(wheels[i]!,speed);
    rub+=v.scrub**2;sing+=v.squeal**2;pitch+=v.pitchHz*v.squeal**2;
  }
  return {scrub:Math.sqrt(rub/wheels.length),squeal:Math.sqrt(sing/wheels.length),pitchHz:sing?pitch/sing:820};
}
export function rolling(speed:number,rain:number,road?:RoadSound){
  const v=Math.min(1,Math.abs(speed)/60),snow=clamp(road?.snow??0,0,1);
  const wet=Math.max(road?.wet??0,rain)*(1-snow),gravel=road?.gravel??0;
  const level=Math.sqrt(v)*(road?.contact??1);
  return {hz:(215+470*v+450*gravel)*(1-.48*snow),
    level:level*(.126+.07*gravel)*(1-.22*snow),
    spray:level*(.077*wet+.081*gravel+.017*snow),
    strip:(road?.strip??0)*smoothstep(1,8,speed)};
}
