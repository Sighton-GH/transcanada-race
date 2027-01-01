/**
 * The sky: its colour from the sky model, clouds with height and shade, the sun's disc, stars and a moon.
 *
 * Clouds stand in a layer between two heights and are stepped through along each line of sight, so they have flat
 * dark undersides, bright rounded tops, and get closer together toward the horizon as real ones do. The number of
 * steps is what the graphics level pays for. They are fixed to the land (not to the camera or the floating origin)
 * and drift with time.
 *
 * They are most of what the far view costs, and soft: nothing in them is as fine as a ridge or a star. On the levels whose far view is as fine as the
 * screen they are drawn into a picture of their own, half as wide and high (`cloudMaterial`), which the sky then lays over itself (`skyOverMaterial`).
 */
import {MaterialPluginBase} from '@babylonjs/core/Materials/materialPluginBase';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture';
import {Constants} from '@babylonjs/core/Engines/constants';
import {Color3} from '@babylonjs/core/Maths/math.color';
import {ToHalfFloat} from '@babylonjs/core/Misc/textureTools';
import type {Material} from '@babylonjs/core/Materials/material';
import type {BaseTexture} from '@babylonjs/core/Materials/Textures/baseTexture';
import type {UniformBuffer} from '@babylonjs/core/Materials/uniformBuffer';
import type {Scene} from '@babylonjs/core/scene';
import {SceneLight} from './scene-light';
import {moonDirection,skySampler,type Rgb,type Vec3Like} from '../sky-model';
import {CLOUD_NOISE_PX,cloudNoise} from './cloud-noise';
import {globals,toGlsl,toWgsl} from './shader-dialect';

/** Sky model units to the scene's light (the same for the dome, the haze and the reflections). */
export const SKY_LIGHT=1.35;
/** Steps through the cloud layer, and looks toward the sun at each, by look level (quality.ts `look`). */
export const CLOUD_STEPS:readonly number[]=[0,6,14,24,34,46],CLOUD_SHADE_STEPS:readonly number[]=[1,1,2,3,4,5];
/** The colour table: across, the angle from the sun round the horizon (0 to 180 degrees); up, height above it. */
const TABLE_W=48,TABLE_H=40;
const ANGLES=Array.from({length:TABLE_W},(_,i)=>{const a=i/(TABLE_W-1)*Math.PI;return {c:Math.cos(a),s:Math.sin(a)};});
const UNIFORMS=['skySun','skySunColour','skyEast','skyUp','skyNorth','skyCloud','skyPlace','skyLow','skyBase','skyBaseLight','skyMoon','skyFog'] as const;

