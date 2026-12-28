import {streetPools} from './stand-shade';
import {TyreTrail} from './tyre-trail';
import {cloudField} from './cloud-field';
import type {LandGround} from "../land-ground";
import {TerrainIrradiance,CanopyProbes} from './daylight'
import {skyRadiance,type Vec3Like} from '../sky-model'
import {trials as pack} from '../../trials/pack-6';
/**
 * The light every surface shares: sun, sky, haze, lamps and tunnels, worked out the same way in every material.
 *
 * The game has two kinds of Babylon material. The physical one (roads, ground, cars, buildings) is lit in real
 * proportions; the plain one (paint, signs, far mountains, everything on Minimum) clipped at white and was lit in
 * display values, so the two never matched. This plugin joins them:
 *
 * - plain materials are lit again, in linear light, by the same sun and sky as the physical ones;
 * - haze has one colour and one density for all, thicker low down and brighter toward the sun;
 * - lamps (headlights, tail lamps, street lights, tunnel lamps, the police searchlight) come from one small texture
 *   that all materials read. Lamps can come and go without a shader being compiled, and none is a Babylon light,
 *   which would cost every surface on the screen a pass of its own;
 * - inside a tunnel the sky and the sun are left out, falling off from the portals.
 *
 * It is attached to every lit material of the scene as the material is made, so new surfaces get it by themselves.
 */
import {OPEN_SUN,type SunReach} from './valley-shade';
import {MaterialPluginBase} from '@babylonjs/core/Materials/materialPluginBase';
import {RegisterMaterialPlugin} from '@babylonjs/core/Materials/materialPluginManager';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture';
import {Constants} from '@babylonjs/core/Engines/constants';
import type {Material} from '@babylonjs/core/Materials/material';
import type {MaterialDefines} from '@babylonjs/core/Materials/materialDefines';
import type {AbstractMesh} from '@babylonjs/core/Meshes/abstractMesh';
import type {BaseTexture} from '@babylonjs/core/Materials/Textures/baseTexture';
import type {UniformBuffer} from '@babylonjs/core/Materials/uniformBuffer';
import type {Scene} from '@babylonjs/core/scene';
import {globals,toGlsl,toWgsl} from './shader-dialect';

export type Rgb3=readonly [number,number,number];
/** How a lamp throws its light. */
export type LampKind='point'|'spot'|'head';
export interface Lamp {
 readonly x:number;readonly y:number;readonly z:number;
 /** Light reaches this far, metres. */
 readonly range:number;
 /** Luminous strength by colour, linear; the light on a surface is this over the distance squared. */
 readonly colour:Rgb3;
 readonly kind:LampKind;
 /** Where it points (spot and head), unit length. */
 readonly dx?:number;readonly dy?:number;readonly dz?:number;
 /** Half angles of the cone where the light is full and where it ends, radians. */
 readonly inner?:number;readonly outer?:number;
}
/** One straight piece of a tunnel's inside, in scene metres. */
export interface TunnelPiece {readonly ax:number;readonly ay:number;readonly az:number;readonly bx:number;readonly by:number;readonly bz:number;
 readonly halfWidthM:number;readonly heightM:number;
 /** Distance of each end from the tunnel's first portal, and the tunnel's length. */
 readonly from:number;readonly to:number;readonly length:number;readonly lining:TunnelLining;readonly openSide?:number}
/** How a tunnel is built and lit: the tiled city tunnel, the concrete-lined ones of the Fraser Canyon, the snow sheds of the mountains. */
export type TunnelLining='tiled'|'canyon'|'shed';
/** Lamps by lining: metres from one to the next, height over the road, share of the half width they hang at, strength (a lamp over the distance squared), colour. */
export const TUNNEL_LAMPS:Readonly<Record<TunnelLining,{readonly gapM:number;readonly heightM:number;readonly side:number;readonly power:number;readonly colour:Rgb3}>>={
 tiled:{gapM:6,heightM:5.55,side:.62,power:15,colour:[1,.96,.88]},canyon:{gapM:14,heightM:5.7,side:.66,power:22,colour:[1,.84,.63]},shed:{gapM:22,heightM:5.4,side:.7,power:17,colour:[1,.9,.75]},
};
const LININGS=Object.keys(TUNNEL_LAMPS) as TunnelLining[];
/** The most lamps and tunnel pieces the shared texture holds. */
export const LAMP_CAPACITY=64,TUNNEL_CAPACITY=24;
const probesOn=pack.bounce==='a'||pack.light==='a'||pack.light==='d'
const domeOn=pack.light==='c'||pack.light==='d'
const ROWS=pack.night==='d'?12:probesOn?8:7,UNIFORMS=['slSun','slSunColour','slSky','slGround','slHaze','slGlare','slPlace','slReach','slEyes'] as const;
function write4(d:Float32Array,i:number,x:number,y:number,z:number,w:number):void{
 d[i]=x;d[i+1]=y;d[i+2]=z;d[i+3]=w;
}
function writeLight(d:Float32Array,i:number,c:Rgb3,w:number):void{write4(d,i,c[0],c[1],c[2],w);}
const cell=(row:number,i:number)=>(row*LAMP_CAPACITY+i)*4;

