import {pack7} from '../../trials/pack-7';
import {trials as pack} from '../../trials/pack-6';
/**
 * The one water of the game. Rivers, lakes and the sea are drawn by four kinds of material: the level sheets of the
 * coast, the ground beside the road and the hillside behind it (whose water comes from the land map), and the far land.
 * Each used to colour its water in its own way, so one river changed colour where two of them met. Now all of them
 * finish it here: a water pixel is worked out from the place, the light and the view alone, whatever the material
 * would have made of it.
 *
 * What is worked out: the colour that comes back out of the water (silt, glacial flour, depth over a pale bed near the
 * shore), the share that is mirrored (Fresnel, over the slopes of waves too small to see), what is mirrored (the hour's
 * sky, and on Medium and up a picture of the mountains and clouds: water-picture.ts), the glitter of sun and moon,
 * wind patches, rain, and ice where lakes freeze.
 *
 * Waves come from one small tiling picture of slopes read at four sizes. Its last channel keeps how steep they are on
 * average: where a pixel holds many waves the slopes cancel out, and what was lost goes into the roughness, so a far
 * lake is neither a mirror nor a shimmer.
 */
import {trials} from '../../trials/pack-1'
import {MaterialPluginBase} from '@babylonjs/core/Materials/materialPluginBase';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture';
import {Constants} from '@babylonjs/core/Engines/constants';
import type {Material} from '@babylonjs/core/Materials/material';
import type {MaterialDefines} from '@babylonjs/core/Materials/materialDefines';
import type {AbstractMesh} from '@babylonjs/core/Meshes/abstractMesh';
import type {BaseTexture} from '@babylonjs/core/Materials/Textures/baseTexture';
import type {UniformBuffer} from '@babylonjs/core/Materials/uniformBuffer';
import type {Scene} from '@babylonjs/core/scene';
import {skyRadiance,type Rgb,type Vec3Like} from '../sky-model';
import {HAZE,LIGHT_UNIFORMS,type Rgb3} from './scene-light';
import {globals,toGlsl,toWgsl} from './shader-dialect';

/** Which material draws it, and so how it knows its water: all of a level sheet, the mapped ground, the hillside, the far land, or the corners of the plainest ground. */
export type WaterKind='sheet'|'ground'|'hill'|'far'|'corner';

/** What the water of a stretch is like. */
export interface WaterPlace {
 /** Light that comes back out of deep water, linear: silt is olive, rock flour turquoise, a clean lake or the sea nearly black. */
 readonly body:Rgb;
 /** Metres down to which the bed shows. */readonly clear:number;
 /** Slopes of the waves in a calm patch and in a windy one (root mean square). */readonly calm:number;readonly windy:number;
 /** Waves that lap at the shore, 0 to 1. */readonly lap:number;
 /** How much of it freezes in the depth of winter: 0 the open rivers and the coast, 1 the small lakes of the Rockies. */readonly ice:number;
}
/** Waters along the highway, west to east: latitude, longitude, and what they are like. What lies between two is between them. */
const WATERS:readonly (readonly [lat:number,lon:number,water:WaterPlace])[]=[
 [49.37,-123.27,{body:[.009,.027,.03],clear:4,calm:.05,windy:.15,lap:1,ice:0}],     // Howe Sound
 [49.295,-123.03,{body:[.015,.034,.032],clear:3,calm:.05,windy:.13,lap:.8,ice:0}],  // Burrard Inlet
 [49.22,-122.81,{body:[.109,.092,.061],clear:.5,calm:.035,windy:.1,lap:.2,ice:0}],   // the Fraser at Port Mann
 [49.17,-121.95,{body:[.094,.084,.057],clear:.5,calm:.04,windy:.1,lap:.15,ice:0}],
 [49.38,-121.45,{body:[.092,.081,.055],clear:.6,calm:.045,windy:.11,lap:.15,ice:0}],// Hope
 [49.87,-121.44,{body:[.095,.081,.056],clear:.5,calm:.06,windy:.13,lap:.15,ice:0}],  // the Fraser canyon
 [50.23,-121.55,{body:[.05,.074,.055],clear:1,calm:.05,windy:.12,lap:.15,ice:0}],   // Lytton, where the clean Thompson joins
 [50.42,-121.33,{body:[.022,.058,.052],clear:2.2,calm:.05,windy:.12,lap:.15,ice:0}],
 [50.73,-121.28,{body:[.022,.058,.054],clear:2.2,calm:.045,windy:.11,lap:.15,ice:0}],
 [50.75,-120.65,{body:[.012,.04,.045],clear:4,calm:.035,windy:.12,lap:.6,ice:.1}],  // Kamloops Lake
 [50.68,-120.33,{body:[.028,.058,.05],clear:1.4,calm:.035,windy:.1,lap:.25,ice:.25}],
 [50.82,-119.69,{body:[.014,.047,.046],clear:3.4,calm:.03,windy:.1,lap:.5,ice:.4}],
 [50.71,-119.28,{body:[.012,.038,.04],clear:3.4,calm:.028,windy:.1,lap:.5,ice:.45}],// Shuswap Lake
 [50.84,-118.98,{body:[.011,.037,.04],clear:4,calm:.028,windy:.1,lap:.5,ice:.5}],
 [50.93,-118.47,{body:[.013,.042,.043],clear:3.4,calm:.025,windy:.09,lap:.4,ice:.85}],
 [51.0,-118.2,{body:[.036,.078,.07],clear:1.3,calm:.035,windy:.1,lap:.25,ice:.35}], // the Columbia at Revelstoke
 [51.3,-117.52,{body:[.055,.1,.092],clear:.9,calm:.05,windy:.11,lap:.1,ice:.6}],
 [51.3,-116.97,{body:[.104,.153,.144],clear:.6,calm:.045,windy:.1,lap:.1,ice:.6}],  // Golden: the Kicking Horse is grey-green with rock flour
 [51.4,-116.49,{body:[.075,.135,.125],clear:.7,calm:.05,windy:.1,lap:.1,ice:.7}],
 [51.44,-116.35,{body:[.036,.12,.118],clear:1.8,calm:.024,windy:.08,lap:.3,ice:1}], // Wapta Lake
 [51.42,-116.18,{body:[.03,.12,.122],clear:2,calm:.024,windy:.08,lap:.3,ice:1}],    // Lake Louise and the Bow
 [51.17,-115.57,{body:[.032,.108,.104],clear:2,calm:.03,windy:.085,lap:.2,ice:.75}],
];
const mixed=(weights:readonly number[],of:(w:WaterPlace)=>number)=>weights.reduce((sum,w,i)=>sum+w*of(WATERS[i]![2]),0);
/** The water at a place. All water in view is one water: what differs from river to lake differs over kilometres. */
export function waterAt(lat:number,lon:number):WaterPlace{
 const raw=WATERS.map(([a,o])=>1/(1e-5+((lat-a)**2+((lon-o)*.64)**2))**2),total=raw.reduce((s,w)=>s+w,0),w=raw.map(v=>v/total);
 return {body:[0,1,2].map(k=>mixed(w,p=>p.body[k]!)) as Rgb,clear:mixed(w,p=>p.clear),calm:mixed(w,p=>p.calm),windy:mixed(w,p=>p.windy),lap:mixed(w,p=>p.lap),ice:mixed(w,p=>p.ice)};
}

