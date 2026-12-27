/**
 * The refuelling truck as something to drive into (G06, G28). It follows its own path whatever touches it, and only the player's
 * car meets it: the truck keeps clear of everybody else by itself (src/vehicles/service.ts), and nobody else sees it.
 */
import RAPIER, { type RigidBody, type World } from '@dimforge/rapier3d-compat';
import { getVehicleDefinition, SUPPORT_TRUCK, supportTruckVisible, type Vec3, type VehicleState } from '../vehicles';
import { TRUCK_GROUPS } from './tree-colliders';

/** From just over the road to the top of the tank. */
const BOTTOM_M = .45, TOP_M = 2.9;
/** Farther than this in one step it was put somewhere else and did not drive there. */
const JUMP_M = 3;

export class TruckBody {
  private body: RigidBody | null = null;
  constructor(private readonly world: World, private readonly origin: Vec3) {}
  get present(): boolean { return !!this.body; }
  /** Before each step, after the truck has moved (support-truck.ts). */
  update(state: Readonly<VehicleState>): void {
    const truck = state.service.truck, car = getVehicleDefinition(state.definitionId);
    if (!truck || !supportTruckVisible(state.service)) { this.remove(); return; }
    const dx = state.position.x - truck.x, dz = state.position.z - truck.z, ahead = dx * Math.sin(truck.heading) + dz * Math.cos(truck.heading), beside = Math.abs(dx * Math.cos(truck.heading) - dz * Math.sin(truck.heading));
    const inPath = beside < (SUPPORT_TRUCK.widthM + car.widthM) / 2, reach = (SUPPORT_TRUCK.lengthM + car.lengthM) / 2;
    // It never runs a car down from behind, and never turns solid around one that is in its place already.
    if (inPath && (ahead > reach - .5 && truck.speedMps > state.speedMps || Math.abs(ahead) < reach && !this.body)) { this.remove(); return; }
    const at = { x: truck.x - this.origin.x, y: truck.y - this.origin.y, z: truck.z - this.origin.z }, turn = truck.rotation ?? { x: 0, y: Math.sin(truck.heading / 2), z: 0, w: Math.cos(truck.heading / 2) };
    if (!this.body) {
      this.body = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(at.x, at.y, at.z).setRotation(turn));
      this.world.createCollider(RAPIER.ColliderDesc.cuboid(SUPPORT_TRUCK.widthM / 2 - .06, (TOP_M - BOTTOM_M) / 2, SUPPORT_TRUCK.lengthM / 2 - .05).setTranslation(0, (TOP_M + BOTTOM_M) / 2, 0).setFriction(.3).setRestitution(.05).setCollisionGroups(TRUCK_GROUPS), this.body);
      return;
    }
    const was = this.body.translation();
    if (Math.hypot(at.x - was.x, at.y - was.y, at.z - was.z) > JUMP_M) { this.body.setTranslation(at, true); this.body.setRotation(turn, true); }
    this.body.setNextKinematicTranslation(at); this.body.setNextKinematicRotation(turn);
  }
  remove(): void { if (this.body) { this.world.removeRigidBody(this.body); this.body = null; } }
}
