import type {Mesh} from '@babylonjs/core/Meshes/mesh';

/**
 * How far off each kind of roadside thing is still drawn, in metres from its nearest edge, by the quality level's
 * detail (0 Minimum to 5 Extreme). At its range a thing is a pixel or two tall: a barrier under one, a house two or
 * three. The land, the road and the mountains reach as far as the render distance. Loading the road further ahead
 * than the car needs would otherwise cost a weak computer the houses of a town it cannot make out.
 */
export const DRAW_RANGES_M={
 building:[700,1400,2200,3200,4500,6500],
 barrier:[700,1200,1700,2200,2800,3500],
 rail:[1000,1800,3000,4500,6000,8000],
 sign:[700,1100,1400,1800,2200,2600],
 marking:[700,1200,1700,2300,3000,3600],
} as const;
export type RangedKind=keyof typeof DRAW_RANGES_M;
/** The range of a streamed surface kind, or none. */
export function rangedKind(kind:string):RangedKind|null{return kind==='building'||kind==='barrier'||kind==='rail'?kind:kind==='sign'||kind==='sign-metal'?'sign':null;}

export class DrawRanges {
 private readonly meshes=new Map<Mesh,RangedKind>();
 constructor(private detail:number){}
 add(mesh:Mesh,kind:RangedKind):void{this.meshes.set(mesh,kind);this.apply(mesh,kind);}
 delete(mesh:Mesh):void{this.meshes.delete(mesh);}
 setDetail(detail:number):void{if(detail===this.detail)return;this.detail=detail;for(const [mesh,kind] of this.meshes)this.apply(mesh,kind);}
 private apply(mesh:Mesh,kind:RangedKind):void{limitRange(mesh,DRAW_RANGES_M[kind][this.detail]!);}
}
/** Leaves a mesh out beyond this distance from its nearest edge. */
export function limitRange(mesh:Mesh,rangeM:number):void{
 mesh.removeLODLevel(null as unknown as Mesh);mesh.addLODLevel(rangeM+mesh.getBoundingInfo().boundingSphere.radius,null);
}
