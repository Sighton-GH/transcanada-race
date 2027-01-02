import {IMPACT_MIN_DELTA_V_MPS,type ImpactSide} from '../audio/impact';

/** Audio cue, not authoritative collision state. The fixed 120Hz simulation
 * reports at most one player impact per step; 128 also covers 1Hz recorders. */
export const MAX_REPLAY_IMPACTS_PER_FRAME=128;
export interface ReplayImpact {timeS:number;deltaVMps:number;side:ImpactSide}
export function validReplayImpact(value:unknown):value is ReplayImpact{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const v=value as ReplayImpact;
 return Object.keys(v).every(key=>['timeS','deltaVMps','side'].includes(key))&&
  Number.isFinite(v.timeS)&&v.timeS>=0&&v.timeS<=2**32&&Number.isFinite(v.deltaVMps)&&v.deltaVMps>=IMPACT_MIN_DELTA_V_MPS&&v.deltaVMps<=1000&&
  ['front','rear','left','right','bottom'].includes(v.side);
}
export function validReplayImpacts(value:unknown,end:number,after=-1):value is ReplayImpact[]|undefined{
 if(value===undefined)return true;
 if(!Array.isArray(value)||value.length>MAX_REPLAY_IMPACTS_PER_FRAME)return false;
 let previous=after;
 for(const v of value){if(!validReplayImpact(v)||v.timeS<=previous||v.timeS>end)return false;previous=v.timeS;}
 return true;
}
