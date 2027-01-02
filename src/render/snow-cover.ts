/**
 * Lying snow, for the Christmas scenery and above the snow line of the season: a material plugin that whitens what faces the sky.
 *
 * It is drawn by the material a surface already has, so it costs no texture, no mesh and no download,
 * and it follows the ground exactly. How it lies depends on the surface: ground and shoulders are
 * covered except where they are too steep to hold snow, a ploughed road keeps thin drifts, barriers,
 * bridges and signs carry it on top, and trees carry it on the lit upper side of their boughs.
 *
 * The amount is a number sent with each draw. At 0 (every other season) the surface is drawn as it
 * was, and changing it compiles no shader. Outside Christmas it lies by height, down to the snow line the whole game
 * shares (src/world/snow-line.ts), and builds up while it is snowing. The pattern is fixed to the route, not to the camera or the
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
interface SnowState {amount:number;x:number;z:number;
 /** Snow by height: how far a scene point is above the snow line, in shares of the height it thins out over, is dot(plane.xyz, point) + plane.w. */plane:[number,number,number,number]}

/** Position of the floating origin inside one repeat of the pattern. */
export function snowPatternOffset(origin:number):number{return ((origin%SNOW_PATTERN_M)+SNOW_PATTERN_M)%SNOW_PATTERN_M;}

