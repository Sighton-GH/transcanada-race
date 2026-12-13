/**
 * Crash visuals (G06/G12), kept browser-light: three small source meshes (spark, debris, smoke
 * puff) drawn as pooled instances, so a burst costs three draw calls at most. Particles move on
 * simple ballistic paths in render time; they never touch the physics. Smoke rises from the bonnet
 * while the powertrain is damaged or the engine is in heat limp mode, and from a totalled wreck.
 */
import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
// Side effect: registers Mesh.createInstance (tree-shaken Babylon builds leave it out otherwise).
import '@babylonjs/core/Meshes/instancedMesh';
import type {InstancedMesh} from '@babylonjs/core/Meshes/instancedMesh';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {Color3} from '@babylonjs/core/Maths/math.color';
import {Vector3,Quaternion} from '@babylonjs/core/Maths/math.vector';
import type {Scene} from '@babylonjs/core/scene';
import type {CrashBurst} from '../app/crash-sequence';
import type {VehicleDefinition,VehicleState} from '../vehicles/types';

type Kind='spark'|'debris'|'smoke';
interface Particle{mesh:InstancedMesh;velocity:Vector3;spin:Vector3;ageS:number;lifeS:number;active:boolean;size:number}
export const CRASH_POOL={spark:28,debris:18,smoke:26} as const;

/** Small deterministic generator so bursts look the same in replays and tests. */
function generator(seed:number){let s=seed>>>0||1;return()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};}

