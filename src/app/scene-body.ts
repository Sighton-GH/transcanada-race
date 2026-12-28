import { ColliderDesc, RigidBodyDesc, type Collider, type RigidBody } from '@dimforge/rapier3d-compat';
import type { PhysicsWorld } from './physics-world';
import { PROP_FIXTURE_GROUPS, PROP_LOOSE_GROUPS, PROP_RESTING_GROUPS, PROP_SLIDING_GROUPS } from './tree-colliders';
import type { SceneItem } from '../world/road-scene-layout';
import { debris, displaced, sceneMass, turnedBy } from '../world/scene-impact';
import type { WorldRoute } from '../world/route';
import type { Vec3 } from '../vehicles';

interface Turn { x: number; y: number; z: number; w: number }
/** Where a struck thing was when its piece of road was last taken away, and how it moved: it is there again when the road comes back in the same drive. */
export interface Kept { at: Vec3; turn: Turn; crush: number; velocity?: Vec3; spin?: Vec3 }
/** By whoever put the things there. */
const kept = new WeakMap<object, Map<string, Kept>>();
export const forgetProps = (owner: object): void => void kept.delete(owner);
/** For things that are not part of a scene: who remembers them, their weight, and who hears of each blow (the change of speed, in the thing's own frame). */
export interface SceneBodyOptions { readonly owner: object; readonly massKg: number; blow(change: Vec3): void }
const turnBack = (q: Turn, v: Vec3): Vec3 => {
  // By the inverse of a unit quaternion.
  const x = -q.x, y = -q.y, z = -q.z, tx = 2 * (y * v.z - z * v.y), ty = 2 * (z * v.x - x * v.z), tz = 2 * (x * v.y - y * v.x);
  return { x: v.x + q.w * tx + y * tz - z * ty, y: v.y + q.w * ty + z * tx - x * tz, z: v.z + q.w * tz + x * ty - y * tx };
};

/** So many struck things move at once; they come to rest within seconds and make room for others. */
export const MAX_MOVING = 64;
/** How far an untouched prop's box goes on below the road. */
const BELOW_ROAD_M = 2;
/** From this weight on a thing only slides and turns: no car throws an excavator over. */
const HEAVY_KG = 8000;
/** Where a car's nose meets a thing, over the road. */
const BUMPER_M = .45;
const STILL_MPS = .08, VEHICLES: ReadonlySet<string> = new Set(['police', 'work-pickup', 'car', 'ambulance', 'fire-engine', 'tow-truck', 'crashed-truck', 'crash-truck', 'dump-truck']);
const about = (angle: number): Turn => ({ x: 0, y: Math.sin(angle / 2), z: 0, w: Math.cos(angle / 2) });

/**
 * One thing at a roadworks or crash scene. Untouched it is a fixture. Just before a car or another thing meets it, it becomes a body of its
 * weight that rests in place; from the first blow on it is a body like any other: it slides, tumbles, falls and lies on the ground, against
 * walls, cars and other things.
 */
export class SceneBody {
  private fixed?: Collider;
  private body?: RigidBody;
  private readonly key: string;
  private readonly mass: number;
  private readonly start: Vec3;
  private readonly heading: number;
  private turn: Turn;
  private crush = 0;
  private slow = 0;
  private speed = 0;
  private velocity: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly owner: object;
  /** Struck: no longer held to its place on the road. */
  private loose = false;
  constructor(private readonly physics: PhysicsWorld, private readonly route: WorldRoute, private readonly item: SceneItem, readonly at: Vec3, private readonly half: Vec3, heading: number, private readonly options?: SceneBodyOptions) {
    this.owner = options?.owner ?? physics; this.start = { ...at }; this.heading = heading; this.turn = about(heading); this.mass = options?.massKg ?? sceneMass(item.model); this.key = `${item.s}/${item.seed}/${item.model.kind}`;
    const before = kept.get(this.owner)?.get(this.key);
    if (before) { Object.assign(this.at, before.at); this.turn = before.turn; this.crush = before.crush; this.loose = this.mass < HEAVY_KG; this.show(); } else displaced.delete(item);
    this.park();
    if (before?.velocity && before.spin) { this.wake(); this.body?.setLinvel(before.velocity, true); this.body?.setAngvel(before.spin, true); }
  }
  get moving(): boolean { return !!this.body; }
  /** Its middle and its turn now. */
  get pose(): { readonly at: Vec3; readonly turn: Readonly<Turn>; readonly loose: boolean } { return { at: this.at, turn: this.turn, loose: this.loose }; }
  get sliding(): boolean { return this.speed >= STILL_MPS; }
  inReachOf(other: SceneBody): boolean {
    const span = Math.hypot(this.half.x, this.half.z) + Math.hypot(other.half.x, other.half.z);
    // Two ticks of closing distance, including a possible 430 km/h strike.
    return Math.abs(this.at.y - other.at.y) < this.half.y + other.half.y + 1 && Math.hypot(this.at.x - other.at.x, this.at.z - other.at.z) < span + Math.max(2, other.speed / 60);
  }
  close(p: Vec3): boolean { return Math.abs(p.y - this.at.y) < 5 && (p.x - this.at.x) ** 2 + (p.z - this.at.z) ** 2 < (5 + this.half.z) ** 2; }