/** Wooded slopes seen from the water: what they send back of the light. */
const HILLS:Rgb=[.036,.05,.03];
/** How high the land stands round a place, on average: the sine of its height over the horizon. */
export function rimAt(lat:number,lon:number,seaM:number,height:(lat:number,lon:number)=>number|null):number{
 let sum=0,known=0;
 for(let i=0;i<10;i++){const a=i/10*Math.PI*2;let best=.01,seen=false;for(const m of [350,800,1800,4000,9000]){const h=height(lat+Math.cos(a)*m/111200,lon+Math.sin(a)*m/(111200*Math.cos(lat*Math.PI/180)));if(h===null)continue;seen=true;best=Math.max(best,(h-seaM)/Math.hypot(m,h-seaM));}if(seen){sum+=best;known++;}}
 return known?Math.min(.45,sum/known):.04;
}

/** Side of the wave picture, and the slopes it can hold (in shares of the root mean square). */
export const WAVE_PX=256;const WAVE_RANGE=2.5,WAVE_SQUARE=8;
/**
 * Slopes of waves on a tile that repeats without a seam: many sine waves of whole numbers across, most of them running
 * one way. Red and green: the slope across and along, 1 on average. Blue: soft noise for gusts. Alpha: the square of the slope.
 */
export function wavePixels(size=WAVE_PX):Uint8Array{
 const out=new Uint8Array(size*size*4),sx=new Float32Array(size*size),sy=new Float32Array(size*size),soft=new Float32Array(size*size);let s=9241;const random=()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};
 const sine=Float32Array.from({length:size},(_,i)=>Math.sin(i/size*Math.PI*2)),mask=size-1;
 for(let n=0;n<44;n++){
  // From three waves across to forty, evenly over the octaves; the longer they are the straighter they run.
  const long=3*(40/3)**((n+random())/44),bend=(random()+random()+random()-1.5)*1.25,kx=Math.round(long*Math.cos(bend)),ky=Math.round(long*Math.sin(bend));if(!kx&&!ky)continue;
  const k=Math.hypot(kx,ky),shift=Math.floor(random()*size),slope=k**-.12;
  for(let y=0,i=0;y<size;y++)for(let x=0;x<size;x++,i++){const v=sine[(kx*x+ky*y+shift)&mask]!*slope;sx[i]=sx[i]!+v*kx/k;sy[i]=sy[i]!+v*ky/k;}
 }
 for(let o=0,cells=3;o<4;o++,cells*=2){const grid=Float32Array.from({length:cells*cells},random),share=.55**o;
  for(let y=0,i=0;y<size;y++)for(let x=0;x<size;x++,i++){const u=x/size*cells,v=y/size*cells,a=Math.floor(u),b=Math.floor(v),p=u-a,q=v-b,f=p*p*(3-2*p),g=q*q*(3-2*q),at=(c:number,d:number)=>grid[(d%cells)*cells+c%cells]!;soft[i]=soft[i]!+share*((at(a,b)*(1-f)+at(a+1,b)*f)*(1-g)+(at(a,b+1)*(1-f)+at(a+1,b+1)*f)*g);}}
 let square=0;for(let i=0;i<sx.length;i++)square+=sx[i]!**2+sy[i]!**2;const unit=1/Math.sqrt(square/sx.length);
 const order=Float32Array.from(soft).sort(),low=order[Math.floor(order.length*.01)]!,high=order[Math.floor(order.length*.99)]!,byte=(v:number)=>Math.max(0,Math.min(255,Math.round(v*255)));
 for(let i=0;i<sx.length;i++){const x=sx[i]!*unit,y=sy[i]!*unit;out[i*4]=byte(x/WAVE_RANGE*.5+.5);out[i*4+1]=byte(y/WAVE_RANGE*.5+.5);out[i*4+2]=byte((soft[i]!-low)/(high-low));out[i*4+3]=byte((x*x+y*y)/WAVE_SQUARE);}
 return out;
}

