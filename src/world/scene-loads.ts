import type {Vec3} from '../vehicles';
export interface Load extends Vec3 {kind:number;q:{x:number;y:number;z:number;w:number}}
export const loads=new Set<Load>();
export function cargoKind(id:string){
 return id==='traffic-logs'?0:id==='traffic-btrain'?1:id==='traffic-truck'?2:id==='traffic-semi'?3:-1;
}