  private park(): void {
    this.fixed = this.physics.addFixture(this.at, this.half, this.heading);
    if (this.loose) this.fixed.setRotation(this.turn);
    this.fixed.setCollisionGroups(PROP_FIXTURE_GROUPS);
  }
  wake(): void {
    if (!this.fixed || !this.mass) return;
    const { world, origin } = this.physics, h = this.half, resting = !this.loose;
    this.physics.removeFixture(this.fixed); this.fixed = undefined;
    // Air slows a cone far more than a car, and tracks dig in.
    const body = this.body = world.createRigidBody(RigidBodyDesc.dynamic().setTranslation(this.at.x - origin.x, this.at.y - origin.y, this.at.z - origin.z).setRotation(this.turn)
      .enabledTranslations(true, !resting, true).enabledRotations(!resting, true, !resting).setGravityScale(resting ? 0 : 1).setCcdEnabled(true)
      .setLinearDamping(this.mass >= HEAVY_KG ? 5 : this.mass < 100 ? 1.2 : this.mass < 1000 ? .5 : .05).setAngularDamping(this.mass >= HEAVY_KG ? 2 : .4).setSleeping(true));
    // Untouched, the box reaches into the ground, where nothing else meets it. A fast car can be more than a metre inside before the
    // engine answers, and a box no deeper than that pushed the car down into the road, where it stopped dead from 350 km/h.
    const deep = resting ? BELOW_ROAD_M : 0, box = world.createCollider(ColliderDesc.cuboid(h.x, h.y + deep / 2, h.z).setTranslation(0, -deep / 2, 0).setMass(this.mass)
      .setCollisionGroups(resting ? PROP_RESTING_GROUPS : PROP_LOOSE_GROUPS).setFriction(.5).setRestitution(.05), body);
    if (VEHICLES.has(this.item.model.kind)) this.physics.sceneVehicles.set(box.handle, (this.item.model.kind === 'police' ? 'police-' : '') + 'scene-' + this.item.seed);
  }
  /** The first blow has given it its speed: from now on it falls and tumbles as it will. It was met low, so what is tall turns over the car's nose, and what is light flies up. */
  private release(body: RigidBody): void {
    this.loose = true; const v = body.linvel(), box = body.collider(0), h = this.half, speed = Math.hypot(v.x, v.z);
    box.setHalfExtents(h); box.setTranslationWrtParent({ x: 0, y: 0, z: 0 }); box.setMass(this.mass); box.setCollisionGroups(PROP_LOOSE_GROUPS);
    body.setEnabledTranslations(true, true, true, true); body.setEnabledRotations(true, true, true, true); body.setGravityScale(1, true);
    const lever = h.y - Math.min(BUMPER_M, h.y * .7), spin = Math.min(14 / Math.max(1, speed), lever * 3 / (h.y * h.y + Math.min(h.x, h.z) ** 2)) * (this.mass < 100 ? 1 : .5), w = body.angvel();
    body.setLinvel({ x: v.x, y: this.mass < 100 ? Math.min(5, speed * .13) : 0, z: v.z }, true); body.setAngvel({ x: w.x - v.z * spin, y: w.y, z: w.z + v.x * spin }, true);
  }
  private removeBody(body: RigidBody): void { this.physics.sceneVehicles.delete(body.collider(0).handle); this.physics.world.removeRigidBody(body); this.body = undefined; }