const UNIFORMS=['wtUp','wtWind','wtBody','wtClear','wtIce','wtSunSide','wtLowSun','wtLowFar','wtMidSun','wtMidFar','wtZenith','wtRim','wtRight','wtTop','wtAhead'] as const;
export const WATER_UNIFORMS:readonly string[]=UNIFORMS;
/** Where the picture of what stands round the water was taken from: its axes, the last two over the half angles, and pixels in a radian. */
export interface PictureView {readonly right:Vec3Like;readonly up:Vec3Like;readonly ahead:Vec3Like;readonly wide:number;readonly high:number;readonly pixels:number}

/** Everything the water of a scene is drawn from. One per scene. */
export class SceneWater {
 private static readonly byScene=new WeakMap<Scene,SceneWater>();
 static of(scene:Scene):SceneWater{let water=this.byScene.get(scene);if(!water)this.byScene.set(scene,water=new SceneWater(scene));return water;}
 static find(scene:Scene):SceneWater|undefined{return this.byScene.get(scene);}
 readonly waves:RawTexture;private readonly blank:RawTexture;
 /** 0 (Minimum) to 5: how much is worked out (quality.ts `detail`). */detail=3;
 up:Vec3Like={x:0,y:1,z:0};place:WaterPlace=WATERS[0]![2];
 /** Rain that falls now and the depth of winter, 0 to 1 each. */rain=0;winter=0;
 /** What the hills round about hide of the sky where no picture shows them (the sine of their height), and their colour. */rim=.05;rimColour:Rgb=[.05,.06,.05];
 private readonly sky:Rgb[]=[0,1,2,3,4].map(()=>[.5,.55,.6]);private side={x:1,z:0};private picture:BaseTexture|null=null;private view:PictureView|null=null;private hidden=false;
 /** Changes with every number above: a material sends them once for each. */stamp=1;
 private constructor(scene:Scene){
  this.waves=new RawTexture(wavePixels(),WAVE_PX,WAVE_PX,Constants.TEXTUREFORMAT_RGBA,scene,true,false,Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);this.waves.name='water-waves';this.waves.wrapU=this.waves.wrapV=Constants.TEXTURE_WRAP_ADDRESSMODE;this.waves.anisotropicFilteringLevel=4;
  this.blank=RawTexture.CreateRGBATexture(new Uint8Array([90,100,110,255]),1,1,scene,false,false,Constants.TEXTURE_BILINEAR_SAMPLINGMODE);this.blank.name='water-no-picture';
  scene.onDisposeObservable.addOnce(()=>{this.waves.dispose();this.blank.dispose();});
 }
 private painted:readonly number[]=[];
 /** The sky of the hour, as light: low toward the sun and away from it, halfway up both, and overhead. `sunward` is the sun's side in scene axes. */
 paintSky(sun:Vec3Like,turbidity:number,overcast:number,fog:number,haze:Rgb,light:number,sunward:Readonly<{x:number;z:number}>):void{
  const veil=Math.min(1,Math.max(0,fog-.06)*2.6),now=[sun.x*3,sun.y*8,sun.z*3,turbidity,overcast,veil,haze[0]],{painted}=this;if(painted.length&&now.every((v,i)=>Math.abs(v-painted[i]!)<.002))return;this.painted=now;
  const flat=Math.hypot(sun.x,sun.z)||1,at=(y:number,side:number):Vec3Like=>{const r=Math.sqrt(1-y*y);return {x:sun.x/flat*side*r,y,z:sun.z/flat*side*r};};
  [at(.03,1),at(.03,-1),at(.32,1),at(.32,-1),at(1,0)].forEach((d,i)=>{const c=skyRadiance(d,sun,turbidity,overcast);this.sky[i]=c.map((v,k)=>Math.min(6,v*light)*(1-veil)+haze[k]!*veil) as Rgb;});
  const long=Math.hypot(sunward.x,sunward.z)||1;this.side={x:sunward.x/long,z:sunward.z/long};
 }
 private windMps=6;private at={lat:0,lon:0};
 /** Where the drive is now, and what the day is like there. `height` gives the land's height about it, where that is known. */
 look(lat:number,lon:number,seaM:number,up:Vec3Like,winter:number,rain:number,light:{readonly sun:Readonly<Rgb3>;readonly sky:Readonly<Rgb3>;readonly haze:Readonly<Rgb3>},white:number,height:(lat:number,lon:number)=>number|null,windMps=6):void{
  if(Math.abs(lat-this.at.lat)+Math.abs(lon-this.at.lon)>.006){this.at={lat,lon};this.place=waterAt(lat,lon);this.rim=rimAt(lat,lon,seaM,height);}
  this.up=up;this.winter=winter;this.rain=rain;this.windMps=windMps;
  for(let k=0;k<3;k++)this.rimColour[k]=(HILLS[k]!*(1-white)+.42*white)*(light.sky[k]!+light.sun[k]!*.32)*.8+light.haze[k]!*.14;
  this.stamp++;
 }
 /** The picture water mirrors from now on, and where it was taken from; null while there is none. */
 showPicture(picture:BaseTexture|null,view:PictureView|null):void{this.picture=picture;this.view=view;this.stamp++;}
 get mirrors():BaseTexture{return !this.hidden&&this.view&&this.picture||this.blank;}
 /** While the picture itself is drawn no water may read it. */
 hidePicture(hidden:boolean):void{if(this.hidden===hidden)return;this.hidden=hidden;this.stamp++;}
 bind(u:UniformBuffer):void{
  const {up,place:p,rain,winter,windMps}=this,set=(name:typeof UNIFORMS[number],c:Rgb,w:number)=>u.updateFloat4(name,c[0],c[1],c[2],w),most=Math.max(...p.body),v=this.hidden||!this.picture?null:this.view;
  u.updateFloat4('wtUp',up.x,up.y,up.z,this.detail);const breeze=Math.min(1.65,.16+.14*Math.abs(windMps)),side=windMps<0?-1:1;
  u.updateFloat4('wtWind',.857*side,.514*side,p.calm*breeze+.02*rain,p.windy*breeze+.02*rain);set('wtBody',p.body,p.lap);
  // Of the bed's light the water keeps what is not its own colour: red goes first.
  set('wtClear',p.body.map(c=>(1.35-.95*c/most)/p.clear) as Rgb,.22);u.updateFloat4('wtIce',p.ice*winter,rain,trials.sharp==='a'?Math.min(.09,(this.waves.getScene()?.getEngine().getDeltaTime()??0)/1000):0,0);/* Long waves need room to grow: a third of them on a river, all on the sea. */u.updateFloat4('wtSunSide',this.side.x,this.side.z,.2+.3*p.lap,0);
  (['wtLowSun','wtLowFar','wtMidSun','wtMidFar','wtZenith'] as const).forEach((name,i)=>set(name,this.sky[i]!,0));set('wtRim',this.rimColour,this.rim);
  const r=v?.right??up,t=v?.up??up,a=v?.ahead??up,wide=v?.wide??1,high=v?.high??1;
  u.updateFloat4('wtRight',r.x/wide,r.y/wide,r.z/wide,v?1:0);u.updateFloat4('wtTop',t.x/high,t.y/high,t.z/high,v?.pixels??1);u.updateFloat4('wtAhead',a.x,a.y,a.z,0);
 }
}

