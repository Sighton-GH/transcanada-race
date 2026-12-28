import type {Fall} from '../world/tree-fall';
import type {Scar} from '../world/roadside-damage';
import type {Kept} from '../app/scene-body';
export type Fallen=[string,number,Fall];
export interface Surroundings {at:number;walls:Scar[];trees:Fallen[];land:Fallen[];props:[string,Kept][]}
export function bounded<T extends {x:number;z:number}>(items:T[],eye:T|{x:number;z:number},limit=96){
 if(items.length<=limit)return items;
 const score=(v:T,i:number)=>{
  const d=Math.hypot(v.x-eye.x,v.z-eye.z);
  return (d<800?1e9:0)+i*100-Math.min(d,50000);
 };
 return items.map((v,i)=>({v,i,s:score(v,i)})).sort((a,b)=>b.s-a.s).slice(0,limit).sort((a,b)=>a.i-b.i).map(a=>a.v);
}
export function compact(hits:Scar[]){
 const cells=new Map<string,Scar>();
 for(const h of hits){
  const key=[Math.round(h.x),Math.round(h.y),Math.round(h.z),h.material,Math.round(h.nx),Math.round(h.nz)].join('/');
  if((cells.get(key)?.dv??0)<h.dv)cells.set(key,h);
 }
 return [...cells.values()];
}
export function validSurroundings(s:Surroundings){
 const finite=(v:number)=>Number.isFinite(v)&&Math.abs(v)<1e7;
 const point=(p:{x:number;y:number;z:number})=>p&&finite(p.x)&&finite(p.y)&&finite(p.z);
 if(!s||!finite(s.at)||![s.trees,s.land,s.props,s.walls].every(a=>Array.isArray(a)&&a.length<=96))return false;
 return s.walls.every(h=>point(h)&&finite(h.dv)&&finite(h.nx)&&finite(h.nz)&&(!h.material||['wood','brick','glass','concrete','metal','stucco','shed'].includes(h.material)))&&
 [s.trees,s.land].every(a=>a.every(r=>Array.isArray(r)&&typeof r[0]==='string'&&Number.isSafeInteger(r[1])&&r[2]&&[r[2].dx,r[2].dz,r[2].angle,r[2].seconds,r[2].rest??0].every(finite)))&&
 s.props.every(r=>Array.isArray(r)&&typeof r[0]==='string'&&r[1]&&point(r[1].at)&&point(r[1].turn)&&finite(r[1].turn.w)&&finite(r[1].crush)&&(!r[1].velocity||point(r[1].velocity))&&(!r[1].spin||point(r[1].spin)));
}
