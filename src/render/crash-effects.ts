/**
 * Crash visuals (G06/G12), kept browser-light: three small source meshes (spark, debris, smoke
 * puff) drawn as pooled instances, so a burst costs three draw calls at most. Particles move on
 * simple ballistic paths in render time; they never touch the physics. Smoke rises from the bonnet
 * while the powertrain is damaged or the engine is in heat limp mode, and from a totalled wreck.
 * A puff is a soft flat picture that faces the camera: it leaves with the car, is held back by the
 * air, grows, and thins out until nothing is left of it.
 */
import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
// Side effect: registers Mesh.createInstance (tree-shaken Babylon builds leave it out otherwise).
import '@babylonjs/core/Meshes/instancedMesh';
import type {InstancedMesh} from '@babylonjs/core/Meshes/instancedMesh';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture';
import {Texture} from '@babylonjs/core/Materials/Textures/texture';
import {Color3,Color4} from '@babylonjs/core/Maths/math.color';
import {Vector3,Quaternion} from '@babylonjs/core/Maths/math.vector';
import type {Scene} from '@babylonjs/core/scene';
import type {CrashBurst} from '../app/crash-sequence';
import type {VehicleDefinition,VehicleState} from '../vehicles/types';

type Kind='spark'|'debris'|'smoke';
interface Particle{mesh:InstancedMesh;velocity:Vector3;spin:Vector3;ageS:number;lifeS:number;active:boolean;size:number;/** Smoke only: how light it is and how thick at its thickest, and which way up it is drawn. */shade:number;thick:number}
export const CRASH_POOL={spark:28,debris:18,smoke:36} as const;