/** Everything the plugin sends to the shaders. One per scene. */
export class SceneLight {
 private static readonly byScene=new WeakMap<Scene,SceneLight>();
 private static registered=false;
 /** The light of a scene; made (and attached to every material made from then on) the first time it is asked for. */
 static of(scene:Scene):SceneLight{let light=this.byScene.get(scene);if(!light)this.byScene.set(scene,light=new SceneLight(scene));return light;}
 static find(scene:Scene):SceneLight|undefined{return this.byScene.get(scene);}
 /** Unit vector toward the sun (or the moon at night), in scene axes. */
 readonly sunward={x:.4,y:.8,z:.2};
 /** Light of the sun on a white surface facing it. */
 sun:Rgb3=[2.8,2.7,2.4];
 /** Light of the sky on a white surface facing up, and of the ground on one facing down. */
 sky:Rgb3=[.5,.6,.75];ground:Rgb3=[.12,.13,.09];
 haze:Rgb3=[.6,.7,.8];
 /** Extra haze light looking into the sun. */
 glare:Rgb3=[.3,.25,.15];
 /** Haze per metre at the reference height, thinning with height; weather fog lies lower and thicker. */
 hazePerM=1/24000;fogPerM=0;
 /** How much of the sun the drifting clouds keep from the land under them, 0 to 1, and how far they have drifted, metres (within the pattern's repeat). */
 cloudShade=0;cloudX=0;cloudZ=0;
 /** Where a low sun gets past the hills (valley-shade.ts). */
 reach:SunReach=[...OPEN_SUN];
 /** Hides the end of the drawn land where there is no far view (1/m, squared falloff); 0 with one. */
 edgePerM=0;
 /** Height the haze is thickest at, scene metres. */
 seaY=0;
 /** Over the distance, what solid surfaces write into the picture's fourth channel for the shade in hollows (contact-shade.ts); 0 writes none. */
 distances=0;
 /** 0 dry to 1 soaked. */
 wetness=0;
 /** Position of the floating origin inside the pattern's repeat, and time. */
 originX=0;originZ=0;timeS=0;
 readonly canopy=probesOn?new CanopyProbes():null
 private changed=false
 private centreX=NaN
 private centreZ=NaN
 readonly terrainLight=pack.bounce==='a'?new TerrainIrradiance():null
 private terrainStamp=-1
 private colourStamp=-1
 private sunStamp=NaN
 private revision=-1
 // Rows 4–6 reserve columns 0–23 for tunnels. No new material inputs.
 directionalSky(sun:Vec3Like,turbidity:number,overcast:number){
  if(!domeOn)return
  for(let i=0;i<4;i++){
   const a=i*Math.PI/2
   const radiance=skyRadiance({x:Math.cos(a)*.8,y:.6,z:Math.sin(a)*.8},sun,turbidity,overcast)
   writeLight(this.data,cell(6,32+i),radiance,1)
  }
  this.changed=true
 }
 windowAt(x:number,z:number,ox:number,oz:number,land:LandGround|null){
  if(!this.canopy)return
  const cx=(Math.floor(x/32)-3)*32,cz=(Math.floor(z/32)-3)*32
  const sunKey=Math.round(this.sunward.y*100)*1000000+Math.round(this.sunward.x*100)*1000+Math.round(this.sunward.z*100)
  const dirty=this.terrainLight&&(this.terrainStamp!==this.terrainLight.version||this.colourStamp!==(land?.version??0)||this.sunStamp!==sunKey)
  if(!dirty&&this.centreX===cx-ox&&this.centreZ===cz-oz&&this.revision===this.canopy.version)return
  this.terrainStamp=this.terrainLight?.version??0;this.colourStamp=land?.version??0;this.sunStamp=sunKey
  this.centreX=cx-ox;this.centreZ=cz-oz;this.revision=this.canopy.version
  write4(this.data,cell(6,36),cx-ox+16,cz-oz+16,0,0)
  for(let i=0;i<64;i++){
   const open=this.canopy.openness(cx+(i%8)*32,cz+Math.floor(i/8)*32)
   write4(this.data,cell(7,i),.056+.16*open,.091+.071*open,.038+.053*open,open)
   this.terrainLight?.paint(this.data,cell(7,i),cx+(i%8)*32+16,cz+Math.floor(i/8)*32+16,land,this.sunward)
  }
  this.changed=true
 }
 readonly trail=pack.road==='c'?new TyreTrail():null
 updateTrail(ox:number,oz:number){
  this.trail?.pack(this.data,cell(5,32),ox,oz)
  this.changed=true
 }
 private lampCount=0;private tunnelCount=0;
 private readonly data=new Float32Array(LAMP_CAPACITY*ROWS*4);readonly texture:RawTexture;
 private constructor(scene:Scene){
  this.texture=new RawTexture(this.data,LAMP_CAPACITY,ROWS,Constants.TEXTUREFORMAT_RGBA,scene,false,false,Constants.TEXTURE_NEAREST_SAMPLINGMODE,Constants.TEXTURETYPE_FLOAT);
  this.texture.name='scene-lamps';this.texture.wrapU=this.texture.wrapV=Constants.TEXTURE_CLAMP_ADDRESSMODE;
  if(!SceneLight.registered){SceneLight.registered=true;}
  // Registered anew for each scene: Babylon forgets its list when the last engine goes.
  RegisterMaterialPlugin('SceneLight',material=>SceneLight.attach(material));
  scene.onDisposeObservable.addOnce(()=>this.texture.dispose());
 }
 private static attach(material:Material):null{
  const light=this.byScene.get(material.getScene());
  if(light&&(material instanceof PBRMaterial||material instanceof StandardMaterial)&&!UNLIT.test(material.name))new SceneLightPlugin(material);
  return null;
 }
 setTunnels(pieces:readonly TunnelPiece[]):void{
  const n=this.tunnelCount=Math.min(TUNNEL_CAPACITY,pieces.length),d=this.data;
  for(let i=0;i<n;i++){const p=pieces[i]!;write4(d,cell(4,i),p.ax,p.ay,p.az,p.halfWidthM);write4(d,cell(5,i),p.bx,p.by,p.bz,p.heightM);write4(d,cell(6,i),p.from,p.to,p.length,p.openSide===1?4:LININGS.indexOf(p.lining)+1);}
 }
 /** Rough density of nearby overhead lamps, for light scattered back by low cloud. */
 townGlow=0;
 lightWindow(scene:Scene,x:number,z:number,ox:number,oz:number){
  const left=Math.floor((x+ox)/8)*8-56,top=Math.floor((z+oz)/8)*8-56
  const pools=streetPools(scene)
  write4(this.data,cell(6,37),left+4-ox,top+4-oz,0,0)
  this.townGlow=Math.max(this.townGlow,pools.writeWindow(this.data,cell(8,0),left,top,pools.brightness))
  this.changed=true
 }
 /** The lamps to draw this frame, nearest first (the caller keeps to its quality level's number). */
 setLamps(lamps:readonly Lamp[]):void{
  let overhead=0;
  const n=this.lampCount=Math.min(LAMP_CAPACITY,lamps.length),d=this.data;
  for(let i=0;i<n;i++){
   const l=lamps[i]!,kind=l.kind==='point'?0:l.kind==='spot'?1:2;
   if(kind===1&&l.dy===-1)overhead++;
   write4(d,cell(0,i),l.x,l.y,l.z,l.range);write4(d,cell(1,i),l.dx??0,l.dy??-1,l.dz??0,Math.cos(l.outer??Math.PI/3));
   writeLight(d,cell(2,i),l.colour,Math.cos(l.inner??Math.PI/6));write4(d,cell(3,i),kind,0,0,0);
  }
  this.townGlow=Math.min(1,overhead*.14);
 }
 /** Incident lamp light at a spray card, using the packed positions and
  * cone limits already sent to the road shader. No per-pixel lamp loop. */
 scatterAt(x:number,y:number,z:number,out:Float32Array,offset:number):void{
  const d=this.data;
  for(let i=0;i<this.lampCount;i++){
   const a=cell(0,i),b=cell(1,i),c=cell(2,i);
   const dx=x-d[a]!,dy=y-d[a+1]!,dz=z-d[a+2]!,r=d[a+3]!,dist=dx*dx+dy*dy+dz*dz;
   if(dist>=r*r)continue;
   let power=(1-dist/(r*r))**2/(1+dist);
   const kind=d[cell(3,i)]!;
   if(kind){
    const len=Math.sqrt(Math.max(.000001,dist));
    const along=(dx*d[b]!+dy*d[b+1]!+dz*d[b+2]!)/len;
    const cone=Math.min(1,(along-d[b+3]!)/Math.max(.001,d[c+3]!-d[b+3]!));
    if(cone<=0)continue;
    power*=(cone*cone*(3-2*cone))**2;
    if(kind===2){
     const rise=dy/len-d[b+1]!;
     power*=(rise>0?.05:1)/(1+(Math.min(0,rise)/.026)**2);
    }
   }
   for(let k=0;k<3;k++)out[offset+k]=out[offset+k]!+d[c+k]!*power*.16;
  }
 }
 get lamps():number{return this.lampCount;}
 /** Sends lamps and tunnels to the graphics card (once a frame, before drawing). */
 upload():void{this.stamp++;if(this.lampCount||this.tunnelCount||this.sentAny||this.changed)this.texture.update(this.data);this.changed=false;this.sentAny=this.lampCount+this.tunnelCount>0;}
 /** Counts the uploads: within one, a material needs the numbers only once. */stamp=0;private sentAny=true;
 private readonly block=new Float32Array(UNIFORMS.length*4);private packed=-1;
 bind(u:UniformBuffer):void{
  // The plugin declares consecutive vec4s, with no padding between them in either API.
  // Pack these once per scene update and let Babylon compare and copy them as one span per material.
  const d=this.block;
  if(this.packed!==this.stamp){
   const s=this.sunward,r=this.reach;
   write4(d,0,s.x,s.y,s.z,this.wetness);writeLight(d,4,this.sun,this.lampCount);writeLight(d,8,this.sky,this.tunnelCount);
   writeLight(d,12,this.ground,this.edgePerM);writeLight(d,16,this.haze,this.hazePerM);writeLight(d,20,this.glare,this.fogPerM);
   write4(d,24,this.originX,this.originZ,this.seaY,this.timeS);write4(d,28,r[0],r[1],r[2],r[3]);write4(d,32,this.distances,this.cloudShade,this.cloudX,this.cloudZ);
   this.packed=this.stamp;
  }
  if(u.useUbo)u.updateUniform(UNIFORMS[0],d,d.length);
  else for(let i=0;i<UNIFORMS.length;i++){const j=i*4;u.updateFloat4(UNIFORMS[i]!,d[j]!,d[j+1]!,d[j+2]!,d[j+3]!);}
  this.bindPicture(u);
 }
 bindPicture(u:UniformBuffer):void{u.setTexture('slLamps',this.texture);}
}
/** Materials that give their own light or none: the sky, depth-only copies, screens of the far view. */
const UNLIT=/^(sky-|cloud-|sun-disc|far-terrain-occluder|scene-lamps|weather-|lamp-)/;

