import {railOverpassGrades} from './generated/rail-overpass-grades';
const smooth=(t:number)=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);};
/** Modelled bridge approach rise, derived from mapped rail alignment and the
 * source terrain approach profile. No horizontal or chainage change. */
export const hasRailOverpassGrades=(id:string)=>!!railOverpassGrades[id]?.length;
export function railOverpassRise(id:string,s:number):number{
 let rise=0;for(const p of railOverpassGrades[id]??[]){const d=Math.max(p.from-s,0,s-p.to);if(d<p.taper)rise=Math.max(rise,p.rise*smooth(1-d/p.taper));}return rise;
}
export function railOverpassAffected(id:string,s:number,tolerance=0):boolean{
 return !!railOverpassGrades[id]?.some(p=>s>=p.from-p.taper-tolerance&&s<=p.to+p.taper+tolerance);
}