export class CrashEffects{
 private readonly pools:Record<Kind,Particle[]>={spark:[],debris:[],smoke:[]};
 private readonly sources:Mesh[]=[];
 private readonly materials:StandardMaterial[]=[];
 private randomSeed=0x5eed;
 private random(){this.randomSeed=(Math.imul(this.randomSeed,1664525)+1013904223)>>>0;return this.randomSeed/4294967296;}
 private restoreLive?:()=>void;
 private replayShift?:Vector3;
 private readonly picture:RawTexture;
 /** Where it is seen from: puffs right before the eye are left out, and none hang inside the car. */eye:Vector3|null=null;
 private smokeDebt=0;
 private wet:Mesh[]=[];
 private spillClock=0;
 private drop=0;
 private disposed=false;
 constructor(scene:Scene){
  const material=(name:string,colour:Color3,emissive:Color3,alpha=1)=>{const m=new StandardMaterial(name,scene);m.diffuseColor=colour;m.emissiveColor=emissive;m.specularColor=Color3.Black();m.alpha=alpha;if(alpha<1)m.backFaceCulling=false;this.materials.push(m);return m;};
  const make=(kind:Kind,mesh:Mesh,mat:StandardMaterial)=>{mesh.material=mat;mesh.isPickable=false;mesh.setEnabled(false);mesh.metadata={crashEffect:kind};this.sources.push(mesh);
   for(let i=0;i<CRASH_POOL[kind];i++){const instance=mesh.createInstance(`crash-${kind}-${i}`);instance.isPickable=false;instance.setEnabled(false);instance.rotationQuaternion=Quaternion.Identity();this.pools[kind].push({mesh:instance,velocity:Vector3.Zero(),spin:Vector3.Zero(),ageS:0,lifeS:1,active:false,size:1,shade:.5,thick:0});if(kind==='smoke'){instance.billboardMode=Mesh.BILLBOARDMODE_ALL;instance.instancedBuffers.color=new Color4(1,1,1,0);}}};
  {
   const coolant=material('coolant',new Color3(.055,.16,.13),new Color3(.005,.018,.01),.78);
   coolant.specularColor.set(.6,.75,.71);
   for(let i=0;i<12;i++){
    const patch=MeshBuilder.CreateCylinder('coolant-patch',{height:.006,diameter:1,tessellation:12},scene);
    patch.material=coolant;patch.isPickable=false;patch.metadata={crashEffect:true};patch.setEnabled(false);this.wet.push(patch);
   }
  }
  make('spark',MeshBuilder.CreateBox('crash-spark',{width:.025,height:.025,depth:.16},scene),material('crash-spark-glow',new Color3(1,.62,.18),new Color3(1,.55,.12)));
  make('debris',MeshBuilder.CreateBox('crash-debris',{width:.14,height:.035,depth:.1},scene),material('crash-debris',new Color3(.09,.1,.11),new Color3(.01,.01,.012)));
  const puff=MeshBuilder.CreatePlane('crash-smoke',{size:1},scene),haze=material('crash-smoke',new Color3(.95,.95,.95),new Color3(.06,.06,.065));
  // Lit from above like a cloud, whichever way it faces.
  puff.setVerticesData(VertexBuffer.NormalKind,[0,1,0,0,1,0,0,1,0,0,1,0]);puff.registerInstancedBuffer('color',4);puff.instancedBuffers.color=new Color4(1,1,1,0);puff.hasVertexAlpha=true;
  this.picture=puffPicture(scene);haze.diffuseTexture=this.picture;haze.useAlphaFromDiffuseTexture=true;haze.disableDepthWrite=true;haze.backFaceCulling=false;make('smoke',puff,haze);
 }
 /** Number of particles in flight, by kind (diagnostics and tests). */
 get counts():Record<Kind,number>{return{spark:this.pools.spark.filter(p=>p.active).length,debris:this.pools.debris.filter(p=>p.active).length,smoke:this.pools.smoke.filter(p=>p.active).length};}
 private take(kind:Kind):Particle{
  const pool=this.pools[kind];const free=pool.find(p=>!p.active);if(free)return free;
  // Reuse the oldest particle: a burst never allocates.
  return pool.reduce((oldest,p)=>p.ageS/p.lifeS>oldest.ageS/oldest.lifeS?p:oldest,pool[0]!);
 }
 private launch(kind:Kind,at:Vector3,velocity:Vector3,lifeS:number,size:number,shade=.5,thick=.5){
  const p=this.take(kind);p.active=true;p.ageS=0;p.lifeS=lifeS;p.size=size;p.velocity.copyFrom(velocity);
  p.spin.set((this.random()-.5)*14,(this.random()-.5)*14,(this.random()-.5)*14);
  p.mesh.position.copyFrom(at);p.mesh.scaling.setAll(size);p.mesh.setEnabled(true);p.shade=shade;p.thick=thick;if(kind==='smoke'){p.mesh.rotationQuaternion=null;p.mesh.rotation.set(0,0,this.random()*Math.PI*2);this.colour(p,0);}
 }
 /** Thickens quickly, then thins to nothing. */
 private colour(p:Particle,life:number){(p.mesh.instancedBuffers.color as Color4).set(p.shade,p.shade,p.shade,p.thick*Math.min(1,life/.09)*(1-life)**1.6*(this.eye?Math.max(0,Math.min(1,(Vector3.Distance(this.eye,p.mesh.position)-1.4)/2.2)):1));}
 /** A burst of sparks and debris at an impact; `at` is in render coordinates, `heading` the car's. */
 burst(b:CrashBurst,at:Vector3,heading:number){
  if(this.disposed)return;
  const forward=new Vector3(Math.sin(heading),0,Math.cos(heading)),right=new Vector3(Math.cos(heading),0,-Math.sin(heading));
  const outward=b.side==='front'?forward:b.side==='rear'?forward.scale(-1):b.side==='left'?right.scale(-1):b.side==='right'?right:Vector3.Down();
  const contact=at.add(outward.scale(b.side==='bottom'?.3:1.9)).add(new Vector3(0,b.side==='bottom'?-.2:.35,0));
  if(b.scrapeMps){
   // Torn-off steel flies on along the wall, slower than the car, so it trails behind.
   for(let i=0;i<b.sparks;i++)this.launch('spark',at,forward.scale(b.scrapeMps*(.35+.45*this.random())).subtract(outward.scale(.5+2*this.random())).add(new Vector3(0,.6+2.6*this.random(),0)),.3+.4*this.random(),1);
   return;
  }
  const speed=3+9*b.severity;
  const spray=(spread:number,up:number)=>outward.scale(.4+this.random()*.8).add(right.scale((this.random()-.5)*spread)).add(forward.scale((this.random()-.5)*spread)).add(new Vector3(0,up*this.random(),0)).normalize();
  for(let i=0;i<b.sparks;i++)this.launch('spark',contact,spray(2.2,1.6).scale(speed*(.6+this.random()*.7)),.35+this.random()*.45,1);
  for(let i=0;i<b.debris;i++)this.launch('debris',contact,spray(1.6,1.3).scale(speed*.55*(.5+this.random())),1.2+this.random()*1.2,.6+this.random()*.8);
  if(b.severity>.35)for(let i=0;i<Math.round(2+4*b.severity);i++)this.launch('smoke',contact.add(new Vector3(0,.3,0)),new Vector3((this.random()-.5)*1.2,.8+this.random(),(this.random()-.5)*1.2),1.6+this.random(),.5+b.severity*.4,.85,.30);
 }
 /** Borrow the existing bounded mesh pool for a replay without retaining any
  * unrecorded live particles. Keep the exact live visual/PRNG state to return. */
 beginReplay(){
  if(this.disposed||this.restoreLive)return;
  const shift=this.replayShift=Vector3.Zero(),seed=this.randomSeed,debt=this.smokeDebt,spill=this.spillClock,drop=this.drop;
  const saveMesh=(mesh:Mesh|InstancedMesh,alwaysShift=false)=>{
   const position=mesh.position.clone(),scale=mesh.scaling.clone(),rotation=mesh.rotation.clone(),turn=mesh.rotationQuaternion?.clone()??null,enabled=mesh.isEnabled(false);
   return ()=>{mesh.position.copyFrom(position);if(enabled||alwaysShift)mesh.position.subtractInPlace(shift);mesh.scaling.copyFrom(scale);mesh.rotationQuaternion=null;mesh.rotation.copyFrom(rotation);if(turn)mesh.rotationQuaternion=turn;mesh.setEnabled(enabled);};
  };
  const patches=this.wet.map(patch=>saveMesh(patch,true)),particles=Object.values(this.pools).flatMap(pool=>pool.map(p=>{
   const mesh=saveMesh(p.mesh),velocity=p.velocity.clone(),spin=p.spin.clone(),{ageS,lifeS,active,size,shade,thick}=p,color=(p.mesh.instancedBuffers?.color as Color4|undefined)?.clone();
   return ()=>{Object.assign(p,{ageS,lifeS,active,size,shade,thick});p.velocity.copyFrom(velocity);p.spin.copyFrom(spin);mesh();if(color)(p.mesh.instancedBuffers.color as Color4).copyFrom(color);};
  }));
  this.restoreLive=()=>{this.randomSeed=seed;this.smokeDebt=debt;this.spillClock=spill;this.drop=drop;for(const restore of particles)restore();for(const restore of patches)restore();};
  this.resetReplay();
 }
 /** A new replay or seek starts with no effects from any other instant. */
 resetReplay(){
  if(!this.restoreLive)return;
  this.randomSeed=0x5eed;this.smokeDebt=this.spillClock=this.drop=0;
  for(const patch of this.wet)patch.setEnabled(false);
  for(const pool of Object.values(this.pools))for(const p of pool){p.active=false;p.mesh.setEnabled(false);}
 }
 endReplay(){this.restoreLive?.();this.restoreLive=undefined;this.replayShift=undefined;}
 /** Keep particles in place when the renderer moves its floating origin. */
 shift(delta:Vector3){this.replayShift?.addInPlace(delta);for(const patch of this.wet)patch.position.subtractInPlace(delta);for(const pool of Object.values(this.pools))for(const p of pool)if(p.active)p.mesh.position.subtractInPlace(delta);}
 /**
  * Advance particles; emit bonnet smoke from a damaged or overheating engine. `bonnet` is the
  * render-space point above the engine (null hides the smoke source, e.g. in the cockpit view).
  */
 update(dt:number,state:Readonly<VehicleState>|null,bonnet:Vector3|null,groundY=-Infinity){
  if(this.disposed)return;const step=Number.isFinite(dt)&&dt>0?Math.min(dt,.1):0;
  for(const kind of ['spark','debris','smoke'] as Kind[])for(const p of this.pools[kind]){
   if(!p.active)continue;p.ageS+=step;if(p.ageS>=p.lifeS){p.active=false;p.mesh.setEnabled(false);continue;}
   const life=p.ageS/p.lifeS;
   if(kind==='smoke'){const held=Math.exp(-step*2.4);p.velocity.x*=held;p.velocity.z*=held;p.velocity.y=.75+(p.velocity.y-.75)*Math.exp(-step*1.2);p.mesh.scaling.setAll(p.size*(1+3.6*life**.7));p.mesh.rotation.z+=p.spin.z*.03*step;this.colour(p,life);}
   else{p.velocity.y-=9.8*step*(kind==='spark'?.6:1);p.velocity.scaleInPlace(Math.exp(-step*(kind==='spark'?1.5:.4)));if(kind==='spark')p.mesh.scaling.setAll(p.size*(1-life*.8));}
   p.mesh.position.addInPlace(p.velocity.scale(step));
   if(kind==='debris'&&p.mesh.position.y<groundY+.03){p.mesh.position.y=groundY+.03;p.velocity.y=Math.abs(p.velocity.y)*.25;p.velocity.x*=.6;p.velocity.z*=.6;}
   if(kind!=='smoke'){const q=p.mesh.rotationQuaternion!;Quaternion.FromEulerAnglesToRef(p.spin.x*step,p.spin.y*step,p.spin.z*step,TMP_Q);q.multiplyInPlace(TMP_Q);}
   if(kind==='debris'&&p.velocity.lengthSquared()<.01)p.spin.scaleInPlace(.9);
  }
  if(!state||!bonnet)return;
  const leak=radiatorLeak(state);
  if(this.wet.length){
   if(leak<.15&&state.damage.cooling<.15&&!state.collapse){
    for(const patch of this.wet)if(patch.isEnabled())patch.setEnabled(false);
    this.spillClock=0;
   }else if(leak>=.15&&Number.isFinite(groundY)&&Math.abs(state.speedMps)<5){
    this.spillClock+=step*leak;
    if(this.spillClock>.25){
     this.spillClock-=.25;
     const patch=this.wet[this.drop++%this.wet.length],size=.12+.5*leak;
     patch.position.set(bonnet.x+.15*this.random(),groundY+.012,bonnet.z+.13*this.random());
     patch.scaling.set(size,1,size*.61);patch.rotation.y=state.heading+this.random();patch.setEnabled(true);
    }
   }
  }
  const rate=smokeRate(state);if(rate<=0)return;
  // At speed the air tears it into a thin quick stream: more puffs, each gone sooner and lifted over the screen.
  const speed=Math.abs(state.speedMps),quick=1+speed/14;this.smokeDebt+=rate*step*Math.min(3.2,quick);
  // Thin grey vapour from a hot engine, dark and thick from a wreck. It leaves with most of the car's speed and trails behind as the air holds it.
  const white=leak>.05&&!state.destroyed&&state.damage.powertrain<.42;
  const vent=white&&state.collapse?Math.min(.52,Math.max(-.52,(state.collapse.right-state.collapse.left)*3)):0;
  const wreck=state.destroyed?1:Math.min(1,rate/7.5),shade=white?.98:state.destroyed?.16:.95-.32*wreck,along=state.speedMps*.62,ahead=new Vector3(Math.sin(state.heading),0,Math.cos(state.heading));
  if(vent){bonnet.x+=ahead.z*vent;bonnet.z-=ahead.x*vent}
  while(this.smokeDebt>=1){this.smokeDebt-=1;this.launch('smoke',bonnet.add(new Vector3((this.random()-.5)*.5,.05,(this.random()-.5)*.4)).subtract(ahead.scale(state.speedMps*step*this.random())),new Vector3((this.random()-.5)*.5,1+this.random()*.7+speed*.10,(this.random()-.5)*.5).add(ahead.scale(along)),(2+this.random()*1.6)/Math.min(3,quick),.42+Math.min(.4,rate*.04),shade*(.85+this.random()*.3),white?.14:.24+.30*wreck);}
 }
 dispose(){if(this.disposed)return;this.disposed=true;this.restoreLive=undefined;this.replayShift=undefined;for(const patch of this.wet)patch.dispose();for(const pool of Object.values(this.pools))for(const p of pool)p.mesh.dispose();for(const s of this.sources)s.dispose();for(const m of this.materials)m.dispose();this.picture.dispose();}
}
/** A soft round cloud with uneven edges, white with its shape in the alpha. */
function puffPicture(scene:Scene):RawTexture{
 const n=64,data=new Uint8Array(n*n*4),wave=(x:number,y:number)=>Math.sin(x*3.1+1.3*Math.sin(y*2.3))*Math.cos(y*2.7+1.1*Math.sin(x*1.9+.7));
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){const u=(x+.5)/n*2-1,v=(y+.5)/n*2-1,noise=.5*wave(u*1.6+2,v*1.6)+.3*wave(u*3.7,v*3.7+5)+.2*wave(u*8+1,v*8),r=Math.hypot(u,v)*(1+.22*noise),edge=Math.max(0,1-r),body=edge*edge*(3-2*edge),at=(y*n+x)*4,light=Math.round(255*(.80+.20*Math.max(0,Math.min(1,.5+v*.35+noise*.45))));data[at]=data[at+1]=data[at+2]=light;data[at+3]=Math.round(255*Math.max(0,Math.min(1,body*(1+.35*noise)))*(Math.hypot(u,v)<.97?1:0));}
 const texture=RawTexture.CreateRGBATexture(data,n,n,scene,true,false,Texture.TRILINEAR_SAMPLINGMODE);texture.hasAlpha=true;texture.wrapU=texture.wrapV=Texture.CLAMP_ADDRESSMODE;return texture;
}
const TMP_Q=new Quaternion();

