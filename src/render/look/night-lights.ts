/**
 * The lamps of the drive: headlights and tail lamps of every car, police beacons, the helicopter's searchlight, street
 * lights and the lights under a fuel stop's canopy. Each frame the ones that matter most to the picture go to SceneLight,
 * which throws their light on every surface; the lamps themselves are seen as small glows, all of them one mesh.
 *
 * Headlights come on by themselves when it gets dark, in rain, snow and fog, and in tunnels, as a car's own do.
 */
import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData';
import {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {Constants} from '@babylonjs/core/Engines/constants';
import {Color3} from '@babylonjs/core/Maths/math.color';
import {extractMinAndMax} from '@babylonjs/core/Maths/math.functions';
import type {Scene} from '@babylonjs/core/scene';
import {LAMP_CAPACITY,type Lamp,type Rgb3} from './scene-light';

/** By level of detail: lamps that light the scene at once, street lights among them, and how far off glows are drawn (m). */
export const LAMP_LEVELS:readonly {readonly lamps:number;readonly street:number;readonly glowM:number}[]=[{lamps:2,street:0,glowM:300},{lamps:4,street:1,glowM:500},{lamps:12,street:5,glowM:900},{lamps:24,street:10,glowM:1300},{lamps:42,street:18,glowM:1800},{lamps:LAMP_CAPACITY,street:28,glowM:2500}];
/** A car whose lamps are lit, in scene axes: its place (centre of the body at the wheels' height), its forward axis, its right axis. */
export interface LitCar {readonly x:number;readonly y:number;readonly z:number;readonly forward:Rgb3;readonly right:Rgb3;readonly up:Rgb3;readonly halfLengthM:number;readonly halfWidthM:number;readonly braking:boolean;readonly player?:boolean;
 /** Where the lamps sit: how far to either side and how high above the road (vehicle-lights.ts). */
 readonly head?:{readonly across:number;readonly up:number};readonly tail?:{readonly across:number;readonly up:number};/** A wreck's headlamps are out. */readonly wrecked?:boolean;
 /** Police beacons: seconds into their cycle, or undefined when off. */
 readonly beaconS?:number|undefined}
export interface Beam {readonly x:number;readonly y:number;readonly z:number;readonly dx:number;readonly dy:number;readonly dz:number;readonly angle:number;readonly power:number}
/** Street lights: heads as x, y, z and 1 for the highway's own, relative to `anchor`. */
export interface StreetLamps {readonly heads:Float32Array;readonly anchor:{readonly x:number;readonly y:number;readonly z:number}}
/** `poolM`: how far the lamp colours the road about it; `level`: how bright it is now, 0 to 1. */
export interface SceneLamp {readonly x:number;readonly y:number;readonly z:number;readonly color:Rgb3;readonly level:number;readonly poolM:number}
export interface NightState {
 readonly eye:{readonly x:number;readonly y:number;readonly z:number};readonly origin:{readonly x:number;readonly y:number;readonly z:number};
 /** 0 by day to 1 when headlights are needed. */
 readonly headlights:number;
 /** Share of their glow red lamps show (`tailShare` in vehicle-lights.ts); 1 where left out. */
 readonly tail?:number;
 /** Light on open ground (scene units, about 3 at noon): in the last of it a beam hardly shows on the road. */
 readonly daylight?:number;
 /** 0 by day to 1 when street lights are lit. */
 readonly street:number;
 readonly cars:readonly LitCar[];readonly beam:Beam|null;
 /** Flashing and working lamps of roadworks and crash scenes as they are now (road-scenes.ts draws their glows); those with a pool light what is round them. */
 readonly works?:readonly SceneLamp[];readonly detail:number;readonly fromInside:boolean}

/** Lamps show little while there is still light in the sky. */
const lit=(need:number)=>need**3;
const HEAD:Rgb3=[1,.95,.86],TAIL:Rgb3=[1,.035,.02],SODIUM:Rgb3=[1,.72,.42],LED:Rgb3=[1,.9,.76],BLUE:Rgb3=[.08,.2,1],RED:Rgb3=[1,.04,.03];
/** Strength of a low beam in the middle of it, of a street light and of one under a fuel stop's canopy: light on a surface times the distance squared. */
const HEAD_POWER=510,STREET_POWER=44,CANOPY_POWER=26;
/** Street lamps are drawn from this level of detail up (land-reach.ts); below it their light would hang in the air. */
const POSTS_FROM=2;
/** Strength of a road scene's lamp for each square metre of its pool. */
const WORKS_POWER=.3;
/** A tree wound with coloured bulbs: a soft warm light on its boughs and the snow about it. */
const GARLAND:Rgb3=[1,.66,.4],GARLAND_POWER=15;
/** How much headlights are wanted: `light` on the ground as the eye sees it, bad weather 0..1, how open to the sky. */
export function headlightNeed(light:number,weather:number,open:number):number{
 const dark=1-Math.min(1,Math.max(0,(light*Math.max(.02,open)-.09)/.36)),murk=Math.min(1,weather*1.4);return Math.max(dark,murk>.25?murk:0,open<.6?1-open:0);
}
export function streetNeed(light:number):number{return 1-Math.min(1,Math.max(0,(light-.1)/.25));}
const scale=(c:Rgb3,k:number):Rgb3=>[c[0]*k,c[1]*k,c[2]*k];
interface Glow {x:number;y:number;z:number;size:number;colour:Rgb3}
const MOST_GLOWS=600;
/** How near another car has to come for the lamps to go down, metres. */
const DIP_M=230;
export class NightLights {
 private high=false;
 private readonly rankedCars:{car:LitCar;distance:number}[]=[];
 private readonly street=new Map<string,StreetLamps>();private litTrees:Float32Array=new Float32Array(0);private readonly mesh:Mesh;private readonly canopies:readonly Mesh[];
 private readonly positions=new Float32Array(MOST_GLOWS*12);private readonly colours=new Float32Array(MOST_GLOWS*16);private drawn=0;
 private readonly picture:RawTexture;private readonly material:StandardMaterial;
 constructor(scene:Scene){
  const px=64,data=new Uint8Array(px*px*4);
  for(let j=0;j<px;j++)for(let i=0;i<px;i++){const r=Math.hypot(i+.5-px/2,j+.5-px/2)/(px/2),v=Math.max(0,1-r),core=Math.exp(-r*r*38),halo=v*v*v*.32;data.fill(Math.round(255*Math.min(1,core+halo)),(j*px+i)*4,(j*px+i)*4+4);}
  this.picture=RawTexture.CreateRGBATexture(data,px,px,scene,true,false,Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);this.picture.name='lamp-glow-picture';this.picture.hasAlpha=true;
  const m=this.material=new StandardMaterial('lamp-glow',scene);m.disableLighting=true;m.emissiveColor=Color3.White();m.diffuseColor=Color3.Black();m.specularColor=Color3.Black();m.emissiveTexture=this.picture;m.opacityTexture=this.picture;m.alphaMode=Constants.ALPHA_ADD;m.backFaceCulling=false;m.disableDepthWrite=true;m.fogEnabled=false;
  this.mesh=new Mesh('lamp-glows',scene);const uv=new Float32Array(MOST_GLOWS*8),index=new Uint16Array(MOST_GLOWS*6);
  for(let i=0;i<MOST_GLOWS;i++){uv.set([0,0,1,0,1,1,0,1],i*8);index.set([0,1,2,0,2,3].map(v=>v+i*4),i*6);}
  const shape=new VertexData();shape.positions=this.positions;shape.uvs=uv;shape.colors=this.colours;shape.indices=index;shape.applyToMesh(this.mesh,true);
  this.mesh.material=m;this.mesh.isPickable=false;this.mesh.alwaysSelectAsActiveMesh=true;this.mesh.hasVertexAlpha=false;this.mesh.setEnabled(false);this.mesh.alphaIndex=5000;
  this.canopies=scene.meshes.filter((mesh):mesh is Mesh=>mesh instanceof Mesh&&/^fuel-station-.*-canopy$/.test(mesh.name));
 }
 addStreetLamps(id:string,lamps:StreetLamps):void{this.street.set(id,lamps);}
 removeStreetLamps(id:string):void{this.street.delete(id);}
 get glows():number{return this.drawn;}
 /** Works out the frame's lamps, draws their glows, and returns the lamps that throw light, nearest first. */
 private readonly insectLight={x:0,y:0,z:0}
 private insectDistance=Infinity
 get swarm(){return this.insectDistance<35?this.insectLight:undefined}
 /** The driver's lamps go up on a dark road, and down for other cars and under street lamps. */
 private highBeams(s:NightState):boolean{
  const player=s.cars.find(c=>c.player);
  if(!player||player.wrecked||s.headlights<=.02)return false;
  // Beam direction belongs to the driver's car, not a chase/replay camera.
  // A car wholly behind the headlights cannot be dazzled by them.
  for(const car of s.cars)if(!car.player){
   const dx=car.x-player.x,dz=car.z-player.z;
   if(dx*player.forward[0]+dz*player.forward[2]>=0&&Math.hypot(dx,dz)<DIP_M)return false;
  }
  if(s.street>.01)for(const {heads,anchor} of this.street.values())for(let i=0;i<heads.length;i+=4)if(Math.hypot(heads[i]!+anchor.x-s.origin.x-player.x,heads[i+2]!+anchor.z-s.origin.z-player.z)<85)return false;
  return true;
 }
 update(s:NightState):Lamp[]{
  this.insectDistance=Infinity
  this.high=this.highBeams(s);
  const level=LAMP_LEVELS[Math.max(0,Math.min(LAMP_LEVELS.length-1,Math.round(s.detail)))]!,{eye}=s,lamps:Lamp[]=[],glows:Glow[]=[],away=(x:number,y:number,z:number)=>Math.hypot(x-eye.x,y-eye.y,z-eye.z);
  const at=(c:LitCar,ahead:number,across:number,up:number)=>({x:c.x+c.forward[0]*ahead+c.right[0]*across+c.up[0]*up,y:c.y+c.forward[1]*ahead+c.right[1]*across+c.up[1]*up,z:c.z+c.forward[2]*ahead+c.right[2]*across+c.up[2]*up});
  // Cache each distance for this frame and reuse the records, rather than
  // repeating hypot in every comparison and again when drawing each car.
  const cars=this.rankedCars,active=s.headlights>.02||s.cars.some(c=>c.beaconS!==undefined||c.braking&&!c.wrecked);
  if(active){
   let used=0;
   for(const car of s.cars){
    if(car.beaconS===undefined&&(car.wrecked||s.headlights<=.02&&!car.braking))continue;
    const distance=away(car.x,car.y,car.z);
    // No non-player headlight or glow is rendered this far away. Beacons
    // have their own 700 m reach even at the lowest graphics setting.
    if(!car.player&&distance>=level.glowM&&!(car.beaconS!==undefined&&distance<700))continue;
    const entry=cars[used++];
    if(entry){entry.car=car;entry.distance=distance;}else cars.push({car,distance});
   }
   cars.length=used;
  cars.sort((a,b)=>(a.car.player?-1:a.distance)-(b.car.player?-1:b.distance));
  }else cars.length=0;
  // The aircraft's Babylon light is disabled: this shared lamp is the only
  // pool its visible searchlight cone throws onto the road. Keep one slot for
  // it in crowded traffic (the street allowance may already leave room).
  let heads=0;const most=Math.max(1,Math.min(level.lamps-(s.beam?1:0),level.lamps-(s.street>0?level.street:0)));
  if(active)for(const {car:c,distance:d} of cars){
   const on=c.wrecked?0:s.headlights,headX=c.head?.across??c.halfWidthM*.72,headY=c.head?.up??.62,tailX=c.tail?.across??c.halfWidthM*.7,tailY=c.tail?.up??.72,two=c.player&&s.detail>=3;
   if(on>.02){
    // One lamp stands for both where the pair can't be told apart.
    const tilt=c.player&&this.high?.009:-.016,dir=scale([c.forward[0]+c.up[0]*tilt,c.forward[1]+c.up[1]*tilt,c.forward[2]+c.up[2]*tilt],1);
    if(heads<most&&(c.player||d<260)){
     for(const side of two?[-1,1]:[0]){lamps.push({...at(c,c.halfLengthM+.05,side*headX,headY),kind:'head',range:c.player?240:130,colour:scale(HEAD,HEAD_POWER*(1-.7*Math.min(1,(s.daylight??0)/.3))*lit(on)*(two?.62:1)),dx:dir[0],dy:dir[1],dz:dir[2],inner:.12,outer:1.12});heads++;}
     if(heads<most&&s.detail>=2&&d<70){lamps.push({...at(c,-c.halfLengthM-.25,0,.7),kind:'point',range:13,colour:scale(TAIL,(c.braking?.78:.14)*on*(s.tail??1))});heads++;}
    }
   }
   // Brake signals remain visible in daylight, independent of the dipped beam.
   const rear=c.wrecked?0:c.braking?1:on;
   if(d<level.glowM&&!(c.player&&s.fromInside)){
    const seen=(c.forward[0]*(eye.x-c.x)+c.forward[1]*(eye.y-c.y)+c.forward[2]*(eye.z-c.z))/Math.max(1,d);
    for(const side of [-1,1]){
     if(seen>.04&&on>.02)glows.push({...at(c,c.halfLengthM+.12,side*headX,headY),size:Math.max(.34,d*.0062)*(.6+.7*seen**4),colour:scale(HEAD,on*(.25+.55*seen**6))});
     else if(seen<-.04&&rear>.02)glows.push({...at(c,-c.halfLengthM-.1,side*tailX,tailY),size:Math.max(c.braking?.55:.36,d*(c.braking?.0056:.004)),colour:scale(TAIL,rear*(c.braking?1.1:.42)*(s.tail??1))});
    }
   }
   if(c.beaconS!==undefined&&d<700){
    const phase=c.beaconS*2.2%1,red=phase<.5,flash=.25+.75*Math.abs(Math.sin(phase*Math.PI*4)),colour=red?RED:BLUE,p=at(c,-.1,(red?-1:1)*.35,1.5),night=.25+.75*Math.min(1,s.headlights);
    glows.push({...p,size:Math.max(.7,d*.007)*(.7+.6*flash),colour:scale(colour,flash)});if(heads<most&&d<160&&s.detail>=1){lamps.push({...p,y:p.y+.4,kind:'point',range:42,colour:scale(colour,34*flash*night)});heads++;}
   }
  }
  if(s.beam&&heads<level.lamps){const b=s.beam;lamps.splice(Math.min(2,lamps.length),0,{x:b.x,y:b.y,z:b.z,kind:'spot',range:260,colour:scale(LED,b.power),dx:b.dx,dy:b.dy,dz:b.dz,inner:b.angle*.55,outer:b.angle});}
  if(s.street>.01){
   /** `d` counts for the order, and at `end` a lamp is no longer asked for. */const lit:{d:number;end:number;lamp:Lamp}[]=[];
   if(s.detail>=POSTS_FROM)for(const {heads:p,anchor:a} of this.street.values())for(let i=0;i+3<p.length;i+=4){
    const x=p[i]!+a.x-s.origin.x,y=p[i+1]!+a.y-s.origin.y,z=p[i+2]!+a.z-s.origin.z,d=Math.hypot(x-eye.x,z-eye.z);if(d>level.glowM)continue;
    if(d<this.insectDistance){
     this.insectDistance=d
     this.insectLight.x=x+s.origin.x;this.insectLight.y=y+s.origin.y;this.insectLight.z=z+s.origin.z
    }
    const colour=p[i+3]?LED:SODIUM;glows.push({x,y,z,size:Math.max(.7,d*.0055),colour:scale(colour,s.street*.85)});
    if(d<190)lit.push({d:p[i+3]?d:d*1.6,end:p[i+3]?190:304,lamp:{x,y,z,kind:'spot',range:46,colour:scale(colour,STREET_POWER*s.street*(p[i+3]?1:.5)),dx:0,dy:-1,dz:0,inner:.75,outer:1.35}});
   }
   if(s.detail>=POSTS_FROM)for(const w of s.works??[]){
    if(!w.poolM||w.level<.04)continue;const d=away(w.x,w.y,w.z);if(d>190)continue;const colour=scale(w.color,WORKS_POWER*w.poolM*w.poolM*w.level*s.street);
    lit.push({d,end:190,lamp:w.poolM>12?{x:w.x,y:w.y,z:w.z,kind:'spot',range:w.poolM*3,colour,dx:0,dy:-1,dz:0,inner:.75,outer:1.35}:{x:w.x,y:w.y,z:w.z,kind:'point',range:w.poolM*3,colour}});
   }
   for(const mesh of this.canopies){
    const m=mesh.getWorldMatrix().m,x=m[12]!,y=m[13]!-.42,z=m[14]!,d=Math.hypot(x-eye.x,z-eye.z);if(d>420)continue;
    for(const k of [-6.5,0,6.5])for(const j of [-2.6,2.6]){
     const px=x+m[8]!*k+m[0]!*j,py=y+m[9]!*k+m[1]!*j,pz=z+m[10]!*k+m[2]!*j;glows.push({x:px,y:py,z:pz,size:Math.max(.5,d*.004),colour:scale(LED,s.street*.7)});
     if(j<0&&d<240)lit.push({d:d*.6,end:144,lamp:{x:x+m[8]!*k,y:py,z:z+m[10]!*k,kind:'spot',range:24,colour:scale(LED,CANOPY_POWER*s.street),dx:0,dy:-1,dz:0,inner:.7,outer:1.4}});
    }
   }
   for(let i=0,t=this.litTrees;i+15<t.length;i+=16){
    const x=t[i+12]!-s.origin.x,tall=t[i+5]!,y=t[i+13]!-s.origin.y+tall*.22,z=t[i+14]!-s.origin.z,d=Math.hypot(x-eye.x,z-eye.z);if(d>150)continue;
    lit.push({d:d*.8,end:120,lamp:{x,y,z,kind:'point',range:18,colour:scale(GARLAND,GARLAND_POWER*s.street)}});
   }
   lit.sort((a,b)=>a.d-b.d);
   // As many as the level has room for. The last of them fade: a pool of light that came at once was seen to jump up on the road ahead.
   const budget=Math.max(0,level.lamps-lamps.length),edge=lit[budget]?.d??Infinity;
   for(const {d,end,lamp} of lit.slice(0,budget)){const gain=lampGain(d,Math.min(edge,end));if(gain>0)lamps.push(gain<1?{...lamp,colour:scale(lamp.colour,gain)}:lamp);}
  }
  this.draw(glows,eye);return lamps.slice(0,level.lamps);
 }
 /** Trees with Christmas lights: a matrix each, in the route's frame (christmas-lights.ts). */
 setLitTrees(garlands:Float32Array):void{this.litTrees=garlands;}
 private draw(glows:Glow[],eye:{readonly x:number;readonly y:number;readonly z:number}):void{
  this.drawn=Math.min(MOST_GLOWS,glows.length);
  // Retain the preallocated GPU/CPU buffers for restoration, but draw only
  // the live quad prefix, not 600 billboards worth of degenerate triangles.
  const part=this.mesh.subMeshes[0]!;part.indexCount=this.drawn*6;
  this.mesh.setEnabled(this.drawn>0);if(!this.drawn)return;
  if(glows.length>MOST_GLOWS)glows.sort((a,b)=>Math.hypot(a.x-eye.x,a.z-eye.z)-Math.hypot(b.x-eye.x,b.z-eye.z));
  const p=this.positions,c=this.colours;p.fill(0,this.drawn*12);
  for(let i=0;i<this.drawn;i++){
   const g=glows[i]!,dx=eye.x-g.x,dy=eye.y-g.y,dz=eye.z-g.z,d=Math.hypot(dx,dy,dz)||1,flat=Math.hypot(dx,dz),vertical=flat<1e-8;
   // A straight overhead/underneath camera has no horizontal bearing.
   // Give its glowing billboard a real orthogonal basis rather than a line.
   const rx=vertical?1:dz/flat,rz=vertical?0:-dx/flat,ux=vertical?0:-dx/d*(dy/flat),uy=vertical?(dy===0?1:0):flat/d,uz=vertical?-Math.sign(dy):-dz/d*(dy/flat);
   // A little nearer than the lamp, so its own glass does not hide it.
   const near=Math.min(.25,d*.02)/d,x=g.x+dx*near,y=g.y+dy*near,z=g.z+dz*near,h=g.size;
   [[-1,-1],[1,-1],[1,1],[-1,1]].forEach(([a,b],k)=>{const o=(i*4+k)*3;p[o]=x+(rx*a!+ux*b!)*h;p[o+1]=y+uy*b!*h;p[o+2]=z+(rz*a!+uz*b!)*h;c.set([g.colour[0],g.colour[1],g.colour[2],1],(i*4+k)*4);});
  }
  this.mesh.updateVerticesData(VertexBuffer.PositionKind,p);this.mesh.updateVerticesData(VertexBuffer.ColorKind,c);
  // A shortened index range is no longer a global Babylon submesh.
  // Its transparent sort requires its own bounds; measure the live prefix,
  // excluding the zero-filled unused pool, and reuse the mesh's bounds.
  const {minimum,maximum}=extractMinAndMax(p,0,this.drawn*4),bounds=this.mesh.getBoundingInfo();
  bounds.reConstruct(minimum,maximum,this.mesh.computeWorldMatrix());part.setBoundingInfo(bounds);
 }
 dispose():void{this.mesh.dispose();this.material.dispose();this.picture.dispose();this.street.clear();this.rankedCars.length=0;}
}
/** How bright a lamp is, 0..1, that lies `distance` off where the first one without a place lies at `edge`. */
export function lampGain(distance:number,edge:number):number{
 if(edge===Infinity)return 1;const t=Math.max(0,Math.min(1,(edge-distance)/Math.min(24,Math.max(1,edge*.32))));return t*t*(3-2*t);
}