/** `wtSkyAt`: the sky in a direction, with the hills before it. `wtMirrored`: that, or the picture where it shows the direction. */
export const WATER_FUNCTIONS=`
vec3 wtSkyAt(vec3 d){
 float high=clamp(dot(d,wtUp.xyz),0.,1.);vec2 flat2=d.xz/max(.001,length(d.xz));float toward=.5+.5*dot(flat2,wtSunSide.xy);toward=toward*toward;
 vec3 low=mix(wtLowFar.xyz,wtLowSun.xyz,toward*toward);vec3 middle=mix(wtMidFar.xyz,wtMidSun.xyz,toward);
 float rise=sqrt(high/.32);vec3 sky=mix(mix(low,middle,min(1.,rise)),wtZenith.xyz,clamp((high-.32)/.68,0.,1.));
 return mix(wtRim.xyz,sky,smoothstep(wtRim.w*.55,wtRim.w*1.35+.01,high));
}
vec3 wtMirrored(vec3 d,float blur){
 vec3 sky=wtSkyAt(d);float ahead=dot(d,wtAhead.xyz);
 if(wtRight.w>.5&&ahead>.08){
  vec2 at=vec2(dot(d,wtRight.xyz),dot(d,wtTop.xyz))/ahead;
  // Water throws a ray back to the side it came from, so only the top of the picture is ever really left.
  float inside=(1.-smoothstep(.78,.99,abs(at.y)))*(1.-smoothstep(1.05,1.3,abs(at.x)));
  if(inside>.002){
   // Waves draw a reflection out up and down far more than sideways.
   float reach=blur*wtTop.w;float level=max(0.,log2(max(1.,reach*.55)));vec2 uv=at*.5+vec2(.5);
   vec3 seen=tex2Lod(wtPicture,uv,level).xyz;
   if(wtUp.w>2.5){vec2 step2=vec2(0.,blur*.62*length(wtTop.xyz)*.5);seen=seen*.4+tex2Lod(wtPicture,uv+step2,level).xyz*.3+tex2Lod(wtPicture,uv-step2*.8,level).xyz*.3;}
   // The sun's own disc is left to the glitter.
   vec3 most=wtLowSun.xyz*2.5+vec3(.02);sky=mix(sky,min(seen,most),inside);
  }
 }
 return sky;
}
/** One size of waves: the slopes over the ground, and the share of their square that a pixel no longer shows. */
vec3 wtWaveAt(vec2 place,vec2 px,vec2 py,float metres,float share){
 vec4 t=tex2Grad(wtWaves,place/metres,px/metres,py/metres);vec2 lean=(t.xy-vec2(.5))*${(2*WAVE_RANGE).toFixed(1)};
 return vec3(lean*share,max(0.,t.w*${WAVE_SQUARE.toFixed(1)}-dot(lean,lean))*share*share);
}
float wtHash(vec2 p){vec3 q=fract(vec3(p.x,p.y,p.x)*.1031);vec3 r=q+dot(q,q.yzx+33.33);return fract((r.x+r.y)*r.z);}
/** Rings where drops fall: the slope at a point of cells \`metres\` wide. */
vec2 wtRings(vec2 place,float metres,float time){
 vec2 at=place/metres;vec2 cell=floor(at);float age=time*1.3+wtHash(cell+vec2(3.7,1.9))*7.;float life=fract(age);vec2 own=cell+vec2(floor(age)*.37,floor(age)*.73);
 vec2 off=at-cell-vec2(.3+.4*wtHash(own),.3+.4*wtHash(own+vec2(9.1,4.3)));float d=length(off);float ring=life*.32;
 float wave=sin((d-ring)*46.)*(1.-smoothstep(.0,.09,abs(d-ring)))*(1.-life)*(1.-life);return off/max(d,.01)*wave;
}
`;
/** Tile sizes, metres. All of them (turned by three in five for the second and third) divide the floating origin's 4096 m, so nothing jumps when it wraps. */
const TILES=[4096/71,819.2/43,819.2/149,4096/2700].map(v=>v.toFixed(5));
/**
 * Works a water pixel out into `slColour`, haze and all. `wtShare`: how much of the pixel is water; `wtShore`: metres to
 * the shore (far more where that is not known); `wtDx`, `wtDy`: how far the next pixels lie over the ground.
 */
