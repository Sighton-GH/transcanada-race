import { ColliderDesc, RigidBodyDesc, type Collider, type RigidBody } from '@dimforge/rapier3d-compat';
import type { PhysicsWorld } from './physics-world';
import type { SceneItem } from '../world/road-scene-layout';
import { debris, displaced, sceneMass } from '../world/scene-impact';
import type { WorldRoute } from '../world/route';
import type { Vec3 } from '../vehicles';

export const MAX_MOVING = 24;

/** Exchange a fixture for an equivalent sleeping mass just before contact.
 * Constrain it to the road plane, sampling the grade as it slides. */
export class SceneBody {
  private fixed?: Collider;
  private body?: RigidBody;
  private readonly mass: number;
  private readonly start: Vec3;
  private readonly heading: number;
  private angle: number;
  private crush = 0;
  private slow = 0;
  private tip=0;
  private lift=0;
  private rise=0;
  private previousSpeed = 0;
  constructor(private physics: PhysicsWorld, private route: WorldRoute, private item: SceneItem,
    readonly at: Vec3, private half: Vec3, angle: number) {
    this.start = {...at}; this.heading = this.angle = angle; this.mass = sceneMass(item.model);
    this.fixed = physics.addFixture(at,half,angle);
  }
  get moving() { return !!this.body; }
  close(p: Vec3) {
    return Math.abs(p.y-this.at.y)<5 && (p.x-this.at.x)**2+(p.z-this.at.z)**2 < (5+this.half.z)**2;
  }
  wake() {
    if (!this.fixed || !this.mass) return;
    const { world } = this.physics, p = this.fixed.translation(), q = this.fixed.rotation();
    this.physics.removeFixture(this.fixed); this.fixed = undefined;
    const h = this.half;
    this.body = world.createRigidBody(RigidBodyDesc.dynamic().setTranslation(p.x,p.y,p.z).setRotation(q)
      .enabledTranslations(true,false,true).enabledRotations(false,true,false).setGravityScale(0)
      .setLinearDamping(this.mass>8000?5:1.8).setAngularDamping(2).setSleeping(true));
    // A plane-constrained prop follows sampled elevation. Resolving overlap
    // with the road or other scenery can catapult it down a slope. Only
    // vehicle chassis use the default all-groups membership (including bit 3).
    const hit=world.createCollider(ColliderDesc.cuboid(h.x,h.y,h.z).setCollisionGroups(0x0004_0008).setMass(this.mass).setFriction(.45).setRestitution(.05),this.body);
    const kind=this.item.model.kind;
    if(['police','work-pickup','car','ambulance','fire-engine','tow-truck','crashed-truck','crash-truck','dump-truck'].includes(kind)){
      this.physics.sceneVehicles.set(hit.handle,(kind==='police'?'police-':'')+'scene-'+this.item.seed);
    }
  }
  private removeBody(body:RigidBody){
    this.physics.sceneVehicles.delete(body.collider(0).handle);
    this.physics.world.removeRigidBody(body);
  }
  step(near: boolean) {
    const b = this.body; if (!b) return;
    const v = b.linvel(), speed = Math.hypot(v.x,v.z);
    if(this.mass<=750){
      // The road constrains horizontal motion. A light shell tumbles
      // about its base with a short ballistic hop after the impulse.
      if(this.mass<100&&speed-this.previousSpeed>1)this.rise=Math.min(5,speed*.13);
      this.rise-=9.81/120;
      this.lift=Math.max(0,this.lift+this.rise/120);
      if(!this.lift)this.rise=0;
      if((this.tip>0||speed>1.5)&&this.tip<Math.PI/2)this.tip=Math.min(Math.PI/2,this.tip+Math.max(3,Math.min(14,speed))/120);
    }
    const settling=this.lift>0||this.tip>0&&this.tip<Math.PI/2;
    if (!settling&&speed < .08 && Math.abs(b.angvel().y)<.04) {
      if (!near && ++this.slow > 30) {
        this.removeBody(b); this.body = undefined;
        this.fixed = this.physics.addFixture(this.at,this.half,this.angle);
      }
      return;
    }
    this.slow = 0;
    const origin = this.physics.origin, pos = b.translation(), q = b.rotation();
    this.at.x = pos.x+origin.x; this.at.z = pos.z+origin.z;
    const p = this.route.project(this.at.x,this.at.z,this.item.s,180);
    this.at.y = this.start.y+p.sample.y-this.route.sample(this.item.s).y;
    b.setTranslation({...pos,y:this.at.y-origin.y},false);
    this.angle = 2*Math.atan2(q.y,q.w);
    if(this.mass>750)this.crush = Math.max(this.crush, Math.min(.38,(speed-this.previousSpeed)/(this.mass>8000?45:30)));
    this.previousSpeed = speed;
    const yaw = this.angle-this.heading;
    displaced.set(this.item,{x:this.at.x-this.start.x,y:this.at.y-this.start.y,z:this.at.z-this.start.z,yaw,crush:this.crush,tip:this.tip,lift:this.lift});
    if(this.mass<100)return;
    let obstacles = debris.get(this.route);
    if (!obstacles) debris.set(this.route,obstacles=new Map());
    const s = Math.abs(Math.sin(this.angle-p.sample.heading)), c = Math.abs(Math.cos(this.angle-p.sample.heading));
    obstacles.set(this.item,{id:'debris-'+this.item.seed,progressM:p.chainage,laneOffsetM:p.lateral,direction:1,
      speedMps:0,widthM:2*(this.half.x*c+this.half.z*s),lengthM:2*(this.half.x*s+this.half.z*c),standOffM:3});
  }
  dispose() {
    if (this.fixed) this.physics.removeFixture(this.fixed);
    if (this.body) this.removeBody(this.body);
    displaced.delete(this.item);debris.get(this.route)?.delete(this.item);
  }
}