/** Snow share of the surface (0..1) from `up` (vertical share of the normal), `drift` (8 m noise), `grain` (1.6 m noise) and `light` (brightness of the painted foliage). */
const SHARE:Readonly<Record<SnowKind,string>>={
 // Full below about 38 degrees, ragged above, bare rock beyond about 60.
 ground:'smoothstep(.36,.68,abs(up)+(drift-.5)*.26+(grain-.5)*.12)',
 // Swept by traffic and ploughs: wheel tracks nearly bare, packed snow between them, banks along the edges (`snowLane` is 0 in a track, 1 at the edge).
 road:'mix(.05,.93,smoothstep(.2,.75,snowLane+(drift-.5)*.5+(grain-.5)*.35))*(.7+.3*grain)',
 object:'smoothstep(.21,.69,up+(grain-.5)*.19+(drift-.5)*.31)*(.82+.18*grain)',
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
 const share=wgsl?SHARE[kind].replaceAll('vec2(','vec2f('):SHARE[kind],plane=wgsl?'uniforms.snowPlane':'snowPlane',set=wgsl?'var ':'float ';
 // None blows further into a tunnel than its mouth (`slOpen`, how much sky a place sees: look/scene-light.ts).
 // Where each wheel of a lane runs (lanes 3.7 m wide from 1.82 m in, surface-look.ts); the snow lies between them and beyond the lanes.
 const lane=kind!=='road'?'':`${num}across=lkPave.x*3.;${num}inLane=abs(fract((across-1.82)/3.7)*3.7-1.85);snowLane=clamp(1.-exp(-pow((inLane-.9)/.42,2.)),0.,1.)*(.3+.3*drift+.2*grain);if(across<1.5){snowLane=1.;}\n`;
 // On the road traffic draws the snow out along the lanes.
 const at=kind==='road'?`${vec}at=${wgsl?'vec2f':'vec2'}(lkPave.x*24.,lkPave.y*3.);`:`${vec}at=${position}.xz+${state}.yz;`;
 return `\n{${num}up=normalize(${normal}).y;${at}${num}lift=dot(${plane}.xyz,${position})+${plane}.w;if(${state}.x>0.||lift>-.4){${num}drift=snowNoise(at,128.);${num}grain=snowNoise(at,640.);${set}lies=clamp(lift+.5+(drift*.6+grain*.4-.5)*.7,0.,1.);lies=lies*lies*(3.-2.*lies);snowDeep=max(${state}.x,lies${kind==='road'?'*.55':''});${lane}snowShare=clamp(${share},0.,1.)*snowDeep*smoothstep(.15,.8,slOpen);snowTone=drift*.6+grain*.4;}}\n`;
}
const PREFIX='SnowCover-';
class SnowCoverPlugin extends MaterialPluginBase {
 constructor(material:Material,kind:SnowKind,private readonly state:SnowState){super(material,PREFIX+kind,210,undefined,true,true);}
 /** Babylon asks for the class name and the code while the base class is being built, when only `name` is set. */
 private get kind():SnowKind{return this.name.slice(PREFIX.length) as SnowKind;}
 /** One class name for each kind: Babylon keeps compiled shaders by it. */
 override getClassName():string{return this.name;}
 override isCompatible(shaderLanguage:number):boolean{return shaderLanguage===0||shaderLanguage===1;}
 override getUniforms(){return {ubo:[{name:'snowState',size:4,type:'vec4'},{name:'snowPlane',size:4,type:'vec4'}],fragment:'uniform vec4 snowState;\nuniform vec4 snowPlane;\n'};}
 override bindForSubMesh(uniforms:UniformBuffer):void{uniforms.updateFloat4('snowState',this.state.amount,this.state.x,this.state.z,0);uniforms.updateFloat4('snowPlane',...this.state.plane);}
 override getCustomCode(shaderType:string,shaderLanguage=0):{[pointName:string]:string}|null{
  if(shaderType!=='fragment')return null;
  const {kind}=this,wgsl=shaderLanguage===1,pbr=this._material instanceof PBRMaterial,v3=wgsl?'vec3f':'vec3';
  const code:{[pointName:string]:string}={
   CUSTOM_FRAGMENT_DEFINITIONS:(wgsl?'\nvar<private> snowShare: f32=0.;var<private> snowTone: f32=.5;var<private> snowLane: f32=0.;var<private> snowDeep: f32=0.;':'\nfloat snowShare=0.;float snowTone=.5;float snowLane=0.;float snowDeep=0.;')+(usesNoise(kind)?wgsl?WGSL_NOISE:GLSL_NOISE:'\n'),
   // The road's needs the place on the pavement, which the road's own look has worked out by the time the colour is mixed.
   ...(kind==='road'?{}:{CUSTOM_FRAGMENT_MAIN_BEGIN:shareCode(kind,wgsl)}),
  };
  // Fresh snow, linear albedo about .8, a little blue where it is thin or hollow.
  if(pbr)return {...code,
   CUSTOM_FRAGMENT_UPDATE_ALBEDO:`${kind==='road'?shareCode(kind,wgsl):''}\nsurfaceAlbedo=mix(surfaceAlbedo,mix(${v3}(.64,.7,.8),${v3}(.79,.82,.87),snowTone),snowShare);\n`,
   CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS:'\nmetallicRoughness.g=mix(metallicRoughness.g,.78,snowShare);metallicRoughness.r=metallicRoughness.r*(1.-snowShare);\n#ifdef AOSTOREINMETALMAPRED\noutParams.ambientOcclusionColor=mix(outParams.ambientOcclusionColor,'+v3+'(1.),snowShare);\n#endif\n',
   // Snow fills the small bumps of the ground's normal map, and (above) the hollows its occlusion map darkens.
   CUSTOM_FRAGMENT_BEFORE_LIGHTS:`\nnormalW=normalize(mix(normalW,normalize(${wgsl?'fragmentInputs.vNormalW':'vNormalW'}),snowShare*.8));\n`};
  const set=(name:string,value:string)=>wgsl&&name==='baseColor'?`baseColor=vec4f(${value},baseColor.a);`:name==='baseColor'?`baseColor.rgb=${value};`:`${name}=${value};`;
  // Crowns carry it by height too, so a conifer above the snow line isn't left green over white ground.
  const amount='snowDeep',plane=wgsl?'uniforms.snowPlane':'snowPlane',position=wgsl?'fragmentInputs.vPositionW':'vPositionW';
  if(usesNoise(kind))return {...code,
   CUSTOM_FRAGMENT_UPDATE_DIFFUSE:`${kind==='road'?shareCode(kind,wgsl):''}\n${set('baseColor',`mix(baseColor.rgb,mix(${v3}(.82,.855,.91),${v3}(.9,.915,.94),snowTone),snowShare)`)}${set('diffuseColor',`mix(diffuseColor,${v3}(1.),snowShare)`)}\n`};
  // Trees: the painted sprays that catch the light carry the snow, so it lies on boughs and not as a wash. A leafy crown is frosted grey-brown underneath.
  const num=wgsl?'let ':'float ',normal=wgsl?'fragmentInputs.vNormalW':'vNormalW',under=kind==='broadleaf'?`mix(baseColor.rgb,${v3}(dot(baseColor.rgb,${v3}(.4,.45,.15)))*${v3}(1.05,.98,.92),.85*${amount})`:'baseColor.rgb';
  return {...code,
   CUSTOM_FRAGMENT_UPDATE_DIFFUSE:`\n{snowDeep=max(${wgsl?'uniforms.snowState.x':'snowState.x'},smoothstep(-.5,.5,dot(${plane}.xyz,${position})+${plane}.w));${num}light=dot(baseColor.rgb,${v3}(.3,.59,.11));${num}up=normalize(${normal}).y;snowShare=clamp(${SHARE[kind]},0.,1.)*${amount};${set('baseColor',`mix(${under},${v3}(.89,.925,.97),snowShare)`)}}\n`};
 }
}