export const SHOAL_FOAM=`  // Froude number, velocity relative to the local shallow-water wave
  // speed. The crest stays pinned to the bed as foam advects downstream.
  float froude=swift*inversesqrt(max(.38,9.81*depth));
  float shallow=smoothstep(.36,1.12,froude)*smoothstep(.06,.21,depth);
  float ridge=sin(dot(place,current/max(.08,swift))*5.1+sin(place.x*3.2+place.y*1.7));
  float foam=shallow*smoothstep(-.11,.79,.28*ridge+.72*riffle+.22);
  slColour=mix(slColour,light*vec3(.76,.86,.87),foam*(1.-wtIce.x)*(1.-smoothstep(.11,.52,grain)));
`
export const WATER_FINISH=`
 vec3 up=wtUp.xyz;vec3 toEye=slEyeAt-slAt;float away=max(.01,length(toEye));vec3 v=toEye/away;vec2 place=slAt.xz+slPlace.xy;float time=slPlace.w;
 float rich=step(1.5,wtUp.w);float grain=max(length(wtDx),length(wtDy));
 vec2 lean=vec2(0.);float lost=1.;float strength=mix(wtWind.z,wtWind.w,.55);float gust=.5;
 if(rich>.5){
  // Gusts darken and roughen the water in patches and in long streaks down the wind; between them it lies smooth.
  float wideLevel=max(0.,log2(max(.001,grain)*${WAVE_PX}./1365.33));float a=tex2Lod(wtWaves,place/1365.33+vec2(time*.0009,time*.0005),wideLevel).z;
  vec2 down=vec2(dot(place,wtWind.xy),dot(place,vec2(-wtWind.y,wtWind.x)));float b=tex2Lod(wtWaves,down/vec2(910.,97.)+vec2(time*-.004,.0),wideLevel+2.6).z;
  gust=smoothstep(.36,.66,a*.6+b*.4);strength=mix(wtWind.z,wtWind.w,gust);
  vec2 turned=vec2(place.x*.8-place.y*.6,place.x*.6+place.y*.8);vec2 tx=vec2(wtDx.x*.8-wtDx.y*.6,wtDx.x*.6+wtDx.y*.8);vec2 ty=vec2(wtDy.x*.8-wtDy.y*.6,wtDy.x*.6+wtDy.y*.8);
  vec3 one=wtWaveAt(place+wtWind.xy*(-time*(2.1+wtIce.y*1.6)),wtDx,wtDy,${TILES[0]},wtSunSide.z);
  vec3 two=wtWaveAt(turned+vec2(time*-1.7,time*.5),tx,ty,${TILES[1]},.52);
  vec2 other=vec2(turned.y,-turned.x);vec3 three=vec3(0.,0.,.3364);vec3 four=vec3(0.,0.,.2209);
  if(wtUp.w>2.5||away<140.){three=wtWaveAt(other+vec2(time*-.4,time*1.),vec2(tx.y,-tx.x),vec2(ty.y,-ty.x),${TILES[2]},.58);}
  if(wtUp.w>2.5&&away<110.){four=wtWaveAt(place+vec2(time*-.5,time*.35),wtDx,wtDy,${TILES[3]},.47);}
  vec2 back=two.xy+vec2(-three.y,three.x);
  lean=one.xy+vec2(back.x*.8+back.y*.6,back.y*.8-back.x*.6)+four.xy;lost=one.z+two.z+three.z+four.z;
 }
 if(rich<.5){
  float fade=1.-smoothstep(.5,3.,grain);
  lean=vec2(sin(dot(place,vec2(1.57079633,.78539816))-time*2.3),sin(dot(place,vec2(-.39269908,2.35619449))-time*1.6))*fade*.75;
 }
 // Waves run out over a shallow bed.
 float shoal=.35+.65*smoothstep(0.,6.,wtShore);strength=strength*shoal;lean=lean*strength;float rough2=lost*strength*strength*.5+.00004+.0035*wtIce.y;
 if(wtUp.w>2.5&&wtIce.y>.02&&away<45.){lean=lean+(wtRings(place,.55,time)+wtRings(place+vec2(7.3,2.1),.83,time*.87))*(.32*wtIce.y*(1.-smoothstep(12.,45.,away)));}
 vec3 n=normalize(up+vec3(-lean.x,0.,-lean.y));float c=max(.004,dot(n,v));float spread=sqrt(rough2);
 // Mean Fresnel share over the slopes that are too small to see (after Bruneton).
 float mirror=.02+.98*pow(1.-min(1.,c),5.*exp(-2.69*spread))/(1.+22.7*pow(spread,1.5));
 // Of steep waves far off one sees the near sides, which look higher up.
 vec3 r=2.*c*n-v;float rise=dot(r,up);r=normalize(r+up*(abs(rise)+spread*.75-rise));
 float open=slOpen*wtShade*clamp(dot(slAt,slReach.xyz)+slReach.w,0.,1.);
 vec3 sun=slSunColour.xyz*open;
 // Light spreads about under water, the more of it the cloudier it is: a shadow on it is soft and never black.
 vec3 light=slSunColour.xyz*(slOpen*mix(wtShade,1.,.38)*clamp(dot(slAt,slReach.xyz)+slReach.w,0.,1.)*max(0.,dot(up,slSun.xyz))*.95)+slSky.xyz*(.93*slOpen);
 vec3 seen=vec3(0.);
 if(rich>.5){seen=wtMirrored(r,spread*1.6);}else{seen=wtSkyAt(r);}
 seen=seen*slOpen;
 // Light from below: the water's own, and near the shore its bed.
 float depth=max(0.,wtShore)*wtClear.w;vec3 through=exp(wtClear.xyz*(-2.2*depth));
 vec3 below=wtBody.xyz*(.86+.28*gust);vec3 bed=vec3(.15,.135,.1)*(.75+.5*gust);below=mix(below,bed,through*(.65*(1.-smoothstep(0.,8.,wtShore))));
 ${pack.water==='a'?`
 float bankFade=1.-smoothstep(.1,3.9,wtShore);
 float pebbles=sin(place.x*13.2+sin(place.y*9.1))*cos(place.y*10.3-place.x*3.);
 float visibleBed=bankFade*(1.-smoothstep(.08,.42,grain));
 below=mix(below,vec3(.087,.077,.059)*(.96+.51*pebbles),visibleBed*.67);
 below=below*(1.+.12*bankFade*sin(wtShore*7.+time*1.8+pebbles)*(1.-wtIce.x));
 `:''}
 vec3 water=light*below;
 // Sun and moon on the slopes that turn their light to the eye.
 vec3 h=normalize(slSun.xyz+v);float hn=max(.05,dot(h,up));vec2 want=vec2(-h.x+up.x*hn,-h.z+up.z*hn)/hn;vec2 miss=want-lean;float width=2.*rough2+.00012;
 float facet=exp(-dot(miss,miss)/width)/(3.1416*width);float glance=.02+.98*pow(1.-max(0.,dot(h,v)),5.);
 vec3 glitter=sun*(min(90.,3.1416*facet*glance/(4.*max(.06,dot(up,v))*hn*hn*hn*hn))*smoothstep(0.,.03,dot(up,slSun.xyz)));
 // The eye is wide open at night: the moon's path is a glow with sparks in it, not a white sheet.
 glitter=glitter*(.13+.87*clamp((slSunColour.y-.045)*4.,0.,1.));
 water=mix(water,seen,mirror)+glitter+slLampSpecular*.6;
 if(rich>.5&&wtShore<4.){
  // Foam reaches at most .75 + .4 + .5 + .45 + 1.6 = 3.7 m before the grain fade.
  // A line of foam where waves lap at the shore, coming and going.
  float fine=tex2Lod(wtWaves,place/9.1+vec2(time*.02,0.),max(0.,log2(max(.001,grain)*${WAVE_PX}./9.1))).z;float swing=sin(time*.8+fine*3.+gust*9.);
  float line=1.-smoothstep(.0,.45+grain,abs(wtShore-.75-.4*swing-fine*.5));water=mix(water,light*.62,line*wtBody.w*(.25+.5*fine)*(1.-smoothstep(.25,1.6,grain)));
 }
 if(wtIce.x>.01){
  ${pack.water==='a'?'water=mix(water,vec3(.32,.48,.54)*light,bankFade*wtIce.x*.67);':''}
  // Ice grows out from the shore. Small lakes close, with snow blown into drifts over grey ice; rivers keep an open middle.
  float patch2=.5;float drift=.6;if(rich>.5){patch2=tex2Lod(wtWaves,place/210.,max(0.,log2(max(.001,grain)*${WAVE_PX}./210.))).z;drift=tex2Lod(wtWaves,place.yx/47.,max(0.,log2(max(.001,grain)*${WAVE_PX}./47.))).z;}
  float cover=smoothstep(-.03,.03,wtIce.x*1.35-.2-patch2*.55-.35*smoothstep(0.,8.,wtShore));float snowy=smoothstep(.28,.5,patch2*.4+drift*.6);
  vec3 ice=light*mix(vec3(.3,.38,.42),vec3(.84,.86,.89),snowy);ice=mix(ice,wtSkyAt(r)*slOpen,.3*mirror*(1.-snowy));water=mix(water,ice,cover);
 }
 slColour=water;
`;

