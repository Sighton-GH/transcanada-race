/**
 * Lying snow, for the Christmas scenery and above the snow line of the season: a material plugin that whitens what faces the sky.
 *
 * It is drawn by the material a surface already has, so it costs no texture, no mesh and no download,
 * and it follows the ground exactly. How it lies depends on the surface: ground and shoulders are
 * covered except where they are too steep to hold snow, a ploughed road keeps thin drifts, barriers,
 * bridges and signs carry it on top, and trees carry it on the lit upper side of their boughs.
 *
 * The amount is a number sent with each draw. At 0 the surface is drawn as it
 * was, and changing it compiles no shader. The pattern is fixed to the route, not to the camera or the
 * floating origin. It changes the picture only: grip and collision never read it.
 */
import {MaterialPluginBase} from '@babylonjs/core/Materials/materialPluginBase';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type {Material} from '@babylonjs/core/Materials/material';
import type {UniformBuffer} from '@babylonjs/core/Materials/uniformBuffer';
import {SNOW_FADE_M} from '../world/snow-line';
import type {SceneryLook} from './scenery-look';

/** How snow lies on a surface. */
export type SnowKind='ground'|'road'|'object'|'conifer'|'broadleaf';
/** The drift pattern repeats after this many metres; every noise cell divides it, so it repeats without a seam. */
export const SNOW_PATTERN_M=1024;
const NO_LINE=1e6;
interface SnowState {amount:number;x:number;z:number;/** 0 by day to 1 after dark. */night:number;/** Height in the scene at which half the ground is white in winter; very high when no line applies. */line:number}

/** Position of the floating origin inside one repeat of the pattern. */
export function snowPatternOffset(origin:number):number{return ((origin%SNOW_PATTERN_M)+SNOW_PATTERN_M)%SNOW_PATTERN_M;}

/** Snow share of the surface (0..1) from `up` (vertical share of the normal), `drift` (8 m noise), `grain` (1.6 m noise) and `light` (brightness of the painted foliage). */
const SHARE:Readonly<Record<SnowKind,string>>={
 // Full below about 38 degrees, ragged above, bare rock beyond about 60.
 ground:'smoothstep(.36,.68,abs(up)+(drift-.5)*.26+(grain-.5)*.12)',
 // Swept by traffic and ploughs: a dusting, and thin drifts blown across it in wisps.
 road:'.13+.68*smoothstep(.4,.7,drift*.4+snowNoise(at+vec2(drift*11.,-drift*7.),384.)*.36+snowNoise(at+vec2(-grain*1.5,grain),2560.)*.24)',
 object:'smoothstep(.45,.75,up+(grain-.5)*.12)',
 conifer:'smoothstep(.07,.34,light)*(.62+.38*clamp(up,0.,1.))',
 broadleaf:'.35+.6*smoothstep(.12,.42,light)',
};
const usesNoise=(kind:SnowKind)=>kind==='ground'||kind==='road'||kind==='object';

