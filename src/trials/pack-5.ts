// Read once per page. Invalid or unrelated switches leave the chosen default alone.
const query = new URLSearchParams(globalThis.location?.search).get('try') ?? '';
export function pick<T extends string>(name:string, choices:Record<T,string>, initial:NoInfer<T>, search=query):T {
  for(const token of search.split(',')){
    const [key,value]=token.split(':');
    if(key===name && Object.hasOwn(choices,value)) return value as T;
  }
  return initial;
}
export const dense=pick('dense',{now:'Alternating wheel rays',a:'Route tangent with ray calibration',b:'Three second reach',c:'60 Hz free running forces',d:'Road tangent and reach',e:'Reach and tangent with staggered half-rate forces',f:'Predict merging traffic and follow the local deck'},'d');
export const tow=pick('tow',{now:'Cable to shoulder',a:'Slide bed winch',b:'Front axle lift'},'a');
export const movement=pick('movement',{now:'Seated crews',a:'Damped pose transitions',b:'Distance locked feet',c:'Spring torso and planted feet'},'c');
export const orders=pick('orders',{now:'Existing pursuit',a:'Obey pull-over order',b:'Hold throttle to continue'},'a');
export const memory=pick('memory',{now:'Reset surroundings',a:'Chronological wall blows',b:'Deepest strike per wall cell and final positions'},'b');
export const crush=pick('crush',{now:'Rigid contact',a:'Damped progressive zone',b:'Constant force plateau until bottomed'},'b');
export const seat=pick('seat',{now:'Prior driver grip and vapour',a:'Release hands, through-glass fractures and coolant steam',b:'Also widen beacon pulse for mirror sampling'},'b');
export const sight=pick('sight',{now:'Full road scan each look',a:'Refresh after four metres',b:'Adaptive sight cache with conservative distance expiry'},'b');
export const hitch=pick('hitch',{now:'Lock lifted car to truck yaw',a:'Rear axle tracks the moving lift',b:'Articulation with low-speed steering damping'},'a');
export const rescue=pick('rescue',{now:'Local work beside unit',a:'Walk to casualty and return via rear doors',b:'Paired stretcher detail and protected incident approach'},'b');
export const stops=pick('stops',{now:'Checkpoint restart after capture',a:'Record-based citation and release',b:'Income-scaled citation and release'},'now');
export const field=pick('field',{now:'Independent approaches to police posts',a:'Guide the field through the reserved lane',b:'Hold the field briefly before opening the lane'},'a');
export const radio=pick('radio',{now:'Police tones and radio noise',a:'Fleet sirens and filtered loudspeaker',b:'Quieter fleet with short dispatch bursts'},'b');
export const retention=pick('retention',{now:'Last 96 falls in tile order',a:'Prefer the nearest streamed falls',b:'Protect visible falls and weight recent impacts'},'b');
export const fragments=pick('fragments',{now:'Flat debris',a:'Ground-following chips and splinters',b:'Bouncing debris swept by all cars'},'b');
export const arches=pick('arches',{now:'Wheel spin only',a:'Progressive tyre scrub inside the arch',b:'Independent wheel jam and steering pull from side crush'},'b');
export const tailbacks=pick('tailbacks',{now:'Immediate queue response',a:'One opposing slowdown and paced restart',b:'Truck spacing, staggered restart and cautious passing'},'b');
export const courtesy=pick('courtesy',{now:'Original lane-change decisions',a:'Signal before lane drops and yield to rescue units',b:'Longer merge preview and cooperative gap opening'},'b');
export const strategy=pick('strategy',{now:'Fixed repair threshold and periodic error',a:'Mechanical triage and irregular mistakes',b:'Driver-dependent repair gamble near the finish'},'b');
export const vapour=pick('vapour',{now:'Mixed grey smoke',a:'White radiator steam until the system empties',b:'Side-biased venting, reduced opacity and early leak warnings'},'b');
export const deck=pick('deck',{now:'Refresh all four wheels together',a:'Rotate pavement probes across the four wheels',b:'Shorten probe intervals at speed and check every wheel near contact'},'a');
export const cradle=pick('cradle',{now:'Fixed load height and mass fraction',a:'Axle-weighted lift height and supported mass',b:'Also seat the trailing axle against the physical deck'},'a');
export const handoff=pick('handoff',{now:'Recover independently',a:'Wait until crews have left the casualty',b:'Wait for patient loading and close doors before departure'},'b');
