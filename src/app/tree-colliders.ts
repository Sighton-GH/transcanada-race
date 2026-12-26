/**
 * Solid tree trunks near the player.
 *
 * The streaming installer places each terrain tile's roadside trees once
 * (src/render/roadside-trees.ts placeTileTrees) and hands the solid ones here as trunks; the
 * renderer draws the very same trees. Only trunks within `radiusM` of the player get a Rapier
 * collider: fixed vertical cylinders taken from a pool and recycled as the car moves, so the
 * physics world holds a few hundred static cylinders, never a whole forest.
 *
 * Trunk colliders belong to their own collision group, which the wheel suspension rays skip:
 * a tree is something to hit, never ground to stand on.
 */
import RAPIER, { type Collider, type World } from '@dimforge/rapier3d-compat';
import type { Vec3 } from '../vehicles';

/** A trunk in the route frame: ground point, radius and solid height above the ground, metres. */
export interface SolidTrunk {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radiusM: number;
  readonly heightM: number;
  readonly speciesIndex: number;
}

/** Rapier interaction groups: memberships in the high 16 bits, filter in the low 16 bits. */
export const TREE_COLLISION_GROUPS = 0x0002_ffff;
/** What a car drives on; its steep faces; what stands in the way. */
export const GROUND_GROUPS = 0x0004_ffff, STEEP_GROUPS = 0x0010_ffff, SOLID_GROUPS = 0x0001_ffff;
/** The player's body, which leaves the ground to its rounded floor and its belt (physics-world.ts), and the body of a car on the pavement, where there is no steep ground to meet. */
export const BODY_GROUPS = 0x0001_ffeb, FLOOR_GROUPS = 0x0008_0004, BELT_GROUPS = 0x0008_0010, ON_ROAD_GROUPS = 0x0001_ffef;
/** Wheel rays see the ground and every default collider, but not trees or faces too steep to stand on. */
export const WHEEL_RAY_GROUPS = 0x0001_0005;
/** The trunk collider starts this far below the ground point, so slopes leave no gap under it. */
const BELOW_GROUND_M = 1;
const CELL_M = 32;
const cellKey = (cx: number, cz: number) => (cx + 0x8000) * 0x10000 + (cz + 0x8000);

export interface TreeColliderStats {
  /** Trunks known from the installed tiles. */
  readonly known: number;
  /** Trunk colliders in the physics world now. */
  readonly active: number;
  readonly peakActive: number;
  /** Colliders ever created (the pool size). */
  readonly created: number;
  readonly refreshes: number;
}

export class TreeColliderField {
  private readonly tiles = new Map<string, readonly SolidTrunk[]>();
  private readonly cells = new Map<number, SolidTrunk[]>();
  private readonly active = new Map<SolidTrunk, Collider>();
  private readonly byHandle = new Map<number, SolidTrunk>();
  private readonly pool: Collider[] = [];
  private centre: { x: number; z: number } | null = null;
  private dirty = true;
  private known = 0;
  private peakActive = 0;
  private created = 0;
  private refreshes = 0;

  /**
   * @param radiusM trunks within this horizontal distance of the player are solid.
   * @param refreshM the set is rebuilt after the player moves this far, so every trunk within
   *   radiusM - refreshM of the car is always solid.
   */
  constructor(private readonly world: World, private readonly origin: Readonly<Vec3>, readonly radiusM = 180, readonly refreshM = 20) {}

  /** Trunks of one streamed tile (replaces an earlier list for the same tile). */
  addTile(id: string, trunks: readonly SolidTrunk[]): void {
    this.removeTile(id);
    const list = trunks.filter(t => [t.x, t.y, t.z, t.radiusM, t.heightM].every(Number.isFinite) && t.radiusM > 0 && t.heightM > 0);
    this.tiles.set(id, list);
    for (const trunk of list) {
      const key = cellKey(Math.floor(trunk.x / CELL_M), Math.floor(trunk.z / CELL_M));
      const cell = this.cells.get(key);
      if (cell) cell.push(trunk); else this.cells.set(key, [trunk]);
    }
    this.known += list.length;
    this.dirty = true;
  }

