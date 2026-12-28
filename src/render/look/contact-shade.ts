import {trials as pack} from '../../trials/pack-6';
/**
 * The soft shade where things meet: under a car, along the foot of a barrier, between tufts and in the folds of a rock
 * face. The sun's shadow map knows only the sun; the light of the whole sky is kept out too wherever something stands
 * close by, and without that everything seems to float a little above the ground.
 *
 * It is worked out from the finished picture. The usual way draws the whole scene a second time to learn how far off each
 * dot is. Here every solid surface writes that itself, into the picture's own fourth channel (scene-light.ts), which
 * nothing used: no extra drawing, and grass that sways, leaves and turning wheels are exactly where they are seen.
 *
 * One over the distance changes evenly across a flat surface on the screen. So of two dots on opposite sides of a third,
 * the average is the third's own value on any flat surface, however steeply it is seen; where the average is nearer, the
 * place lies in a hollow. That needs no surface directions, and a flat road never shades itself.
 */
import {PostProcess} from '@babylonjs/core/PostProcesses/postProcess';
import {PostProcessRenderEffect} from '@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderEffect';
import {PostProcessRenderPipeline} from '@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipeline';
import {ShaderStore} from '@babylonjs/core/Engines/shaderStore';
import {ShaderLanguage} from '@babylonjs/core/Materials/shaderLanguage';
import {Constants} from '@babylonjs/core/Engines/constants';
import type {AbstractEngine} from '@babylonjs/core/Engines/abstractEngine';
import type {Effect} from '@babylonjs/core/Materials/effect';
import type {Camera} from '@babylonjs/core/Cameras/camera';
import type {Scene} from '@babylonjs/core/scene';
import {SceneLight} from './scene-light';
import {toGlsl,toWgsl} from './shader-dialect';

/** Pairs of dots looked at around each dot, by look level: none below High. */
export const SHADE_PAIRS:readonly number[]=[0,0,0,6,8,12];
/** The size of the hollows it looks for, metres, and the share of the light the deepest one loses. */
export const SHADE_REACH_M=1.7,SHADE_STRENGTH=.78;
/** The shade is worked out at this share of the picture's width and height, and laid on it smoothly. */
const SHARE=.5;
const UNIFORMS=['shadeView','shadeHow','shadeSize'] as const;

