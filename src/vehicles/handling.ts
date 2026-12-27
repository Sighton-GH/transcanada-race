import {trials} from '../trials/pack-2';
export const tuned=trials.handling==='a'||trials.handling==='c';
export function launchFactor(speed:number){
 const t=Math.min(1,Math.max(0,Math.abs(speed)/32));
 return 1+.32*(1-t*t*(3-2*t));
}
export function springScale(mass:number){
 return Math.min(1.04,Math.max(.91,1-(mass-1300)/8000));
}