/** How fast the clouds cross the land with no wind at all, metres a second, and the share of the weather's wind they take: the rain and the snow take the same share (src/render/weather.ts). */
export const CLOUD_DRIFT_MPS={x:9,z:3.5},CLOUD_WIND_SHARE={x:.45,z:.2};
/** The clouds' places one step on. Stepped rather than worked out from a clock, so that a wind that ramps never jerks them across the sky. */
export function cloudDriftStep(drift:{x:number;z:number},windMps:number,dt:number):{x:number;z:number}{
 const wind=Number.isFinite(windMps)?Math.max(0,windMps):0,step=Number.isFinite(dt)?Math.max(0,Math.min(1,dt)):0;
 return {x:drift.x+(CLOUD_DRIFT_MPS.x+wind*CLOUD_WIND_SHARE.x)*step,z:drift.z+(CLOUD_DRIFT_MPS.z+wind*CLOUD_WIND_SHARE.z)*step};
}
export interface SkyState {
 /** Unit vector to the sun in the local east-up-north axes. */
 readonly sun:Vec3Like;readonly turbidity:number;readonly overcast:number;
 /** Light of the sun on a surface facing it, and average light of the sky (scene units). */
 readonly sunColour:Rgb;readonly skyColour:Rgb;readonly haze:Rgb;readonly hazePerM:number;
 /** Where the camera is over the land, metres. */
 readonly x:number;readonly z:number;readonly timeS:number;readonly night:number;/** How much of the sky fog hides, 0 to 1. */readonly fog?:number;
 /** How far the clouds have been carried from their places, metres: the weather's wind takes them, and it ramps. Left out, they go at their own pace from `timeS`. */
 readonly drift?:{x:number;z:number};
}
/** `whole`: sky with its clouds. `clouds`: only the light of the clouds and how much of the sky shows through them. `over`: the sky, with its clouds taken from that picture. */
type SkyRole='whole'|'clouds'|'over';
const SKY_CODE:Partial<Record<`${SkyRole}${0|1}`,Record<string,string>>>={};
const ROLES=new WeakMap<Material,SkyRole>();
class SkyPlugin extends MaterialPluginBase {
 constructor(material:Material){super(material,'SkyDome',80,undefined,true,true);}
 /** One for each role: materials whose plugins have the same names share one shader. */
 override getClassName():string{return `SkyDome-${this.role}`;}
 override isCompatible(shaderLanguage:number):boolean{return shaderLanguage===0||shaderLanguage===1;}
 /** By the material: Babylon asks for the code while the plugin is still being made. */
 private get role():SkyRole{return ROLES.get(this._material)??'whole';}
 private get dome():SkyDome|undefined{return SkyDome.of(this._material);}
 override getSamplers(samplers:string[]):void{samplers.push('skyTable','skyNoise');if(this.role==='over')samplers.push('skyClouds');}
 override getActiveTextures(textures:BaseTexture[]):void{const dome=this.dome;if(dome){textures.push(...dome.textures);if(this.role==='over'&&dome.clouds)textures.push(dome.clouds);}}
 override getUniforms(){return {ubo:UNIFORMS.map(name=>({name,size:4,type:'vec4'})),fragment:UNIFORMS.map(name=>`uniform vec4 ${name};`).join('\n')+'\n'};}
 override bindForSubMesh(uniforms:UniformBuffer):void{this.dome?.bind(uniforms);if(this.role==='over'&&this.dome?.clouds)uniforms.setTexture('skyClouds',this.dome.clouds);}
 override getCustomCode(shaderType:string,shaderLanguage=0):{[pointName:string]:string}|null{
  if(shaderType!=='fragment')return null;
  const {role}=this,index=`${role}${shaderLanguage===1?1:0}` as const,known=SKY_CODE[index];if(known)return known;
  const wgsl=shaderLanguage===1,write=(source:string)=>(wgsl?toWgsl(source,{uniforms:UNIFORMS}):toGlsl(source)).replaceAll('skyAtToken',wgsl?'(fragmentInputs.vPositionW-scene.vEyePosition.xyz)':'(vPositionW-vEyePosition.xyz)').replaceAll('skyPixelToken',wgsl?'fragmentInputs.position.xy':'gl_FragCoord.xy');
  return SKY_CODE[index]={
   CUSTOM_FRAGMENT_DEFINITIONS:'\n'+['skyTable','skyNoise',...role==='over'?['skyClouds']:[]].map(name=>wgsl?`var ${name}Sampler: sampler;var ${name}: texture_2d<f32>;`:`uniform highp sampler2D ${name};`).join('')+'\n'+globals({skyOut:'vec3',...role==='clouds'?{skyThrough:'float'}:{}},wgsl)+write(FUNCTIONS),
   CUSTOM_FRAGMENT_BEFORE_FOG:write(MAIN[role]),
   // The clouds are light, not a colour for the screen: past every step that would turn one into the other.
   ...role==='clouds'?{CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR:write('color=vec4(skyOut,skyThrough);')}:{},
  };
 }
}
const FUNCTIONS=`
float skyHash(vec3 p){vec3 q=fract(p*vec3(.1031,.1030,.0973));vec3 r=q+dot(q,q.yzx+33.33);return fract((r.x+r.y)*r.z);}
vec3 skyClear(vec3 d){
 float height=sqrt(max(0.,d.y));vec2 flat2=normalize(d.xz+vec2(.00001,0.));vec2 sun2=normalize(skySun.xz+vec2(.00001,0.));
 float around=acos(clamp(dot(flat2,sun2),-1.,1.))/3.14159;
 return tex2Lod(skyTable,vec2((around*${TABLE_W-1}.+.5)/${TABLE_W}.,(height*${TABLE_H-1}.+.5)/${TABLE_H}.),0.).xyz;
}
float skyCloudAt(vec3 p,float h,float blur){
 vec2 at=(p.xz+skyPlace.xy);vec4 broad=tex2Lod(skyNoise,at/skyLow.x,max(0.,blur-2.2));
 vec4 lump=tex2Lod(skyNoise,at/skyLow.y+vec2(h*.13,h*.09),blur+.55);
 vec4 other=tex2Lod(skyNoise,vec2(at.x*.77+at.y*.64,at.y*.77-at.x*.64)/(skyLow.y*2.63)+vec2(-h*.055,.4+h*.043),max(0.,blur-.85));
 // Continuous trilinear filtering avoids snapping a smoothing grid at mip boundaries.
 float cover=broad.x+(lump.y*.52+other.y*.58-.50)*skyLow.z-(1.-skyCloud.x);
 float shape=cover*skyLow.w-h*h*.76-(1.-smoothstep(0.,.1,h))*.35;
 return shape;
}
// How far inside the cloud a point lies: 0 at its edge, 1 where it is as dense as it gets, and on past both.
float skyDepth(vec3 p,float h,float blur){
 float shape=skyCloudAt(p,h,blur);
 if(shape<-.3){return (shape-.085)*3.2;}
 vec2 at=(p.xz+skyPlace.xy);vec4 fine=tex2Lod(skyNoise,at/1570.+vec2(h*.39,-h*.33),blur+2.35);
 return (shape-mix(.085,(1.-fine.y)*.17+(fine.z-.4)*.2,smoothstep(-.3,-.15,shape)))*3.2;
}
// Density of the whole step between two depths, worked out and not sampled: no step shows, so none has to be hidden with dots that crawl over the sky.
float skyFill(float a){return .5*min(a,1.)*min(a,1.)+max(0.,a-1.);}
float skyBetween(float a,float b){if(abs(b-a)<.001){return clamp((a+b)*.5,0.,1.);}return clamp((skyFill(max(0.,b))-skyFill(max(0.,a)))/(b-a),0.,1.);}
float skyRise(float a,float up){float r=6371000.;float b=r*up;return sqrt(b*b+2.*r*a)-b;}
float skyPhase(float c){float g=.78;float g2=g*g;float narrow=(1.-g2)/pow(1.+g2-2.*g*c,1.5);float h=-.2;float h2=h*h;float wide=(1.-h2)/pow(1.+h2-2.*h*c,1.5);return .0796*(narrow*.55+wide*.75);}
`;
const LOOK=`
 vec3 world=normalize(skyAtToken);vec3 d=vec3(dot(world,skyEast.xyz),dot(world,skyUp.xyz),dot(world,skyNorth.xyz));
 vec3 sky=skyClear(d);float toSun=dot(d,skySun.xyz);
`;
const CLOUDS=` float through=1.;vec3 lit=vec3(0.);
 if(d.y>-.012&&skyCloud.x>.01&&skyCloud.y>.5){
  float up=max(d.y,.0008);float near=skyRise(skyBase.x,up);float far=min(skyRise(skyBase.x+skyBase.y,up),near+22000.);
  float reach=near*.5+far*.5;float fade=exp(-reach*skyBase.z);
  if(fade>.012){
   float steps=skyCloud.y;float stride=(far-near)/steps;float phase=skyPhase(toSun);
   // Nothing finer than a step reaches sideways, or each step would show as a rib of its own.
   float level2=log2(max(1.,stride*max(.1,length(d.xz))/25.));float blur=clamp(max(level2,log2(max(1.,near/9000.))),0.,4.4);
   vec3 sunIn=skySunColour.xyz*phase*2.6;float before=-9.;
   for(int i=0;i<48;i++){
    float n=float(i);
    if(n>=steps||through<.02){break;}
    float t=near+stride*(n+.5);vec3 p=d*t;float h=(n+.5)/steps;
    float here=skyDepth(p,h,blur);if(before<-8.){before=here-.5;}float dens=skyBetween(before,here);before=here;
    if(dens>.005){
     float shade=0.;float reachUp=70.;float climb=max(.12,skySun.y);
     for(int j=0;j<5;j++){
      if(float(j)>=skyCloud.z){break;}
      vec3 q=p+skySun.xyz*(reachUp*2.);float hq=h+reachUp*2.*climb/skyBase.y;
      if(hq<1.){shade=shade+max(0.,skyCloudAt(q,hq,blur+1.))*reachUp*2.6;}
      reachUp=reachUp*1.9;
     }
     float block=shade*skyCloud.w;float sunlight=exp(-block)*.8+exp(-block*.2)*.34;
     vec3 above=skyBaseLight.xyz*(.43+.77*h);
     vec3 colour=sunIn*sunlight*(1.-exp(-dens*6.))+skySunColour.xyz*(.14*exp(-block*.18)+.075)+above;
     float solid=1.-exp(-dens*stride*skyCloud.w*3.);
     lit=lit+colour*(solid*through);through=through*(1.-solid);
    }
   }
   vec3 body=lit;float cover=1.-through;
   lit=mix(sky*cover,body,fade);
  }
 }
`;
const BEFORE=`
float night=skyEast.w;
 if(night>.02&&d.y>0.){
  vec3 cell=floor(d*190.);vec3 inside=fract(d*190.)-vec3(.5);float pick=skyHash(cell);
  float star=step(.9965,pick)*(1.-smoothstep(.02,.28,length(inside-(vec3(skyHash(cell+3.),skyHash(cell+5.),skyHash(cell+7.))-.5)*.5)));
  float bright=.035+.8*pow(skyHash(cell+11.),7.);sky=sky+vec3(.85,.92,1.)*(star*bright*night*smoothstep(0.,.25,d.y));
  float moon=dot(d,skyMoon.xyz);float disc=smoothstep(.999955,.99997,moon);float seas=tex2Lod(skyNoise,d.xz*31.,0.).x;
  sky=sky+vec3(1.,.97,.9)*night*(disc*(1.1-.55*seas)+.03*pow(max(0.,moon),2600.)+.004*pow(max(0.,moon),260.));
 }
 vec3 disc=skySunColour.xyz*(smoothstep(.99996,.999985,toSun)*18.+pow(max(0.,toSun),900.)*.55+pow(max(0.,toSun),60.)*.05);
`,AFTER=`
 if(skyMoon.w>.01&&d.y>.02&&skyCloud.y>.5){
  vec2 high=(d.xz/(d.y+.06))*8200.+skyPlace.xy*.6;float a=tex2Lod(skyNoise,high/61000.,0.).w;float b=tex2Lod(skyNoise,high/17000.+vec2(.3,.1),0.).z;
  float thin=smoothstep(.5,.95,a*.8+b*.3)*skyMoon.w*smoothstep(.02,.3,d.y);
  sky=mix(sky,skySunColour.xyz*(.17+.5*skyPhase(toSun))+sky*.6,thin*.32);
 }
 skyOut=(sky+disc)*through+lit;
 // A shallow band of scattered street light, stronger beneath a cloud ceiling.
 skyOut=skyOut+vec3(.006,.0036,.002)*skyUp.w*(1.-smoothstep(0.,.34,d.y));
 // Fog hides the sky too, thinning a little overhead.
 skyOut=mix(skyOut,skyFog.xyz,skyFog.w*(1.-.35*max(0.,d.y)));
 skyOut=skyOut+(skyHash(vec3(skyPixelToken,1.))-.5)*.003*min(1.,.08+skyOut.y*3.);
 color=vec4(pow(max(skyOut,vec3(0.)),vec3(.45454545)),1.);
`;
const MAIN:Readonly<Record<SkyRole,string>>={
 whole:`{${LOOK}${BEFORE}${CLOUDS}${AFTER}}`,
 // Far clouds fade into the sky behind them, stars and all. That sky is laid under them at its own size, by the same share.
 clouds:`{${LOOK}${CLOUDS.replace('lit=mix(sky*cover,body,fade);','lit=body*fade;')} skyOut=lit;skyThrough=through;}`,
 over:`{${LOOK}${BEFORE} vec4 made=tex2Lod(skyClouds,skyPixelToken*vec2(skySun.w,skyPlace.z),0.);float through=made.w;
 float up=max(d.y,.0008);float near=skyRise(skyBase.x,up);float far=min(skyRise(skyBase.x+skyBase.y,up),near+22000.);
 vec3 lit=made.xyz+sky*((1.-through)*(1.-exp(-(near*.5+far*.5)*skyBase.z)));${AFTER}}`,
};

