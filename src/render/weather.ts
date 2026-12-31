import {dropMotion} from './drop-motion'
/**
 * Falling rain and snow, drops bursting on the road, and the spray that cars throw up. One mesh of small cards whose
 * places are worked out on the graphics card: every drop hangs at a place of the world, so driving through a shower
 * drives through it. A frozen clock freezes every drop. Looks only: the weather itself, and the grip, are the race's.
 */
import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import {BoundingInfo} from '@babylonjs/core/Culling/boundingInfo';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {Material} from '@babylonjs/core/Materials/material';
import {MaterialPluginBase} from '@babylonjs/core/Materials/materialPluginBase';
import type {UniformBuffer} from '@babylonjs/core/Materials/uniformBuffer';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import {Color3} from '@babylonjs/core/Maths/math.color';
import type {Scene} from '@babylonjs/core/scene';
import type {WeatherState} from '../race/types';
import type {QualityProfile} from './quality';
import {SceneLight} from './look/scene-light';
import {toGlsl,toWgsl} from './look/shader-dialect';

/** Everything repeats within this many metres, so a shift of the floating origin moves nothing. Every box below divides it. */
const REPEAT_M=1024;
/** Cards a level of detail draws at full rain or snow: near drops, the curtain behind them, bursts on the ground, puffs of spray a car. */
export const WEATHER_LEVELS:readonly {readonly near:number;readonly far:number;readonly burst:number;readonly puffs:number;readonly cars:number}[]=[
 {near:80,far:0,burst:0,puffs:0,cars:0},{near:260,far:140,burst:0,puffs:0,cars:0},{near:700,far:500,burst:120,puffs:10,cars:3},{near:1500,far:1300,burst:350,puffs:16,cars:5},{near:2600,far:2600,burst:700,puffs:22,cars:8},{near:4200,far:4500,burst:1200,puffs:28,cars:12},
];
const MOST=WEATHER_LEVELS.at(-1)!,CARDS=MOST.near+MOST.far+MOST.burst+MOST.puffs*MOST.cars;
/** What stirs the weather besides the wind: how fast the camera moves, the ground under the player and the light in the air. */
export interface WeatherScene {
 readonly dustSide?:number;readonly lamp?:{x:number;y:number;z:number};readonly dust?:boolean;readonly season?:string;readonly night?:number;readonly sheltered?:boolean;
 readonly origin:Readonly<{x:number;y:number;z:number}>;readonly velocity:Readonly<{x:number;y:number;z:number}>;
 /** Where the road is under the car, and the way it rises. */
 readonly ground:Readonly<{x:number;y:number;z:number}>;readonly groundUp:Readonly<{x:number;y:number;z:number}>;
 readonly light:readonly [number,number,number];readonly wetness:number;
 /** Cars throwing spray: the middle of the rear axle at the road, the way it drives and its speed (m/s). */
 readonly view?:Readonly<{x:number;y:number;z:number}>|undefined;
 readonly spray:readonly {readonly player?:boolean;readonly halfTrack?:number;readonly x:number;readonly y:number;readonly z:number;readonly fx:number;readonly fy:number;readonly fz:number;readonly speed:number}[]}
/**
 * What falls may never stand in front of the road. A flake that crossed the picture as far as a camera would smear it was a
 * white bar a metre long at 330 km/h, and hundreds of them shot out of the point the car drives to. An eye follows what it
 * drives through and sees none of that. So a streak is held to a small angle, however fast and however near; the space round
 * the eye and the way ahead stay clear; and the faster the car, the fewer and the fainter. What carries the weather then is
 * the haze and the snow further off. By rain and by snow; angles as a share of the distance.
 */