export function radiatorLeak(state:Readonly<Pick<VehicleState,'collapse'|'damage'>>){
 const z=state.collapse;
 if(!z)return state.damage.cooling;
 return Math.max(state.damage.cooling,Math.min(1,Math.max(0,z.front-.18)*2))*Math.min(1,z.coolant*12);
}
/** Smoke puffs per second from the bonnet: a damaged engine or one in heat limp mode smokes. */
export function smokeRate(state:Readonly<Pick<VehicleState,'damage'|'temperatureC'|'destroyed'|'collapse'>>):number{
 if(state.destroyed)return 9;
 const engine=Math.max(0,state.damage.powertrain-.3)/.7,cooling=Math.max(0,state.damage.cooling-.45)/.55,heat=Math.max(0,state.temperatureC-118)/30;
 const steam=Math.max(0,radiatorLeak(state)-.05)*Math.min(1,Math.max(0,(state.temperatureC-65)/35));
 const level=Math.min(1,Math.max(engine,state.collapse?.coolant===0?0:cooling*.8,heat,steam));
 return level>0?1.5+level*6:0;
}

/** The point above the engine bay in the car's local frame (front-engined bodies and mid-engined alike show smoke from the front lid, where the cooling sits). */
export function bonnetLocal(def:Pick<VehicleDefinition,'lengthM'|'heightM'|'cogHeightM'>):Vector3{
 return new Vector3(0,def.heightM*.55-def.cogHeightM,def.lengthM*.33);
}
