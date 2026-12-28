import {trials as pack} from '../../trials/pack-6';
/**
 * Rain on the windscreen, seen from the driver's seat: drops that gather, run up the glass with speed and go with every
 * pass of the wipers. One sheet across the driver's view, a little ahead of the eye, so the dash and the pillars hide it.
 */
import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {Material} from '@babylonjs/core/Materials/material';
import {MaterialPluginBase} from '@babylonjs/core/Materials/materialPluginBase';
import type {UniformBuffer} from '@babylonjs/core/Materials/uniformBuffer';
import {Color3} from '@babylonjs/core/Maths/math.color';
import {Quaternion,type Vector3} from '@babylonjs/core/Maths/math.vector';
import type {Scene} from '@babylonjs/core/scene';
import {toGlsl,toWgsl} from './shader-dialect';

/** Passes of the wipers a second (car.ts moves the arms at this pace). */
export const WIPER_HZ=.68;
const AHEAD_M=.82;
export const WINDSCREEN_PARTS={FUNCTIONS:`
vec3 glassHash(vec2 p){vec3 q=fract(vec3(p.x,p.y,p.x)*vec3(.1031,.103,.0973));vec3 r=q+dot(q,q.yzx+33.33);return fract((r.xxy+r.yzz)*r.zyx);}
/** One layer of drops: how much water stands at a place of the glass, and which way its surface leans. */
vec3 glassDrops(vec2 at,float grid,float wet,float seed){
 vec2 cell=floor(at*grid);vec2 inside=fract(at*grid)-.5;vec3 own=glassHash(cell+seed);float size=(.08+.17*own.z*own.z)*smoothstep(own.x*.9,own.x*.9+.25,wet);
 vec2 off=inside-(own.xy-.5)*.5;off=vec2(off.x*1.15,off.y);float r=length(off)/max(.001,size);
 if(r>=1.||size<.02){return vec3(0.);}
 return vec3(off/max(.001,size),(1.-r*r));
}
`,MAIN:`
{
 vec2 at=glassAt.xy;float speed=glassState.z;float time=glassState.y;
 // Water since the last pass of the wipers; along the edges they never reach it stays.
 vec2 arm=vec2(at.x-.27*sign(at.x),at.y+.26);
 float arc=length(arm);float reach=(1.-smoothstep(.54,.58,arc))*smoothstep(-.23,-.14,at.y);
 // Invert the cosine drive of the two arms to find the last blade passage here.
 float travel=clamp(.5-.54*arm.x/max(.001,arc),.0,1.);
 float outward=acos(1.-2.*travel)*.15915494;
 float age=min(fract(glassState.w-outward),fract(glassState.w+outward));
 float wet=glassState.x*mix(1.,.06+.94*smoothstep(.0,.57,age),reach);
 ${pack.weather==='a'?'at=at+vec2(.017*sin(time*1.36+at.y*6.)+.044*at.y*sign(at.x)*smoothstep(8.,38.,speed),0.);':''}
 float run=time*speed*.035;vec3 a=glassDrops(at,26.,wet,3.);vec3 b=glassDrops(at+vec2(.31,.17),54.,wet*.9,17.);vec3 c=glassDrops(vec2(at.x*1.7,at.y*.55-run),19.,wet*.55*smoothstep(6.,30.,speed),41.);
 vec3 drop=a;if(b.z>drop.z){drop=b;}if(c.z>drop.z){drop=c;}
 // A drop turns the view upside down: sky in its foot, dark road in its crown, a bright rim.
 float light=.5-drop.y*.62;float rim=smoothstep(.0,.35,drop.z);glassColour=glassLight.xyz*mix(.28,1.25,clamp(light,0.,1.));glassAlpha=rim*.36*step(.001,drop.z)*smoothstep(-.19,-.13,at.y);
 ${pack.weather==='a'?`
 float steam=glassState.x*(1.-.85*reach)*smoothstep(.16,.58,length(at*vec2(.85,1.6)))*.23;
 glassAlpha=max(glassAlpha,steam);
 glassColour=mix(glassColour,glassLight.xyz*.75,steam*3.);
 `:''}
 float dirt=glassLight.w*(1.-reach)*smoothstep(.32,.72,abs(at.x));
 glassColour=mix(glassColour,vec3(.32,.26,.17),dirt);glassAlpha=max(glassAlpha,dirt*.13);
}
`} as const;
const UNIFORMS=['glassState','glassLight'] as const;
class GlassPlugin extends MaterialPluginBase {
 constructor(material:Material,private readonly state:{wet:number;timeS:number;speed:number;sinceWiped:number;dirt:number;light:readonly [number,number,number]}){super(material,'WindscreenRain',95,undefined,true,true);}
 override getClassName():string{return 'WindscreenRain';}
 override isCompatible(language:number):boolean{return language===0||language===1;}
 override getUniforms(){return {ubo:UNIFORMS.map(name=>({name,size:4,type:'vec4'})),fragment:UNIFORMS.map(n=>`uniform vec4 ${n};`).join('\n')+'\n'};}
 override bindForSubMesh(u:UniformBuffer):void{const s=this.state;u.updateFloat4('glassState',s.wet,s.timeS%3600,s.speed,s.sinceWiped);u.updateFloat4('glassLight',s.light[0],s.light[1],s.light[2],s.dirt);}
 override getCustomCode(shaderType:string,language=0):{[pointName:string]:string}|null{
  const wgsl=language===1,carry=wgsl?'\nvarying glassAt: vec2f;\n':'\nvarying vec2 glassAt;\n',write=(s:string)=>wgsl?toWgsl(s,{uniforms:UNIFORMS,varyings:['glassAt']}):toGlsl(s);
  if(shaderType==='vertex')return {CUSTOM_VERTEX_DEFINITIONS:carry,CUSTOM_VERTEX_MAIN_END:wgsl?'\nvertexOutputs.glassAt=vertexInputs.position.xy;\n':'\nglassAt=position.xy;\n'};
  if(shaderType!=='fragment')return null;
  return {CUSTOM_FRAGMENT_DEFINITIONS:carry+(wgsl?'var<private> glassAlpha: f32;var<private> glassColour: vec3f;\n':'float glassAlpha;vec3 glassColour;\n')+write(WINDSCREEN_PARTS.FUNCTIONS),
   CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR:`${write(WINDSCREEN_PARTS.MAIN)}\ncolor=${wgsl?'vec4f':'vec4'}(pow(glassColour,${wgsl?'vec3f':'vec3'}(.4545)),glassAlpha);\n`};
 }
}
export class WindscreenRain {
 private readonly mesh:Mesh;private readonly material:StandardMaterial;private readonly state={wet:0,timeS:0,speed:0,sinceWiped:0,dirt:0,light:[.5,.5,.5] as readonly [number,number,number]};
 constructor(scene:Scene){
  const m=this.material=new StandardMaterial('weather-windscreen',scene);m.disableLighting=true;m.emissiveColor=Color3.White();m.diffuseColor=Color3.Black();m.specularColor=Color3.Black();m.backFaceCulling=false;m.fogEnabled=false;m.alpha=.999;m.transparencyMode=Material.MATERIAL_ALPHABLEND;m.disableDepthWrite=true;new GlassPlugin(m,this.state);
  this.mesh=MeshBuilder.CreatePlane('windscreen-rain',{width:2.1,height:1.05},scene);this.mesh.material=m;this.mesh.isPickable=false;this.mesh.alwaysSelectAsActiveMesh=true;this.mesh.alphaIndex=6000;this.mesh.rotationQuaternion=Quaternion.Identity();this.mesh.setEnabled(false);
 }
 /** The discarded cockpit pass also needs the wet glass pipeline in dry weather. */
 rehearse():()=>void{
  const enabled=this.mesh.isEnabled(false);
  this.mesh.setEnabled(true);
  return ()=>this.mesh.setEnabled(enabled);
 }
 /** `wet` 0..1: how hard it rains on the glass; 0 hides it. `turn`: how the car stands. */
 update(wet:number,eye:Vector3,forward:readonly [number,number,number],turn:Quaternion|null,timeS:number,speed:number,light:readonly [number,number,number],dirt=0):void{
  const on=wet>.02||dirt>.08;this.mesh.setEnabled(on);if(!on)return;const s=this.state;s.dirt=dirt;s.wet=wet<=.02?0:Math.min(1,.35+.65*wet);s.timeS=timeS;s.speed=Math.abs(speed);s.light=light;
  // The arms cross the glass twice a turn.
  s.sinceWiped=(timeS*WIPER_HZ)%1;this.mesh.position.set(eye.x+forward[0]*AHEAD_M,eye.y+forward[1]*AHEAD_M+.06,eye.z+forward[2]*AHEAD_M);if(turn)this.mesh.rotationQuaternion!.copyFrom(turn);
 }
 dispose():void{this.mesh.dispose();this.material.dispose();}
}
