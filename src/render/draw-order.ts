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
 // Reuse the record between passes. Old streamed tiles must be collectable
 // without a traversal or a growing table of their unique IDs.
 const known=new WeakMap<AbstractMesh,{frame:number;band:number}>();let frame=-1,x=0,y=0,z=0;
 const place=(mesh:AbstractMesh):number=>{
  const now=scene.getRenderId();if(now!==frame){frame=now;const eye=scene.activeCamera?.globalPosition;x=eye?.x??0;y=eye?.y??0;z=eye?.z??0;}
  const cached=known.get(mesh);if(cached?.frame===frame)return cached.band;
  let at:number;
  const own=mesh.metadata as DrawPlace|null;
  if(own?.farOccluder)at=0;else if(own?.drawnLate)at=9+own.drawnLate;
  else{
   const ball=mesh.getBoundingInfo().boundingSphere,c=ball.centerWorld,r=ball.radiusWorld;
   const dx=c.x-x,dy=c.y-y,dz=c.z-z,dist2=dx*dx+dy*dy+dz*dz;
   at=dist2>(BANDS_M[1]+r)**2?3:dist2>(BANDS_M[0]+r)**2?2:1;
  }
  if(cached){cached.frame=frame;cached.band=at;}else known.set(mesh,{frame,band:at});
  return at;
 };
 return (a,b)=>place(a.getMesh())-place(b.getMesh());
}