/** Shared with the plugins that shade one kind of surface (road, water, leaves): how open to the sky a point is, and what the lamps give it. */
const num=(l:TunnelLining)=>{const t=TUNNEL_LAMPS[l];return [t.gapM,t.heightM,t.side,t.power].map(v=>v.toFixed(3)).join(',');},tone=(l:TunnelLining)=>TUNNEL_LAMPS[l].colour.map(v=>v.toFixed(3)).join(',');
function fillCode(albedo:string){
 if(pack.light==='now'&&!probesOn)return ''
 if(pack.light==='b'&&!probesOn)return `slLampDiffuse=slLampDiffuse+slOpen*slGround.xyz*${albedo}*(.25+.75*(1.-slN.y));`
 return `
 vec3 slBounce=vec3(0.);
 float slExposure=1.;
 ${probesOn?`
 vec2 slCell=(slAt.xz-texelAt(slLamps,36,6).xy)/32.;
 vec2 slGrid=clamp(slCell,vec2(0.),vec2(6.999));
 vec2 slBlend=fract(slGrid);
 int slIndex=int(slGrid.x)+8*int(slGrid.y);
 vec4 slLo=mix(texelAt(slLamps,slIndex,7),texelAt(slLamps,slIndex+1,7),slBlend.x);
 vec4 slHi=mix(texelAt(slLamps,slIndex+8,7),texelAt(slLamps,slIndex+9,7),slBlend.x);
 vec4 slSample=mix(slLo,slHi,slBlend.y);
 float slLocal=1.-smoothstep(2.1,3.5,max(abs(slCell.x-3.5),abs(slCell.y-3.5)));
 slExposure=mix(1.,slSample.w,slLocal);
 slBounce=mix(slGround.xyz,slSample.xyz*(slSky.xyz+slSunColour.xyz*max(0.,slSun.y)),slLocal)*(.92-.55*slN.y);
 `:''}
 ${domeOn?`
 vec3 slEast=mix(texelAt(slLamps,34,6).xyz,texelAt(slLamps,32,6).xyz,.5+.5*slN.x);
 vec3 slNorth=mix(texelAt(slLamps,35,6).xyz,texelAt(slLamps,33,6).xyz,.5+.5*slN.z);
 slBounce=slBounce+min(vec3(1.4),mix(slEast,slNorth,slN.z*slN.z))*(.38+.22*slN.y);
 `:''}
 slLampDiffuse=slLampDiffuse+slBounce*slOpen*slExposure;
 `
}
export const LIGHT_FUNCTIONS=`
${pack.clouds==='d'?cloudField:''}
float slOpenAt(vec3 p){
 float open=1.;slBore=vec4(0.);int n=int(slSky.w);
 for(int i=0;i<${TUNNEL_CAPACITY};i++){
  if(i>=n){break;}
  vec4 a=texelAt(slLamps,i,4);vec4 b=texelAt(slLamps,i,5);
  vec3 ab=b.xyz-a.xyz;float t=dot(p.xz-a.xz,ab.xz)/max(.01,dot(ab.xz,ab.xz));
  if(t>-.001&&t<1.001){
   vec3 c=a.xyz+ab*t;vec3 axis=normalize(ab);float side=(p.x-c.x)*axis.z-(p.z-c.z)*axis.x;float up=p.y-c.y;
   if(abs(side)<a.w+.6&&up>-1.5&&up<b.w+.45){vec4 s=texelAt(slLamps,i,6);float along=mix(s.x,s.y,t);float inside=max(0.,min(along,s.z-along));float sky=exp(-inside*.11);
    // Values 3 and 4 denote a left and a right gallery in the existing lamp texture.
    // The roof blocks the zenith. Daylight enters across the valley shoulder.
    if(s.w>2.5){
     float across=side;if(s.w<3.5){across=-side;}
     float bays=ceil(s.z/8.);
     float aperture=smoothstep(.05,.19,abs(fract((along-.4)*bays/s.z+.5)-.5));
     sky=max(sky,smoothstep(.06,.98,across/a.w)*(.18+.56*aperture));
    }
    open=min(open,sky);slBore=vec4(side,up,along,s.w);slBoreAxis=axis;slBoreSize=vec3(a.w,b.w,s.z);}
  }
 }
 return open;
}
/** Gap between a tunnel's lamps, their height, their distance from the middle, their strength. */
vec4 slBoreRow(){
 vec4 row=vec4(${num('tiled')});
 if(slBore.w>1.5){row=vec4(${num('canyon')});}
 if(slBore.w>2.5){row=vec4(${num('shed')});}
 return vec4(row.x,row.y,row.z*(slBoreSize.x-.4),row.w);
}
vec3 slBoreTone(){vec3 tone=vec3(${tone('tiled')});if(slBore.w>1.5){tone=vec3(${tone('canyon')});}if(slBore.w>2.5){tone=vec3(${tone('shed')});}return tone;}
/** The light of a tunnel's own two rows of lamps on a surface facing n: the lamp overhead and its neighbour on each side, and what the walls throw back. */
vec3 slBoreLight(vec3 n){
 if(slBore.w<.5){return vec3(0.);}
 vec4 row=slBoreRow();float phase=(fract(slBore.z/row.x)-.5)*row.x;float next=row.x;if(phase<0.){next=-row.x;}
 vec3 right=vec3(slBoreAxis.z,0.,-slBoreAxis.x);float power=0.;
 for(int i=0;i<4;i++){
  float hang=row.z;if(i>1){hang=-row.z;}
  float ahead=-phase;if(i==1||i==3){ahead=next-phase;}
  vec3 to=vec3(0.,max(.25,row.y-slBore.y),0.)+right*(hang-slBore.x)+slBoreAxis*ahead;float d2=dot(to,to);power=power+max(0.,dot(n,to))/(sqrt(d2)*(d2+.6));
 }
 float ends=smoothstep(-1.,9.,min(slBore.z,slBoreSize.z-slBore.z));
 return slBoreTone()*(row.w*(power+.021)*ends);
}
float slHash(vec2 p){vec3 q=fract(vec3(p.x,p.y,p.x)*.1031);vec3 r=q+dot(q,q.yzx+33.33);return fract((r.x+r.y)*r.z);}
float slNoise(vec2 p){vec2 i=floor(p);vec2 f=p-i;vec2 u=f*f*(3.-2.*f);
 return mix(mix(slHash(i),slHash(i+vec2(1.,0.)),u.x),mix(slHash(i+vec2(0.,1.)),slHash(i+vec2(1.,1.)),u.x),u.y);}
// The display's curve, undone with a cubic that stays within half a percent: the exact power is several times dearer.
vec3 slToLinear(vec3 c){vec3 k=max(c,vec3(0.));return k*(k*(k*.305306+vec3(.682171))+vec3(.012523));}
// Share of the sun that comes past the hills (valley-shade.ts) and the drifting clouds. The pattern repeats every 4096 m, as the origin does. Close by there is no cloud shade: a car keeps its shadow.
float slSunReach(vec3 p){
 float reach=clamp(dot(p,slReach.xyz)+slReach.w,0.,1.);
 if(slEyes.y>0.){
  ${pack.clouds==='d'?`
  float cover6=p6Deck(p.xz+slEyes.zw);
  reach=reach*(1.-slEyes.y*cover6);
  `:`
  vec2 q=(p.xz+slEyes.zw)*.00153398;float a=sin(q.x*3.+1.7*sin(q.y*2.+.4)+.5);float b=sin(q.y*4.+1.5*sin(q.x*3.-.8)-1.1);float c=sin(q.x*8.-q.y*7.+1.4*sin(q.y*5.+q.x*2.));
  reach=reach*(1.-slEyes.y*smoothstep(.1,1.05,a+b*.8+c*.42)*${pack.clouds==='now'?'smoothstep(180.,1100.,length(p-slEyeAt))':'(.68+.32*smoothstep(30.,410.,length(p-slEyeAt)))'});
  `}
 }
 return reach;
}
vec4 slLampRay(int i,vec3 p){
 vec4 at=texelAt(slLamps,i,0);vec3 to=at.xyz-p;float d2=dot(to,to);float r2=at.w*at.w;
 if(d2>=r2){return vec4(0.,1.,0.,0.);}
 float d=sqrt(d2);vec3 l=to/max(d,.001);float edge=1.-d2/r2;float power=edge*edge/(d2+1.);
 float kind=texelAt(slLamps,i,3).x;
 if(kind>.5){
  vec4 dir=texelAt(slLamps,i,1);float inner=texelAt(slLamps,i,2).w;float along=-dot(l,dir.xyz);
  float cone=clamp((along-dir.w)/max(.001,inner-dir.w),0.,1.);cone=cone*cone*(3.-2.*cone);power=power*cone*cone;
  if(kind>1.5){
   // A headlight: a sharp upper edge, the strongest light far down the road and little of it right before the car.
   ${pack.night==='now'?'':'float shoulder=l.x*dir.z-l.z*dir.x;power=power*(.46+1.25*exp(-39.*shoulder*shoulder)+.32*smoothstep(.02,.23,shoulder));'}
   float rise=-l.y-dir.y;float drop=max(0.,-rise)/.026;power=power*mix(1.,.05,smoothstep(-.012,.02,rise))*(1.+4.*smoothstep(.975,1.,along))/(1.+drop*drop);
  }
 }
 return vec4(l,power);
}
`;
/** Adds every lamp to `lampDiffuse` and `lampSpecular` at a point with normal n seen from v. */
const poolTap=(k:string)=>`texelAt(slLamps,(${k})%64,8+(${k})/64).xyz`
const LAMP_LOOP=(specular:boolean,wetRoad=false)=>`
${pack.night==='d'?`
 vec2 slBlock=(slAt.xz-texelAt(slLamps,37,6).xy)/8.;
 float slLimit=max(abs(slBlock.x-7.5),abs(slBlock.y-7.5));
 if(slLimit<7.49){
  vec2 slWeight=fract(slBlock);
  int slStart=int(slBlock.x)+16*int(slBlock.y);
  vec3 slNearPool=mix(${poolTap('slStart')},${poolTap('slStart+1')},slWeight.x);
  vec3 slFarPool=mix(${poolTap('slStart+16')},${poolTap('slStart+17')},slWeight.x);
  slLampDiffuse=slLampDiffuse+mix(slNearPool,slFarPool,slWeight.y)*slOpen*(.18+.82*max(0.,slN.y))*(1.-smoothstep(5.,7.49,slLimit));
 }