export class CrashEffects{
 private readonly pools:Record<Kind,Particle[]>={spark:[],debris:[],smoke:[]};
 private readonly sources:Mesh[]=[];
 private readonly materials:StandardMaterial[]=[];
 private readonly random=generator(0x5eed);
 private smokeDebt=0;
 private disposed=false;
 constructor(scene:Scene){
  const material=(name:string,colour:Color3,emissive:Color3,alpha=1)=>{const m=new StandardMaterial(name,scene);m.diffuseColor=colour;m.emissiveColor=emissive;m.specularColor=Color3.Black();m.alpha=alpha;if(alpha<1)m.backFaceCulling=false;this.materials.push(m);return m;};
  const make=(kind:Kind,mesh:Mesh,mat:StandardMaterial)=>{mesh.material=mat;mesh.isPickable=false;mesh.setEnabled(false);mesh.metadata={crashEffect:kind};this.sources.push(mesh);
   for(let i=0;i<CRASH_POOL[kind];i++){const instance=mesh.createInstance(`crash-${kind}-${i}`);instance.isPickable=false;instance.setEnabled(false);instance.rotationQuaternion=Quaternion.Identity();this.pools[kind].push({mesh:instance,velocity:Vector3.Zero(),spin:Vector3.Zero(),ageS:0,lifeS:1,active:false,size:1});}};
  make('spark',MeshBuilder.CreateBox('crash-spark',{width:.025,height:.025,depth:.16},scene),material('crash-spark-glow',new Color3(1,.62,.18),new Color3(1,.55,.12)));
  make('debris',MeshBuilder.CreateBox('crash-debris',{width:.14,height:.035,depth:.1},scene),material('crash-debris',new Color3(.09,.1,.11),new Color3(.01,.01,.012)));
  make('smoke',MeshBuilder.CreateSphere('crash-smoke',{diameter:1,segments:5},scene),material('crash-smoke',new Color3(.36,.36,.36),new Color3(.12,.12,.12),.42));
 }
 /** Number of particles in flight, by kind (diagnostics and tests). */
 get counts():Record<Kind,number>{return{spark:this.pools.spark.filter(p=>p.active).length,debris:this.pools.debris.filter(p=>p.active).length,smoke:this.pools.smoke.filter(p=>p.active).length};}
 private take(kind:Kind):Particle{
  const pool=this.pools[kind];const free=pool.find(p=>!p.active);if(free)return free;
  // Reuse the oldest particle: a burst never allocates.
  return pool.reduce((oldest,p)=>p.ageS/p.lifeS>oldest.ageS/oldest.lifeS?p:oldest,pool[0]!);
 }
 private launch(kind:Kind,at:Vector3,velocity:Vector3,lifeS:number,size:number){
  const p=this.take(kind);p.active=true;p.ageS=0;p.lifeS=lifeS;p.size=size;p.velocity.copyFrom(velocity);
  p.spin.set((this.random()-.5)*14,(this.random()-.5)*14,(this.random()-.5)*14);
  p.mesh.position.copyFrom(at);p.mesh.scaling.setAll(size);p.mesh.setEnabled(true);
 }
 /** A burst of sparks and debris at an impact; `at` is in render coordinates, `heading` the car's. */
 burst(b:CrashBurst,at:Vector3,heading:number){
  if(this.disposed)return;
  const forward=new Vector3(Math.sin(heading),0,Math.cos(heading)),right=new Vector3(Math.cos(heading),0,-Math.sin(heading));
  const outward=b.side==='front'?forward:b.side==='rear'?forward.scale(-1):b.side==='left'?right.scale(-1):b.side==='right'?right:Vector3.Down();
  const contact=at.add(outward.scale(b.side==='bottom'?.3:1.9)).add(new Vector3(0,b.side==='bottom'?-.2:.35,0));
  const speed=3+9*b.severity;
  const spray=(spread:number,up:number)=>outward.scale(.4+this.random()*.8).add(right.scale((this.random()-.5)*spread)).add(forward.scale((this.random()-.5)*spread)).add(new Vector3(0,up*this.random(),0)).normalize();
  for(let i=0;i<b.sparks;i++)this.launch('spark',contact,spray(2.2,1.6).scale(speed*(.6+this.random()*.7)),.35+this.random()*.45,1);
  for(let i=0;i<b.debris;i++)this.launch('debris',contact,spray(1.6,1.3).scale(speed*.55*(.5+this.random())),1.2+this.random()*1.2,.6+this.random()*.8);
  if(b.severity>.35)for(let i=0;i<Math.round(2+4*b.severity);i++)this.launch('smoke',contact.add(new Vector3(0,.3,0)),new Vector3((this.random()-.5)*1.2,.8+this.random(),(this.random()-.5)*1.2),1.6+this.random(),.3+b.severity*.3);
 }
 /** Keep particles in place when the renderer moves its floating origin. */
 shift(delta:Vector3){for(const pool of Object.values(this.pools))for(const p of pool)if(p.active)p.mesh.position.subtractInPlace(delta);}
 /**
  * Advance particles; emit bonnet smoke from a damaged or overheating engine. `bonnet` is the
  * render-space point above the engine (null hides the smoke source, e.g. in the cockpit view).
  */
 update(dt:number,state:Readonly<VehicleState>|null,bonnet:Vector3|null,groundY=-Infinity){
  if(this.disposed)return;const step=Number.isFinite(dt)&&dt>0?Math.min(dt,.1):0;
  for(const kind of ['spark','debris','smoke'] as Kind[])for(const p of this.pools[kind]){
   if(!p.active)continue;p.ageS+=step;if(p.ageS>=p.lifeS){p.active=false;p.mesh.setEnabled(false);continue;}
   const life=p.ageS/p.lifeS;
   if(kind==='smoke'){p.velocity.scaleInPlace(Math.exp(-step*.6));p.velocity.y+=step*.25;p.mesh.scaling.setAll(p.size*(1+life*1.8));}
   else{p.velocity.y-=9.8*step*(kind==='spark'?.6:1);p.velocity.scaleInPlace(Math.exp(-step*(kind==='spark'?1.5:.4)));if(kind==='spark')p.mesh.scaling.setAll(p.size*(1-life*.8));}
   p.mesh.position.addInPlace(p.velocity.scale(step));
   if(kind==='debris'&&p.mesh.position.y<groundY+.03){p.mesh.position.y=groundY+.03;p.velocity.y=Math.abs(p.velocity.y)*.25;p.velocity.x*=.6;p.velocity.z*=.6;}
   if(kind!=='smoke'){const q=p.mesh.rotationQuaternion!;Quaternion.FromEulerAnglesToRef(p.spin.x*step,p.spin.y*step,p.spin.z*step,TMP_Q);q.multiplyInPlace(TMP_Q);}
   if(kind==='debris'&&p.velocity.lengthSquared()<.01)p.spin.scaleInPlace(.9);
  }
  if(!state||!bonnet)return;
  const rate=smokeRate(state);if(rate<=0)return;
  this.smokeDebt+=rate*step;
  while(this.smokeDebt>=1){this.smokeDebt-=1;this.launch('smoke',bonnet.add(new Vector3((this.random()-.5)*.5,.05,(this.random()-.5)*.4)),new Vector3((this.random()-.5)*.4,.9+this.random()*.6,(this.random()-.5)*.4).subtract(new Vector3(Math.sin(state.heading),0,Math.cos(state.heading)).scale(Math.min(8,Math.abs(state.speedMps))*.6)),1.4+this.random()*1.2,.35+Math.min(.5,rate*.04));}
 }
 dispose(){if(this.disposed)return;this.disposed=true;for(const pool of Object.values(this.pools))for(const p of pool)p.mesh.dispose();for(const s of this.sources)s.dispose();for(const m of this.materials)m.dispose();}
}
const TMP_Q=new Quaternion();

/** Smoke puffs per second from the bonnet: a damaged engine or one in heat limp mode smokes. */
export function smokeRate(state:Readonly<Pick<VehicleState,'damage'|'temperatureC'|'destroyed'>>):number{
 if(state.destroyed)return 9;
 const engine=Math.max(0,state.damage.powertrain-.3)/.7,cooling=Math.max(0,state.damage.cooling-.45)/.55,heat=Math.max(0,state.temperatureC-118)/30;
 const level=Math.min(1,Math.max(engine,cooling*.8,heat));
 return level>0?1.5+level*6:0;
}

/** The point above the engine bay in the car's local frame (front-engined bodies and mid-engined alike show smoke from the front lid, where the cooling sits). */
export function bonnetLocal(def:Pick<VehicleDefinition,'lengthM'|'heightM'|'cogHeightM'>):Vector3{
 return new Vector3(0,def.heightM*.55-def.cogHeightM,def.lengthM*.33);
}
