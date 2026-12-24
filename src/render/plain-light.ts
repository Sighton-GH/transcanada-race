/**
 * Light for the plain materials of the Minimum level.
 *
 * Those materials are drawn without the costly parts of the others: no relief, no gloss, no reflections. They also
 * added up their light on the wrong scale, so sunlit grass came out straw yellow and every shaded wall black. Here
 * they get the same light as the full materials: the sun, the sky's glow from above and the ground's from below,
 * added on the linear scale, for a few multiplications more a pixel.
 */
import {MaterialPluginBase} from '@babylonjs/core/Materials/materialPluginBase';
import type {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import type {MaterialDefines} from '@babylonjs/core/Materials/materialDefines';
import type {UniformBuffer} from '@babylonjs/core/Materials/uniformBuffer';
import type {HemisphericLight} from '@babylonjs/core/Lights/hemisphericLight';
import type {Scene} from '@babylonjs/core/scene';
import {SceneLight} from './look/scene-light';

const UNIFORMS=['plainMean','plainX','plainY','plainZ','plainXX','plainYY','plainHaze'] as const;
/** Share of a lamp's or the sun's strength that a matt surface sends on to the eye. */
const MATT=1/Math.PI;

interface Vec {x:number;y:number;z:number}

class PlainLightPlugin extends MaterialPluginBase {
 constructor(material:StandardMaterial,private readonly smooth:boolean,private readonly share:number){super(material,'PlainLight',220,{PLAINSMOOTH:false},true,true);}
 override getClassName():string{return 'PlainLightPlugin';}
 override isCompatible(shaderLanguage:number):boolean{return shaderLanguage===0||shaderLanguage===1;}
 override prepareDefines(defines:MaterialDefines):void{(defines as unknown as {PLAINSMOOTH:boolean}).PLAINSMOOTH=this.smooth;}
 override getUniforms(){return {ubo:UNIFORMS.map(name=>({name,size:4,type:'vec4'})),fragment:UNIFORMS.map(name=>`uniform vec4 ${name};`).join('')+'\n'};}
 /**
  * The glow of everything around is one sum over the surface's direction n: a mean, a part for each axis and two squares.
  * The sky light, a straight blend from below to above, is folded into the same numbers. The engine has already added it
  * once at a lamp's share, so only the rest of it goes in here.
  */
 /** The numbers are the same for every draw of a frame, so they are worked out once. */
 private readonly sums=new Map<string,[number,number,number,number]>();private summedAt=-1;
 private sum(scene:Scene):void{
  this.summedAt=scene.getFrameId();
  const glow=scene.environmentTexture?.sphericalPolynomial,strength=scene.environmentIntensity*this.share,light=scene.getLightByName('sky-light') as HemisphericLight|null,on=light?.isEnabled()?light.intensity*(1-MATT)*this.share:0;
  const up=light?.direction,length=up?up.length()||1:1,none:Vec={x:0,y:0,z:0},above:Vec=light?{x:light.diffuse.r*on,y:light.diffuse.g*on,z:light.diffuse.b*on}:none,below:Vec=light?{x:light.groundColor.r*on,y:light.groundColor.g*on,z:light.groundColor.b*on}:none;
  const put=(name:string,k:Vec|undefined,less:Vec|undefined,skyShare:number,groundShare:number)=>{
   const at=(c:'x'|'y'|'z')=>((k?.[c]??0)-(less?.[c]??0))*strength+above[c]*skyShare+below[c]*groundShare;this.sums.set(name,[at('x'),at('y'),at('z'),name==='plainMean'?MATT*this.share:0]);};
  const lean=(k:number|undefined)=>(k??0)/length*.5;
  put('plainMean',glow?.zz,undefined,.5,.5);put('plainX',glow?.x,undefined,lean(up?.x),-lean(up?.x));put('plainY',glow?.y,undefined,lean(up?.y),-lean(up?.y));put('plainZ',glow?.z,undefined,lean(up?.z),-lean(up?.z));
  put('plainXX',glow?.xx,glow?.zz,0,0);put('plainYY',glow?.yy,glow?.zz,0,0);
  const haze=scene.fogColor;this.sums.set('plainHaze',[haze.r**2.2,haze.g**2.2,haze.b**2.2,0]);
 }
 override bindForSubMesh(uniforms:UniformBuffer,scene:Scene):void{
  if(this.summedAt!==scene.getFrameId())this.sum(scene);
  for(const [name,[x,y,z,w]] of this.sums)uniforms.updateFloat4(name,x,y,z,w);
 }
 override getCustomCode(shaderType:string,shaderLanguage=0):{[pointName:string]:string}|null{
  if(shaderType!=='fragment')return null;const wgsl=shaderLanguage===1,vec3=wgsl?'vec3f':'vec3',u=(name:string)=>(wgsl?'uniforms.':'')+name+'.rgb';
  const glow=`max(${u('plainMean')}+${u('plainX')}*normalW.x+${u('plainY')}*normalW.y+${u('plainZ')}*normalW.z+${u('plainXX')}*(normalW.x*normalW.x)+${u('plainYY')}*(normalW.y*normalW.y),${vec3}(0.))`,matt=(wgsl?'uniforms.':'')+'plainMean.w';
  // Smooth water mirrors the sky: its haze where it is seen flat, its glow where seen from above, and more so the flatter (its ripples soften that).
  const steep='clamp(dot(normalW,viewDirectionW),0.,1.)',mirrored=`mix(${u('plainHaze')},${glow},${steep})*(.03+.97*pow(1.-${steep},3.))`;
  const sum=(more:string)=>`pow(max((diffuseBase*${matt}+${glow})*diffuseColor+emissiveColor${more},${vec3}(0.)),${vec3}(.4545))*baseColor.rgb;`;
  const light=`${sum('')}\n#ifdef PLAINSMOOTH\nfinalDiffuse=${sum('+'+mirrored)}\n#endif\n`;
  return {[wgsl?'!clamp\\(diffuseBase\\*diffuseColor\\+emissiveColor\\+uniforms\\.vAmbientColor,vec3f\\(0\\.0\\),vec3f\\(1\\.0\\)\\)\\*baseColor\\.rgb;?':'!clamp\\(diffuseBase\\*diffuseColor\\+emissiveColor\\+vAmbientColor,0\\.0,1\\.0\\)\\*baseColor\\.rgb;?']:light};
 }
}
/** Lights a plain material like the full ones; a smooth one (water) also mirrors the sky, and `share` darkens one whose full material has deep hollows. Call it once, before the material is first drawn. */
export function lightPlainly(material:StandardMaterial,smooth=false,share=1):void{
 // With the shared light in the scene (look/scene-light.ts) every material is lit alike already, so a second sum would be thrown away.
 if(!SceneLight.find(material.getScene()))new PlainLightPlugin(material,smooth,share);
}
