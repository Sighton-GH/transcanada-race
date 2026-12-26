/**
 * Makes the land beside the road solid near the cars (src/world/solid-land.ts): fixed cylinders and boxes from a pool,
 * switched on around the player and, closer, around the other vehicles, and switched off behind them. A tile arrives with
 * its index by place, so adding one takes no time and no more than a few hundred colliders are ever on.
 *
 * They are in the trees' collision group, which the wheels' rays skip: something to hit, never ground to stand on.
 */
import RAPIER, { type Collider, type World } from '@dimforge/rapier3d-compat';
import { itemsAround, THING_STRIDE, TREE_STRIDE, trunkOf, type SolidLand } from '../world/solid-land';
import type { Vec3 } from '../vehicles';
import { TREE_COLLISION_GROUPS } from './tree-colliders';

/** A vehicle as seen from above, in the route's frame. */
export interface PlanOfCar { readonly x: number; readonly z: number; readonly heading: number; readonly halfLengthM: number; readonly halfWidthM: number }
/** Solid around the player, and around any other vehicle, metres. */
const PLAYER_M = 45, OTHERS_M = 14;
/** The set is made anew when the player has gone this far, or after this many steps (a tenth of a second). */
const REFRESH_M = 8, REFRESH_STEPS = 12;
const BELOW_GROUND_M = 1, THINGS = 2 ** 24, TILE = 2 ** 25;

interface Tile { readonly number: number; readonly forest: Float32Array; readonly forestCount: number; readonly land: SolidLand }
interface Solid { /** In the route's frame. */ readonly at: Vec3; readonly halfHeight: number; readonly halfLength: number; readonly halfWidth: number; readonly turn: number; /** The way up, where it is not y. */ readonly up?: Vec3; /** Of a tree: its kind (FOREST_SPECIES) and its foot. */ readonly tree?: { x: number; y: number; z: number; speciesIndex: number } }
export interface LandSolidStats { readonly tiles: number; readonly active: number; readonly peakActive: number; readonly created: number; readonly refreshes: number }

export class LandSolidField {
  private readonly tiles = new Map<string, Tile>();
  private readonly active = new Map<number, { solid: Solid; collider: Collider }>();
  private readonly trees = new Map<number, NonNullable<Solid['tree']>>();
  private readonly round: Collider[] = [];
  private readonly square: Collider[] = [];
  private readonly wanted = new Set<number>();
  private centre: { x: number; z: number } | null = null;
  private steps = 0;
  private nextTile = 0;
  private peakActive = 0;
  private created = 0;
  private refreshes = 0;
  constructor(private readonly world: World, private readonly origin: Readonly<Vec3>) {}

  addTile(id: string, forest: Float32Array | undefined, land: SolidLand): void {
    this.removeTile(id); const trees = forest ?? new Float32Array(0);
    this.tiles.set(id, { number: this.nextTile++, forest: trees, forestCount: Math.floor(trees.length / TREE_STRIDE), land }); this.centre = null;
  }
  removeTile(id: string): void {
    const tile = this.tiles.get(id); if (!tile) return;
    this.tiles.delete(id); this.centre = null;
    for (const key of [...this.active.keys()]) if (Math.floor(key / TILE) === tile.number) this.release(key);
  }
  /** Call once a step, before `update`: whether the set around the player at this place is due. */
  due(x: number, z: number): boolean {
    if (!this.tiles.size) return false;
    return ++this.steps >= REFRESH_STEPS || !this.centre || Math.hypot(x - this.centre.x, z - this.centre.z) >= REFRESH_M;
  }
  /**
   * Switches on what stands near the vehicles, the player's first, and off what no longer does. What a vehicle already
   * stands in (a save from before it was solid) lets it go first, instead of throwing it out.
   */
  update(cars: readonly PlanOfCar[]): void {
    const player = cars[0]; if (!player || !Number.isFinite(player.x) || !Number.isFinite(player.z)) return;
    this.centre = { x: player.x, z: player.z }; this.steps = 0; this.refreshes++;
    const { wanted } = this; wanted.clear();
    cars.forEach((car, n) => {
      const reach = n ? OTHERS_M + car.halfLengthM : PLAYER_M;
      for (const tile of this.tiles.values()) {
        const first = tile.number * TILE;
        itemsAround(tile.land.treeCells, car.x, car.z, reach, i => { const list = i < tile.forestCount ? tile.forest : tile.land.close, at = (i < tile.forestCount ? i : i - tile.forestCount) * TREE_STRIDE; if ((list[at]! - car.x) ** 2 + (list[at + 2]! - car.z) ** 2 <= reach * reach) wanted.add(first + i); });
        itemsAround(tile.land.thingCells, car.x, car.z, reach, i => { wanted.add(first + THINGS + i); });
      }
    });
    for (const key of this.active.keys()) if (!wanted.has(key)) this.release(key);
    let numbers: Map<number, Tile> | null = null;
    for (const key of wanted) {
      if (this.active.has(key)) continue;
      numbers ??= new Map([...this.tiles.values()].map(tile => [tile.number, tile]));
      const solid = this.read(numbers.get(Math.floor(key / TILE))!, key % TILE);
      if (solid && !cars.some(car => standsIn(car, solid))) this.acquire(key, solid);
    }
    this.peakActive = Math.max(this.peakActive, this.active.size);
  }
  /** The tree a collider stands for, if it is one. */
  treeOf(handle: number): Solid['tree'] { return this.trees.get(handle); }
  /** After the physics origin moved: what is on stays where it stands. */
  rebase(): void { for (const { solid, collider } of this.active.values()) collider.setTranslation(this.local(solid)); }
  get stats(): LandSolidStats { return { tiles: this.tiles.size, active: this.active.size, peakActive: this.peakActive, created: this.created, refreshes: this.refreshes }; }
  /** Forgets every collider without touching the (already freed) world. */
  dispose(): void { this.tiles.clear(); this.active.clear(); this.trees.clear(); this.round.length = this.square.length = 0; }