/** How fast a shower whitens the ground and how fast a settled cover goes, share a second: seconds to settle in, minutes to melt. */
export const SNOW_SETTLE_PER_S=.35,SNOW_MELT_PER_S=.012;
/** The snow of one world: one amount and one origin shared by every surface it lies on. */
export class SnowCover {
 private readonly state:SnowState={amount:0,x:0,z:0,plane:[0,0,0,-10]};private look:SceneryLook='summer';private fallen=0;
 /** Lets snow lie on these materials. Call it once for each, before they are first drawn. */
 on(kind:SnowKind,...materials:readonly Material[]):void{for(const material of materials)new SnowCoverPlugin(material,kind,this.state);}
 setLook(look:SceneryLook):void{this.look=look;this.settle();}
 /**
  * Snow that has come down in this shower, 0 to 1. Given the step, it settles in over a few seconds and melts away over
  * minutes: a shower that stops used to bare the ground in the frame it stopped, which no snow does.
  */
 setFallen(share:number,dt?:number):void{
  const want=Math.min(1,Math.max(0,Number.isFinite(share)?share:0));
  // No step: it lies at once, as a restored save or a test asks it to.
  if(dt===undefined||!Number.isFinite(dt)||dt<=0){this.fallen=want;this.settle();return;}
  const step=Math.min(1,dt);
  this.fallen=Math.min(1,Math.max(0,this.fallen+Math.max(-SNOW_MELT_PER_S*step,Math.min(SNOW_SETTLE_PER_S*step,want-this.fallen))));
  this.settle();
 }
 private settle():void{this.state.amount=this.look==='christmas'?1:this.fallen;}
 /** Snow by height: the snow line above sea level, and a point of the scene whose height above sea level is known. */
 setHeight(lineM:number,at:Readonly<{x:number;y:number;z:number}>,heightM:number,up:Readonly<{x:number;y:number;z:number}>):void{
  const k=1/SNOW_FADE_M;this.state.plane=Number.isFinite(lineM)?[up.x*k,up.y*k,up.z*k,(heightM-lineM-up.x*at.x-up.y*at.y-up.z*at.z)*k]:[0,0,0,-10];
 }
 /** `root` is where the route frame stands in the scene (minus the floating origin). */
 setRoot(root:Readonly<{x:number;z:number}>):void{this.state.x=snowPatternOffset(-root.x);this.state.z=snowPatternOffset(-root.z);}
 get amount():number{return this.state.amount;}
}
