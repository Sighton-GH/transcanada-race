/**
 * Light for the plain materials of the Minimum level.
 *
 * Those materials are drawn without the costly parts of the others: no relief, no gloss, no reflections. They also
 * added up their light on the wrong scale, so sunlit grass came out straw yellow and every shaded wall black. Here
 * they get the same light as the full materials: the sun, the sky's glow from above and the ground's from below,
 * added on the linear scale, for about ten more multiplications a pixel.
 */
import {MaterialPluginBase} from '@babylonjs/core/Materials/materialPluginBase';
import type {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import type {MaterialDefines} from '@babylonjs/core/Materials/materialDefines';
import type {UniformBuffer} from '@babylonjs/core/Materials/uniformBuffer';
import type {HemisphericLight} from '@babylonjs/core/Lights/hemisphericLight';
import type {Scene} from '@babylonjs/core/scene';

const UNIFORMS=['plainMean','plainX','plainY','plainZ','plainXX','plainYY','plainSky','plainGround','plainUp','plainHaze'] as const;

interface Vec {x:number;y:number;z:number}

class PlainLightPlugin extends MaterialPluginBase {
 constructor(material:StandardMaterial,private readonly smooth:boolean,private readonly share:number){super(material,'PlainLight',220,{PLAINSMOOTH:false},true,true);}
 override getClassName():string{return 'PlainLightPlugin';}
 override isCompatible(shaderLanguage:number):boolean{return shaderLanguage===0||shaderLanguage===1;}
 override prepareDefines(defines:MaterialDefines):void{(defines as unknown as {PLAINSMOOTH:boolean}).PLAINSMOOTH=this.smooth;}
 override getUniforms(){return {ubo:UNIFORMS.map(name=>({name,size:4,type:'vec4'})),fragment:UNIFORMS.map(name=>`uniform vec4 ${name};`).join('')+'\n'};}
 override bindForSubMesh(uniforms:UniformBuffer,scene:Scene):void{
  const glow=scene.environmentTexture?.sphericalPolynomial,strength=scene.environmentIntensity,put=(name:string,k:Vec|undefined,less?:Vec)=>
   k?uniforms.updateFloat4(name,(k.x-(less?.x??0))*strength,(k.y-(less?.y??0))*strength,(k.z-(less?.z??0))*strength,0):uniforms.updateFloat4(name,0,0,0,0);
  put('plainMean',glow?.zz);put('plainX',glow?.x);put('plainY',glow?.y);put('plainZ',glow?.z);put('plainXX',glow?.xx,glow?.zz);put('plainYY',glow?.yy,glow?.zz);
  const sky=scene.getLightByName('sky-light') as HemisphericLight|null,on=sky?.isEnabled()?sky.intensity:0;
  uniforms.updateFloat4('plainSky',(sky?.diffuse.r??0)*on,(sky?.diffuse.g??0)*on,(sky?.diffuse.b??0)*on,0);
  uniforms.updateFloat4('plainGround',(sky?.groundColor.r??0)*on,(sky?.groundColor.g??0)*on,(sky?.groundColor.b??0)*on,0);
  const up=sky?.direction;uniforms.updateFloat4('plainUp',up?.x??0,up?.y??1,up?.z??0,this.share);
  const haze=scene.fogColor;uniforms.updateFloat4('plainHaze',haze.r**2.2,haze.g**2.2,haze.b**2.2,0);
 }
 override getCustomCode(shaderType:string,shaderLanguage=0):{[pointName:string]:string}|null{
  if(shaderType!=='fragment')return null;const wgsl=shaderLanguage===1,vec3=wgsl?'vec3f':'vec3',u=(name:string)=>(wgsl?'uniforms.':'')+name+'.rgb';
  // The sky light reaches both kinds of material whole; the sun and lamps are spread over the half sphere (1/pi).
  const sky=`mix(${u('plainGround')},${u('plainSky')},dot(normalW,normalize(${u('plainUp')}))*.5+.5)`;
  const glowAt=(n:string)=>`max(${u('plainMean')}+${u('plainX')}*${n}.x+${u('plainY')}*${n}.y+${u('plainZ')}*${n}.z+${u('plainXX')}*${n}.x*${n}.x+${u('plainYY')}*${n}.y*${n}.y,${vec3}(0.))`;
  // Smooth water mirrors the sky: its haze where it is seen flat, its blue where seen from above, and more so the flatter (its ripples soften that).
  const steep='clamp(dot(normalW,viewDirectionW),0.,1.)',mirrored=`mix(${u('plainHaze')},${glowAt('normalW')},${steep})*(.03+.97*pow(1.-${steep},3.))`,share=`${wgsl?'uniforms.':''}plainUp.w`;
  const sum=(more:string)=>`pow(max(((max(diffuseBase-${sky},${vec3}(0.))*.3183+${sky})+${glowAt('normalW')})*${share}*diffuseColor+emissiveColor${more},${vec3}(0.)),${vec3}(.4545))*baseColor.rgb;`;
  const light=`${sum('')}\n#ifdef PLAINSMOOTH\nfinalDiffuse=${sum('+'+mirrored)}\n#endif\n`;
  return {[wgsl?'!clamp\\(diffuseBase\\*diffuseColor\\+emissiveColor\\+uniforms\\.vAmbientColor,vec3f\\(0\\.0\\),vec3f\\(1\\.0\\)\\)\\*baseColor\\.rgb;?':'!clamp\\(diffuseBase\\*diffuseColor\\+emissiveColor\\+vAmbientColor,0\\.0,1\\.0\\)\\*baseColor\\.rgb;?']:light};
 }
}
/** Lights a plain material like the full ones; a smooth one (water) also mirrors the sky, and `share` darkens one whose full material has deep hollows. Call it once, before the material is first drawn. */
export function lightPlainly(material:StandardMaterial,smooth=false,share=1):void{new PlainLightPlugin(material,smooth,share);}