`:''}
 int lampTotal=int(slSunColour.w);
 if(lampTotal>0){
 for(int i=0;i<${LAMP_CAPACITY};i++){
  if(i>=lampTotal){break;}
  vec4 ray=slLampRay(i,slAt);
  if(ray.w>.0000003){
   float head=step(1.5,texelAt(slLamps,i,3).x);float lean=dot(slN,ray.xyz);float facing=max(0.,lean);vec3 lampColour=texelAt(slLamps,i,2).xyz*ray.w;
   // Coarse surfaces (asphalt, gravel, grass) send much of a low beam back the way it came; signs and road paint are made to.
   float back=max(0.,dot(ray.xyz,slV));facing=mix(facing,facing*.9+.1*smoothstep(-.09,.02,lean)*(.4+.6*back),head);
   slLampDiffuse=slLampDiffuse+lampColour*(facing+head*slRetro*pow(back,24.));
   ${specular?`vec3 h=normalize(ray.xyz+slV);float nh=max(0.,dot(slN,h));float nv=max(.05,dot(slN,slV));float a=max(.02,slRough*slRough);float a2=a*a;float q=nh*nh*(a2-1.)+1.;
   float k=(slRough+1.)*(slRough+1.)*.125;float g=1./((facing*(1.-k)+k)*(nv*(1.-k)+k)*4.);float grazing=pow(1.-max(0.,dot(h,slV)),5.);
   slLampSpecular=slLampSpecular+lampColour*(facing*min(60.,a2/(3.14159*q*q))*g)*(slF0+(vec3(1.)-slF0)*grazing);`:wetRoad?`
   // Plain asphalt has no PBR pass. Reuse the lamp ray for a broad wet highlight.
   if(slSun.w>.02){
    float shine=max(0.,dot(ray.xyz,reflect(-slV,slN)));
    slLampSpecular=slLampSpecular+lampColour*(facing*slSun.w*slSun.w*pow(shine,48.)*.65);
   }`:''}
  }
 }
 }
`;
/** Haze over the finished colour: `slColour` in, `slColour` out (linear). */
export const HAZE=`
 vec3 slView=slAt-slEyeAt;float slFar=length(slView);vec3 slRayDir=slView/max(.01,slFar);
 float slLow=(slEyeAt.y+slAt.y)*.5-slPlace.z;
 // Clear air takes blue light out of the way and throws it back in, red hardly: a near ridge turns blue, a far one pale. Fog and dust are grey.
 float slThick=0.;if(slGlare.w>0.){slThick=slGlare.w*exp(-max(0.,slLow)/420.);}
 vec3 slDepth=vec3(slFar*slThick+slFar*slFar*slGround.w*slGround.w)+vec3(.7,1.,1.55)*(slFar*slHaze.w*exp(-max(0.,slLow)/1850.));
 float slToward=max(0.,dot(slRayDir,slSun.xyz));float slGlow=slToward*slToward;slGlow=slGlow*slGlow;
 vec3 slAir=(slHaze.xyz+slGlare.xyz*(slGlow*slGlow*.75+slGlow*.25))*(.12+.88*slOpen);
 // Without a far view (slGround.w) hills fade into the sky behind them, which is not the horizon's colour higher up: pink hills stood before a dark sky at dusk.
 if(slGround.w>0.){slAir=mix(slAir,slSky.xyz*1.15*(.12+.88*slOpen),clamp(slRayDir.y*3.2,0.,.8));}
 slColour=mix(slAir,slColour,exp(-slDepth));
`;
export const LIGHT_UNIFORMS:readonly string[]=UNIFORMS;
const EYE='slEyeToken';
// Babylon asks for all the code once per plugin installation and again for each injection point.
// Share translations by the choices that affect the source, never by a mesh, scene or streamed tile name.
const LIGHT_CODE=new Map<string,Record<string,string>>();
const LIGHT_LAYOUT={ubo:UNIFORMS.map(name=>({name,size:4,type:'vec4'})),fragment:UNIFORMS.map(name=>`uniform vec4 ${name};`).join('\n')+'\n'};

