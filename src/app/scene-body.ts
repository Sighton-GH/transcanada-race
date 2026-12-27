import {trials} from '../trials/pack-2';
import { JointData,ColliderDesc, RigidBodyDesc, type Collider, type RigidBody } from '@dimforge/rapier3d-compat';
import type { PhysicsWorld } from './physics-world';
import { PROP_FIXTURE_GROUPS, PROP_RESTING_GROUPS, PROP_SLIDING_GROUPS } from './tree-colliders';
import type { SceneItem } from '../world/road-scene-layout';
import { debris, displaced, sceneMass } from '../world/scene-impact';
import type { WorldRoute } from '../world/route';
import type { Vec3 } from '../vehicles';

export function tippedHeight(h:number,z:number,angle:number){
 return Math.abs(Math.cos(angle))*h+Math.abs(Math.sin(angle))*z;
}
// Layout objects can be replaced on section eviction. Keep stable keys per physics session.
const motions=new WeakMap<PhysicsWorld,Map<string,{velocity:Vec3;spin:Vec3}>>();
const saved=new WeakMap<PhysicsWorld,Map<string,NonNullable<ReturnType<typeof displaced.get>>>>();
export const MAX_MOVING = 24;
/** How far a woken prop's box goes on below the road. */
const BELOW_ROAD_M = 2;

/** Exchange a fixture for an equivalent sleeping mass just before contact.
 * Constrain it to the road plane, sampling the grade as it slides. */