export const FALL={
 /** Half a streak's length and width at most, and its width at least. */long:[.02,.0085],wide:[.0011,.003],fine:[.00055,.0012],
 /** No drop this near, metres, and how much further off that ends with each m/s. */clear:[.5,1.2],clearPerMps:[.008,.034],
 /** Round the way ahead: none within this angle of it (sine), all of them outside the other. */ahead:[.05,.34],
 /** Speed at which half of the drops are left, and half their strength, m/s. */halfMps:[110,42],faintMps:[150,75],
} as const;
/** Shares of the drops drawn, and of their strength, at a speed. */
export function fallShare(snow:boolean,mps:number,out={count:0,strength:0}){const k=snow?1:0;out.count=1/(1+mps/FALL.halfMps[k]!);out.strength=1/(1+mps/FALL.faintMps[k]!);return out;}
/** The card of a drop as the shader makes it: half its length and width, metres, and its strength 0 to 1. `near`: of the drops near by. `ahead`: sine of the angle to the way ahead. */
export function fallCard(snow:boolean,near:boolean,mps:number,far:number,own:number,ahead:number):{long:number;wide:number;shown:number}{
 const k=snow?1:0,wide=Math.max(far*FALL.fine[k]!,Math.min(far*FALL.wide[k]!,near?snow?.007+.006*own:.0014:snow?.018+.012*own:.006)),blur=snow?.012:.011;
 const long=Math.max(wide,Math.min(far*FALL.long[k]!,near?Math.max(mps*blur*.5,snow?.007:.012):Math.max(mps*.01,.05))),from=FALL.clear[k]!+FALL.clearPerMps[k]!*mps,soft=(a:number,b:number,v:number)=>{const t=Math.min(1,Math.max(0,(v-a)/(b-a)));return t*t*(3-2*t);};
 return {long,wide,shown:soft(from,from*2,far)*(1-(1-soft(FALL.ahead[0],FALL.ahead[1],ahead))*soft(6,30,mps))};
}
const pick=(two:readonly [number,number])=>`mix(${two[0].toFixed(5)},${two[1].toFixed(5)},dropSnow)`;
const UNIFORMS=['fallEye','fallWind','fallHow','fallLight','fallGround','fallRise'] as const;
interface State {[name:string]:[number,number,number,number]}
/**
 * `dropSeed`: a place in its box (0..1) and the card's kind (0 near, 1 far, 2 burst, 3 spray) plus its corner/8.
 * `dropPuff`: for spray, its place in the scene and its size; `fallHow`: snow 0/1, strength of near, far, burst.
 */