class SceneLightPlugin extends MaterialPluginBase {
 constructor(material:Material){super(material,'SceneLight',90,{SLSOLID:false},true,true);}
 /** Whether the mesh is drawn solid: only then has its fourth channel nothing to say about how it is blended. */
 override prepareDefines(defines:MaterialDefines,_scene:Scene,mesh:AbstractMesh):void{(defines as unknown as {SLSOLID:boolean}).SLSOLID=!this._material.needAlphaBlendingForMesh(mesh);}
 override getClassName():string{return 'SceneLightPlugin';}
 override isCompatible(shaderLanguage:number):boolean{return shaderLanguage===0||shaderLanguage===1;}
 override getSamplers(samplers:string[]):void{samplers.push('slLamps');}
 override getActiveTextures(textures:BaseTexture[]):void{const light=SceneLight.find(this._material.getScene());if(light)textures.push(light.texture);}
 override getUniforms(){return LIGHT_LAYOUT;}
 private sent=-1;private light:SceneLight|undefined;
 override bindForSubMesh(uniforms:UniformBuffer):void{const light=this.light??=SceneLight.find(this._material.getScene());if(!light)return;if(uniforms.useUbo&&this.sent===light.stamp){light.bindPicture(uniforms);return;}this.sent=light.stamp;light.bind(uniforms);}
 override getCustomCode(shaderType:string,shaderLanguage=0):{[pointName:string]:string}|null{
  if(shaderType!=='fragment')return null;
  const wgsl=shaderLanguage===1,pbr=this._material instanceof PBRMaterial,{name}=this._material;
  const retro=/line|marking|chevron|arrow/.test(name)?'.35':/sign|delineator|reflector/.test(name)?'.13':'0.';
  const minimum=!pbr&&/minimum/.test(name),sign=!pbr&&/road-sign-faces/.test(name);
  const water=!pbr&&/water/.test(name),road=!pbr&&!water&&/asphalt/.test(name);
  const eyes=pack.night!=='now'&&name==='land-things';
  const key=`${eyes}/${wgsl}/${pbr}/${retro}/${minimum}/${sign}/${water}/${road}`,known=LIGHT_CODE.get(key);
  if(known)return known;
  const write=(source:string)=>(wgsl?toWgsl(source,{uniforms:UNIFORMS}):toGlsl(source))
   .replaceAll(EYE,wgsl?'scene.vEyePosition.xyz':'vEyePosition.xyz').replaceAll('slPositionToken',wgsl?'fragmentInputs.vPositionW':'vPositionW');
  // The Minimum level's materials share their colour with the full ones, where it is linear; other plain colours are as the display shows them.
  const paint=minimum?'if(slPainted>.5){slPaint=baseColor.xyz*baseColor.xyz*diffuseColor;}else{slPaint=slToLinear(baseColor.xyz)*diffuseColor;}':'slPaint=baseColor.xyz*diffuseColor;if(slPainted>.5){slPaint=slPaint*slPaint;}else{slPaint=slToLinear(slPaint);}';
  // Road signs glow faintly in their own colours, as they do for a driver whose lamps reach that far; other glows are as given.
  const glow=sign?'slColour=slColour+slPaint*.03;':'if(emissiveColor.x+emissiveColor.y+emissiveColor.z>0.){slColour=slColour+slToLinear(emissiveColor);}';
  // Plain water and wet ground mirror the sky: its haze where they are seen flat, its blue from above, the flatter the more.
  const mirror=!water&&!road?'':`if(${water?'slOpen':'slSun.w*slOpen*slN.y'}>.02){float slBent=1.-clamp(dot(slN,slV),0.,1.);slColour=mix(slColour,mix(slSky.xyz,slHaze.xyz*.85,slBent)*slOpen,${water?'.03+.72*slBent*slBent*slBent':'slSun.w*slN.y*(.02+.55*slBent*slBent*slBent*slBent)'});}`;
  const declare=(wgsl?'\nvar slLamps: texture_2d<f32>;\n':'\nuniform highp sampler2D slLamps;\n')+globals({slAt:'vec3',slEyeAt:'vec3',slN:'vec3',slV:'vec3',slLampDiffuse:'vec3',slLampSpecular:'vec3',slF0:'vec3',slRough:'float',slOpen:'float',slShade:'float',slColour:'vec3',slLeaf:'float',slRetro:'float',slEmit:'vec3',slBore:'vec4',slBoreAxis:'vec3',slBoreSize:'vec3',slPaint:'vec3',slPainted:'float'},wgsl);
  const code:{[pointName:string]:string}={
   CUSTOM_FRAGMENT_DEFINITIONS:declare+write(LIGHT_FUNCTIONS),
   CUSTOM_FRAGMENT_MAIN_BEGIN:write(`\nslAt=slPositionToken;slEyeAt=${EYE};slOpen=1.;slBore=vec4(0.);if(slSky.w>.5){slOpen=slOpenAt(slAt);}slLampDiffuse=vec3(0.);slLampSpecular=vec3(0.);slF0=vec3(.04);slRough=1.;slShade=1.;slLeaf=0.;slEmit=vec3(0.);slPainted=0.;slRetro=${retro};\n`),
   CUSTOM_FRAGMENT_MAIN_END:write(`\n#ifdef SLSOLID\n// Leaves thin out at their edge by this very channel (alpha to coverage): there it stays what it is.\nif(slEyes.x>0.&&pictureToken.w>.97){pictureToken.w=1.+slEyes.x/max(.05,length(slAt-slEyeAt));}\n#endif\n`).replaceAll('pictureToken',wgsl?'fragmentOutputs.color':'gl_FragColor'),
  };
  if(pbr)Object.assign(code,{
   CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION:write(`
#ifndef UNLIT
slN=normalW;slV=viewDirectionW;slRough=clamp(roughness,.04,1.);slF0=clearFO;
#ifdef CLEARCOAT
slRough=min(slRough,.3);
#endif
// A driving mirror (its picture is laid on by projection) shows lamps in that picture: they don't light the glass, and a tunnel doesn't dim it twice.
#ifndef REFLECTIONMAP_PROJECTION
${LAMP_LOOP(true)}
#endif
slLampDiffuse=slLampDiffuse+slBoreLight(slN);
float slSunIn=slOpen*slSunReach(slAt);
// The moon leaves a faint glint on lacquer, not a white spot, however far the eye has opened.
float slGlint=.03+.97*clamp((slSunColour.y-.045)*4.,0.,1.);
// Earth and grass in the shade are lit by the sunlit land around them too, or shadows on them close to black. Snow needs none of it: the sky fills its shadows.
${fillCode('surfaceAlbedo')}
finalDiffuse=finalDiffuse*slSunIn+surfaceAlbedo*(slLampDiffuse+slSunColour.xyz*vec3(1.,.95,.84)*(.1*slOpen*smoothstep(.86,.95,slRough)*(1.-smoothstep(.2,.4,surfaceAlbedo.y))));
#if defined(REFLECTION) && !defined(REFLECTIONMAP_PROJECTION)
finalIrradiance=finalIrradiance*slOpen;finalRadianceScaled=finalRadianceScaled*mix(.06,1.,slOpen)*(1.-.6*smoothstep(.86,.95,slRough));
#ifdef CLEARCOAT
clearcoatOut.finalClearCoatRadianceScaled=clearcoatOut.finalClearCoatRadianceScaled*mix(.06,1.,slOpen);
#endif
#endif
#ifdef SPECULARTERM
// Grass, earth and gravel are too broken to shine, even against a low sun or moon.
float slMatt=1.-.85*smoothstep(.86,.95,slRough);
#ifdef CLEARCOAT
slMatt=slGlint;
#endif
finalSpecularScaled=finalSpecularScaled*(slSunIn*slMatt)+slLampSpecular;
#endif
#ifdef CLEARCOAT
finalClearCoatScaled=finalClearCoatScaled*(slSunIn*slGlint);
#endif
#endif
`).replace('clearFO','reflectivityOut.colorReflectanceF0'),
   CUSTOM_FRAGMENT_BEFORE_FOG:write(`\n{slColour=finalColor.xyz+slEmit;${HAZE}finalColor=vec4(slColour,finalColor.w);}\n`)});
  // The plain material: thrown away and lit again.
  else Object.assign(code,{CUSTOM_FRAGMENT_BEFORE_FOG:write(`
{
#ifdef LIGHT0
slN=normalize(normalW);slV=viewDirectionW;slShade=max(0.,1.-(1.-aggShadow)*max(1.,numLights));
// Our own ground writes its colour as a square root, which is far quicker to undo than the display's curve.
${paint}
${eyes?`if(abs(${wgsl?'fragmentInputs.vThingColour':'vThingColour'}.w*255.-41.)<.5){slRetro=17.;}`:''}
${pack.road==='a'&&retro==='.35'?`
 vec2 wearAt=slAt.xz+slPlace.xy;
 float wear=slNoise(wearAt*.48)*.7+slNoise(wearAt*9.)*.3;
 float chip=smoothstep(.51,.69,wear)*(1.-smoothstep(16.,104.,length(slAt-slEyeAt)));
 slPaint=mix(slPaint,vec3(.085,.081,.079),chip*.9);
 slRetro=slRetro*(1.-chip);
 `:''}
${LAMP_LOOP(false,road)}
slLampDiffuse=slLampDiffuse+slBoreLight(slN);
${fillCode('slPaint')}
vec3 slSkyLight=mix(slGround.xyz,slSky.xyz,slN.y*.5+.5)*baseAmbientColor;
// What stands upright looks at the bright foot of the sky; a crown has other trees there.
if(slLeaf<.01){slSkyLight=slSkyLight+slHaze.xyz*(.3-.3*slN.y*slN.y);}
// Leaves and blades in the shade are lit by the sunlit land and the other leaves around them; without it a tuft in a shadow is black.
if(slLeaf>.01){float slGrass=1.-smoothstep(.45,.6,slLeaf);slSkyLight=slSkyLight*(1.+.6*slGrass)+slSunColour.xyz*vec3(1.,.93,.76)*(.022+.4*slGrass);}
float slFacing=dot(slN,slSun.xyz);float slThrough=0.;
if(slLeaf>0.){float slBack=max(0.,-dot(slV,slSun.xyz));slBack=slBack*slBack*slBack;slThrough=slLeaf*(max(0.,-slFacing)*.42+.1+.55*slBack*slBack);}
slColour=slPaint*(slSunColour.xyz*((max(0.,slFacing)+slThrough)*slShade*slOpen*slSunReach(slAt))+slSkyLight*slOpen+slLampDiffuse)+slEmit;${mirror}
${road?'slColour=slColour+slLampSpecular;':''}
${glow}
#else
slColour=slToLinear(color.xyz);
#endif
${HAZE}
color=vec4(slColour,color.w);
}
`),
  // The colour stays linear: Babylon would turn it to display values and straight back, two of the dearest sums of the whole shader.
  [wgsl?'!color=vec4f\\(toLinearSpaceVec3\\(color\\.rgb\\),color\\.a\\);':'!color\\.rgb=toLinearSpace\\(color\\.rgb\\);']:'/* the colour is linear already */'});
  LIGHT_CODE.set(key,code);return code;
 }
}
