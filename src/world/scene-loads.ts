import type {Vec3} from '../vehicles';
export interface Load extends Vec3 {kind:number;q:{x:number;y:number;z:number;w:number}}
export const loads=new Set<Load>();
export function cargoKind(id:string){
 return id==='traffic-logs'?0:id==='traffic-btrain'?1:id==='traffic-truck'?2:id==='traffic-semi'?3:-1;
}
export interface CargoPose extends Load {velocity?:Vec3;spin?:Vec3}
export function validCargo(items?:CargoPose[]){
 if(items===undefined)return true;
 const vector=(p:Vec3)=>p&&[p.x,p.y,p.z].every(n=>Number.isFinite(n)&&Math.abs(n)<1e7);
 return Array.isArray(items)&&items.length<=12&&items.every(p=>vector(p)&&Number.isInteger(p.kind)&&p.kind>=0&&p.kind<4&&
  vector(p.q)&&Math.abs(Math.hypot(p.q.x,p.q.y,p.q.z,p.q.w)-1)<.02&&(!p.velocity||vector(p.velocity))&&(!p.spin||vector(p.spin)));
}
