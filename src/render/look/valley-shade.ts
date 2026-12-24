/**
 * The hills that stand between a place and a low sun. The sun's shadow map reaches a few hundred metres; a valley in the
 * mountains lies in shade for an hour or more while the slopes above it still glow. The far land's own heights say where.
 */
import type {Vec3Like} from '../sky-model';

/** Looked at along the way to the sun, metres. Nearer hills are the shadow map's; the far land's grid is about 440 m wide. */
const REACH_M=[900,1300,1800,2500,3400,4600,6200,8500,11500,15500] as const;
/** Above this height of the sun (sine) no hill beside the highway is worth looking for. */
const HIGH_SUN=.62;
/** `dot(place, x y z) + w`, held within 0 to 1, is the share of the sun that reaches a place (scene axes). */
export type SunReach=[number,number,number,number];
export const OPEN_SUN:Readonly<SunReach>=[0,0,0,1];

/** The highest hill, as seen from `heightM`, towards the sun: how far off and how much higher than the place. */
export function hillTowards(sun:Vec3Like,lat:number,lon:number,heightM:number,heightAt:(lat:number,lon:number)=>number|null):{distanceM:number;riseM:number}|null{
 const level=Math.hypot(sun.x,sun.z);if(level<1e-4)return null;
 const north=sun.z/level/111_320,east=sun.x/level/(111_320*Math.cos(lat*Math.PI/180));let best:{distanceM:number;riseM:number}|null=null;
 for(const d of REACH_M){const h=heightAt(lat+north*d,lon+east*d);if(h===null)continue;
  const riseM=h-heightM-d*d/12.74e6;if(riseM>0&&(!best||riseM/d>best.riseM/best.distanceM))best={distanceM:d,riseM};}
 return best;
}
/** Without the far land (Minimum) no hill can be looked for: a low sun simply loses its strength, as it mostly does in the mountains. */
export function unseenReach(sun:Vec3Like):SunReach{return sun.y<=-.04?[...OPEN_SUN]:[0,0,0,Math.min(1,Math.max(0,(sun.y-.02)/.12))];}
/** Where the sun still reaches when that hill stands in its way, measured from the place it was looked for from. `up` is the local up in scene axes. */
export function sunReach(sun:Vec3Like,hill:{distanceM:number;riseM:number}|null,up:Vec3Like):SunReach{
 if(!hill||sun.y<=-.04||sun.y>=HIGH_SUN)return [...OPEN_SUN];
 // The ray that grazes the hill passes the place this far above it. The edge of the shade is soft: the sun is a disc, the ridge has trees.
 const above=hill.riseM-hill.distanceM*sun.y/Math.max(.05,Math.hypot(sun.x,sun.z)),soft=14+hill.distanceM*.022;
 return [up.x/soft,up.y/soft,up.z/soft,.5-above/soft];
}
/** Moves one towards the other, so that the shade glides as the road bends. */
export function towardsReach(from:Readonly<SunReach>,to:Readonly<SunReach>,share:number):SunReach{return from.map((v,i)=>v+(to[i]!-v)*Math.min(1,share)) as SunReach;}
/** The same, for places in scene axes when it was measured from `at`. */
export function reachFrom(r:Readonly<SunReach>,at:Vec3Like):SunReach{return [r[0],r[1],r[2],r[3]-(r[0]*at.x+r[1]*at.y+r[2]*at.z)];}
export function reachAt(r:Readonly<SunReach>,p:Vec3Like):number{return Math.min(1,Math.max(0,r[0]*p.x+r[1]*p.y+r[2]*p.z+r[3]));}
