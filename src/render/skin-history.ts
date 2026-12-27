import type {Scene} from '@babylonjs/core/scene'
import type {Mesh} from '@babylonjs/core/Meshes/mesh'
import type {SubMesh} from '@babylonjs/core/Meshes/subMesh'
import type {Material} from '@babylonjs/core/Materials/material'
import {MaterialPluginBase} from '@babylonjs/core/Materials/materialPluginBase'
import {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture'
import {Texture} from '@babylonjs/core/Materials/Textures/texture'
import type {UniformBuffer} from '@babylonjs/core/Materials/uniformBuffer'
import type {AbstractEngine} from '@babylonjs/core/Engines/abstractEngine'
import {Constants} from '@babylonjs/core/Engines/constants'

/** Skin vertices have exactly one bone. Capture the previous palette after all
 * camera passes so mirrors and shadows never advance wheel history. */
export class SkinHistory extends MaterialPluginBase {
 private readonly textures=new Map<Mesh,RawTexture>()
 private readonly drawn=new Set<Mesh>()
 private readonly next=new Map<Mesh,Float32Array>()
 constructor(material:Material,scene:Scene){
  super(material,'TrafficSkinHistory',205,undefined,true,false)
  this.registerForExtraEvents=true
  this._enable(true)
  // Only upload once the previous frame has actually been submitted.
  scene.onBeforeRenderObservable.add(()=>{
   for(const mesh of this.drawn){const data=this.next.get(mesh);if(data)this.textures.get(mesh)?.update(data)}
   this.drawn.clear()
  })
  scene.onAfterRenderObservable.add(()=>{
   for(const mesh of this.drawn){
    const matrices=mesh.skeleton?.getTransformMatrices(mesh)
    if(matrices){
     const next=this.next.get(mesh)
     if(next)next.set(matrices)
     else this.next.set(mesh,matrices.slice())
    }
   }
  })
 }
 override isCompatible(){return true}
 override getClassName(){return 'TrafficSkinHistory'}
 override getSamplers(out:string[]){out.push('oldSkin')}
 override hardBindForSubMesh(u:UniformBuffer,scene:Scene,_engine:AbstractEngine,part:SubMesh){
  const mesh=part.getRenderingMesh() as Mesh
  const skeleton=mesh.skeleton
  if(!skeleton?.isUsingTextureForMatrices||!scene.prePassRenderer?.enabled)return
  let texture=this.textures.get(mesh)
  if(!texture){
   const data=skeleton.getTransformMatrices(mesh)
   texture=RawTexture.CreateRGBATexture(data,data.length/4,1,scene,false,false,Texture.NEAREST_SAMPLINGMODE,Constants.TEXTURETYPE_FLOAT)
   this.textures.set(mesh,texture)
   mesh.onDisposeObservable.addOnce(()=>{this.textures.get(mesh)?.dispose();this.textures.delete(mesh);this.drawn.delete(mesh);this.next.delete(mesh)})
  }
  this.drawn.add(mesh)
  u.setTexture('oldSkin',texture)
 }
 override getCustomCode(stage:string,language=0){
  if(stage!=='vertex'||language!==1)return null
  const gate='\n#if defined(PREPASS_VELOCITY_LINEAR) && defined(BONETEXTURE) && NUM_BONE_INFLUENCERS == 1 && !defined(USE_VERTEX_PULLING)\n'
  return {CUSTOM_VERTEX_DEFINITIONS:gate+'var oldSkin: texture_2d<f32>;\n#endif\n',
   CUSTOM_VERTEX_MAIN_END:gate+`
    let boneColumn=i32(vertexInputs.matricesIndices[0])*4;
    let oldBone=mat4x4f(textureLoad(oldSkin,vec2i(boneColumn,0),0),
      textureLoad(oldSkin,vec2i(boneColumn+1,0),0),textureLoad(oldSkin,vec2i(boneColumn+2,0),0),
      textureLoad(oldSkin,vec2i(boneColumn+3,0),0));
    vertexOutputs.vCurrentPosition=scene.viewProjection*worldPos;
    vertexOutputs.vPreviousPosition=scene.previousViewProjection*finalPreviousWorld*oldBone*vec4f(positionUpdated,1.);
#endif
`}
 }
}
