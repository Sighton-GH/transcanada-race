import {postBends} from '../world/roadside-damage';
import {restingAngle} from './tree-landing';
import { changedTrees, afterTree, falls, type Fall, type BreakableTree } from '../world/tree-fall';
import { getVehicleDefinition, type VehicleState } from '../vehicles';
import type { RigidBody } from '@dimforge/rapier3d-compat';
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
export interface SolidTrunk extends BreakableTree {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radiusM: number;
  readonly heightM: number;
  readonly speciesIndex: number;
}

/** Rapier interaction groups: memberships in the high 16 bits, filter in the low 16 bits. */
export const TREE_COLLISION_GROUPS = 0x0002_ffff;
/** Wheel rays see every default collider but not trees. */
export const WHEEL_RAY_GROUPS = 0x0001_0001;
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

  /** Include planted trunks before their near colliders are promoted. */
  nearTrunk(x:number,z:number,r:number){
    for(let i=Math.floor((x-r-2)/CELL_M);i<=Math.floor((x+r+2)/CELL_M);i++)
      for(let j=Math.floor((z-r-2)/CELL_M);j<=Math.floor((z+r+2)/CELL_M);j++)
        if(this.cells.get(cellKey(i,j))?.some(t=>Math.hypot(t.x-x,t.z-z)<r+t.radiusM))return true;
    return false;
  }
  readonly down = new Map<SolidTrunk,Fall>();

  /** Swept front of the chassis, restricted to the cells beside it. Remove
   * the vertical cylinder before the solver can also charge a wall impact. */
  strike(car:VehicleState,body:RigidBody,dt:number){
    if(!this.active.size||car.speedMps<1)return;
    const def=getVehicleDefinition(car.definitionId),v=body.linvel(),speed=Math.hypot(v.x,v.z);
    if(speed<1)return;
    const c=Math.cos(car.heading),s=Math.sin(car.heading),{x,y,z}=car.position;
    for(let i=Math.floor((x-6)/CELL_M);i<=Math.floor((x+6)/CELL_M);i++)
      for(let j=Math.floor((z-6)/CELL_M);j<=Math.floor((z+6)/CELL_M);j++){
        const list=this.cells.get(cellKey(i,j));if(!list)continue;
        for(const tree of list){
          const dx=tree.x-x,dz=tree.z-z,front=dx*s+dz*c,side=Math.abs(dx*c-dz*s);
          if(front<0||front>def.lengthM*.46+tree.radiusM+speed*dt||side>def.widthM*.455+tree.radiusM||
            y<tree.y||y>tree.y+tree.heightM+1||!this.active.has(tree)||this.down.has(tree))continue;
          const left=afterTree(tree,def.massKg,speed);if(left===null)continue;
          this.active.get(tree)!.setEnabled(false);
          const fall={dx:v.x/speed,dz:v.z/speed,seconds:0,angle:0};
          this.down.set(tree,fall);falls.set(tree.source??tree,fall);
          body.setLinvel({x:fall.dx*left,y:v.y,z:fall.dz*left},true);
          return {tree,deltaVMps:speed-left};
        }
      }
  }
  advance(dt:number,ground?:Parameters<typeof restingAngle>[2],sweep?:(t:SolidTrunk,f:Fall)=>void){
    for(const [tree,f] of this.down){
      const rest=f.rest??=ground?restingAngle(tree,f,ground):Math.PI/2;
      if(f.angle>=rest)continue;
      const h=tree.fullHeightM??tree.heightM;
      changedTrees();f.seconds+=dt;f.angle=rest*Math.min(1,f.seconds/Math.sqrt(h/9.81))**1.65;
      postBends.get(tree)?.(f);sweep?.(tree,f);
      if(f.angle>=rest)this.land(tree,f);
    }
  }
  private land(tree:SolidTrunk,f:Fall){
    const collider=this.active.get(tree);if(!collider)return;
    const half=(tree.fullHeightM??tree.heightM)*.38;
    collider.setHalfHeight(half);collider.setRotation({x:f.dz*Math.sin(f.angle/2),y:0,z:-f.dx*Math.sin(f.angle/2),w:Math.cos(f.angle/2)});
    collider.setTranslation({x:tree.x+half*f.dx*Math.sin(f.angle)-this.origin.x,y:tree.y+tree.radiusM+half*Math.cos(f.angle)-this.origin.y,z:tree.z+half*f.dz*Math.sin(f.angle)-this.origin.z});
    collider.setEnabled(true);
  }

  /** Called after the physics origin moved by `delta`: keep active trunks where they stand. */
  rebase(): void {
    for (const [trunk, collider] of this.active) {
      const f=this.down.get(trunk);
      if(f && f.angle>=(f.rest??Math.PI/2))this.land(trunk,f);else collider.setTranslation(this.localCentre(trunk));
    }
  }

  get stats(): TreeColliderStats {
    return { known: this.known, active: this.active.size, peakActive: this.peakActive, created: this.created, refreshes: this.refreshes };
  }

  /** Forget every collider without touching the (already freed) world. */
  dispose(): void {
    for(const tree of this.down.keys())falls.delete(tree.source??tree);this.down.clear();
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
    if(this.down.delete(trunk)){
      postBends.get(trunk)?.();
      changedTrees();falls.delete(trunk.source??trunk);collider.setRotation({x:0,y:0,z:0,w:1});
    }
    this.active.delete(trunk);
    this.byHandle.delete(collider.handle);
    collider.setEnabled(false);
    this.pool.push(collider);
  }
}
