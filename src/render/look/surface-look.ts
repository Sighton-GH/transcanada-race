import {BridgeJoints} from './bridge-joints';
import {stands,streetPools} from './stand-shade';
import {trials as pack} from '../../trials/pack-6';
/**
 * What the road and the ground are made of, up close. The scanned pictures give the grain; this gives what a highway
 * has over hundreds of metres and a scan does not: lanes paved in different years and worn by wheels, tar over cracks,
 * patches, tyre marks and dust; grass that is long, part straw and never the same twice; streaked concrete; and rain on
 * all of it. All of it is worked out on the surface, from noise fixed to the place, so nothing repeats like tiles, and
 * nothing is stored for 944 km of road.
 *
 * It changes the picture only. Grip, bumps and the shape of the road are the road's own.
 */
import {MaterialPluginBase} from '@babylonjs/core/Materials/materialPluginBase';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import {Texture} from '@babylonjs/core/Materials/Textures/texture';
import {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture';
import {Constants} from '@babylonjs/core/Engines/constants';
import type {MaterialDefines} from '@babylonjs/core/Materials/materialDefines';
import type {Material} from '@babylonjs/core/Materials/material';
import type {BaseTexture} from '@babylonjs/core/Materials/Textures/baseTexture';
import type {UniformBuffer} from '@babylonjs/core/Materials/uniformBuffer';
import type {Scene} from '@babylonjs/core/scene';
import {GROUND_FILES} from '../generated/ground-art';
import {forestZones,type ForestPlace,type ForestZone} from '../../world/forest-mix';
import {cloudNoise,CLOUD_NOISE_PX} from './cloud-noise';
import {globals,toGlsl,toWgsl} from './shader-dialect';

export type SurfaceKind='road'|'land'|'stone'|'concrete'|'barrier';
/**
 * The land of a region, 0..1 each: how much of the grass is dry straw, how much is forest floor, how closed the forest
 * is (its tone on far hillsides), and the colour of its rock. One set for all ground in view: which part of it shows at a
 * point is decided there, by slope and noise, so grass, scree and rock run into each other and not along triangles.
 */
export interface LandRegion {readonly bedding?:number;readonly straw:number;readonly litter:number;readonly forest:number;readonly rock:readonly [number,number,number]}
const ZONE_LAND:Readonly<Record<ForestZone,LandRegion>>={
 coast:{straw:.32,litter:.35,forest:1,rock:[.9,.9,.88]},'mountain-hemlock':{straw:.4,litter:.4,forest:.9,rock:[.95,.95,.95]},canyon:{straw:.42,litter:.45,forest:.9,rock:[.82,.79,.74]},
 grassland:{straw:1,litter:0,forest:0,rock:[1.12,.88,.64]},ponderosa:{straw:.92,litter:.08,forest:.22,rock:[1.05,.86,.66]},'douglas-fir':{straw:.72,litter:.25,forest:.75,rock:[.95,.85,.72]},
 'cedar-hemlock':{straw:.34,litter:.55,forest:1,rock:[.72,.72,.73]},'spruce-fir':{bedding:.45,straw:.42,litter:.45,forest:.85,rock:[.82,.83,.85]},montane:{bedding:1,straw:.52,litter:.4,forest:.85,rock:[1.3,1.28,1.22]}};
export function landRegion(place:ForestPlace):LandRegion{
 const zones=forestZones(place);let bedding=0,straw=0,litter=0,forest=0,r=0,g=0,b=0;
 for(const key in zones){
  const zone=key as ForestZone,share=zones[zone]!,l=ZONE_LAND[zone];
  if(share===1)return l;
  bedding+=(l.bedding??0)*share;straw+=l.straw*share;litter+=l.litter*share;forest+=l.forest*share;r+=l.rock[0]*share;g+=l.rock[1]*share;b+=l.rock[2]*share;
 }
 return {bedding,straw,litter,forest,rock:[r,g,b]};
}
/** The season's part, 0..1 each: straw added (or taken away), and leaves lying about. */
export interface GroundSeason {readonly straw:number;readonly leaves:number}
const SUMMER={straw:0,leaves:0},AUTUMN={straw:.12,leaves:1},WINTER={straw:.42,leaves:.3},SPRING={straw:-.2,leaves:.05};
export function groundSeason(look:string):GroundSeason{
 return look==='autumn'?AUTUMN:look==='winter'||look==='christmas'?WINTER:look==='spring'?SPRING:SUMMER;
}
/** Pictures and numbers all these surfaces share. One per scene. */
export class TrackFilm {
 private last=NaN
 value=0
 step(time:number,rain:number,wet:number,speed:number){
  const dt=time-this.last;this.last=time
  if(!(dt>=0&&dt<3))this.value=wet
  else{
   const refill=Math.max(0,Math.min(1,rain*2))
   const target=wet*(.16+.84*refill)
   const rate=target>this.value?.8:.009+Math.min(55,Math.abs(speed))*.0014
   this.value=Math.min(wet,this.value+(target-this.value)*(1-Math.exp(-rate*dt)))
  }
  return this.value
 }
}
export class SurfaceArt {
 shadowReach=0
 readonly bridges=new BridgeJoints()
 readonly tracks=new TrackFilm()
 private static readonly byScene=new WeakMap<Scene,SurfaceArt>();
 static of(scene:Scene):SurfaceArt{let art=this.byScene.get(scene);if(!art)this.byScene.set(scene,art=new SurfaceArt(scene));return art;}
 readonly noise:RawTexture;readonly meadow:Texture;readonly leaves:Texture;readonly rock:Texture;season:GroundSeason=SUMMER;
 region:LandRegion=ZONE_LAND.coast;/** Away from the centre of the earth, in scene axes: the frame leans a little far from its origin. */up={x:0,y:1,z:0};
 /** 0 (Minimum) to 5: how much is worked out (quality.ts `detail`). */
 detail=3;
 private constructor(scene:Scene){
  this.noise=new RawTexture(cloudNoise(),CLOUD_NOISE_PX,CLOUD_NOISE_PX,Constants.TEXTUREFORMAT_RGBA,scene,true,false,Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);this.noise.name='surface-noise';this.noise.wrapU=this.noise.wrapV=Constants.TEXTURE_WRAP_ADDRESSMODE;this.noise.anisotropicFilteringLevel=4;
  const picture=(url:string,name:string)=>{const t=new Texture(url,scene,false,false,Texture.TRILINEAR_SAMPLINGMODE);t.name=name;t.anisotropicFilteringLevel=8;return t;};
  this.meadow=picture(GROUND_FILES.meadow.url,'meadow');this.leaves=picture(GROUND_FILES.leaves.url,'fallen-leaves');this.rock=picture(GROUND_FILES.rock.url,'bedrock');
  scene.onDisposeObservable.addOnce(()=>{this.noise.dispose();this.meadow.dispose();this.leaves.dispose();this.rock.dispose();});
 }
}
/** Noise that never repeats in step with itself is read at several sizes; every size divides the origin's 4096 m. */
// lkBlur: the sharpness (0 the finest) at which to read the noise, laid out over so many metres, where a pixel is so many metres wide.
const COMMON=`
float lkHash(vec2 p){vec3 q=fract(vec3(p.x,p.y,p.x)*.1031);vec3 r=q+dot(q,q.yzx+33.33);return fract((r.x+r.y)*r.z);}
float lkBlur(float grain,float metres){return max(0.,log2(grain*${CLOUD_NOISE_PX}./metres));}
// Smooth hills and hollows some metres across and how they lean along x and z, worked out and not looked up: a picture's 256 steps of height showed as rows of ridges in the light, and a lean measured from dot to dot on the screen drew every triangle of the ground's grid. Repeats within the origin's 4096 m.
vec3 lkSwell(vec2 at,float metres){vec2 p=at/metres;vec2 i=floor(p);vec2 f=p-i;vec2 u=f*f*(vec2(3.)-2.*f);vec2 d=6.*f*(vec2(1.)-f)/metres;float n=4096./metres;vec2 a=i-floor(i/n)*n;vec2 b=i+vec2(1.);b=b-floor(b/n)*n;
 float one=lkHash(a);float two=lkHash(vec2(b.x,a.y));float three=lkHash(vec2(a.x,b.y));float four=lkHash(b);
 return vec3(mix(mix(one,two,u.x),mix(three,four,u.x),u.y),d.x*mix(two-one,four-three,u.y),d.y*mix(three-one,four-two,u.x));}
float lkLine(float d,float halfWidth,float pixel){return clamp((halfWidth-d)/max(pixel,.002)+.5,0.,1.)*min(1.,halfWidth*2.2/max(pixel,.002));}
`;
/** `lkAt`: metres across (from the left edge of the pavement) and along. The first lane starts 1.82 m in and lanes are 3.7 m (carriageway.ts). */
export const ROAD_LOOK=`
{
 vec2 at=slPavementToken*3.;vec2 place=slAt.xz+slPlace.xy;vec2 px=fwidth(at);float across=max(px.x,.0005);float ahead=max(px.y,.0005);
 vec4 wide=tex2(lookNoise,place/512.);vec4 lump=tex2(lookNoise,place/64.+vec2(.37,.11));vec4 fine=tex2(lookNoise,place/8.+vec2(.13,.71));
 float lane=floor((at.x-1.82)/3.7);float inLane=fract((at.x-1.82)/3.7)*3.7-1.85;
 float stretch=floor(at.y/210.+lkHash(vec2(lane+7.,3.))*2.);float pave=lkHash(vec2(lane*3.1+stretch*.7,stretch+11.));float age=.35+.65*lkHash(vec2(stretch*1.3+5.,lane*.5+2.));
 vec3 tone=mix(vec3(.078,.08,.083),vec3(.172,.167,.156),pave*.75+age*.25);
 tone=tone*(.8+.26*wide.x+.16*lump.x)*(.9+.2*fine.z);
 // A signed base to pow is undefined in GLSL. Fade narrow wear patterns
 // to their lane averages when a pixel spans more than one wheel path.
 float trackOffset=(abs(inLane)-.9)/.34;float oilOffset=inLane/.3;
 float resolved=1.-smoothstep(.34,1.85,across);
 float wheel=mix(.326,exp(-trackOffset*trackOffset),resolved);float oil=mix(.144,exp(-oilOffset*oilOffset),resolved);
 tone=tone*(1.+(wheel*.1-oil*.12)*(.4+.6*age));float rough=.92-.12*wheel*age;
 float edge=1.-smoothstep(.05,.7,at.x+(lump.y-.5)*.5);tone=mix(tone,vec3(.2,.17,.125),edge*.4);
 float detail=slLumaToken;
 if(lookLevel.x>.5){
  // Hairline cracks in the oldest pavement, then tar run over the big ones.
  float web=tex2(lookNoise,at/vec2(4.6,41.)+vec2(stretch*.13,.2)).x+(fine.x-.5)*.05;float webPx=fwidth(web);float broken=smoothstep(.55,.8,wide.y*.6+age*.45)*smoothstep(.46,.62,lump.z*.7+fine.y*.35);
  float hair=clamp(1.-abs(web-.5)/max(webPx*1.3,.0035),0.,1.)*min(1.,.012/max(webPx,.0001))*broken;tone=tone*(1.-.26*hair);
  float cell=floor(at.y/9.);float h1=lkHash(vec2(cell,17.+lane*0.));float h2=lkHash(vec2(cell,29.));
  float wander=(tex2(lookNoise,vec2(at.x*.045+h2,h1)).x-.5)*1.6+(at.x-5.)*(h2-.5)*.12;float tar=0.;
  if(h1<.12+.4*age*wide.x){tar=lkLine(abs(at.y-(cell+.25+.5*h2)*9.-wander),.02+.018*fine.x,ahead);}
  float seam=at.x-1.82-3.7*floor((at.x-1.82)/3.7+.5);float weave=(tex2(lookNoise,vec2(at.y/70.,lane*.0+.31)).x-.5)*.5;
  float split=smoothstep(.5,.62,tex2(lookNoise,vec2(at.y/230.,.77+lane*0.)).x+.12*age);tar=max(tar,split*lkLine(abs(seam-weave),.022+.02*fine.x,across));
  // Patches: a square of newer asphalt with a tarred rim.
  float block=floor(at.y/58.);float b1=lkHash(vec2(block*1.7+lane*9.1,41.));
  if(b1<.17&&lane>-.5){
   float b2=lkHash(vec2(block,lane+53.));float half2=2.+7.*b2;float middle=(block+.5)*58.+(b2-.5)*20.;float side=1.55-.6*lkHash(vec2(block+3.,lane+71.));
   float dy=abs(at.y-middle)-half2;float dx=abs(inLane)-side;float inside=clamp(-dy/ahead+.5,0.,1.)*clamp(-dx/across+.5,0.,1.);
   vec3 fresh=mix(vec3(.05,.051,.054),vec3(.12,.118,.112),b2)*(.92+.16*fine.z);tone=mix(tone,fresh,inside*.92);rough=mix(rough,.86,inside);
   float rim=max(lkLine(abs(dy),.03,ahead)*step(dx,.03),lkLine(abs(dx),.03,across)*step(dy,.03));tar=max(tar*(1.-inside),rim*.8);
  }
  tone=mix(tone,vec3(.018,.0185,.02),tar*.86);rough=mix(rough,.5,tar);
  // Where someone braked hard.
  float skid=floor(at.y/110.);float s1=lkHash(vec2(skid,lane+97.));
  if(s1<.3){float s2=lkHash(vec2(skid+.5,lane+13.));float back=at.y-(skid+.1+.4*s2)*110.;float long2=9.+32.*s2;float on=smoothstep(0.,2.,back)*(1.-smoothstep(long2*.6,long2,back));float drift=back*(s2-.5)*.02;
   float mark=lkLine(abs(abs(inLane-drift)-.78),.1,across)*on*(.5+.5*fine.y);tone=tone*(1.-.5*mark);}
 }
 lkAlbedo=tone*(.45+.55*detail);lkRough=rough;lkFlat=0.;lkGrain=wheel;lkWild=fine.y;
 ${pack.road==='a'?`
 vec2 stonePos=at*vec2(68.,59.);
 float stone=lkHash(floor(stonePos)+vec2(87.,13.));
 float resolveStone=1.-smoothstep(.003,.026,max(across,ahead));
 float grit=1.-smoothstep(.22,.5,length(fract(stonePos)-vec2(.5)));
 lkAlbedo=lkAlbedo*(1.+resolveStone*grit*(stone-.5)*.92);
 float sand=smoothstep(.44,.77,fine.z*.55+lump.y*.45)*(1.-wheel)*lookLevel.y;
 lkAlbedo=mix(lkAlbedo,vec3(.25,.17,.079),sand*.48);
 lkRough=clamp(lkRough-.13*wheel+.05*sand,.35,.99);
 `:''}
 ${pack.road==='b'?`
 float edgeGravel=1.-smoothstep(.02,.59+across,abs(at.x)-.13*fine.x);
 lkAlbedo=mix(lkAlbedo,vec3(.22,.195,.142)*(.49+fine.z),edgeGravel*.84);
 lkRough=mix(lkRough,.98,edgeGravel);
 `:''}
 ${pack.joints==='a'?`
 vec2 offsetA=slAt.xz-lookBridgeA.xy;
 float alongA=abs(dot(offsetA,lookBridgeA.zw));
 float sideA=abs(dot(offsetA,vec2(lookBridgeA.w,-lookBridgeA.z)));
 float maskA=step(.5,dot(lookBridgeA.zw,lookBridgeA.zw))*(1.-smoothstep(10.,12.,sideA));
 float rubberA=maskA*lkLine(alongA,.042,ahead);
 float steelA=maskA*lkLine(abs(alongA-.066),.018,ahead);
 lkAlbedo=mix(mix(lkAlbedo,vec3(.017),rubberA),vec3(.29,.26,.21),steelA);
 lkRough=mix(lkRough,.26,steelA);

 vec2 offsetB=slAt.xz-lookBridgeB.xy;
 float alongB=abs(dot(offsetB,lookBridgeB.zw));
 float sideB=abs(dot(offsetB,vec2(lookBridgeB.w,-lookBridgeB.z)));
 float maskB=step(.5,dot(lookBridgeB.zw,lookBridgeB.zw))*(1.-smoothstep(10.,12.,sideB));
 float rubberB=maskB*lkLine(alongB,.042,ahead);
 float steelB=maskB*lkLine(abs(alongB-.066),.018,ahead);
 lkAlbedo=mix(mix(lkAlbedo,vec3(.017),rubberB),vec3(.29,.26,.21),steelB);
 lkRough=mix(lkRough,.26,steelB);
`:''}
 float wet=slSun.w*slOpen;
 ${pack.road==='c'?`
 if(wet>.01&&length(slAt-slEyeAt)<100.){
  float swept=0.;
  for(int track=0;track<12;track++){
   vec4 axle=texelAt(slLamps,32+track*2,5);
   vec4 life=texelAt(slLamps,33+track*2,5);
   vec2 localAt=slAt.xz-axle.xy;
   float lateral=abs(dot(localAt,vec2(axle.w,-axle.z)))-life.y;
   float alongTrack=dot(localAt,axle.zw);
   float cap=alongTrack-clamp(alongTrack,0.,life.x);
   swept=max(swept,life.z*lkLine(length(vec2(lateral,cap)),.156,max(across,ahead)));
  }
  wet=wet*(1.-.81*swept);
 }
 `:''}
 ${pack.road==='b'?'wet=mix(wet,lookLevel.z*slOpen,wheel);':''}
 if(wet>.01){
  float low=smoothstep(.45,.72,lump.x*.5+wide.y*.25+fine.y*.1+wheel*.24-oil*.08);float film=smoothstep(.035,.88,wet)*(.73+.27*low);
  ${pack.road==='a'?`
  float drained=wheel*(1.-smoothstep(.52,1.,wet));
  film=film*(1.-.81*drained);
  float glaze=lookLevel.y*smoothstep(.22,.81,wet)*smoothstep(.32,.64,lump.z*.6+wide.x*.4);
  low=max(low*(1.-drained),glaze);
  film=max(film,glaze);
  lkAlbedo=mix(lkAlbedo,vec3(.024,.029,.038),glaze*.71);
  `:''}
  lkAlbedo=lkAlbedo*mix(1.,.4,film);lkRough=mix(mix(lkRough,.32,film),.135,film*low*wet);lkFlat=film*(.62+.34*low);
 }
}
`;
/**
 * `lookNature`: straw, forest floor, leaves lying, closed forest. `lookRock`: its colour. `lookUp`: up, and nothing.
 * The mapped land (land-ground.ts) lays its colour over this. Two numbers keep it from lying there like felt: `lkGrain`, how much
 * lighter or darker than its mean the growth is here, and `lkWild`, how much of a wild slope is its own soil, stones and dead grass
 * instead of the map's green. `lkRocky` comes from there too: 1 where the map has bare ground or rock.
 */
export const LAND_LOOK=`
{
 vec2 place=slAt.xz+slPlace.xy;float away=length(slAt-slEyeAt);vec3 n=normalize(normalToken);vec4 wide=tex2(lookNoise,place/512.+vec2(.2,.6));vec4 lump=tex2(lookNoise,place/64.);vec4 huge=tex2(lookNoise,place/2048.);vec4 small=tex2(lookNoise,place/16.);
 float straw=clamp(lookNature.x+(wide.x-.5)*.55+(lump.y-.5)*.35,0.,1.);
 vec3 tone=mix(vec3(.07,.1,.026),vec3(.27,.215,.108),straw)*(.78+.44*huge.x);
 tone=mix(tone,vec3(.1,.115,.03),smoothstep(.55,.8,lump.x)*.5*(1.-straw));tone=mix(tone,vec3(.13,.085,.045),smoothstep(.62,.85,wide.z*.5+lump.z*.5)*.55);
 float close=1.-smoothstep(25.,190.,away);
 vec2 turned=vec2(place.x*.819-place.y*.574,place.x*.574+place.y*.819);
 // Work out texture gradients before branching, while neighbouring pixels still agree on which picture they read.
 vec2 grass=place/3.;vec2 grassX=dFdx(grass);vec2 grassY=dFdy(grass);
 vec2 other=turned/4.7;vec2 otherX=dFdx(other);vec2 otherY=dFdy(other);
 lkAlbedo=tone;lkRough=.97;lkFlat=1.;lkHeight=0.;
 if(close>0.){
  vec3 a=slToLinear(tex2Grad(lookMeadow,grass,grassX,grassY).xyz);vec3 b=slToLinear(tex2Grad(lookMeadow,other,otherX,otherY).xyz);
  vec3 blades=mix(a,b,smoothstep(.35,.65,lump.x))/vec3(.08,.081,.0292);lkAlbedo=tone*mix(vec3(1.),blades,close*.85);
 }
 // Tussocks and low bushes seen from further off, each with its own shade.
 vec4 tuft=tex2(lookNoise,turned/9.);vec4 broad=tex2(lookNoise,turned/131.+vec2(.4,.2));float remote=smoothstep(35.,150.,away);small=mix(small,broad,remote*.85);lump=mix(lump,tex2(lookNoise,turned/419.+vec2(.7,.1)),remote*.6);float clump=smoothstep(.36,.7,mix(tuft.x*.62+small.x*.42,broad.x*.6+lump.w*.28+wide.w*.16,remote));lkAlbedo=lkAlbedo*mix(1.28,.5,clump*(.55+.45*smoothstep(6.,45.,away)-.35*remote));
 ${pack.grass==='a'?`
 float sweep=sin(slAt.x*.35+slAt.z*.22+slPlace.w*1.6);
 float tuftMask=smoothstep(.35,.66,tuft.x*.6+small.z*.4+sweep*.045);
 vec3 strawColour=mix(vec3(.084,.194,.026),vec3(.27,.205,.075),straw);
 float stand=tuftMask*smoothstep(10.,48.,away)*(.9-.65*remote);
 lkAlbedo=mix(lkAlbedo,strawColour*(.62+.65*clump+sweep*.11),stand*.68);
 lkRough=mix(lkRough,.74+.18*tuft.y,stand);
 `:''}
 // Break up the green between clumps. The same gaps expose mineral soil and chips below.
 float gaps=smoothstep(.53,.74,tuft.y*.45+small.z*.3+lump.y*.25)*(1.-.6*clump);
 lkAlbedo=mix(lkAlbedo,vec3(.13,.091,.055)*(.6+.7*tuft.z),gaps*.72);
 // Forest floor: needles, moss and earth.
 float floorShare=lookNature.y*smoothstep(.34,.6,lump.x*.6+wide.y*.5);vec3 duff=mix(vec3(.105,.07,.042),vec3(.062,.075,.026),smoothstep(.4,.7,small.y))*(.55+.9*small.z);lkAlbedo=mix(lkAlbedo,duff,floorShare);
 if(lookNature.z>.01){
  vec4 fallen=tex2(lookLeaves,place/1.5);vec4 more=tex2(lookLeaves,turned/2.1);float drift=smoothstep(.3,.75,wide.y*.5+lump.y*.6)*lookNature.z;
  float cover=max(fallen.w*step(.25,drift),more.w*step(.55,drift))*clamp(drift*1.6,0.,1.)*(1.-straw*.4);vec3 leafy=slToLinear(mix(more.xyz,fallen.xyz,fallen.w));
  lkAlbedo=mix(lkAlbedo,leafy*.8,cover*mix(.35,.95,close));
 }
 ${pack.shadows==='a'?`
 vec2 slopeShade=slSun.xz*(8./max(.24,slSun.y));
 float crown=tex2Lod(lookStand,place/4096.,0.).x*.34
  +tex2Lod(lookStand,(place+slopeShade*.54)/4096.,0.).x*.4
  +tex2Lod(lookStand,(place+slopeShade)/4096.,0.).x*.26;
 float beyond=smoothstep(lookPools.y*.68,lookPools.y+12.,away);
 lkAlbedo=lkAlbedo*(1.-.49*crown*beyond*smoothstep(-.08,.32,slSun.y));
 `:''}
 // Closed forest far off, where single trees are no longer drawn.
 lkGrain=clamp(dot(lkAlbedo,vec3(.3,.59,.11))/max(.004,dot(tone,vec3(.3,.59,.11))),.35,2.2);
 float canopy=lookNature.w*smoothstep(260.,620.,away);vec3 crowns=vec3(.03,.045,.019)*(.45+1.1*small.y*(.5+lump.x));lkAlbedo=mix(lkAlbedo,crowns,canopy);
 // Rock and scree by slope, ragged at the edge. Where it is wet enough for forest, soil and trees hold on to steeper ground.
 float tip=1.-abs(dot(n,lookUp.xyz));float lean=tip-(lookNature.w*.075+lookNature.y*.03)*(1.-lkRocky)+lkRocky*.17*smoothstep(.015,.09,tip);float steep=lean+(lump.y-.5)*.15+(small.x-.5)*.12+(tuft.y-.5)*.07+(wide.x-.5)*.06;
 vec3 world=vec3(place.x,-slAt.y,place.y);
 // Offset the fine scan with the slower terrain fields, keeping the gradients continuous.
 vec3 wall=(world+(lump.xyz-vec3(.5))*2.4)/8.;vec3 wallX=dFdx(wall);vec3 wallY=dFdy(wall);
 vec3 cliff=(world+(wide.yzx-vec3(.5))*13.)/37.;vec3 cliffX=dFdx(cliff);vec3 cliffY=dFdy(cliff);
 vec3 face=vec3(0.);float mass=.18+.64*(lump.z*.45+wide.z*.55);
 // A face can affect either the colour or the height. Keep both projections until their respective blends reach zero.
 if(steep>.185||(lean>.14&&away<60.)){
  vec3 w=n*n;w=w*w;w=w/(w.x+w.y+w.z);
  face=tex2Grad(lookRock,wall.zy,wallX.zy,wallY.zy).xyz*w.x+tex2Grad(lookRock,wall.xz,wallX.xz,wallY.xz).xyz*w.y+tex2Grad(lookRock,wall.xy,wallX.xy,wallY.xy).xyz*w.z;
  if(away<320.){
   float relief=tex2Grad(lookRock,cliff.zy,cliffX.zy,cliffY.zy).x*w.x+tex2Grad(lookRock,cliff.xz,cliffX.xz,cliffY.xz).x*w.y+tex2Grad(lookRock,cliff.xy,cliffX.xy,cliffY.xy).x*w.z;
   mass=mix(relief,mass,smoothstep(70.,320.,away));
  }
 }
 // Where the slope lies between, the higher stones come through first and grass fills the hollows; a crease in the land draws no line.
 float slope=smoothstep(.185,.34,steep);float bare=smoothstep(.15,.85,slope+((mass-.5)*.5+(face.x-.5)*.35*close)*4.*slope*(1.-slope));float loose=max(gaps*.48,smoothstep(.13,.225,steep))*(1.-bare)*(.35+.65*smoothstep(.4,.6,lump.x));
 vec2 debris=place/2.6;vec2 debrisX=dFdx(debris);vec2 debrisY=dFdy(debris);
 if(loose>0.){
  vec3 chips=vec3(.545);
  if(close>0.){chips=mix(chips,tex2Grad(lookRock,debris,debrisX,debrisY).xyz,close);}
  vec3 scree=slToLinear(chips)*lookRock3.xyz*(.55+.7*small.y);
  lkAlbedo=mix(lkAlbedo,scree*.85,loose*(1.-canopy*.8));
 }
 vec2 bed=vec2((world.x+world.z)/190.,(slAt.y+6.*wide.x+1.4*lump.y)/mix(71.,23.,lookRock3.w));vec2 bedX=dFdx(bed);vec2 bedY=dFdy(bed);
 vec2 vein=vec2((world.x-world.z)/47.,slAt.y/210.);vec2 veinX=dFdx(vein);vec2 veinY=dFdy(vein);
 if(bare>0.){
  float layer=tex2Grad(lookNoise,bed,bedX,bedY).x;float pillar=tex2Grad(lookNoise,vein,veinX,veinY).y;
  // Jointed granite gives way to strata in the Rockies. Rain stains run down the joints.
  float seam=1.-smoothstep(.012,.081,abs(mix(pillar,layer,lookRock3.w)-.42));
  float ledge=smoothstep(.43,.55,layer)*lookRock3.w;
  float stain=smoothstep(.49,.78,pillar)*(.3+.7*lump.x);
  mass=clamp(mass+.14*ledge-.17*seam,.05,1.);
  vec3 stone=slToLinear(mix(vec3(.51),face,mix(.27,1.,close)))*mix(vec3(1.),vec3(.62,.55,.47),stain)*lookRock3.xyz*(.25+1.2*mass)*(.5+.55*layer+.5*pillar);vec3 moss=mix(stone,vec3(.055,.07,.024),smoothstep(.5,.75,small.y*.5+lump.x*.5)*(1.-lookNature.x)*.75*(1.-smoothstep(.1,.5,steep-.2)));
  lkAlbedo=mix(lkAlbedo,moss,bare);lkRough=mix(lkRough,.9,bare);
 }
 // A slope is never one plane: hummocks, hollows and old slides turn it a little to and from the light, so no edge of the ground's grid shows.
 float sloped=smoothstep(.012,.07,1.-abs(dot(n,lookUp.xyz)));vec2 across2=fwidth(place);float grain2=max(across2.x,across2.y);lkTilt=vec2(0.);
 if(sloped>.01){vec3 broad=lkSwell(place,64.);vec2 bent=place+vec2(broad.x*31.,-broad.x*23.);lkTilt=broad.yz*5.*(1.-smoothstep(8.,22.,grain2))+lkSwell(bent,16.).yz*1.9*(1.-smoothstep(1.6,5.,grain2))+lkSwell(bent.yx,8.).zy*.6*(1.-smoothstep(.7,2.4,grain2));lkTilt=lkTilt*sloped;}
 // Centimetres of thatch and root relief, fading before the clumps become subpixel.
 lkHeight=(.035*clump+.012*lkGrain)*(1.-bare)*(1.-smoothstep(5.,28.,away))+(face.x*.16*(1.-smoothstep(6.,30.,away))+mass*1.6)*smoothstep(.14,.34,lean)*.55*(1.-smoothstep(10.,60.,away));
 // Thin soil shows in patches that run up and down with the hummocks, more of it the steeper the ground.
 float thin=smoothstep(.5,.78,small.z*.3+lump.y*.34+tuft.x*.2+wide.w*.2)*(.25+.75*smoothstep(.03,.16,lean));lkWild=clamp(max(max(bare,loose*.75),max(thin*.7,gaps*.75)),0.,1.);
 lkAlbedo=mix(lkAlbedo,mix(vec3(.15,.118,.08),vec3(.2,.165,.1),small.y)*(.45+.75*lkGrain),thin*.45*(1.-canopy)*(1.-bare)*(1.-loose));
 if(slBore.w>.5){lkAlbedo=vec3(.12,.115,.105)*(.55+.5*lump.x);lkHeight=0.;lkWild=1.;}
 float wet=slSun.w*slOpen;lkAlbedo=lkAlbedo*mix(vec3(1.),mix(vec3(.68,.55,.7),vec3(.5),bare),wet);lkRough=mix(lkRough,mix(.72,.42,bare),wet);
}
`;
export const STONE_LOOK=`
{
 vec2 place=slAt.xz+slPlace.xy;vec4 wide=tex2(lookNoise,place/512.);vec4 lump=tex2(lookNoise,place/32.);
 // Crushed rock: grey, with fines washed between the stones, tyre dirt, and weeds and dead grass coming through in patches.
 // The scan's own place in the picture is counted from the region's origin, too far off to be exact: this one is not.
 float heap=dot(tex2(lookRock,place/1.3).xyz,vec3(.6))*mix(.8,1.2,tex2(lookRock,place.yx/3.1).x);float stones=clamp(heap*heap*.9,.15,1.6);vec4 fine=tex2(lookNoise,place/8.+vec2(.61,.17));
 lkAlbedo=vec3(.205,.198,.185)*(.35+.65*stones)*(.62+.4*wide.x+.35*lump.x);lkAlbedo=mix(lkAlbedo,vec3(.135,.112,.082)*(.6+.4*stones),.7*smoothstep(.42,.7,lump.y*.7+fine.x*.3));
 float weeds=smoothstep(.52,.7,lump.z*.6+fine.y*.42)*.75;lkAlbedo=mix(lkAlbedo,mix(vec3(.07,.09,.03),vec3(.21,.165,.085),fine.z)*(.45+.55*stones),weeds);lkRough=.95;lkFlat=1.;
 // A tunnel has a kerb of poured concrete instead, black with road dust.
 if(slBore.w>.5){lkAlbedo=vec3(.2,.195,.185)*(.55+.5*lump.x);lkFlat=1.;}
 float wet=slSun.w*slOpen;lkAlbedo=lkAlbedo*mix(1.,.55,wet);lkRough=mix(lkRough,.5,wet);
}
`;
/** What a tunnel's inside is faced with, and its lamps: worked out from the place inside the bore (scene-light.ts). */
const BORE_LOOK=`
 if(slBore.w>.5&&(slBoreSize.x-abs(slBore.x)<1.6||slBore.y>4.)){
  float up=slBore.y;float run=slBore.z;float side=1.;if(slBore.x<0.){side=-1.;}
  
  // How wide a pixel is on the wall, from its distance and slant: WebGPU lets no picture choose its own sharpness inside a branch.
  vec3 sight=slAt-slEyeAt;float away=max(.01,length(sight));float grain=clamp(away*.0011*away/max(.1*away,abs(dot(n,sight))),.0008,3.);
  // Along the wall and on over the vault, so that nothing stretches where it bends.
  float arc=up+slBoreSize.x-abs(slBore.x);vec4 grime=tex2Lod(lookNoise,vec2(run/31.+side*.37,arc/19.),lkBlur(grain,24.));vec4 drip=tex2Lod(lookNoise,vec2(run/3.1+side*.21,arc/27.),lkBlur(grain,7.));vec4 rough=tex2Lod(lookNoise,vec2(run,arc+side*3.)/5.3,lkBlur(grain,5.3));
  vec4 pore=tex2Lod(lookNoise,vec2(run+arc*.31,arc-run*.31)/.71,lkBlur(grain,.71));
  vec4 row=slBoreRow();float wall=step(abs(n.y),.55);vec3 face=vec3(.27,.262,.245)*(.72+.4*rough.x+.2*grime.x);float shine=.9;
  if(slBore.w<1.5){
   // Glazed panels over a dark kerb, a band of colour at the height of a car's roof.
   if(wall>.5){
    vec2 tile=vec2(run/.6,(up-.95)/.3);vec2 cell=abs(fract(tile)-.5);vec2 soft=grain/vec2(.6,.3);float joint=max(smoothstep(.485-soft.x,.492,cell.x),smoothstep(.47-soft.y,.485,cell.y))*clamp(1.6-grain*28.,0.,1.);
    float panel=smoothstep(.02+grain,.012,abs(fract(run/3.)-.5)*3.-0.);vec3 glaze=vec3(.62,.61,.56)*(.93+.1*lkHash(floor(tile)));
    glaze=mix(glaze,vec3(.13,.24,.31),step(1.85,up)*step(up,2.15));glaze=mix(glaze,vec3(.24,.23,.21),joint*.7);glaze=mix(glaze,vec3(.08),panel*.8);
    float soot=clamp((1.-smoothstep(.9,2.4,up))*.45+(grime.y-.4)*.5+smoothstep(4.6,5.8,up)*.3,0.,.75);face=mix(mix(vec3(.2,.195,.185)*(.6+.5*rough.x),glaze,step(.95,up)),vec3(.12,.11,.095),soot);shine=mix(.8,.24+soot*.6,step(.95,up));
   }else{face=vec3(.15,.148,.14)*(.6+.5*grime.x);}
  }else{
   // Poured linings: board marks, a joint every 9 m, water stains and lime running down from it.
   float joint=abs(fract(run/9.)-.5)*9.;float seam=smoothstep(.05+grain,.02,4.5-joint);float board=(1.-smoothstep(.02,.06,abs(fract(up/1.2+.5)-.5)))*wall;
   face=face*(1.-.6*seam)*(1.-.16*board);
   float leak=smoothstep(.52,.8,drip.x*.62+grime.z*.45)*(1.-smoothstep(2.,7.4,up+grime.x*2.));face=mix(face,vec3(.085,.08,.072),leak*.5);
   float lime=smoothstep(.6,.85,drip.y*.6+grime.y*.45)*smoothstep(1.4,4.,up);face=mix(face,vec3(.46,.45,.42),lime*.4);
   face=mix(face,vec3(.075,.07,.062),(1.-smoothstep(.1,1.7,up+rough.y*.8-.4))*.55);shine=mix(.92,.45,leak*.7);
   // Close to the eye the concrete is grainy, with small holes left by air.
   float hole=(1.-smoothstep(.1,.2,pore.z))*clamp(1.-grain*60.,0.,1.);face=face*(.74+.3*pore.x+.22*pore.y)*(1.-.35*hole);
   if(slBore.w<2.5){face=face*(.8+.45*tex2Lod(lookNoise,vec2(run,arc)/1.7,lkBlur(grain,1.7)).x);}
  }
  lkAlbedo=face;lkRough=shine;lkFlat=1.;
  // The lamps: long boxes in the city tunnel, short ones in the others, and the green way-out signs.
  float long2=1.95;if(slBore.w>1.5){long2=.42;}
  float beside=abs(abs(slBore.x)-row.z);float on=smoothstep(.13+grain,.11,beside)*smoothstep(long2+grain,long2-.03,abs((fract(run/row.x)-.5)*row.x))*step(row.y-.75,up);
  float glare=clamp(1.-grain*.2,.3,1.);slEmit=slEmit+slBoreTone()*(on*5.5*glare);
  if(slBore.w<1.5&&wall>.5){
   float at=(fract(run/60.)-.5)*60.;vec2 plate=vec2(at,up-2.75);
   if(abs(plate.x)<.42&&abs(plate.y)<.21){float man=step(abs(plate.x+.18),.05)+step(abs(plate.x-.12),.17)*step(abs(plate.y),.035)+step(abs(plate.x-.24)+abs(plate.y),.13)*step(.16,plate.x);lkAlbedo=vec3(.02,.2,.09);slEmit=slEmit+mix(vec3(.01,.32,.12),vec3(.75,.95,.8),clamp(man,0.,1.));}
  }
 }
`;
const JOINTS=`
   float fine=max(fwidth(slPavementToken.y),.0006);
   if(abs(lkPave.y)>.001){
 // Pieces two and a half metres long, dropped end to end: the gap between two, the slots a fork lifts them by, a dirty foot.
  vec2 mould=slPavementToken;float height=mould.x;if(height>1.45){height=2.65-height;}
  float piece=mould.y/2.5;float gap=abs(fract(piece)-.5)*2.5;float cut=smoothstep(.022+fine,.012,1.25-gap)*clamp(.035/fine,0.,1.);
  float slot=smoothstep(.24+fine,.22,abs(abs(gap-.625)))*(1.-smoothstep(.41,.43,height))*step(.12,height);
  float own=lkHash(vec2(floor(piece),floor(piece)*.37));lkAlbedo=lkAlbedo*(.84+.3*own);
  lkAlbedo=mix(lkAlbedo,vec3(.035,.034,.031),clamp(cut+slot*.85,0.,.93));lkAlbedo=lkAlbedo*mix(.62,1.,smoothstep(.28,.62,height+broad.y*.15));
  }
`;
const concrete=(run:string,joints:string)=>`
{
 vec3 n=normalize(normalToken);vec2 wall=vec2(${run},slAt.y);
 if(abs(n.y)>.7){wall=slAt.xz+slPlace.xy;}
 vec4 broad=tex2(lookNoise,wall/vec2(23.,19.));vec4 streak=tex2(lookNoise,wall/vec2(1.7,14.));vec4 pit=tex2(lookNoise,wall/2.3);
 float dirt=smoothstep(.45,.95,streak.x*.6+broad.x*.5);lkAlbedo=slScanToken*(.78+.2*broad.x+.12*pit.z);
 lkAlbedo=mix(lkAlbedo,lkAlbedo*vec3(.6,.58,.53),dirt*.6);lkRough=.93;lkFlat=0.;
 ${pack.road==='a'?`
 float groove=sin(wall.x*187.)*(1.-smoothstep(.004,.038,fwidth(wall.x)));
 float join=lkLine(abs(fract(wall.y/12.)-.5)*12.,.034,max(.001,fwidth(wall.y)));
 lkAlbedo=lkAlbedo*(1.+(.11*groove-.54*join)*smoothstep(.76,.95,abs(n.y)));
 `:''}
${joints}
 float wet=slSun.w*slOpen;lkAlbedo=lkAlbedo*mix(1.,.6,wet);lkRough=mix(lkRough,.42,wet);
${BORE_LOOK}
}
`;
export const CONCRETE_LOOK=concrete('dot(slAt.xz+slPlace.xy,vec2(.7071,.7071))',''),BARRIER_LOOK=concrete('slPavementToken.y',JOINTS);
/**
 * Lets light catch the ledges of the rock: the normal follows `lkHeight` (metres) across the screen, up to 35 degrees.
 * A crack is narrower than a pixel from the road, and without that limit it turned pixels black one by one. The slope is
 * worked out for four pixels at once, so where one covers centimetres it fades: a rock face showed squares there that crept as one drove.
 */
export const RELIEF=`
{vec3 px=dFdx(slAt);vec3 py=dFdy(slAt);vec3 r1=cross(py,normalW);vec3 r2=cross(normalW,px);float area=dot(px,r1);vec3 lean=(r1*dFdx(lkHeight)+r2*dFdy(lkHeight))*sign(area);lean=lean*min(1.,.7*abs(area)/max(length(lean),1e-9));lean=lean*(1.-.82*smoothstep(.012,.06,sqrt(abs(area))));normalW=normalize(normalW*max(abs(area),1e-9)-lean);vec3 tilt=vec3(lkTilt.x,0.,lkTilt.y);normalW=normalize(normalW-tilt+normalW*dot(tilt,normalW));}
`;
const LOOKS:Readonly<Record<SurfaceKind,string>>={road:ROAD_LOOK,land:LAND_LOOK,stone:STONE_LOOK,concrete:CONCRETE_LOOK,barrier:BARRIER_LOOK};
/**
 * The same places for a computer that has to save: one or two pictures looked up where the full look takes a dozen. The two
 * lowest levels draw these; the plain materials of the lowest have nothing else.
 */
export const LITE_LOOKS:Readonly<Record<SurfaceKind,string>>={
 road:`
{
 vec2 at=slPavementToken*3.;float away=length(slAt-slEyeAt);vec4 lump=tex2(lookNoise,(slAt.xz+slPlace.xy)/64.);
float lane=floor((at.x-1.82)/3.7);float inLane=fract((at.x-1.82)/3.7)*3.7-1.85;float pave=lkHash(vec2(lane*3.1,floor(at.y/210.)+11.));
 float wheel=(abs(inLane)-.9)/.34;float worn=max(0.,1.-wheel*wheel);
 lkAlbedo=mix(vec3(.082,.083,.085),vec3(.165,.16,.15),pave*.7+.25*lump.x)*(1.+.1*worn)*(.5+.5*slLumaToken);lkRough=.92;lkFlat=0.;lkGrain=worn;lkWild=lump.y;
 float wet=slSun.w*slOpen;lkAlbedo=lkAlbedo*mix(1.,.45,wet);float pooled=smoothstep(.45,.72,lump.x*.75+worn*.24);
 lkRough=mix(lkRough,.35-.21*pooled,wet);lkFlat=wet*(.56+.4*pooled);
}
`,
 land:`
{
 vec2 place=slAt.xz+slPlace.xy;float away=length(slAt-slEyeAt);vec3 n=normalToken;vec4 lump=tex2(lookNoise,place/171.);
 // On simple ground there is no meadow texture to supply green blades.
 // Keep humid regions green and retain the dry end of the regional blend.
 float straw=clamp(lookNature.x*lookNature.x+(lump.w-.5)*.5,0.,1.);float steep=1.-abs(dot(n,lookUp.xyz))+(lump.y-.5)*.12-lookNature.w*.075-lookNature.y*.03;float bare=smoothstep(.16,.32,steep);
 lkGrain=(.46+.91*lump.x)*(.3+.7*slLumaToken);vec3 tone=mix(vec3(.055,.096,.032),vec3(.27,.215,.108),straw)*(.9*lkGrain);tone=mix(tone,vec3(.09,.066,.038),lookNature.y*smoothstep(.4,.6,lump.z)*.7);
 tone=mix(tone,vec3(.3,.16,.05),lookNature.z*smoothstep(.45,.75,lump.w)*.4);
 vec3 spread=fwidth(slAt);float grain=max(spread.x,max(spread.y,spread.z));
 vec3 stone=lookRock3.xyz*(.5+.9*lump.x)*.27;if(bare>.02){vec2 face=place;if(abs(n.x)>abs(n.z)){if(abs(n.x)>.45){face=vec2(place.y,-slAt.y);}}else{if(abs(n.z)>.45){face=vec2(place.x,-slAt.y);}}
  vec3 rock=tex2Lod(lookRock,face/11.,clamp(log2(max(1.,grain*1024./11.)),0.,7.)).xyz;stone=rock*rock*lookRock3.xyz*(.38+.83*lump.x+.17*lump.y);}
 float canopy=lookNature.w*smoothstep(260.,620.,away);tone=mix(tone,vec3(.03,.045,.019)*(.45+1.1*lump.x),canopy);
 lkAlbedo=mix(tone,stone,bare);lkRough=.95;lkFlat=1.;lkHeight=0.;lkWild=bare;float wet=slSun.w*slOpen;lkAlbedo=lkAlbedo*mix(1.,.62,wet);
}
`,
 stone:`
{
 vec4 lump=tex2(lookNoise,(slAt.xz+slPlace.xy)/32.);lkAlbedo=mix(vec3(.125,.121,.112),vec3(.108,.1,.078),smoothstep(.4,.8,lump.z))*(.45+.55*min(1.6,slLumaToken))*(.8+.35*lump.x);lkRough=.95;lkFlat=1.;float wet=slSun.w*slOpen;lkAlbedo=lkAlbedo*mix(1.,.55,wet);
}
`,
 concrete:`
{
 vec3 n=normalize(normalToken);vec2 place=slAt.xz+slPlace.xy;vec4 streak=tex2(lookNoise,vec2(dot(place,vec2(.7071,.7071))/9.,slAt.y/19.+(place.x-place.y)*.011*abs(n.y)));
 lkAlbedo=slScanToken*(.76+.34*streak.x);lkRough=.93;lkFlat=0.;float wet=slSun.w*slOpen;lkAlbedo=lkAlbedo*mix(1.,.6,wet);
${BORE_LOOK}
}
`,
 barrier:`
{
 vec3 n=normalize(normalToken);vec2 mould=slPavementToken;vec4 streak=tex2(lookNoise,vec2(mould.y/9.,mould.x*.05));lkAlbedo=slScanToken*(.76+.34*streak.x);lkRough=.93;lkFlat=0.;
 float gap=abs(fract(mould.y/2.5)-.5)*2.5;float fine=max(fwidth(mould.y),.0006);lkAlbedo=lkAlbedo*(1.-.8*smoothstep(.022+fine,.012,1.25-gap)*clamp(.035/fine,0.,1.)*step(.001,abs(mould.y)));float wet=slSun.w*slOpen;lkAlbedo=lkAlbedo*mix(1.,.6,wet);
${BORE_LOOK}
}
`};
const UNIFORMS=['lookBridgeA','lookBridgeB','lookPools','lookNature','lookLevel','lookRock3','lookUp','lookTile'] as const,SHARED=['slSun','slPlace','slSunColour'] as const;
/** Mean light of the scanned ground pictures: under it both of them, and every tint a stretch of ground was given, come to the same land. */
const GROUND_SCAN='.245';
const PREFIX='Surface-';
const NOISE=[['lookNoise','noise']] as const;
const STONES=[...NOISE,['lookRock','rock']] as const;
const GROUND=[...NOISE,['lookMeadow','meadow'],['lookLeaves','leaves'],['lookRock','rock']] as const;
// The shader and the bindings must agree. The two plain ground shaders never read meadow, litter or shoulder rock.
function pictures(kind:SurfaceKind,pbr:boolean){
 return kind==='land'?(pbr?GROUND:STONES):kind==='stone'&&pbr?STONES:NOISE;
}
// SnowCover has already mixed snow over the pavement by BEFORE_LIGHTS.
// Retain a broken, dirty fraction of that layer between the existing wheel paths.
// lkGrain holds wear here and lkWild carries variation from the road scan.
const PLOUGHED=`
if(snowShare>0.){
 float shoulder=1.-smoothstep(.28,1.6,lkPave.x*3.);
 float slush=smoothstep(.32,.75,lkWild*.67+snowTone*.33);
 float residue=mix((1.-smoothstep(.08,.72,lkGrain))*(.12+.49*slush),.56+.31*slush,shoulder);
 lkAlbedo=mix(lkAlbedo,coveredToken*vec3(.87,.83,.77),residue);
 snowShare=snowShare*residue;
 storeToken
}
`;
class SurfacePlugin extends MaterialPluginBase {
 private readonly bindings:readonly (readonly [string,BaseTexture])[];
 private readonly pbr:boolean;
 constructor(material:Material,private readonly kind:SurfaceKind,private readonly art:SurfaceArt){
  super(material,PREFIX+kind,120,undefined,true,true);
  this.pbr=material instanceof PBRMaterial;
  const slots:[string,BaseTexture][]=pictures(kind,this.pbr).map(([name,key])=>[name,art[key]]);
  if(kind==='land'&&pack.shadows==='a')slots.push(['lookStand',stands(material.getScene()).map]);
  if((kind==='road'||kind==='land')&&pack.night==='b')slots.push(['lookPool',streetPools(material.getScene()).map]);
  this.bindings=slots;
 }
 override getClassName():string{return this.name;}
 override isCompatible(language:number):boolean{return language===0||language===1;}
 /** The barrier has a colour and no picture, so its place along the road has to be asked for. */
 override prepareDefinesBeforeAttributes(defines:MaterialDefines):void{if(this.kind==='barrier')(defines as unknown as {_needUVs:boolean})._needUVs=true;}
 override getSamplers(samplers:string[]):void{for(const pair of this.bindings)samplers.push(pair[0]);}
 override getActiveTextures(textures:BaseTexture[]):void{for(const pair of this.bindings)textures.push(pair[1]);}
 override isReadyForSubMesh():boolean{for(const pair of this.bindings)if(!pair[1].isReady())return false;return true;}
 override getUniforms(){return {ubo:UNIFORMS.map(name=>({name,size:4,type:'vec4'})),fragment:UNIFORMS.map(name=>`uniform vec4 ${name};`).join('\n')+'\n'};}
 private buffer?:UniformBuffer;
 private region?:LandRegion;private season?:GroundSeason;
 private upX=0;private upY=0;private upZ=0;
 private cold=false;private detail=-1;private tileVersion=-1;
 override bindForSubMesh(u:UniformBuffer):void{
  // A material's UBO keeps its values between draws. A replacement buffer or an effect with loose uniforms needs them all.
  if((pack.night==='b'||pack.shadows==='a')&&(this.kind==='road'||this.kind==='land'))
   u.updateFloat4('lookPools',pack.night==='b'?streetPools(this._material.getScene()).brightness:0,this.art.shadowReach,0,0);
  if(pack.joints==='a'&&this.kind==='road'){
   u.updateFloat4('lookBridgeA',...this.art.bridges.a)
   u.updateFloat4('lookBridgeB',...this.art.bridges.b)
  }
  const fresh=!u.useUbo||this.buffer!==u;
  this.buffer=u;
  const {season,detail,region,up}=this.art;
  if(this.pbr&&(pack.road==='b'&&this.kind==='road'||fresh||detail!==this.detail||this.cold!==(season===WINTER))){this.cold=season===WINTER;u.updateFloat4('lookLevel',detail,Number(this.cold),this.art.tracks.value,0);this.detail=detail;}
  if(this.kind==='land'){
   if(fresh||region!==this.region||season!==this.season){
    u.updateFloat4('lookNature',Math.min(1,Math.max(0,region.straw+season.straw)),region.litter,season.leaves*(1-region.straw*.6),region.forest);
    if(fresh||region!==this.region)u.updateFloat4('lookRock3',region.rock[0],region.rock[1],region.rock[2],region.bedding??0);
    this.region=region;this.season=season;
   }
   if(fresh||up.x!==this.upX||up.y!==this.upY||up.z!==this.upZ){
    u.updateFloat4('lookUp',up.x,up.y,up.z,0);this.upX=up.x;this.upY=up.y;this.upZ=up.z;
   }
  }
  // A graphics card passes sixteen things from the corners of a triangle to its pixels, and the shadows take most of them: the place on the
  // pavement is worked back from the place on the scanned texture instead of being a seventeenth.
  if(this.kind==='road'&&this._material instanceof PBRMaterial){
   const tile=this._material.albedoTexture?.getTextureMatrix();
   if(tile&&(fresh||tile.updateFlag!==this.tileVersion)){
    const m=tile.m;u.updateFloat4('lookTile',1/(m[0]||1),1/(m[5]||1),m[8]!,m[9]!);this.tileVersion=tile.updateFlag;
   }
  }
  // A different effect may be bound even when the UBO is unchanged.
  for(const pair of this.bindings)u.setTexture(pair[0],pair[1]);
 }
 override getCustomCode(shaderType:string,language=0):{[pointName:string]:string}|null{
  // Babylon asks for code during super(), before the instance's own fields are set.
  const wgsl=language===1,kind=this.name.slice(PREFIX.length) as SurfaceKind,pbr=this._material instanceof PBRMaterial,own=kind==='barrier'||kind==='road'&&!pbr,uv=wgsl?'varying lkUv: vec2f;\n':'varying vec2 lkUv;\n';
  if(shaderType==='vertex')return own?{CUSTOM_VERTEX_DEFINITIONS:'\n'+uv,CUSTOM_VERTEX_MAIN_END:`\n#ifdef UV1\n${wgsl?'vertexOutputs.lkUv=vertexInputs.uv;':'lkUv=uv;'}\n#endif\n`}:null;
  if(shaderType!=='fragment')return null;
  const v3=wgsl?'vec3f':'vec3',write=(s:string)=>(wgsl?toWgsl(s,{uniforms:[...UNIFORMS,...SHARED],varyings:['lkUv','vAlbedoUV','vMainUV1']}):toGlsl(s)).replaceAll('fwidth(',wgsl?'fwidth(':'fwidth(').replaceAll('normalToken',wgsl?'fragmentInputs.vNormalW':'vNormalW');
  const scan=pbr?'surfaceAlbedo':'(baseColor.xyz*baseColor.xyz*diffuseColor)',luma=pbr?'clamp(dot(surfaceAlbedo,vec3(.33))/.058,.3,2.4)':kind==='land'?`clamp(dot(baseColor.xyz*baseColor.xyz,vec3(.33))/${GROUND_SCAN},.35,2.)`:'clamp(dot(baseColor.xyz*baseColor.xyz*diffuseColor,vec3(.33))/.066,.3,2.4)';
  const pave=own?'lkPave=lkUv;':kind==='road'?'\n#if defined(ALBEDO) && ALBEDODIRECTUV==0\nlkPave=(vAlbedoUV-lookTile.zw)*lookTile.xy;\n#elif defined(MAINUV1)\nlkPave=vMainUV1;\n#else\nlkPave=vec2(0.);\n#endif\n':'';
  // Which of the two is a number sent with the draw, so a change of level compiles nothing.
  const pools=pack.night==='b'&&(kind==='road'||kind==='land')?write('vec2 poolsAt=tex2Lod(lookPool,(slAt.xz+slPlace.xy)/4096.,0.).xy;slEmit=slEmit+(vec3(.29,.164,.059)*poolsAt.x+vec3(.218,.258,.304)*poolsAt.y)*lookPools.x*slOpen;'):'';
  const look=pools+write(pave+(pbr?`if(lookLevel.x>1.5){${LOOKS[kind]}}else{${LITE_LOOKS[kind]}}`:LITE_LOOKS[kind]).replaceAll('slScanToken',scan).replaceAll('slLumaToken',luma).replaceAll('slPavementToken','lkPave'));
  // The base constructor asks for shader hooks before bindings exist.
  const names:string[]=pictures(kind,pbr).map(([name])=>name);
  if(kind==='land'&&pack.shadows==='a')names.push('lookStand');
  if((kind==='road'||kind==='land')&&pack.night==='b')names.push('lookPool');
  const samplers=names.map(name=>wgsl?`var ${name}Sampler: sampler;\nvar ${name}: texture_2d<f32>;\n`:`uniform sampler2D ${name};\n`).join('');
  const code:{[pointName:string]:string}={CUSTOM_FRAGMENT_DEFINITIONS:'\n'+(own?uv:'')+samplers+globals({lkAlbedo:'vec3',lkRough:'float',lkFlat:'float',lkHeight:'float',lkTilt:'vec2',lkGrain:'float',lkWild:'float',lkRocky:'float',lkPave:'vec2'},wgsl)+write(COMMON)};
  // Also used in isolated material previews with no SnowCover plugin.
  const plough=kind==='road'&&this._material.pluginManager?.getPlugin('SnowCover-road')
   ?write(PLOUGHED.replace('coveredToken',pbr?'surfaceAlbedo':'(baseColor.xyz*baseColor.xyz)').replace('storeToken',pbr?'surfaceAlbedo=lkAlbedo;':'baseColor=vec4(sqrt(max(lkAlbedo,vec3(0.))),baseColor.a);')):'';
  if(!pbr)return {...code,CUSTOM_FRAGMENT_BEFORE_LIGHTS:plough,CUSTOM_FRAGMENT_UPDATE_DIFFUSE:look+`\nslPainted=1.;baseColor=${wgsl?'vec4f':'vec4'}(sqrt(max(lkAlbedo,${v3}(0.))),baseColor.a);diffuseColor=${v3}(1.);\n`};
  // Land is one surface to the eye, but its parts carry different scans, and the shade in those scans (.48 to .89) drew each part's triangles: one shade for all.
  return {...code,CUSTOM_FRAGMENT_UPDATE_ALBEDO:look+'\nsurfaceAlbedo=lkAlbedo;\n',CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS:'\nmetallicRoughness.g=lkRough;metallicRoughness.r=0.;\n'+(kind==='land'?`#ifdef AOSTOREINMETALMAPRED\noutParams.ambientOcclusionColor=${v3}(.66);\n#endif\n`:''),
   CUSTOM_FRAGMENT_BEFORE_LIGHTS:plough+`\nnormalW=normalize(mix(normalW,normalize(${wgsl?'fragmentInputs.vNormalW':'vNormalW'}),lkFlat));\n`+(kind==='land'?write(`if(lookLevel.x>1.5){${RELIEF}}`):'')};
 }
}
/** Gives materials their look. Call once for each, before they are first drawn. */
export function lookLike(scene:Scene,kind:SurfaceKind,...materials:readonly Material[]):void{const art=SurfaceArt.of(scene);for(const m of materials)new SurfacePlugin(m,kind,art);}