  private read(tile: Tile, item: number): Solid | null {
    if (item >= THINGS) {
      const list = tile.land.things, at = (item - THINGS) * THING_STRIDE, up = list[at + 5]!, down = list[at + 6]!, middle = (up - down) / 2, lean = tile.land.up;
      return { at: { x: list[at]! + (lean?.x ?? 0) * middle, y: list[at + 1]! + (lean?.y ?? 1) * middle, z: list[at + 2]! + (lean?.z ?? 0) * middle }, halfHeight: (up + down) / 2, halfLength: list[at + 3]!, halfWidth: list[at + 4]!, turn: list[at + 7]!, up: lean };
    }
    const inForest = item < tile.forestCount, list = inForest ? tile.forest : tile.land.close, i = inForest ? item : item - tile.forestCount, trunk = trunkOf(list, i); if (!trunk) return null;
    const x = list[i * TREE_STRIDE]!, y = list[i * TREE_STRIDE + 1]!, z = list[i * TREE_STRIDE + 2]!;
    return { at: { x, y: y + (trunk.upM - BELOW_GROUND_M) / 2, z }, halfHeight: (trunk.upM + BELOW_GROUND_M) / 2, halfLength: 0, halfWidth: trunk.radiusM, turn: 0, tree: { x, y, z, speciesIndex: trunk.species } };
  }
  private local({ at }: Solid): Vec3 { return { x: at.x - this.origin.x, y: at.y - this.origin.y, z: at.z - this.origin.z }; }
  private acquire(key: number, solid: Solid): void {
    const round = !solid.halfLength, at = this.local(solid), turn = turnOf(solid);
    let collider = (round ? this.round : this.square).pop();
    if (collider) {
      if (round) { collider.setHalfHeight(solid.halfHeight); collider.setRadius(solid.halfWidth); } else collider.setHalfExtents({ x: solid.halfLength, y: solid.halfHeight, z: solid.halfWidth });
      collider.setTranslation(at); collider.setRotation(turn); collider.setEnabled(true);
    } else {
      const desc = round ? RAPIER.ColliderDesc.cylinder(solid.halfHeight, solid.halfWidth) : RAPIER.ColliderDesc.cuboid(solid.halfLength, solid.halfHeight, solid.halfWidth);
      collider = this.world.createCollider(desc.setTranslation(at.x, at.y, at.z).setRotation(turn).setFriction(.55).setRestitution(.08).setCollisionGroups(TREE_COLLISION_GROUPS)); this.created++;
    }
    this.active.set(key, { solid, collider }); if (solid.tree) this.trees.set(collider.handle, solid.tree);
  }
  private release(key: number): void {
    const entry = this.active.get(key); if (!entry) return;
    this.active.delete(key); this.trees.delete(entry.collider.handle); entry.collider.setEnabled(false); (entry.solid.halfLength ? this.square : this.round).push(entry.collider);
  }
}

/** Turned about y, then leaned from y to its own way up. */
function turnOf({ turn, up }: Solid): { x: number; y: number; z: number; w: number } {
  const s = Math.sin(-turn / 2), c = Math.cos(turn / 2); if (!up) return { x: 0, y: s, z: 0, w: c };
  const w = 1 + up.y, n = Math.hypot(up.z, up.x, w), x = up.z / n, z = -up.x / n;
  return { x: x * c - z * s, y: w / n * s, z: x * s + z * c, w: w / n * c };
}

/** Whether a vehicle's body and a solid lie over each other, seen from above. */
export function standsIn(car: PlanOfCar, solid: { readonly at: Readonly<Vec3>; readonly halfLength: number; readonly halfWidth: number; readonly turn: number }): boolean {
  const dx = solid.at.x - car.x, dz = solid.at.z - car.z, long = solid.halfLength || solid.halfWidth, far = Math.hypot(car.halfLengthM, car.halfWidthM) + Math.hypot(long, solid.halfWidth);
  if (dx * dx + dz * dz > far * far) return false;
  // Along and across the car, then along and across the solid: apart on any one of them is apart.
  const fx = Math.sin(car.heading), fz = Math.cos(car.heading), ux = Math.cos(solid.turn), uz = Math.sin(solid.turn), a = Math.abs(fx * ux + fz * uz), b = Math.abs(fx * uz - fz * ux);
  if (!solid.halfLength) return Math.abs(dx * fx + dz * fz) < car.halfLengthM + long && Math.abs(dx * fz - dz * fx) < car.halfWidthM + long;
  return Math.abs(dx * fx + dz * fz) < car.halfLengthM + long * a + solid.halfWidth * b && Math.abs(dx * fz - dz * fx) < car.halfWidthM + long * b + solid.halfWidth * a
    && Math.abs(dx * ux + dz * uz) < long + car.halfLengthM * a + car.halfWidthM * b && Math.abs(dx * uz - dz * ux) < solid.halfWidth + car.halfLengthM * b + car.halfWidthM * a;
}