  removeTile(id: string): void {
    const list = this.tiles.get(id);
    if (!list) return;
    this.tiles.delete(id);
    const gone = new Set(list);
    for (const trunk of list) {
      const key = cellKey(Math.floor(trunk.x / CELL_M), Math.floor(trunk.z / CELL_M));
      const cell = this.cells.get(key);
      if (!cell) continue;
      const kept = cell.filter(t => !gone.has(t));
      if (kept.length) this.cells.set(key, kept); else this.cells.delete(key);
    }
    for (const trunk of list) this.release(trunk);
    this.known -= list.length;
    this.dirty = true;
  }

  /** Keeps the trunks around a route-frame point solid; cheap unless the point moved refreshM. */
  update(x: number, z: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    if (!this.dirty && this.centre && Math.hypot(x - this.centre.x, z - this.centre.z) < this.refreshM) return;
    this.centre = { x, z }; this.dirty = false; this.refreshes++;
    const wanted = new Set<SolidTrunk>(), r = this.radiusM, r2 = r * r;
    const x0 = Math.floor((x - r) / CELL_M), x1 = Math.floor((x + r) / CELL_M);
    const z0 = Math.floor((z - r) / CELL_M), z1 = Math.floor((z + r) / CELL_M);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const cell = this.cells.get(cellKey(cx, cz));
      if (!cell) continue;
      for (const trunk of cell) if ((trunk.x - x) ** 2 + (trunk.z - z) ** 2 <= r2) wanted.add(trunk);
    }
    for (const trunk of [...this.active.keys()]) if (!wanted.has(trunk)) this.release(trunk);
    for (const trunk of wanted) if (!this.active.has(trunk)) this.acquire(trunk);
    this.peakActive = Math.max(this.peakActive, this.active.size);
  }

  /** The trunk a collider stands for, if it is a tree. */
  trunkOf(collider: Collider | number): SolidTrunk | undefined {
    return this.byHandle.get(typeof collider === 'number' ? collider : collider.handle);
  }

  /** Called after the physics origin moved by `delta`: keep active trunks where they stand. */
  rebase(): void {
    for (const [trunk, collider] of this.active) collider.setTranslation(this.localCentre(trunk));
  }

  get stats(): TreeColliderStats {
    return { known: this.known, active: this.active.size, peakActive: this.peakActive, created: this.created, refreshes: this.refreshes };
  }

  /** Forget every collider without touching the (already freed) world. */
  dispose(): void {
    this.tiles.clear(); this.cells.clear(); this.active.clear(); this.byHandle.clear(); this.pool.length = 0; this.known = 0;
  }

  private localCentre(trunk: SolidTrunk): Vec3 {
    const half = (trunk.heightM + BELOW_GROUND_M) / 2;
    return { x: trunk.x - this.origin.x, y: trunk.y - BELOW_GROUND_M + half - this.origin.y, z: trunk.z - this.origin.z };
  }

  private acquire(trunk: SolidTrunk): void {
    const half = (trunk.heightM + BELOW_GROUND_M) / 2, at = this.localCentre(trunk);
    let collider = this.pool.pop();
    if (collider) {
      collider.setHalfHeight(half); collider.setRadius(trunk.radiusM);
      collider.setTranslation(at); collider.setEnabled(true);
    } else {
      collider = this.world.createCollider(RAPIER.ColliderDesc.cylinder(half, trunk.radiusM)
        .setTranslation(at.x, at.y, at.z).setFriction(0.6).setRestitution(0.1)
        .setCollisionGroups(TREE_COLLISION_GROUPS));
      this.created++;
    }
    this.active.set(trunk, collider);
    this.byHandle.set(collider.handle, trunk);
  }

  private release(trunk: SolidTrunk): void {
    const collider = this.active.get(trunk);
    if (!collider) return;
    this.active.delete(trunk);
    this.byHandle.delete(collider.handle);
    collider.setEnabled(false);
    this.pool.push(collider);
  }
}
