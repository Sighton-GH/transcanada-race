/**
 * Thin things seen from far off: bridge cables, wires.
 *
 * A 16 cm cable is narrower than a pixel from about 120 m on. The screen then hits it here and misses it there, and
 * it breaks into dots that crawl as the car moves. Here such a line is never drawn narrower than a pixel and a bit:
 * it is drawn that wide, and as see-through as it is too wide. It fades with distance into a soft, steady line, at
 * the same cost as before and whatever smoothing the quality level has.
 *
 * Geometry marks its thin members with `thinLineU` as the u of every vertex, and shares the corner vertices between
 * its long faces, so that their normals point away from its middle.
 */
import {MaterialPluginBase} from '@babylonjs/core/Materials/materialPluginBase';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import {Material} from '@babylonjs/core/Materials/material';
import type {UniformBuffer} from '@babylonjs/core/Materials/uniformBuffer';
import type {AbstractEngine} from '@babylonjs/core/Engines/abstractEngine';
import type {Scene} from '@babylonjs/core/scene';
import {THIN_LINE_U} from '../world/thin-members';

/** Drawn half width of the thinnest line, in pixels. */
const HALF_PIXELS=.62;

class ThinLinePlugin extends MaterialPluginBase {
 constructor(material:Material){super(material,'ThinLine',215,undefined,true,true);}
 override getClassName():string{return 'ThinLinePlugin';}
 override isCompatible(shaderLanguage:number):boolean{return shaderLanguage===0||shaderLanguage===1;}
 override getAttributes(attributes:string[]):void{if(!attributes.includes('uv'))attributes.push('uv');}
 override getUniforms(){return {ubo:[{name:'thinLine',size:4,type:'vec4'}],vertex:'uniform vec4 thinLine;\n'};}
 /** Width of a pixel at one metre from the camera, in metres. */
 override bindForSubMesh(uniforms:UniformBuffer,scene:Scene,engine:AbstractEngine):void{
  const camera=scene.activeCamera;uniforms.updateFloat4('thinLine',camera?2*Math.tan(camera.fov/2)/Math.max(1,engine.getRenderHeight(true)):0,0,0,0);
 }
 override getCustomCode(shaderType:string,shaderLanguage=0):{[pointName:string]:string}|null{
  const wgsl=shaderLanguage===1,pbr=this._material instanceof PBRMaterial;
  if(shaderType==='vertex')return wgsl?{
   CUSTOM_VERTEX_DEFINITIONS:'\n#ifndef UV1\nattribute uv: vec2f;\n#endif\nvarying vThin: f32;\n',
   CUSTOM_VERTEX_UPDATE_WORLDPOS:`\n{let half=max(.001,${THIN_LINE_U}.-vertexInputs.uv.x);let across=max(half,(scene.viewProjection*worldPos).w*uniforms.thinLine.x*${HALF_PIXELS});worldPos=vec4f(worldPos.xyz+normalize(vertexInputs.normal)*(across-half)*1.4142,worldPos.w);vertexOutputs.vThin=half/across;}\n`,
  }:{
   CUSTOM_VERTEX_DEFINITIONS:'\n#ifndef UV1\nattribute vec2 uv;\n#endif\nvarying float vThin;\n',
   CUSTOM_VERTEX_UPDATE_WORLDPOS:`\n{float thinHalf=max(.001,${THIN_LINE_U}.-uv.x),across=max(thinHalf,(viewProjection*worldPos).w*thinLine.x*${HALF_PIXELS});worldPos.xyz+=normalize(normal)*(across-thinHalf)*1.4142;vThin=thinHalf/across;}\n`,
  };
  if(shaderType!=='fragment')return null;
  const colour=pbr?'finalColor':'color';
  return {CUSTOM_FRAGMENT_DEFINITIONS:wgsl?'\nvarying vThin: f32;\n':'\nvarying float vThin;\n',
   CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR:wgsl?`\n${colour}=vec4f(${colour}.rgb,${colour}.a*fragmentInputs.vThin);\n`:`\n${colour}.a*=vThin;\n`};
 }
}
/** Lets a material draw thin members. Call it once, before the material is first drawn. */
export function drawThinLines(material:Material):void{
 material.transparencyMode=Material.MATERIAL_ALPHABLEND;material.backFaceCulling=true;new ThinLinePlugin(material);
}