/** `shadeView`: half the picture's width and height at one metre, reach, scale of the distance channel. `shadeHow`: pairs, strength, haze per metre, light on open white ground. `shadeSize`: dots across and down. */
export const SHADE=`
float shadeNear(vec2 uv){vec2 off=(uv*2.-vec2(1.))*shadeView.xy;return max(0.,tex2Lod(textureSampler,uv,0.).w-1.)/shadeView.w*sqrt(1.+dot(off,off));}
vec2 shadeAt(vec2 uv){
 float here=shadeNear(uv);if(here<.004){return vec2(1.,here);}
 float z=1./here;vec2 dot2=floor(uv*shadeSize.xy);vec2 cell=floor(fract(dot2*.25)*4.+vec2(.01));float spin=(cell.x+4.*cell.y+.5)*.0625;float step2=fract((cell.x*5.+cell.y*3.)*.0625*3.+.03);
 float reach=clamp(shadeView.z*here/(2.*shadeView.y),3./shadeSize.y,.16);float metres=2.*shadeView.y*z;
 float hidden=0.;
 for(int i=0;i<16;i++){
  float n=float(i);if(n>=shadeHow.x){break;}
  float share=(n+step2)/shadeHow.x;float along=reach*(.06+.94*share*share);float turn=(n*.618034+spin)*3.14159;
  vec2 to=vec2(cos(turn)*along*shadeView.y/shadeView.x,sin(turn)*along);
  float one=shadeNear(uv+to);float two=shadeNear(uv-to);float middle=(one+two)*.5;float dip=z-1./max(middle,.0005);float lean=dip/(along*metres)-.035-.0012*z/(along*metres);
  // Sky on one side is no slope that goes on: a road would darken itself toward the horizon.
  hidden=hidden+clamp(lean*1.5,0.,1.)*(1.-smoothstep(1.1,2.6,lean))*step(.0003,min(one,two));
 }
 ${pack.shadows==='b'?`
 if(z<34.){
  float hit=0.;
  for(int j=1;j<9;j++){
   float span=float(j)*.26;
   vec2 ray=vec2(shadeSize.z*shadeView.y/shadeView.x,shadeSize.w)*span/metres;
   if(abs(ray.x)>min(uv.x,1.-uv.x)||abs(ray.y)>min(uv.y,1.-uv.y)){break;}
   float fwd=shadeNear(uv+ray);
   float back=shadeNear(uv-ray);
   float delta=z-2./max(.00001,fwd+back);
   hit=max(hit,smoothstep(.025,.15,delta)*(1.-smoothstep(.3,1.4,delta))*step(.001,min(fwd,back)));
  }
  hidden=hidden+hit*shadeHow.x*.42*(1.-smoothstep(18.,34.,z));
 }
 `:''}
 return vec2(1.-min(1.,1.3*hidden/shadeHow.x),here);
}
`;
const SHADE_MAIN=`vec2 shade=shadeAt(vUV);colourToken=vec4(shade.x,shade.y,0.,1.);`;
/** Laid on: the average of the sixteen dots around (the ways looked in differ over four by four dots, so each average holds them all alike), leaving out those of things nearer or farther, less on what the sun lights brightly, and fading into the haze. */
const LAY_MAIN=`
 vec4 seen=tex2Lod(shadeScene,vUV,0.);vec2 off=(vUV*2.-vec2(1.))*shadeView.xy;float here=max(0.,seen.w-1.)/shadeView.w*sqrt(1.+dot(off,off));
 vec2 px=vec2(1.)/shadeSize.xy;vec2 mid=floor(vUV*shadeSize.xy+vec2(.5))*px;float sum=0.;float weight=.0001;
 for(int i=0;i<4;i++){
  float n=float(i);vec2 side=vec2(1.-2.*step(1.5,n),1.-4.*fract(n*.5));
  vec4 near2=tex2Lod(textureSampler,mid+side*px,0.);float like=1./(1.+abs(near2.y/max(here,.0001)-1.)*30.);sum=sum+near2.x*like;weight=weight+like;
 }
 float shade=sum/weight;float bright=dot(seen.xyz,vec3(.2126,.7152,.0722))/max(shadeHow.w,.0001);
 float dark=shadeHow.y*(1.-.45*smoothstep(.12,.7,bright))*(1.-smoothstep(120.,240.,1./max(here,.0001)))*exp(-shadeHow.z/max(here,.0001));
 colourToken=vec4(max(seen.xyz,vec3(0.))*mix(1.,shade,clamp(dark,0.,1.)),1.);
`;
const NAMES=['tcrShade','tcrShadeLay'] as const;
/** Both passes, in one of the two shader languages. */
export function shadeSource(pass:0|1,wgsl:boolean):string{
 const parts=pass===0?SHADE+'MAIN\n'+SHADE_MAIN:'MAIN\n'+LAY_MAIN,textures=pass===0?['textureSampler']:['textureSampler','shadeScene'];
 const [before,main]=(wgsl?toWgsl(parts,{uniforms:UNIFORMS,varyings:['vUV']}):toGlsl(parts)).split('MAIN') as [string,string];
 if(!wgsl)return `varying vec2 vUV;${textures.map(t=>`uniform highp sampler2D ${t};`).join('')}${UNIFORMS.map(u=>`uniform vec4 ${u};`).join('')}\n${before}\nvoid main(void){${main.replaceAll('colourToken','gl_FragColor')}}`;
 return `varying vUV: vec2f;${textures.map(t=>`var ${t}Sampler: sampler;var ${t}: texture_2d<f32>;`).join('')}${UNIFORMS.map(u=>`uniform ${u}: vec4f;`).join('')}\n${before}\n@fragment\nfn main(input: FragmentInputs)->FragmentOutputs {${main.replaceAll('colourToken','fragmentOutputs.color')}}`;
}
function register():void{
 NAMES.forEach((name,i)=>{ShaderStore.ShadersStore[name+'FragmentShader']??=shadeSource(i as 0|1,false);ShaderStore.ShadersStoreWGSL[name+'FragmentShader']??=shadeSource(i as 0|1,true);});
}
/**
 * What is seen through (glass, smoke, lamp glow, rain) is blended over the picture and must leave the distance of what
 * lies behind it alone. Babylon adds its alpha to the fourth channel, which nothing else here reads.
 */
