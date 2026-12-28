// Read once per page. Invalid or unrelated switches leave the chosen default alone.
const query = new URLSearchParams(globalThis.location?.search).get('try') ?? '';
export function pick<T extends string>(name:string, choices:Record<T,string>, initial:NoInfer<T>, search=query):T {
  for(const token of search.split(',')){
    const [key,value]=token.split(':');
    if(key===name && Object.hasOwn(choices,value)) return value as T;
  }
  return initial;
}
export const tow=pick('tow',{now:'Cable to shoulder',a:'Slide bed winch',b:'Front axle lift'},'a');
export const movement=pick('movement',{now:'Seated crews',a:'Damped pose transitions',b:'Distance locked feet',c:'Spring torso and planted feet'},'c');
export const orders=pick('orders',{now:'Existing pursuit',a:'Obey pull-over order',b:'Hold throttle to continue'},'a');
export const hitch=pick('hitch',{now:'Lock lifted car to truck yaw',a:'Rear axle tracks the moving lift',b:'Articulation with low-speed steering damping'},'a');
export const rescue=pick('rescue',{now:'Local work beside unit',a:'Walk to casualty and return via rear doors',b:'Paired stretcher detail and protected incident approach'},'b');
export const stops=pick('stops',{now:'Checkpoint restart after capture',a:'Record-based citation and release',b:'Income-scaled citation and release'},'now');
export const field=pick('field',{now:'Independent approaches to police posts',a:'Guide the field through the reserved lane',b:'Hold the field briefly before opening the lane'},'a');
export const radio=pick('radio',{now:'Police tones and radio noise',a:'Fleet sirens and filtered loudspeaker',b:'Quieter fleet with short dispatch bursts'},'b');
export const tailbacks=pick('tailbacks',{now:'Immediate queue response',a:'One opposing slowdown and paced restart',b:'Truck spacing, staggered restart and cautious passing'},'b');
export const courtesy=pick('courtesy',{now:'Original lane-change decisions',a:'Signal before lane drops and yield to rescue units',b:'Longer merge preview and cooperative gap opening'},'b');
export const strategy=pick('strategy',{now:'Fixed repair threshold and periodic error',a:'Mechanical triage and irregular mistakes',b:'Driver-dependent repair gamble near the finish'},'b');
export const cradle=pick('cradle',{now:'Fixed load height and mass fraction',a:'Axle-weighted lift height and supported mass',b:'Also seat the trailing axle against the physical deck'},'a');
export const handoff=pick('handoff',{now:'Recover independently',a:'Wait until crews have left the casualty',b:'Wait for patient loading and close doors before departure'},'b');