const VERTEX=`
{
 float dropKind=floor(dropSeed.w);float dropCorner=floor(fract(dropSeed.w)*8.+.01);
 float dropX=-1.;if(dropCorner>.5&&dropCorner<2.5){dropX=1.;}
 float dropY=-1.;if(dropCorner>1.5){dropY=1.;}
 float dropSnow=fallHow.x;vec3 dropEye=eyeToken.xyz;vec3 dropAt=vec3(0.);float dropShow=0.;float dropWide=.004;float dropLong=.01;vec3 dropAxis=vec3(0.,1.,0.);float dropSoft=0.;
 if(dropKind<1.5){
  float box=16.;if(dropKind>.5){box=64.;}
  float tall=box*.5;float own=fract(dropSeed.x*7.31+dropSeed.y*3.17);float time=fallWind.w;
  // Rain falls at 7 to 9 m/s and leans with the wind; flakes at about 1.2 and wander.
  float falls=mix(7.+2.2*own,.9+.7*own,dropSnow);vec3 drift=vec3(fallWind.x*(.55+.45*dropSnow),-falls,fallWind.z*(.55+.45*dropSnow));
  vec3 spot=vec3(dropSeed.x*box,dropSeed.y*tall,dropSeed.z*box)+vec3(drift.x*time,drift.y*time,drift.z*time);
  if(dropSnow>.5){spot=spot+vec3(sin(time*1.9+own*43.)*.22,sin(time*1.1+own*17.)*.08,cos(time*1.6+own*71.)*.22);}
  float gust=sin(time*1.65+dropSeed.z*4.)+.46*sin(time*3.17+dropSeed.x*6.);
  spot=spot+vec3(gust,.15*sin(own*7.+time),gust*.36)*(.18+.54*dropSnow)*min(3.,.5+abs(fallWind.x)*.34);
  vec3 span=vec3(box,tall,box);vec3 away=spot-fallEye.xyz;away=away-floor(away/span+.5)*span;dropAt=dropEye+away;
  // The streak is what the drop crosses while the eye takes the picture in, seen from the moving car.
  vec3 crossed=drift-fallRise.xyz;float speed=length(crossed);dropAxis=crossed/max(.01,speed);float far=length(away);
  float blur=mix(.011,.012,dropSnow);dropLong=max(speed*blur*.5,mix(.012,.007,dropSnow));dropWide=mix(.0014,.007+.006*own,dropSnow);
  if(dropKind>.5){dropLong=max(speed*.01,.05);dropWide=mix(.006,.018+.012*own,dropSnow);}
  dropWide=max(far*${pick(FALL.fine)},min(far*${pick(FALL.wide)},dropWide));dropLong=max(dropWide,min(far*${pick(FALL.long)},dropLong));
  // The space round the eye and the way ahead stay clear.
  float pace=length(fallRise.xyz);float clear2=${pick(FALL.clear)}+${pick(FALL.clearPerMps)}*pace;float aside=length(cross(away/max(.01,far),fallRise.xyz/max(.01,pace)));
  float room=smoothstep(clear2,clear2*2.,far)*(1.-(1.-smoothstep(${FALL.ahead[0].toFixed(3)},${FALL.ahead[1].toFixed(3)},aside))*smoothstep(6.,30.,pace));
  float strength=fallHow.y;if(dropKind>.5){strength=fallHow.z;}
  dropShow=strength*smoothstep(box*.5,box*.36,max(max(abs(away.x),abs(away.z)),abs(away.y)*2.))*room;dropSoft=mix(0.,1.,dropSnow);
 if(fallLight.w>.5){
  dropWide=.026;dropLong=.053;dropShow=dropShow*(.55+.45*sin(time*6.+own*31.));
  if(fallLight.w>1.5){ 
   float orbit=time*(1.6+own*3.)+dropSeed.y*38.;
   float radius=.18+dropSeed.x*.95;
   dropAt=fallGround.xyz+vec3(sin(orbit)*radius,-.54-dropSeed.z*1.6+.28*sin(orbit*1.76),cos(orbit)*radius);
   float lampRange=length(dropAt-dropEye);
   dropWide=.009;dropLong=.012;dropShow=(.46+.28*sin(orbit*3.))*(1.-smoothstep(14.,32.,lampRange))*smoothstep(.7,2.,lampRange);
  }
 }
 }else if(dropKind<2.5){
  // A drop bursting on the ground: a ring of water that jumps up and is gone.
  float beat=fallWind.w*3.1+dropSeed.y*7.;float life=fract(beat);float turn=floor(beat);vec2 spot=fract(vec2(dropSeed.x,dropSeed.z)+vec2(turn*.618,turn*.377))*32.;
  vec2 away=spot-fallEye.xz;away=away-floor(away/32.+.5)*32.;vec3 flat3=vec3(dropEye.x+away.x,0.,dropEye.z+away.y);
  float rise=(dot(vec2(fallGround.x-flat3.x,fallGround.z-flat3.z),fallHowGround.xz))/max(.2,fallHowGround.y);
  dropAt=vec3(flat3.x,fallGround.y+rise+.012+life*.03,flat3.z);dropWide=.012+.035*life;dropLong=.008+.02*life*(1.-life)*4.;dropShow=fallHow.w*(1.-life)*(1.-smoothstep(9.,15.,length(away)));dropSoft=.6;
 }else{
  dropAt=dropPuff.xyz;dropWide=abs(dropPuff.w);dropLong=dropWide*.8;dropShow=fract(dropSeed.w*8.);dropSoft=1.;
 }
 vec3 dropView=normalize(dropEye-dropAt);
 vec3 dropRight=cross(dropAxis,dropView);float dropTurn=length(dropRight);
 // Seen end on, a streak is a dot.
 dropRight=dropRight/max(.05,dropTurn);if(dropTurn<.05){dropRight=normalize(cross(vec3(0.,1.,.01),dropView));}
 vec3 dropUp=dropAxis;if(dropSoft>.55){dropUp=normalize(cross(dropView,dropRight));}
 worldPos=vec4(dropAt+dropRight*(dropX*dropWide)+dropUp*(dropY*dropLong),1.);
 if(dropShow<.004){worldPos=vec4(dropEye-dropView*0.+vec3(0.,-9000.,0.),1.);}
 outScatter=dropSeed.xyz;outFlake=vec4(dropX,dropY,dropShow,dropKind);
}
`;
const FRAGMENT=`
{
 vec2 at=vec2(flake.x,flake.y);float r=length(at);float body=0.;float snow=fallHow.x;
 if(flake.w>2.5){body=(1.-smoothstep(.0,1.,r))*.63;}else if(flake.w>1.5){body=(1.-smoothstep(.55,1.,r))*.55;}else{
  float streak=(1.-abs(at.x))*(1.-abs(at.y)*abs(at.y));body=mix(streak,1.-smoothstep(.3,1.,r),snow);}
 float tone=mix(1.25,1.,snow);if(flake.w>1.5){tone=1.05;}
 // At the rim of a card, a sample can lie just outside it.
 rainAlpha=clamp(body,0.,1.)*flake.z;rainColour=fallLight.xyz*tone;
 // Leaves in autumn, insects round a street lamp on a summer night.
 if(fallLight.w>.5){rainColour=vec3(.66,.235,.044)*fallLight.xyz;if(fallLight.w>1.5){rainColour=vec3(.88,.78,.43);}}
 if(flake.w>2.5){rainColour=min(scatterLight,vec3(.55));}
}
`;
/** The shader's parts, for the tests. */
export const WEATHER_PARTS={VERTEX,FRAGMENT} as const;
const weatherNames=[...UNIFORMS,"fallHowGround"]
class WeatherPlugin extends MaterialPluginBase {
 constructor(material:Material,private readonly state:State){super(material,'FallingWeather',95,undefined,true,true);}
 override getClassName():string{return 'FallingWeather';}
 override isCompatible(language:number):boolean{return language===0||language===1;}
 override getAttributes(attributes:string[]):void{attributes.push('dropSeed','dropPuff');}
 override getUniforms(){const names=[...UNIFORMS,'fallHowGround'],text=names.map(n=>`uniform vec4 ${n};`).join('\n')+'\n';return {ubo:names.map(name=>({name,size:4,type:'vec4'})),vertex:text,fragment:text};}
 override bindForSubMesh(u:UniformBuffer):void{for(const name of weatherNames){const v=this.state[name]!;u.updateFloat4(name,v[0],v[1],v[2],v[3])}}
 override getCustomCode(shaderType:string,language=0):{[pointName:string]:string}|null{
  const wgsl=language===1,names=[...UNIFORMS,'fallHowGround'],carry=wgsl?'\nvarying flake: vec4f;varying scatterLight: vec3f;\n':'\nvarying vec4 flake;varying vec3 scatterLight;\n';
  if(shaderType==='vertex'){
   const source=VERTEX.replaceAll('eyeToken',wgsl?'scene.vEyePosition':'vEyePosition');
   return {CUSTOM_VERTEX_DEFINITIONS:carry+(wgsl?'attribute dropSeed: vec4f;\nattribute dropPuff: vec4f;\n':'attribute vec4 dropSeed;\nattribute vec4 dropPuff;\n'),
    CUSTOM_VERTEX_UPDATE_WORLDPOS:(wgsl?toWgsl(source,{uniforms:names,attributes:['dropSeed','dropPuff']}):toGlsl(source)).replaceAll('outScatter',wgsl?'vertexOutputs.scatterLight':'scatterLight').replaceAll('outFlake',wgsl?'vertexOutputs.flake':'flake')};
  }
  if(shaderType!=='fragment')return null;
  const text=wgsl?toWgsl(FRAGMENT,{uniforms:names,varyings:['flake','scatterLight']}):toGlsl(FRAGMENT);
  return {CUSTOM_FRAGMENT_DEFINITIONS:carry+(wgsl?'var<private> rainAlpha: f32;var<private> rainColour: vec3f;\n':'float rainAlpha;vec3 rainColour;\n'),
   CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR:`${text}\ncolor=${wgsl?'vec4f':'vec4'}(pow(rainColour,${wgsl?'vec3f':'vec3'}(.4545)),rainAlpha);\n`};
 }
}
/** Give the one Low wake to a close car in front when following traffic. */
type Sprayer=WeatherScene['spray'][number]
function wrap(v:number){return ((v%REPEAT_M)+REPEAT_M)%REPEAT_M}
export function sprayCars(scene:WeatherScene,eye:Vector3,limit:number,out:Sprayer[]=[],scores:number[]=[]){
 out.length=scores.length=0
 if(limit<=0)return out
 const {view}=scene
 for(const c of scene.spray){
  if(c.speed<=9)continue
  const x=c.x-eye.x,y=c.y-eye.y,z=c.z-eye.z,d=x*x+y*y+z*z
  if(view&&!scene.dust&&!(d<10000&&x*view.x+y*view.y+z*view.z>.45*Math.sqrt(d)))continue
  const score=d+(c.player?900:0)
  let i=out.length
  while(i>0&&scores[i-1]!>score){
   if(i<limit){scores[i]=scores[i-1]!;out[i]=out[i-1]!}
   i--
  }
  if(i<limit){out[i]=c;scores[i]=score}
 }
 return out
}
function uniform4(out:State[string],x:number,y:number,z:number,w:number){
 out[0]=x;out[1]=y;out[2]=z;out[3]=w
}
const noSpray:WeatherScene['spray']=[]
export class WeatherVisual {
 private readonly puffTurns=new Int32Array(MOST.puffs*MOST.cars)
 private readonly selected:Sprayer[]=[]
 private readonly scores:number[]=[]
 private readonly pace={count:0,strength:0}
 private readonly ranges:[number,number][]=[[0,0],[MOST.near,0],[MOST.near+MOST.far,0],[MOST.near+MOST.far+MOST.burst,0]]
 private readonly lastCounts=new Int32Array(4).fill(-1)
 private readonly mesh:Mesh;private readonly material:StandardMaterial;private readonly state:State={fallEye:[0,0,0,0],fallWind:[0,0,0,0],fallHow:[0,0,0,0],fallLight:[.6,.65,.7,0],fallGround:[0,0,0,0],fallRise:[0,0,0,0],fallHowGround:[0,1,0,0]};
 private readonly seeds:Float32Array;private readonly puffs=new Float32Array(MOST.puffs*MOST.cars*16);private readonly puffSeeds:Float32Array;private active=0;private level=WEATHER_LEVELS[2]!;private readonly from={near:0,far:MOST.near,burst:MOST.near+MOST.far,puff:MOST.near+MOST.far+MOST.burst};
 constructor(scene:Scene){
  const seeds=this.seeds=new Float32Array(CARDS*16),spread=(i:number,k:number)=>{const v=Math.sin(i*12.9898+k*78.233)*43758.5453;return v-Math.floor(v);},index=new Uint32Array(CARDS*6);
  for(let i=0;i<CARDS;i++){
   const kind=i<this.from.far?0:i<this.from.burst?1:i<this.from.puff?2:3;
   for(let c=0;c<4;c++)seeds.set([kind===3?0:spread(i,1),spread(i,2),spread(i,3),kind+c/8],(i*4+c)*4);index.set([0,1,2,0,2,3].map(v=>v+i*4),i*6);
  }
  this.puffSeeds=seeds.slice(this.from.puff*16);const m=this.mesh=new Mesh('local-weather',scene),data=new VertexData();data.positions=new Float32Array(CARDS*12);data.indices=index;data.applyToMesh(m);
  const engine=scene.getEngine(),puffs=new Float32Array(CARDS*16);
  m.setVerticesBuffer(new VertexBuffer(engine,seeds,'dropSeed',true,false,4,false,0,4));m.setVerticesBuffer(new VertexBuffer(engine,puffs,'dropPuff',true,false,4,false,0,4));
  const material=this.material=new StandardMaterial('weather-falling',scene);material.disableLighting=true;material.emissiveColor=Color3.White();material.diffuseColor=Color3.Black();material.specularColor=Color3.Black();material.backFaceCulling=false;material.fogEnabled=false;material.transparencyMode=Material.MATERIAL_ALPHABLEND;material.alpha=.999;material.disableDepthWrite=true;
  new WeatherPlugin(material,this.state);
  m.material=material;m.isPickable=false;m.alwaysSelectAsActiveMesh=true;m.doNotSyncBoundingInfo=true;m.setBoundingInfo(new BoundingInfo(new Vector3(-1,-1,-1),new Vector3(1,1,1)));m.alphaIndex=4000;m.setEnabled(false);
 }
 setQuality(profile:QualityProfile){this.level=WEATHER_LEVELS[Math.max(0,Math.min(WEATHER_LEVELS.length-1,Math.round(profile.detail)))]!;}
 update(weather:WeatherState,time:number,eye:Vector3,scene?:WeatherScene){
  const motion=dropMotion(this.mesh.getScene());motion?.start()
  const seasonAir=scene&&!scene.dust&&!scene.sheltered&&weather.kind==='clear'?airSeason(scene.season,scene.night??0):0;
  const ambient=lampAir(seasonAir,!!scene?.lamp);
  const snow=weather.kind==='snow'||ambient>0,intensity=ambient?.05:weather.intensity,falling=(snow||weather.kind==='rain')&&intensity>.01;
  const spray=!ambient&&scene&&this.level.cars>0&&(scene.wetness>.25||scene.dust||snow&&!scene.sheltered)&&scene.spray.length?sprayCars(scene,eye,this.level.cars,this.selected,this.scores):noSpray,visible=falling||spray.length>0;
  if(visible!==this.mesh.isEnabled())this.mesh.setEnabled(visible);this.active=0;if(!visible)return;
  const {near,far,burst}=this.level,v=scene?.velocity??{x:0,y:0,z:0},pace=fallShare(snow,Math.hypot(v.x,v.y,v.z),this.pace),share=falling?Math.min(1,.18+.82*intensity):0,o=scene?.origin??{x:0,y:0,z:0},s=this.state,l=scene?.light??[.5,.55,.6];
  uniform4(s.fallEye,wrap(eye.x+o.x),wrap(eye.y+o.y),wrap(eye.z+o.z),0);
  // The pattern of the falling drops comes round every 1,024 s, before the numbers get too large to place a drop finely.
  uniform4(s.fallWind,weather.windMps*.45,0,weather.windMps*.2,((time%1024)+1024)%1024);
  uniform4(s.fallHow,snow?1:0,(snow?.85:.5)*(falling?pace.strength:0),(snow?.7:.26)*(falling?pace.strength:0),snow?0:.5*share);uniform4(s.fallLight,l[0],l[1],l[2],ambient);
  const g=scene?.ground??{x:0,y:-1e4,z:0},up=scene?.groundUp??{x:0,y:1,z:0};if(ambient===2&&scene?.lamp){
   const lamp=scene.lamp;uniform4(s.fallGround,lamp.x-o.x,lamp.y-o.y,lamp.z-o.z,0)
  }else uniform4(s.fallGround,g.x,g.y,g.z,0);uniform4(s.fallHowGround,up.x,up.y,up.z,0);uniform4(s.fallRise,v.x,v.y,v.z,0);
  // The first cards of each kind are drawn; the rest of the kind is skipped by its own piece of the index list.
  const parts=this.ranges
  parts[0][1]=Math.round(near*(ambient?.026:share)*pace.count)
  parts[1][1]=Math.round(far*(ambient?0:share)*pace.count)
  parts[2][1]=snow?0:Math.round(burst*share)
  parts[3][1]=this.throwSpray(spray,time,scene,eye,weather.windMps,snow)
  let changed=false
  for(let i=0;i<4;i++){
   const count=parts[i][1]
   this.active+=count
   if(count!==this.lastCounts[i]){this.lastCounts[i]=count;changed=true}
  }
  motion?.update(eye,s,parts,this.seeds,this.puffs,this.puffTurns)
  if(!changed)return
  const index=new Uint32Array(this.active*6);let at=0;
  for(const [from,count] of parts)for(let i=0;i<count;i++){const b=(from+i)*4;index[at++]=b;index[at++]=b+1;index[at++]=b+2;index[at++]=b;index[at++]=b+2;index[at++]=b+3;}
  this.mesh.setIndices(index,CARDS*4,true);
 }
 /** Fine water hanging behind the wheels: puffs that grow, slow down and thin out. */
 private throwSpray(cars:WeatherScene['spray'],time:number,scene:WeatherScene|undefined,eye:Vector3,wind:number,snow:boolean):number{
  const {puffs}=this.level;let n=0;if(!cars.length||!scene)return 0;
  const light=SceneLight.find(this.mesh.getScene());
  for(const c of cars){
   const wake=wakeScale(c.halfTrack??.72);
   const water=Math.min(1,(c.speed-9)/24)*(scene.dust?.76:snow?.9:Math.min(1,(scene.wetness-.25)*1.8));
   // Break up the wake without changing the random offset during a card’s life.
   const rate=(scene.dust?.65:1.6)+Math.min(1,c.speed/45),reach=Math.min(14,c.speed*.34),density=Math.min(1,12/puffs)**.65;
   for(let i=0;i<puffs;i++){
    const phase=time*rate+i/puffs,turn=Math.floor(phase),life=phase-turn,side=scene.dust&&scene.dustSide?scene.dustSide:i%2?1:-1;
    const wild=Math.sin(turn*7.3+i*3.7),back=.35+life*life*reach,size=(.25+life*(1.23+.35*wild))*wake;
    const across=side*((c.halfTrack??.72)+life*(.85+.58*wild)),drift=wind*life*life/rate+(snow?Math.sin(phase*6.28)*life*1.6:0);
    const x=c.x-c.fx*back+c.fz*across+.45*drift,y=c.y-c.fy*back+.17+life*(.63+.45*water+.16*wild)*wake,z=c.z-c.fz*back-c.fx*across+.2*drift;
    const distance2=(eye.x-x)**2+(eye.y-y)**2+(eye.z-z)**2;
    const alpha=(.32+.18*wild)*water*density*Math.min(1,life*12)*(1-life)*Math.max(0,Math.min(1,(distance2-2)/12));
    // RGB in the unused seed channels. Alpha occupies the fraction
    // below the two corner bits, and is bounded by .5.
    this.puffTurns[n]=turn
    const start=n*16;
    for(let j=0;j<3;j++)this.puffSeeds[start+j]=scene.light[j]!*(scene.dust?(j===0?.62:j===1?.41:.19):.29);
    light?.scatterAt(x,y,z,this.puffSeeds,start);
    for(let k=0;k<4;k++){const o=start+k*4;this.puffs[o]=x;this.puffs[o+1]=y;this.puffs[o+2]=z;this.puffs[o+3]=size;for(let j=0;j<3;j++)this.puffSeeds[o+j]=this.puffSeeds[start+j]!;
     this.puffSeeds[o+3]=3+(k+alpha)/8;}
    n++;
   }
  }
  const at=this.from.puff*16*4;this.mesh.getVertexBuffer('dropPuff')!.updateDirectly(this.puffs.subarray(0,n*16),at,true);this.mesh.getVertexBuffer('dropSeed')!.updateDirectly(this.puffSeeds.subarray(0,n*16),at,true);return n;
 }
 /** Has rain and snow drawn once before the start: they often come in the middle of a drive. */
 rehearse():()=>void{const was=this.mesh.isEnabled();this.mesh.setEnabled(true);return()=>{if(!was&&!this.mesh.isDisposed())this.mesh.setEnabled(false);};}
 get count(){return this.active;}
 dispose(){this.mesh.dispose();this.material.dispose();}
}
export const wakeScale=(half:number)=>1+Math.min(.86,Math.max(0,(half-.7)*3))
export function shoulderContact(side:number,half:number,left:number,right:number,l:boolean,r:boolean){
 const a=side-half,b=side+half
 const dusty=(x:number)=>x<left&&x>left-2.5||x>right&&x<right+2.5
 return (l&&dusty(a)?1:0)|(r&&dusty(b)?2:0)
}
export const lampAir=(kind:number,lit:boolean)=>kind===2&&!lit?0:kind
export const airSeason=(season:string|undefined,night:number)=>season==='autumn'?1:season==='summer'&&night>.75?2:0
