import type { Collider } from '@dimforge/rapier3d-compat';
import type { PhysicsWorld } from './physics-world';
import { roadScenes, type RoadScenePlan } from '../world/road-scenes';
import { itemPose, sceneLayout, solidHalfM } from '../world/road-scene-layout';
import type { WorldRoute } from '../world/route';

/** The heavy things at roadworks and crash scenes stop a car: added as the player comes near, taken away behind. */
export class RoadSceneSolids {
  private readonly added = new Map<string, { colliders: Collider[]; fromM: number; toM: number }>(); private key = ''; private checkedM = Infinity;
  constructor(private readonly physics: Pick<PhysicsWorld, 'addFixture' | 'removeFixture'>, private readonly route: WorldRoute) {}
  update(plan: Readonly<RoadScenePlan> | undefined, progressM: number, reachM = 1500): void {
    const key = plan ? `${plan.seed}:${plan.fromM}` : ''; if (key !== this.key) { this.clear(); this.key = key; }
    if (Math.abs(progressM - this.checkedM) < 40) return; this.checkedM = progressM;
    for (const [id, item] of this.added) if (progressM < item.fromM - reachM - 200 || progressM > item.toM + reachM + 200) { for (const c of item.colliders) this.physics.removeFixture(c); this.added.delete(id); }
    for (const scene of roadScenes(this.route, plan)) {
      if (this.added.has(scene.id) || progressM < scene.taperFromM - reachM || progressM > scene.endM + reachM) continue;
      const colliders: Collider[] = [];
      for (const item of sceneLayout(this.route, scene).items) {
        const half = solidHalfM(item.model); if (!half) continue; const pose = itemPose(this.route, item);
        colliders.push(this.physics.addFixture({ x: pose.x + pose.up[0] * half[1], y: pose.y + pose.up[1] * half[1], z: pose.z + pose.up[2] * half[1] }, { x: half[0], y: half[1], z: half[2] }, pose.headingRad));
      }
      this.added.set(scene.id, { colliders, fromM: scene.taperFromM, toM: scene.endM });
    }
  }
  get count(): number { let n = 0; for (const item of this.added.values()) n += item.colliders.length; return n; }
  clear(): void { for (const item of this.added.values()) for (const c of item.colliders) this.physics.removeFixture(c); this.added.clear(); this.checkedM = Infinity; }
}