export class SceneBody {
  private key:string;
  private fixed?: Collider;
  private body?: RigidBody;
  private readonly mass: number;
  private readonly start: Vec3;
  private readonly heading: number;
  private angle: number;
  private crush = 0;
  private slow = 0;
  private anchor?:RigidBody;
  private tip=0;
  private lift=0;
  private rise=0;
  private previousSpeed = 0;
  constructor(private physics: PhysicsWorld, private route: WorldRoute, private item: SceneItem,
    readonly at: Vec3, private half: Vec3, angle: number) {
    this.start = {...at}; this.heading = this.angle = angle; this.mass = sceneMass(item.model);
    this.key=item.s+'/'+item.seed+'/'+item.model.kind;
    const old=trials.props!=='now'&&saved.get(physics)?.get(this.key);
    if(!old&&trials.props!=='now')displaced.delete(item);
    if(old){
      displaced.set(item,old);
      this.at.x+=old.x;this.at.y+=old.y;this.at.z+=old.z;
      this.angle+=old.yaw;this.tip=old.tip??0;this.crush=old.crush;
    }
    this.park();
    const motion=motions.get(physics)?.get(this.key);
    if(old&&motion){
      this.wake();
      this.body?.setLinvel(motion.velocity,true);
      this.body?.setAngvel(motion.spin,true);
      motions.get(physics)?.delete(this.key);
    }
  }
  private get free(){
    return trials.props!=='now';
  }
  private park() {
    this.fixed = this.physics.addFixture(this.at,this.half,this.angle);
    this.fixed.setCollisionGroups(PROP_FIXTURE_GROUPS);
    const pose=saved.get(this.physics)?.get(this.key);
    if(this.free&&pose?.orientation){
      this.fixed.setRotation(pose.orientation);
      if(pose.pivot===0&&pose.matrix){
        const m=pose.matrix,p=this.fixed.translation(),h=this.half.y;
        this.fixed.setTranslation({x:p.x+h*m[1],y:p.y+h*(m[4]-1),z:p.z+h*m[7]});
      }
      return;
    }
    if(this.tip&&trials.props!=='now'){
      this.fit(this.fixed);
      const p=this.fixed.translation(),offset=Math.sin(this.tip)*this.half.y;
      this.fixed.setTranslation({x:p.x+Math.sin(this.angle)*offset,
        y:p.y+tippedHeight(this.half.y,this.half.z,this.tip)-this.half.y,
        z:p.z+Math.cos(this.angle)*offset});
    }
  }
  get sliding() { return this.previousSpeed >= .08; }
  inReachOf(other: SceneBody) {
    const span = Math.hypot(this.half.x,this.half.z)+Math.hypot(other.half.x,other.half.z);
    // Two ticks of closing distance, including a possible 430 km/h strike.
    return Math.abs(this.at.y-other.at.y)<this.half.y+other.half.y+1 &&
      Math.hypot(this.at.x-other.at.x,this.at.z-other.at.z)<span+Math.max(2,other.previousSpeed/60);
  }
  get moving() { return !!this.body; }
  close(p: Vec3) {
    return Math.abs(p.y-this.at.y)<5 && (p.x-this.at.x)**2+(p.z-this.at.z)**2 < (5+this.half.z)**2;
  }
  wake() {
    if (!this.fixed || !this.mass) return;
    const { world } = this.physics, p = this.fixed.translation(), q = this.fixed.rotation();
    if(trials.props!=='now'){
      const o=this.physics.origin;
      p.x=this.at.x-o.x;p.y=this.at.y-o.y;p.z=this.at.z-o.z;
    }
    this.physics.removeFixture(this.fixed); this.fixed = undefined;
    const h = this.half;
    this.body = world.createRigidBody(RigidBodyDesc.dynamic().setTranslation(p.x,p.y,p.z).setRotation(q)
      .enabledTranslations(true,false,true).enabledRotations(false,true,false).setGravityScale(0).setCcdEnabled(true)
      .setLinearDamping(this.mass>8000?5:1.8).setAngularDamping(2).setSleeping(true));
    // The box reaches into the ground, where nothing else meets it. A fast car can be more than a metre inside before the
    // engine answers, and a box no deeper than that pushed the car down into the road, where it stopped dead from 350 km/h.
    if(this.free){
      this.body.setEnabledTranslations(true,true,true,false);
      this.body.setEnabledRotations(true,true,true,false);
      this.body.setGravityScale(1,false);
      this.body.setRotation(saved.get(this.physics)?.get(this.key)?.orientation??{x:Math.sin(this.tip/2)*q.w,y:q.y*Math.cos(this.tip/2),z:-q.y*Math.sin(this.tip/2),w:q.w*Math.cos(this.tip/2)},false);
    }
    const hit=world.createCollider(ColliderDesc.cuboid(h.x,h.y+BELOW_ROAD_M/2,h.z).setTranslation(0,-BELOW_ROAD_M/2,0).setCollisionGroups(PROP_RESTING_GROUPS).setMass(this.mass).setFriction(.45).setRestitution(.05),this.body);
    if(this.free){
      hit.setHalfExtents(h);hit.setTranslationWrtParent({x:0,y:0,z:0});
      hit.setMass(this.mass);hit.setCollisionGroups(0x0040_ffff);
    }
    if(trials.props==='b'){
      // Keep the broad side from rolling over. The lower corners of the
      // oriented box supply the contact points for pitch and sliding.
      this.body.setEnabledRotations(true,true,false,false);
      hit.setFriction(.72);
    }
    const kind=this.item.model.kind;
    if(trials.props==="c"&&(kind==="sign"||kind==="signal")){
      const base={x:p.x,y:p.y-this.half.y,z:p.z},zero={x:0,y:0,z:0};
      this.anchor=world.createRigidBody(RigidBodyDesc.fixed().setTranslation(base.x,base.y,base.z)
        .setRotation({x:0,y:Math.sin(this.heading/2),z:0,w:Math.cos(this.heading/2)}));
      world.createImpulseJoint(JointData.revolute(zero,zero,{x:1,y:0,z:0}),this.anchor,this.body,true);
      hit.setHalfExtents(this.half);hit.setTranslationWrtParent({x:0,y:this.half.y,z:0});
      this.body.setTranslation({x:p.x,y:p.y-this.half.y,z:p.z},false);
      hit.setMass(this.mass);hit.setCollisionGroups(0x0040_ffff);
    }
    if(['police','work-pickup','car','ambulance','fire-engine','tow-truck','crashed-truck','crash-truck','dump-truck'].includes(kind)){
      this.physics.sceneVehicles.set(hit.handle,(kind==='police'?'police-':'')+'scene-'+this.item.seed);
    }
  }
  private fit(hit:Collider){
    const h=this.half;
    hit.setHalfExtents({x:h.x,y:tippedHeight(h.y,h.z,this.tip),z:tippedHeight(h.z,h.y,this.tip)});
  }
  private removeBody(body:RigidBody){
    this.physics.sceneVehicles.delete(body.collider(0).handle);
    this.physics.world.removeRigidBody(body);
    if(this.anchor){this.physics.world.removeRigidBody(this.anchor);this.anchor=undefined;}
  }
  step(near: boolean) {
    const b = this.body; if (!b) return;
    const v = b.linvel(), speed = Math.hypot(v.x,v.z);
    if (!this.free && (speed >= .08) !== this.sliding) b.collider(0).setCollisionGroups(speed >= .08 ? PROP_SLIDING_GROUPS : PROP_RESTING_GROUPS);
    if(!this.free&&this.mass<=750){
      // The road constrains horizontal motion. A light shell tumbles
      // about its base with a short ballistic hop after the impulse.
      if(this.mass<100&&speed-this.previousSpeed>1)this.rise=Math.min(5,speed*.13);
      this.rise-=9.81/120;
      this.lift=Math.max(0,this.lift+this.rise/120);
      if(!this.lift)this.rise=0;
      if((this.tip>0||speed>1.5)&&this.tip<Math.PI/2)this.tip=Math.min(Math.PI/2,this.tip+Math.max(3,Math.min(14,speed))/120);
    }
    const settling=this.free?!b.isSleeping():this.lift>0||this.tip>0&&this.tip<Math.PI/2;
    if (!settling&&speed < .08 && Math.abs(b.angvel().y)<.04) {
      this.previousSpeed = speed;
      if (!near && ++this.slow > 30) {
        this.removeBody(b); this.body = undefined;
        this.park();
      }
      return;
    }
    this.slow = 0;
    const origin = this.physics.origin, pos = b.translation(), q = b.rotation();
    this.at.x = pos.x+origin.x; this.at.z = pos.z+origin.z;
    const p = this.route.project(this.at.x,this.at.z,this.item.s,180);
    if(this.free){
      const pinned=trials.props==='c'&&(this.item.model.kind==='sign'||this.item.model.kind==='signal');
      this.at.y=pos.y+origin.y+(pinned?this.half.y:0);
      this.tip=Math.atan2(2*(q.w*q.x-q.y*q.z),1-2*(q.x*q.x+q.z*q.z));
    }else{
    this.at.y = this.start.y+p.sample.y-this.route.sample(this.item.s).y;
    b.setTranslation({...pos,y:this.at.y-origin.y},false);
    if(trials.props!=="now"&&this.tip){
      const hit=b.collider(0);this.fit(hit);
      hit.setTranslationWrtParent({x:0,y:this.lift+tippedHeight(this.half.y,this.half.z,this.tip)-this.half.y,z:Math.sin(this.tip)*this.half.y});
    }
    }
    this.angle = 2*Math.atan2(q.y,q.w);
    if(this.mass>750)this.crush = Math.max(this.crush, Math.min(.38,(speed-this.previousSpeed)/(this.mass>8000?45:30)));
    this.previousSpeed = speed;
    const yaw = this.angle-this.heading;
    displaced.set(this.item,{x:this.at.x-this.start.x,y:this.at.y-this.start.y,z:this.at.z-this.start.z,yaw,crush:this.crush,tip:this.tip,lift:this.lift});
    if(trials.props!=='now'){
      if(this.free){
        const d=displaced.get(this.item)!;
        const a=Math.cos(this.heading/2),r=-Math.sin(this.heading/2);
        const x=q.x*a-q.z*r,y=q.y*a+q.w*r,z=q.z*a+q.x*r,w=q.w*a-q.y*r;
        d.matrix=[1-2*(y*y+z*z),2*(x*y-w*z),2*(x*z+w*y),2*(x*y+w*z),1-2*(x*x+z*z),2*(y*z-w*x),2*(x*z-w*y),2*(y*z+w*x),1-2*(x*x+y*y)];
        d.orientation={x:q.x,y:q.y,z:q.z,w:q.w};
        d.pivot=trials.props==='c'&&(this.item.model.kind==='sign'||this.item.model.kind==='signal')?0:this.half.y;
      }
      let records=saved.get(this.physics);
      if(!records)saved.set(this.physics,records=new Map());
      records.set(this.key,displaced.get(this.item)!);
    }
    if(this.mass<100)return;
    let obstacles = debris.get(this.route);
    if (!obstacles) debris.set(this.route,obstacles=new Map());
    const s = Math.abs(Math.sin(this.angle-p.sample.heading)), c = Math.abs(Math.cos(this.angle-p.sample.heading));
    obstacles.set(this.item,{id:'debris-'+this.item.seed,progressM:p.chainage,laneOffsetM:p.lateral,direction:1,
      speedMps:0,widthM:2*(this.half.x*c+this.half.z*s),lengthM:2*(this.half.x*s+this.half.z*c),standOffM:3});
  }
  dispose() {
    if(this.free&&this.body&&!this.body.isSleeping()){
      // Capture the last solver pose even if streaming runs before step().
      this.step(true);
      let records=motions.get(this.physics);
      if(!records)motions.set(this.physics,records=new Map());
      records.set(this.key,{velocity:this.body.linvel(),spin:this.body.angvel()});
    }
    if (this.fixed) this.physics.removeFixture(this.fixed);
    if (this.body) this.removeBody(this.body);
    if(trials.props==='now')displaced.delete(this.item);
    debris.get(this.route)?.delete(this.item);
  }
}
