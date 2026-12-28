import {yielding} from '../world/scene-impact';
import { forgetProps, SceneBody, MAX_MOVING } from './scene-body';
import type { VehicleState } from '../vehicles';
import type { PhysicsWorld } from './physics-world';
import { roadScenes, type RoadScenePlan } from '../world/road-scenes';
import { itemPose, sceneLayout, solidHalfM } from '../world/road-scene-layout';
import type { WorldRoute } from '../world/route';

/** The heavy things at roadworks and crash scenes stop a car: added as the player comes near, taken away behind. */
export class RoadSceneSolids {
  private readonly added = new Map<string, { colliders: SceneBody[]; fromM: number; toM: number }>(); private key = ''; private checkedM = Infinity;
  constructor(private readonly physics: PhysicsWorld, private readonly route: WorldRoute) {}
  prepareRestore(plan:Readonly<RoadScenePlan>|undefined){
    this.clear();
    this.key=plan?plan.seed+':'+plan.fromM:'';
  }
  update(plan: Readonly<RoadScenePlan> | undefined, progressM: number, reachM = 1500): void {
    const key = plan ? `${plan.seed}:${plan.fromM}` : ''; if (key !== this.key) { this.clear(); this.key = key; }
    if (Math.abs(progressM - this.checkedM) < 40) return; this.checkedM = progressM;
    for (const [id, item] of this.added) if (progressM < item.fromM - reachM - 200 || progressM > item.toM + reachM + 200) { for (const c of item.colliders) c.dispose(); this.added.delete(id); }
    for (const scene of roadScenes(this.route, plan)) {
      if (this.added.has(scene.id) || progressM < scene.signsFromM - reachM || progressM > scene.endM + reachM) continue;
      const colliders: SceneBody[] = [];
      for (const item of sceneLayout(this.route, scene).items) {
        const half = solidHalfM(item.model)??yielding[item.model.kind]; if (!half) continue; const pose = itemPose(this.route, item);
        colliders.push(new SceneBody(this.physics, this.route, item, { x: pose.x + pose.up[0] * half[1], y: pose.y + pose.up[1] * half[1], z: pose.z + pose.up[2] * half[1] }, { x: half[0], y: half[1], z: half[2] }, pose.headingRad));
      }
      this.added.set(scene.id, { colliders, fromM: scene.signsFromM, toM: scene.endM });
    }
  }
  private readonly sliding:SceneBody[]=[];
  simulate(cars: ReadonlyMap<string,VehicleState>) {
    if(!this.added.size)return;
    const sliding=this.sliding;sliding.length=0;
    let moving=0;
    for(const scene of this.added.values())for(const prop of scene.colliders)if(prop.moving)moving++;
    for(const scene of this.added.values())for(const prop of scene.colliders){
      let near=prop.close(this.physics.state.position);
      if(!near)for(const car of cars.values())if(prop.close(car.position)){near=true;break;}
      if(near&&!prop.moving&&moving<MAX_MOVING){prop.wake();if(prop.moving)moving++;}
      prop.step(near);
      if(prop.sliding)sliding.push(prop);
    }
    // A struck object can travel far beyond all cars. Promote its next
    // neighbours before the solver runs, regardless of layout order.
    if(!sliding.length||moving>=MAX_MOVING)return;
    for(const scene of this.added.values())for(const prop of scene.colliders){
      if(prop.moving||!sliding.some(other=>prop.inReachOf(other)))continue;
      prop.wake();
      if(prop.moving&&++moving>=MAX_MOVING)return;
    }
  }
  get count(): number { let n = 0; for (const item of this.added.values()) n += item.colliders.length; return n; }
  /** Another drive: what was knocked over stands in its place again. */
  clear(): void { for (const item of this.added.values()) for (const c of item.colliders) c.dispose(); forgetProps(this.physics); this.added.clear(); this.checkedM = Infinity; }
}