export class SkyDome {
 private static readonly byMaterial=new WeakMap<Material,SkyDome>();
 static of(material:Material):SkyDome|undefined{return this.byMaterial.get(material);}
 /** The sky with its clouds, for a view that draws them itself: the driving mirrors, and the levels with a small far view or none. */
 readonly material:StandardMaterial;
 readonly cloudMaterial:StandardMaterial;readonly skyOverMaterial:StandardMaterial;
 /** The picture that `cloudMaterial` is drawn into, and the size of the view that `skyOverMaterial` is drawn in, pixels. */
 clouds:BaseTexture|null=null;view={width:1,height:1};
 private readonly table:RawTexture;private readonly noise:RawTexture;private readonly cells=new Uint16Array(TABLE_W*TABLE_H*4);
 private level=2;private state:SkyState|null=null;private axes={east:{x:1,y:0,z:0},up:{x:0,y:1,z:0},north:{x:0,y:0,z:1}};
 constructor(scene:Scene){
  this.table=new RawTexture(this.cells,TABLE_W,TABLE_H,Constants.TEXTUREFORMAT_RGBA,scene,false,false,Constants.TEXTURE_BILINEAR_SAMPLINGMODE,Constants.TEXTURETYPE_HALF_FLOAT);this.table.name='sky-table';this.table.wrapU=this.table.wrapV=Constants.TEXTURE_CLAMP_ADDRESSMODE;
  this.noise=new RawTexture(cloudNoise(),CLOUD_NOISE_PX,CLOUD_NOISE_PX,Constants.TEXTUREFORMAT_RGBA,scene,true,false,Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);this.noise.name='cloud-noise';this.noise.wrapU=this.noise.wrapV=Constants.TEXTURE_WRAP_ADDRESSMODE;
  const made=(name:string,role:SkyRole)=>{const m=new StandardMaterial(name,scene);m.disableLighting=true;m.emissiveColor=Color3.White();m.backFaceCulling=false;m.fogEnabled=false;SkyDome.byMaterial.set(m,this);ROLES.set(m,role);new SkyPlugin(m);return m;};
  this.material=made('sky-gradient','whole');this.cloudMaterial=made('sky-clouds','clouds');this.skyOverMaterial=made('sky-over','over');
 }
 get textures():readonly BaseTexture[]{return [this.table,this.noise];}
 /** How finely the clouds are drawn (quality.ts `look`). */
 setLevel(look:number):void{this.level=Math.max(0,Math.min(CLOUD_STEPS.length-1,Math.round(look)));}
 setAxes(east:Vec3Like,up:Vec3Like,north:Vec3Like):void{const own=(v:Vec3Like)=>({x:v.x,y:v.y,z:v.z});this.axes={east:own(east),up:own(up),north:own(north)};}
 /** Works the colour table out again (when the sun or the weather has moved enough to see). */
 paint(sun:Vec3Like,turbidity:number,overcast:number):void{
  const flat=Math.hypot(sun.x,sun.z),sx=flat>1e-6?sun.x/flat:1,sz=flat>1e-6?sun.z/flat:0;
  const sample=skySampler(sun,turbidity,overcast),direction={x:0,y:0,z:0},colour:Rgb=[0,0,0],opaque=ToHalfFloat(1);
  for(let j=0;j<TABLE_H;j++){const y=(j/(TABLE_H-1))**2,r=Math.sqrt(Math.max(0,1-y*y));
   for(let i=0;i<TABLE_W;i++){const {c,s}=ANGLES[i]!,k=(j*TABLE_W+i)*4;
    direction.x=(sx*c-sz*s)*r;direction.y=y;direction.z=(sz*c+sx*s)*r;sample(direction,colour);
    for(let n=0;n<3;n++)this.cells[k+n]=ToHalfFloat(Math.min(30,colour[n]!*SKY_LIGHT));this.cells[k+3]=opaque;}}
  this.table.update(this.cells);
 }
 update(state:SkyState):void{this.state=state;}
 bind(u:UniformBuffer):void{
  const s=this.state;if(!s)return;const {east,up,north}=this.axes,o=Math.min(1,s.overcast),moon=moonDirection(s.sun);
  // Fair weather: separate heaps of cloud with a base at 1,500 m. Bad weather: one thick low sheet.
  const cover=.26+o*.66,base=1500-o*750,thick=850+o*350;
  u.updateFloat4('skySun',s.sun.x,s.sun.y,s.sun.z,1/this.view.width);u.updateFloat4('skySunColour',s.sunColour[0],s.sunColour[1],s.sunColour[2],0);
  // Rain clouds hide the stars and the moon, also on the levels that draw no clouds.
  u.updateFloat4('skyEast',east.x,east.y,east.z,s.night*Math.min(1,Math.max(0,(.8-o)/.4)));u.updateFloat4('skyUp',up.x,up.y,up.z,s.night*(.38+.62*o)*(SceneLight.find(this.material.getScene())?.townGlow??0));u.updateFloat4('skyNorth',north.x,north.y,north.z,0);
  u.updateFloat4('skyCloud',cover,CLOUD_STEPS[this.level]!,CLOUD_SHADE_STEPS[this.level]!,.0052);
  const drift=s.drift??{x:s.timeS*CLOUD_DRIFT_MPS.x,z:s.timeS*CLOUD_DRIFT_MPS.z};
  u.updateFloat4('skyPlace',s.x+drift.x,s.z+drift.z,1/this.view.height,s.timeS);u.updateFloat4('skyLow',23500,6150-o*1050,.53-o*.23,2.1);
  u.updateFloat4('skyBase',base,thick,Math.min(1/14000,s.hazePerM*1.1),0);
  u.updateFloat4('skyMoon',moon.x,moon.y,moon.z,(1-o)*.8);
  u.updateFloat4('skyFog',s.haze[0],s.haze[1],s.haze[2],s.fog??0);const dim=1-.5*s.night;u.updateFloat4('skyBaseLight',s.skyColour[0]*dim,s.skyColour[1]*dim,s.skyColour[2]*dim,0);
  u.setTexture('skyTable',this.table);u.setTexture('skyNoise',this.noise);
 }
 dispose():void{this.material.dispose();this.cloudMaterial.dispose();this.skyOverMaterial.dispose();this.table.dispose();this.noise.dispose();}
}
