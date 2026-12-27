import type {AbstractMesh} from '@babylonjs/core/Meshes/abstractMesh';
import type {RenderTargetTexture} from '@babylonjs/core/Materials/Textures/renderTargetTexture';

/**
 * Lets a picture with a list of its own (the sun's shadows, the far view) leave out what cannot show in it.
 *
 * Babylon tests the meshes of the main picture against the view, but not a list it is given: it draws every mesh of
 * it, also behind the camera, and in each slice of the shadows again. `keep` is asked for each mesh of the list, once
 * a pass, after the camera of that pass is set. Thin instances are one mesh spread over the land and always stay.
 *
 * While a picture gets ready the engine asks for the list too. It then hears of everything, or a shader would be
 * built in the middle of a drive, when a mesh first comes into view.
 */
export function leaveOut(picture:RenderTargetTexture,keep:(mesh:AbstractMesh,pass:number)=>boolean,begin?:()=>void):void{
 const ready=picture.isReadyForRendering.bind(picture);let whole=false;
 picture.isReadyForRendering=()=>{whole=true;try{return ready();}finally{whole=false;}};
 const lists:AbstractMesh[][]=[];
 picture.getCustomRenderList=(pass,all,count)=>{
  if(whole||!all)return null;
  begin?.();const list=lists[pass]??=[];list.length=0;
  for(let i=0;i<count;i++){
   const mesh=all[i]!;if(!mesh.isEnabled()||!mesh.isVisible)continue;
   if(mesh.hasThinInstances||mesh.alwaysSelectAsActiveMesh||mesh.infiniteDistance){list.push(mesh);continue;}
   mesh.computeWorldMatrix();if(keep(mesh,pass))list.push(mesh);
  }
  return list;
 };
}