export function keepDistances(engine:AbstractEngine):void{
 const state=engine.alphaState as unknown as {setAlphaBlendFunctionParameters:(...n:number[])=>void;tcrKeeps?:boolean};if(state.tcrKeeps)return;state.tcrKeeps=true;
 const set=state.setAlphaBlendFunctionParameters.bind(state);
 state.setAlphaBlendFunctionParameters=(from,to,_fromAlpha,_toAlpha,...rest)=>set(from!,to!,0,1,...rest);
}

/** The two passes, drawn first of all: before the glow of bright things and the curve to the display. */
export class ContactShade {
 private readonly passes:readonly [PostProcess,PostProcess];private readonly pipeline:PostProcessRenderPipeline;
 pairs=0;strength=SHADE_STRENGTH;
 constructor(private readonly scene:Scene,private readonly cameras:Camera[],samples:1|4,private scale:number){
  register();const engine=scene.getEngine(),type=Constants.TEXTURETYPE_HALF_FLOAT,language=engine.isWebGPU?ShaderLanguage.WGSL:ShaderLanguage.GLSL;keepDistances(engine);
  // The size and the samples of a pass are those of the picture it reads: the first reads the scene itself.
  const make=(i:0|1,size:number,samplers:string[],textureFormat:number)=>new PostProcess(NAMES[i]!,NAMES[i]!,{uniforms:[...UNIFORMS],samplers,size,engine,textureType:type,textureFormat,shaderLanguage:language,samplingMode:Constants.TEXTURE_BILINEAR_SAMPLINGMODE});
  const find=make(0,scale,[],Constants.TEXTUREFORMAT_RGBA),lay=make(1,scale*SHARE,['shadeScene'],Constants.TEXTUREFORMAT_RG);find.samples=samples;lay.autoClear=false;
  find.onApply=effect=>this.send(effect,lay.width,lay.height);lay.onApply=effect=>{this.send(effect,lay.width,lay.height);effect.setTextureFromPostProcess('shadeScene',find);};
  this.passes=[find,lay];this.pipeline=new PostProcessRenderPipeline(engine,'tcr-shade');
  this.pipeline.addEffect(new PostProcessRenderEffect(engine,'tcr-shade-find',()=>find,true));this.pipeline.addEffect(new PostProcessRenderEffect(engine,'tcr-shade-lay',()=>lay,true));
  scene.postProcessRenderPipelineManager.addPipeline(this.pipeline);scene.postProcessRenderPipelineManager.attachCamerasToRenderPipeline('tcr-shade',cameras);
 }
 private send(effect:Effect,width:number,height:number):void{
  const camera=this.scene.activeCamera,light=SceneLight.find(this.scene),tall=Math.tan((camera?.fov??.8)/2),wide=tall*this.scene.getEngine().getAspectRatio(camera!);
  effect.setFloat4('shadeView',wide,tall,SHADE_REACH_M,DISTANCE_SCALE);
  const open=light?light.sun[1]*Math.max(.15,light.sunward.y)+light.sky[1]:1;
  effect.setFloat4('shadeHow',Math.max(1,this.pairs),this.strength,light?light.hazePerM+light.fogPerM:0,open);
  const m=camera?.getViewMatrix().m,s=light?.sunward;
  const dx=m&&s?m[0]*s.x+m[4]*s.y+m[8]*s.z:0,dy=m&&s?m[1]*s.x+m[5]*s.y+m[9]*s.z:0;
  const length=Math.max(.16,Math.hypot(dx,dy));
  effect.setFloat4('shadeSize',width,height,dx/length,dy/length);
 }
 /** The share of the screen the scene is drawn at. */
 setScale(scale:number):void{this.scale=scale;this.passes.forEach((pass,i)=>{(pass as unknown as {_options:number})._options=this.scale*(i?SHARE:1);});}
 dispose():void{
  this.scene.postProcessRenderPipelineManager.detachCamerasFromRenderPipeline('tcr-shade',this.cameras);this.scene.postProcessRenderPipelineManager.removePipeline('tcr-shade');
  for(const pass of this.passes)for(const camera of this.cameras)pass.dispose(camera);this.pipeline.dispose();
 }
}
/** A solid surface writes 1 + this / its distance in metres; 1 is as far as the sky. Sixteen bits hold that to a two-thousandth of the distance. */
export const DISTANCE_SCALE=1000;
