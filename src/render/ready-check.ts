import {PBRBaseMaterial} from '@babylonjs/core/Materials/PBR/pbrBaseMaterial';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import type {AbstractMesh} from '@babylonjs/core/Meshes/abstractMesh';
import type {SubMesh} from '@babylonjs/core/Meshes/subMesh';

/** A material that has its shader is asked again whether it is the right one after this many frames, not all at once. */
const EVERY_FRAMES=8;
type Checked=StandardMaterial|PBRBaseMaterial;
/** What Babylon notes about a shader a mesh is drawn with; `lookAt` is ours: the frame of the next full look. */
interface Defines {isDirty:boolean;lookAt?:number;DEPTHPREPASS?:boolean;THIN_INSTANCES?:boolean}
interface Wrapper {effect:unknown;_wasPreviouslyReady?:boolean;_wasPreviouslyUsingInstances?:boolean|null}
let patched=false;
/**
 * Before each draw Babylon works out again which shader its mesh needs, from the lights, the textures and the scene, and
 * nearly always comes to the one it has. Everything that calls for another marks the material dirty, and then the full look is
 * taken at once, as it is for a depth-only draw or one with another kind of instances; otherwise only now and then.
 */
export function checkReadyNowAndThen():void{
 if(patched)return;patched=true;
 for(const prototype of [StandardMaterial.prototype,PBRBaseMaterial.prototype]){
  const whole=prototype.isReadyForSubMesh as (this:Checked,mesh:AbstractMesh,part:SubMesh,instances?:boolean)=>boolean;
  prototype.isReadyForSubMesh=function(this:Checked,mesh:AbstractMesh,part:SubMesh,instances=false):boolean{
   const scene=this.getScene(),frame=scene.getFrameId(),before=part.materialDefines as unknown as Defines|null,wrapper=part._drawWrapper as unknown as Wrapper;
   if(before&&wrapper.effect&&wrapper._wasPreviouslyReady&&wrapper._wasPreviouslyUsingInstances===instances&&!before.isDirty&&before.lookAt!==undefined&&frame<before.lookAt
    &&before.DEPTHPREPASS!==true&&scene.getEngine().getColorWrite()&&!!before.THIN_INSTANCES===mesh.hasThinInstances)return true;
   const ready=whole.call(this,mesh,part,instances),after=part.materialDefines as unknown as Defines|null;
   if(after)if(ready)after.lookAt=frame+EVERY_FRAMES+mesh.uniqueId%EVERY_FRAMES;else delete after.lookAt;
   return ready;
  };
 }
}