  step(near: boolean): void {
    const b = this.body; if (!b) return;
    if (b.isSleeping()) { this.speed = 0; if (!near && ++this.slow > 30) { this.removeBody(b); this.park(); } return; }
    const v = b.linvel(), was = this.velocity, before = this.speed, speed = this.speed = Math.hypot(v.x, v.y, v.z), heavy = this.mass >= HEAVY_KG;
    this.velocity = v; if (this.options && Math.hypot(v.x - was.x, v.y - was.y, v.z - was.z) > .8) this.options.blow(turnBack(b.rotation(), { x: v.x - was.x, y: v.y - was.y, z: v.z - was.z }));
    if (!this.loose) {
      if (heavy && speed >= STILL_MPS !== before >= STILL_MPS) b.collider(0).setCollisionGroups(speed >= STILL_MPS ? PROP_SLIDING_GROUPS : PROP_RESTING_GROUPS);
      if (speed < STILL_MPS && Math.abs(b.angvel().y) < .04) { if (!near && ++this.slow > 30) { this.removeBody(b); this.park(); } return; }
      if (!heavy) { this.release(b); this.velocity = b.linvel(); }
    }
    this.slow = 0;
    const { origin } = this.physics, pos = b.translation(), p = this.route.project(pos.x + origin.x, pos.z + origin.z, this.item.s, 180); this.turn = b.rotation();
    this.at.x = pos.x + origin.x; this.at.z = pos.z + origin.z;
    if (heavy) { this.at.y = this.start.y + p.sample.y - this.route.sample(this.item.s).y; b.setTranslation({ x: pos.x, y: this.at.y - origin.y, z: pos.z }, false); } else this.at.y = pos.y + origin.y;
    // Past the edge of the loaded ground nothing would hold it.
    if (this.physics.belowStreamedFloor(this.at.y)) { this.removeBody(b); this.park(); }
    if (this.mass > 750) this.crush = Math.max(this.crush, Math.min(.38, (speed - before) / (heavy ? 45 : 30)));
    this.show(); this.keep();
    if (this.mass < 100) return;
    let obstacles = debris.get(this.route); if (!obstacles) debris.set(this.route, obstacles = new Map());
    const angle = 2 * Math.atan2(this.turn.y, this.turn.w) - p.sample.heading, s = Math.abs(Math.sin(angle)), c = Math.abs(Math.cos(angle));
    obstacles.set(this.item, { id: `debris-${this.item.seed}`, progressM: p.chainage, laneOffsetM: p.lateral, direction: 1, speedMps: 0, widthM: 2 * (this.half.x * c + this.half.z * s), lengthM: 2 * (this.half.x * s + this.half.z * c), standOffM: 3 });
  }
  /** Tells the picture where it is. */
  private show(): void {
    displaced.set(this.item, { x: this.at.x - this.start.x, y: this.at.y - this.start.y, z: this.at.z - this.start.z, middle: this.half.y, crush: this.crush, turn: turnedBy(this.turn, this.heading) });
  }
  private keep(motion?: Pick<Kept, 'velocity' | 'spin'>): void {
    let all = kept.get(this.owner); if (!all) kept.set(this.owner, all = new Map());
    const { x, y, z, w } = this.turn; // Plain values: a save takes nothing of the engine's own.
    all.set(this.key, { at: { ...this.at }, turn: { x, y, z, w }, crush: this.crush, ...motion });
  }
  dispose(): void {
    if (this.body && this.loose) { const b = this.body, still = b.isSleeping(); this.step(true); if (this.body) this.keep(still ? undefined : { velocity: { ...b.linvel() }, spin: { ...b.angvel() } }); }
    if (this.fixed) this.physics.removeFixture(this.fixed);
    if (this.body) this.removeBody(this.body);
    debris.get(this.route)?.delete(this.item);
  }
}
export const savedProps=(physics:PhysicsWorld)=>[...(kept.get(physics)??new Map<string,Kept>())];
export function restoreProps(physics:PhysicsWorld,items:[string,Kept][]){kept.set(physics,new Map(items))}