/** The same source in both shading languages: `let`/`fn` spellings are the only difference. */
const GLSL_NOISE=`
float snowHash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float snowNoise(vec2 at,float cells){vec2 p=at*cells/${SNOW_PATTERN_M}.;vec2 i=floor(p);vec2 f=p-i;f=f*f*(3.-2.*f);vec2 a=mod(i,cells);vec2 b=mod(i+1.,cells);
return mix(mix(snowHash(a),snowHash(vec2(b.x,a.y)),f.x),mix(snowHash(vec2(a.x,b.y)),snowHash(b),f.x),f.y);}
`;
const WGSL_NOISE=`
fn snowHash(p: vec2f)->f32 {var q=fract(vec3f(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
fn snowWrap(p: vec2f,cells: f32)->vec2f {return p-floor(p/cells)*cells;}
fn snowNoise(at: vec2f,cells: f32)->f32 {let p=at*cells/${SNOW_PATTERN_M}.;let i=floor(p);var f=p-i;f=f*f*(3.-2.*f);let a=snowWrap(i,cells);let b=snowWrap(i+1.,cells);
return mix(mix(snowHash(a),snowHash(vec2f(b.x,a.y)),f.x),mix(snowHash(vec2f(a.x,b.y)),snowHash(b),f.x),f.y);}
`;
/** The share is worked out before the lighting, from the surface's own normal: a normal map would speckle it. */
function shareCode(kind:SnowKind,wgsl:boolean):string{
 const normal=wgsl?'fragmentInputs.vNormalW':'vNormalW',position=wgsl?'fragmentInputs.vPositionW':'vPositionW',state=wgsl?'uniforms.snowState':'snowState',num=wgsl?'let ':'float ',vec=wgsl?'let ':'vec2 ';
 if(!usesNoise(kind))return '';
 const share=wgsl?SHARE[kind].replaceAll('vec2(','vec2f('):SHARE[kind],line=wgsl?'uniforms.snowLine':'snowLine';
 // Above the winter snow line as at Christmas; the edge breaks into patches (src/world/snow-line.ts). Ploughs keep the road itself clear.
 const here=kind==='road'?`${state}.x`:`max(${state}.x,smoothstep(0.,1.,(${position}.y-${line})/${SNOW_FADE_M}.+.5+(drift-.5)*.7))`;
 return `\nif(${state}.x>0.||${position}.y>${line}-${SNOW_FADE_M}.){${num}up=normalize(${normal}).y;${vec}at=${position}.xz+${state}.yz;${num}drift=snowNoise(at,128.);${num}grain=snowNoise(at,640.);snowShare=clamp(${share},0.,1.)*${here};snowTone=drift*.6+grain*.4;}\n`;
}
const PREFIX='SnowCover-';
class SnowCoverPlugin extends MaterialPluginBase {
 constructor(material:Material,kind:SnowKind,private readonly state:SnowState){super(material,PREFIX+kind,210,undefined,true,true);}
 /** Babylon asks for the class name and the code while the base class is being built, when only `name` is set. */
 private get kind():SnowKind{return this.name.slice(PREFIX.length) as SnowKind;}
 /** One class name for each kind: Babylon keeps compiled shaders by it. */
 override getClassName():string{return this.name;}
 override isCompatible(shaderLanguage:number):boolean{return shaderLanguage===0||shaderLanguage===1;}
 override getUniforms(){return {ubo:[{name:'snowState',size:4,type:'vec4'},{name:'snowLine',size:1,type:'float'}],fragment:'uniform vec4 snowState;uniform float snowLine;\n'};}
 override bindForSubMesh(uniforms:UniformBuffer):void{uniforms.updateFloat4('snowState',this.state.amount,this.state.x,this.state.z,this.state.night);uniforms.updateFloat('snowLine',this.state.line);}
 override getCustomCode(shaderType:string,shaderLanguage=0):{[pointName:string]:string}|null{
  if(shaderType!=='fragment')return null;
  const {kind}=this,wgsl=shaderLanguage===1,pbr=this._material instanceof PBRMaterial,v3=wgsl?'vec3f':'vec3';
  const code:{[pointName:string]:string}={
   CUSTOM_FRAGMENT_DEFINITIONS:(wgsl?'\nvar<private> snowShare: f32=0.;var<private> snowTone: f32=.5;':'\nfloat snowShare=0.;float snowTone=.5;')+(usesNoise(kind)?wgsl?WGSL_NOISE:GLSL_NOISE:'\n'),
   CUSTOM_FRAGMENT_MAIN_BEGIN:shareCode(kind,wgsl),
  };
  // Fresh snow, linear albedo about .85, a little blue where it is thin or hollow.
  if(pbr)return {...code,
   CUSTOM_FRAGMENT_UPDATE_ALBEDO:`\nsurfaceAlbedo=mix(surfaceAlbedo,mix(${v3}(.76,.81,.89),${v3}(.9,.92,.95),snowTone),snowShare);\n`,
   CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS:'\nmetallicRoughness.g=mix(metallicRoughness.g,.78,snowShare);metallicRoughness.r=metallicRoughness.r*(1.-snowShare);\n#ifdef AOSTOREINMETALMAPRED\noutParams.ambientOcclusionColor=mix(outParams.ambientOcclusionColor,'+v3+'(1.),snowShare);\n#endif\n',
   // Snow fills the small bumps of the ground's normal map, and (above) the hollows its occlusion map darkens.
   CUSTOM_FRAGMENT_BEFORE_LIGHTS:`\nnormalW=normalize(mix(normalW,normalize(${wgsl?'fragmentInputs.vNormalW':'vNormalW'}),snowShare*.8));\n`};
  const set=(name:string,value:string)=>wgsl&&name==='baseColor'?`baseColor=vec4f(${value},baseColor.a);`:name==='baseColor'?`baseColor.rgb=${value};`:`${name}=${value};`;
  const at=wgsl?'fragmentInputs.vPositionW':'vPositionW',line=wgsl?'uniforms.snowLine':'snowLine',amount=usesNoise(kind)?'':'snowHere';
  // The plain material is lit in display values, so faint light leaves its snow far darker than the ground's: this evens them out after dark.
  const faint=`${v3}(.15,.158,.2)*snowShare*${wgsl?'uniforms.snowState.w':'snowState.w'}`;code.CUSTOM_FRAGMENT_BEFORE_FOG=wgsl?`\ncolor=vec4f(color.rgb+${faint},color.a);\n`:`\ncolor.rgb+=${faint};\n`;
  if(usesNoise(kind))return {...code,
   CUSTOM_FRAGMENT_UPDATE_DIFFUSE:`\n${set('baseColor',`mix(baseColor.rgb,mix(${v3}(.84,.88,.94),${v3}(.94,.955,.975),snowTone),snowShare)`)}${set('diffuseColor',`mix(diffuseColor,${v3}(1.),snowShare)`)}\n`};
  // Trees: the painted sprays that catch the light carry the snow, so it lies on boughs and not as a wash. A leafy crown is frosted grey-brown underneath.
  const num=wgsl?'let ':'float ',normal=wgsl?'fragmentInputs.vNormalW':'vNormalW',under=kind==='broadleaf'?`mix(baseColor.rgb,${v3}(dot(baseColor.rgb,${v3}(.4,.45,.15)))*${v3}(1.05,.98,.92),.85*${amount})`:'baseColor.rgb';
  return {...code,
   CUSTOM_FRAGMENT_UPDATE_DIFFUSE:`\n{${num}snowHere=max(${wgsl?'uniforms.snowState.x':'snowState.x'},smoothstep(0.,1.,(${at}.y-${line})/${SNOW_FADE_M}.+.5));${num}light=dot(baseColor.rgb,${v3}(.3,.59,.11));${num}up=normalize(${normal}).y;snowShare=clamp(${SHARE[kind]},0.,1.)*${amount};${set('baseColor',`mix(${under},${v3}(.89,.925,.97),snowShare)`)}}\n`};
 }
}

/** The snow of one world: one amount and one origin shared by every surface it lies on. */
export class SnowCover {
 private readonly state:SnowState={amount:0,x:0,z:0,night:0,line:NO_LINE};
 /** Lets snow lie on these materials. Call it once for each, before they are first drawn. */
 on(kind:SnowKind,...materials:readonly Material[]):void{for(const material of materials)new SnowCoverPlugin(material,kind,this.state);}
 setLook(look:SceneryLook):void{this.state.amount=look==='christmas'?1:0;}
 /** Height in the scene of the winter snow line; none when left out. */
 setLine(y=NO_LINE):void{this.state.line=y;}
 /** `root` is where the route frame stands in the scene (minus the floating origin). */
 setRoot(root:Readonly<{x:number;z:number}>):void{this.state.x=snowPatternOffset(-root.x);this.state.z=snowPatternOffset(-root.z);}
 /** Sun height (sine of its elevation): sets how dark it is. */
 setSun(sunY:number):void{this.state.night=1-Math.min(1,Math.max(0,(sunY+.1)/.35));}
 get amount():number{return this.state.amount;}
}