const MASK:Readonly<Record<WaterKind,readonly [share:string,shore:string]>>={sheet:['1.','99.'],ground:['landWater','landShore'],hill:['hillWater','hillShore'],far:['hillWater','hillShore'],corner:['landWater','landShore']};
const PREFIX='Water-';
const WET=new WeakSet<AbstractMesh>();
/** Says whether a piece of the plainest ground (`corner`) holds any water. */
export function holdsWater(mesh:AbstractMesh,wet:boolean):void{
 if(WET.has(mesh)===wet)return;if(wet)WET.add(mesh);else WET.delete(mesh);
 mesh['_markSubMeshesAsMiscDirty']();
}
class WaterPlugin extends MaterialPluginBase {
 constructor(material:Material,kind:WaterKind,private readonly water:SceneWater){super(material,PREFIX+kind,240,kind==='corner'?{WATER_HERE:false}:undefined,true,true);}
 /** Most pieces of the plainest ground are dry: those get a shader without water, or the weakest cards would work it out for every pixel of land. */
 override prepareDefines(defines:MaterialDefines,_scene:Scene,mesh:AbstractMesh):void{if(this.kind==='corner')defines['WATER_HERE']=WET.has(mesh);}
 private get kind():WaterKind{return this.name.slice(PREFIX.length) as WaterKind;}
 /** The plainest ground reads no picture at all: its water is the short form for good. */
 private get plain():boolean{return this.kind==='corner'||this.kind==='sheet'&&!(this._material instanceof PBRMaterial);}
 override getClassName():string{return this.name+(this.plain?'-plain':'');}
 override isCompatible(language:number):boolean{return language===0||language===1;}
 override getAttributes(attributes:string[]):void{if(this.kind==='sheet'&&!attributes.includes('uv'))attributes.push('uv');}
 override getSamplers(samplers:string[]):void{if(!this.plain)samplers.push('wtWaves','wtPicture');}
 override getActiveTextures(textures:BaseTexture[]):void{if(!this.plain)textures.push(this.water.waves,this.water.mirrors);}
 override isReadyForSubMesh():boolean{return this.plain||this.water.waves.isReady();}
 override getUniforms(){return {ubo:UNIFORMS.map(name=>({name,size:4,type:'vec4'})),fragment:UNIFORMS.map(name=>`uniform vec4 ${name};`).join('\n')+'\n'};}
 private sent=-1;
 override bindForSubMesh(u:UniformBuffer):void{
  const {water}=this;if(!u.useUbo||this.sent!==water.stamp){this.sent=water.stamp;water.bind(u);}
  if(!this.plain){u.setTexture('wtWaves',water.waves);u.setTexture('wtPicture',water.mirrors);}
 }
 override getCustomCode(shaderType:string,language=0):{[pointName:string]:string}|null{
  const sheet=this.kind==='sheet',varying=language===1?'\nvarying vCurrent: vec4f;\n':'\nvarying highp vec4 vCurrent;\n';
  if(sheet&&shaderType==='vertex')return {CUSTOM_VERTEX_DEFINITIONS:varying+'#ifndef UV1\n'+(language===1?'attribute uv: vec2f;':'attribute vec2 uv;')+'\n#endif\n',CUSTOM_VERTEX_MAIN_END:language===1?
   '\nvertexOutputs.vCurrent=vec4f(0.,0.,8.,-1.);\nif(vertexInputs.uv.x>99990.){let bank=floor((vertexInputs.uv.x-99992.)/16.);let bed=floor((vertexInputs.uv.y+8.)/16.);vertexOutputs.vCurrent=vec4f(vertexInputs.uv-vec2f(100000.+bank*16.,bed*16.),select(bank*.25,(64.-bank)*.25,bank>64.),(bed-1.)*.0625);}\n'+(trials.sharp==='a'?`
#if defined(PREPASS) && defined(PREPASS_VELOCITY_LINEAR)
let wtMotion=vertexOutputs.vCurrent.xy*uniforms.wtIce.z*(1.-uniforms.wtIce.x);
vertexOutputs.vPreviousPosition=scene.previousViewProjection*(worldPos-vec4f(wtMotion.x,0.,wtMotion.y,0.));
vertexOutputs.vCurrentPosition=scene.viewProjection*worldPos;
#endif
`:''):
   '\nvCurrent=vec4(0.,0.,8.,-1.);\nif(uv.x>99990.){float bank=floor((uv.x-99992.)/16.);float bed=floor((uv.y+8.)/16.);vCurrent=vec4(uv-vec2(100000.+bank*16.,bed*16.),(bank>64.?(64.-bank):bank)*.25,(bed-1.)*.0625);}\n'};
  if(shaderType!=='fragment')return null;
  const {kind,plain}=this,wgsl=language===1,pbr=this._material instanceof PBRMaterial,out=pbr?'finalColor':'color',[share,shore]=MASK[kind],v4=wgsl?'vec4f':'vec4';
  const write=(source:string)=>{const lean=plain?withoutPictures(source):source;return wgsl?toWgsl(lean,{uniforms:[...UNIFORMS,...LIGHT_UNIFORMS]}):toGlsl(lean);};
  const samplers=plain?'':wgsl?'var wtWavesSampler: sampler;var wtWaves: texture_2d<f32>;var wtPictureSampler: sampler;var wtPicture: texture_2d<f32>;\n':'uniform highp sampler2D wtWaves;uniform highp sampler2D wtPicture;\n';
  return {
   CUSTOM_FRAGMENT_DEFINITIONS:(sheet?varying:'\n')+samplers+globals({wtDx:'vec2',wtDy:'vec2',wtShade:'float',wtShore:'float'},wgsl)+write(WATER_FUNCTIONS),
   CUSTOM_FRAGMENT_MAIN_BEGIN:write('\nwtDx=dFdx(slAt.xz);wtDy=dFdy(slAt.xz);\n'),
   CUSTOM_FRAGMENT_BEFORE_FOG:write(`${kind==='corner'?'\n#ifdef WATER_HERE':''}
${!sheet&&pack.shore==='a'?`
if(${shore}>-1.55&&${shore}<.32){
 vec2 bedAt=(slAt.xz+slPlace.xy)*vec2(5.,7.);
 vec2 bedCell=floor(bedAt);
 float hue=fract(52.982*fract(dot(bedCell,vec2(.06711,.00584))));
 vec2 stoneAt=fract(bedAt)-vec2(.5)+vec2(.17,-.14)*(hue-.5);
 float roundness=length(stoneAt);
 float exposed=smoothstep(-1.55,-.38,${shore})*(1.-smoothstep(.02,.32,${shore}));
 float resolved=1.-smoothstep(.032,.16,max(length(wtDx),length(wtDy)));
 float stone=(1.-smoothstep(.26,.44,roundness))*resolved;
 float glint=1.-smoothstep(.03,.15,length(stoneAt-vec2(.12,.13)));
 vec3 bankTone=${out}.xyz*(.59+stone*(.09+.43*hue+.58*glint));
 ${out}=${v4}(mix(${out}.xyz,bankTone,exposed),${out}.w);
}
`:''}
if(${share}>.003){
wtShade=1.;
#ifdef LIGHT0
wtShade=max(0.,1.-(1.-aggShadow)*max(1.,numLights));
#endif
// The map tells the shore's distance only near it. From 8 m out the water counts as deep, so that it matches the water no map covers.
wtShore=clamp(${shore},0.,8.);
{
${sheet?'vec4 field='+(wgsl?'fragmentInputs.vCurrent':'vCurrent')+';vec2 current=field.xy;wtShore=field.z;':''}
${sheet&&pack7.bank!=='now'?'if(wtShore<0.){discard;}':''}
${sheet&&pack.water!=='now'?WATER_FINISH.replace('float depth=max(0.,wtShore)*wtClear.w;', 'float depth=max(0.,wtShore)*wtClear.w;if(field.w>=0.){depth=field.w;}').replace('smoothstep(0.,8.,wtShore)','smoothstep(0.,8.,depth)'):WATER_FINISH}
${sheet?`
 ${pack7.bank!=='now'?`
 float gravelNoise=.5+.5*sin(place.x*7.3+sin(place.y*9.))*sin(place.y*5.7);
 float bankWet=(1.-smoothstep(.05,1.4,wtShore))*(1.-smoothstep(.3,1.5,grain));
 slColour=mix(slColour,light*mix(vec3(.12,.09,.06),vec3(.38,.35,.29),gravelNoise),bankWet*.62);
 `:''}
 float swift=length(current);
 ${pack7.bank!=='now'?`
 float aeration=smoothstep(3.1,6.4,swift)*(1.-smoothstep(.4,2.3,grain));
 float froth=.5+.25*sin(place.x*3.+time*2.)+.25*sin(place.y*5.-time*3.);
 slColour=mix(slColour,light*.88,aeration*(.22+.55*froth));
 `:''}
 if(swift>.08){
  // Re-seed two trains half a cycle apart. No time-dependent stretching
  // where the current turns, even several hours into a replay.
  float phase=fract(time*.25);
  vec2 front=place-current*(phase*4.);
  vec2 rear=place-current*(fract(phase+.5)*4.);
  float crestA=sin(front.x*2.6+sin(front.y*3.1))+sin(front.y*2.9-front.x);
  float crestB=sin(rear.x*2.6+sin(rear.y*3.1))+sin(rear.y*2.9-rear.x);
  float riffle=.5*mix(crestA,crestB,abs(phase*2.-1.))*(1.-smoothstep(.4,1.8,grain));
  ${pack.water==='a'?`
  float whiteCap=smoothstep(.54,1.8,swift)*bankFade*smoothstep(.25,.84,riffle+.32*pebbles);
  slColour=mix(slColour,light*vec3(.75,.86,.88),whiteCap*(1.-wtIce.x)*(1.-smoothstep(.13,.46,grain)));
  `:''}
  ${pack.water==='b'?`
${SHOAL_FOAM}  `:''}
  float churn=smoothstep(1.65,4.6,swift)*smoothstep(.32,.99,riffle);
  slColour=mix(slColour*(1.+.14*riffle),light*.75,churn*.74*(1.-smoothstep(.3,2.,grain)));
 }`:''}
}
{${HAZE}}
${out}=${v4}(mix(${out}.xyz,slColour,min(1.,${share})),${out}.w);
}
${kind==='corner'?'#endif\n':''}`),
  };
 }
}
/**
 * The short form: what is only drawn with pictures falls away, so that a material without them can hold it, and so do the rings of
 * raindrops, which the upper levels alone show. The lightest levels run it for every pixel of ground, wet or dry, so it must stay short.
 */
