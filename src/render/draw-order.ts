import type {Scene} from '@babylonjs/core/scene';
import type {AbstractMesh} from '@babylonjs/core/Meshes/abstractMesh';

/** Solid things nearer than these (m, to their nearest edge) are drawn before those further off. */
const BANDS_M=[40,250] as const;
/** What a mesh says of itself: `farOccluder` the far land's depth-only copy, `drawnLate` the sea plane (1) and the sky (2). */
export interface DrawPlace {farOccluder?:boolean;drawnLate?:number}

/**
 * The order in which solid meshes are drawn. First the far land's depth-only copy: its depth would otherwise arrive after
 * the colour of the near meshes. Then near to far in three bands, so that the colour of what is hidden is not worked out
 * for nothing. Last the sea plane, which runs on under all the land, and the sky behind everything. Within a band the
 * order stays as it was: a finer sort would only switch between materials more often.
 */
export function drawOrder(scene:Scene):(a:{getMesh():AbstractMesh},b:{getMesh():AbstractMesh})=>number{
 const known=new Map<number,number>();let frame=-1,x=0,y=0,z=0;
 const place=(mesh:AbstractMesh):number=>{
  const now=scene.getRenderId();if(now!==frame){frame=now;known.clear();const eye=scene.activeCamera?.globalPosition;x=eye?.x??0;y=eye?.y??0;z=eye?.z??0;}
  let at=known.get(mesh.uniqueId);if(at!==undefined)return at;
  const own=mesh.metadata as DrawPlace|null;
  if(own?.farOccluder)at=0;else if(own?.drawnLate)at=9+own.drawnLate;
  else{const ball=mesh.getBoundingInfo().boundingSphere,c=ball.centerWorld,off=Math.hypot(c.x-x,c.y-y,c.z-z)-ball.radiusWorld;at=1+BANDS_M.filter(m=>off>m).length;}
  known.set(mesh.uniqueId,at);return at;
 };
 return (a,b)=>place(a.getMesh())-place(b.getMesh());
}