export function withoutPictures(source:string):string{
 let s=source;
 // Every reader of a picture stands in a block of its own that starts with one of these.
 for(const head of ['if(rich>.5){seen=wtMirrored(r,spread*1.6);}else{seen=wtSkyAt(r);}'])s=s.replace(head,'seen=wtSkyAt(r);');
 for(const start of ['if(rich>.5){','if(rich>.5&&wtShore<4.){','if(rich>.5){patch2','if(wtUp.w>2.5&&'])for(let at=s.indexOf(start);at>=0;at=s.indexOf(start))s=s.slice(0,at)+s.slice(closing(s,s.indexOf('{',at)));
 for(const name of ['vec3 wtMirrored(','vec3 wtWaveAt(','vec2 wtRings(','float wtHash('])for(let at=s.indexOf(name);at>=0;at=s.indexOf(name))s=s.slice(0,at)+s.slice(closing(s,s.indexOf('{',at)));
 // Ice mirrors the sky that was looked up for the water.
 return s.replace('wtSkyAt(r)*slOpen','seen');
}
function closing(s:string,open:number):number{let depth=0;for(let i=open;i<s.length;i++){if(s[i]==='{')depth++;else if(s[i]==='}'&&--depth===0)return i+1;}return s.length;}
/** Lets these materials draw their water. Call it once for each, before they are first drawn and after the plugins that say where the water is. */
export function waterOn(scene:Scene,kind:WaterKind,...materials:readonly Material[]):void{const water=SceneWater.of(scene);for(const m of materials)new WaterPlugin(m,kind,water);}
