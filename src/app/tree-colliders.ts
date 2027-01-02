import {keepFalls} from '../race/surroundings';
import {frameSupports,postBends,standWiresAgain} from '../world/roadside-damage';
import { fallOn, fell, layDown, meetsTrunk, type InTheWay, type restingAngle } from './tree-landing';
import { changedTrees, falls, fallHasPlace, fallPlaceDistance, FALL_POSITION_TOLERANCE_M, TREE_COLLIDER_RADIUS_M, TREE_COLLIDER_REFRESH_M, type Fall, type BreakableTree } from '../world/tree-fall';
import type { VehicleState } from '../vehicles';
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

/**
 * Barriers, buildings and girders are thin walls, solid from both sides and drawn with both windings. Without these flags a car that slid
 * along one caught the joint between two of its pieces, lost a third of its speed there and was thrown round. Each face counts once
 * (or every joint has four faces and looks like a corner), and a contact at a joint is turned to the way the wall faces.
 */
export const SMOOTH_WALL = RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES_TWO_SIDED | RAPIER.TriMeshFlags.DELETE_DUPLICATE_TRIANGLES | RAPIER.TriMeshFlags.DELETE_DEGENERATE_TRIANGLES;
/** Rapier interaction groups: memberships in the high 16 bits, filter in the low 16 bits. */
export const TREE_COLLISION_GROUPS = 0x0002_ffff;
/** What a car drives on; its steep faces; what stands in the way. */
export const GROUND_GROUPS = 0x0004_ffff, STEEP_GROUPS = 0x0010_ffff, SOLID_GROUPS = 0x0001_ffff;
/** The player's body, which leaves the ground to its rounded floor and its belt (physics-world.ts), and the body of a car on the pavement, where there is no steep ground to meet. */
export const BODY_GROUPS = 0x0181_ffeb, FLOOR_GROUPS = 0x0008_0004, BELT_GROUPS = 0x0008_0010, ON_ROAD_GROUPS = 0x0081_ffef;
/** Any other part of a car: solid like a wall, and besides that a car, the only thing that parked props give way to. */
export const CAR_GROUPS = 0x0081_ffff;
/** The same part of the player's car, and the refuelling truck, which only the player's car can touch (truck-body.ts). */
export const PLAYER_CAR_GROUPS = 0x0181_ffff, TRUCK_GROUPS = 0x0200_0100;
/** What lies on the road in roadworks and crash scenes. It rests on no ground of its own (scene-body.ts holds it to the road), and untouched props may overlap: only a car or a sliding one moves them. A fixture is seen by the wheels too, until it moves. */
export const PROP_RESTING_GROUPS = 0x0020_00c0, PROP_SLIDING_GROUPS = 0x0040_00e0, PROP_FIXTURE_GROUPS = 0x0021_00c1;
/** The same once it was struck: a body like any other, on the ground and against everything. */
export const PROP_LOOSE_GROUPS = 0x0040_ffff;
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
  constructor(private readonly world: World, private readonly origin: Readonly<Vec3>, readonly radiusM = TREE_COLLIDER_RADIUS_M, readonly refreshM = TREE_COLLIDER_REFRESH_M) {}

  /** What was knocked down on tiles that are gone: it lies there again when they come back in the same drive. */
  private readonly savedFalls=new Map<string,Map<number,Fall>>();
  /** Trunks of one streamed tile (replaces an earlier list for the same tile). */
  addTile(id: string, trunks: readonly SolidTrunk[]): void {
    this.removeTile(id);
    const list = trunks.filter(t => [t.x, t.y, t.z, t.radiusM, t.heightM].every(Number.isFinite) && t.radiusM > 0 && t.heightM > 0);
    this.tiles.set(id, list);
    this.readFalls(id);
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
    const saved=new Map<number,Fall>();
    list.forEach((t,i)=>{const f=this.down.get(t);if(!f)return;saved.set(i,f);this.down.delete(t);falls.delete(t.source??t);});
    if(saved.size){this.savedFalls.set(id,saved);changedTrees();}else this.savedFalls.delete(id);
    for (const trunk of list) {
      const key = cellKey(Math.floor(trunk.x / CELL_M), Math.floor(trunk.z / CELL_M));
      const cell = this.cells.get(key);
      if (!cell) continue;
      const kept = cell.filter(t => !gone.has(t));
      if (kept.length) this.cells.set(key, kept); else this.cells.delete(key);
    }
    for (const trunk of list) {
      this.restorePost(trunk);
      this.remotePosts.delete(trunk);
      this.release(trunk);
    }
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

  // A simulated driver can be outside the player's trunk field. Promote
  // only the poles beside those cars, including at walking speed, so a
  // strike that cannot break one still meets its actual Rapier collider.
  private readonly remotePosts = new Set<SolidTrunk>();
  private readonly requiredPosts = new Set<SolidTrunk>();
  updateAgentPosts(agents: Iterable<{state:VehicleState; coasting?:boolean}>): void {
    const centre = this.centre;
    if (!centre) return;
    const radius = 9, wanted = this.requiredPosts;
    wanted.clear();
    for (const actor of agents) {
      if (actor.coasting) continue;
      const {x,z} = actor.state.position;
      if ((x-centre.x)**2 + (z-centre.z)**2 < (this.radiusM-radius)**2) continue;
      for (let i=Math.floor((x-radius)/CELL_M);i<=Math.floor((x+radius)/CELL_M);i++)
        for (let j=Math.floor((z-radius)/CELL_M);j<=Math.floor((z+radius)/CELL_M);j++) {
          const list=this.cells.get(cellKey(i,j));
          if (!list) continue;
          for (const t of list) {
            if ((t.x-x)**2+(t.z-z)**2>radius**2 || !postBends.has(t)) continue;
            if ((t.x-centre.x)**2+(t.z-centre.z)**2>this.radiusM**2) wanted.add(t);
          }
        }
    }
    for (const t of this.remotePosts) if (!wanted.has(t)) {
      if ((t.x-centre.x)**2+(t.z-centre.z)**2>this.radiusM**2) this.release(t);
      this.remotePosts.delete(t);
    }
    for (const t of wanted) {
      if (!this.active.has(t)) this.acquire(t);
      this.remotePosts.add(t);
    }
    this.peakActive=Math.max(this.peakActive,this.active.size);
  }

  /** The trunk a collider stands for, if it is a tree. */
  trunkOf(collider: Collider | number): SolidTrunk | undefined {
    return this.byHandle.get(typeof collider === 'number' ? collider : collider.handle);
  }

  /** Include planted trunks before their near colliders are promoted. */
  nearTrunk(x:number,z:number,r:number){
    for(let i=Math.floor((x-r-2)/CELL_M);i<=Math.floor((x+r+2)/CELL_M);i++)
      for(let j=Math.floor((z-r-2)/CELL_M);j<=Math.floor((z+r+2)/CELL_M);j++)
        if(this.cells.get(cellKey(i,j))?.some(t=>!this.broken.has(t)&&Math.hypot(t.x-x,t.z-z)<r+t.radiusM))return true;
    return false;
  }
  private readonly broken=new Set<SolidTrunk>();
  private restorePost(t:SolidTrunk){
    if(!this.broken.delete(t))return;
    if(this.down.delete(t))postBends.get(t)?.();
    this.active.get(t)?.setEnabled(true);
  }
  /** Everything that was knocked down stands again, also on tiles that are away: a new drive, or one taken up from a save. */
  saveFalls(eye:{x:number;z:number}){
    const out:import('../race/surroundings').Fallen[]=[];
    for(const [id,list] of this.savedFalls)if(!this.tiles.has(id))for(const [i,f] of list)out.push([id,i,f]);
    for(const [id,list] of this.tiles) {
      if(!this.down.size)break;
      for(const [t,f] of this.down){const i=list.indexOf(t);if(i>=0)out.push([id,i,f]);}
    }
    return keepFalls(out,eye);
  }
  restoreFalls(records:import('../race/surroundings').Fallen[]){
    for(const [id,i,f] of records){
      let list=this.savedFalls.get(id);
      if(!list)this.savedFalls.set(id,list=new Map());
      list.set(i,f);
    }
    for(const id of this.tiles.keys())this.readFalls(id);
  }
  private readFalls(id:string){
    const list=this.tiles.get(id)!;
    const saved=this.savedFalls.get(id);
    if(saved)changedTrees();
    if(saved)for(const [i,f] of saved){
      let t:SolidTrunk|undefined=list[i];
      if(fallHasPlace(f)&&(!t||fallPlaceDistance(f,t)>FALL_POSITION_TOLERANCE_M)){
        let best=FALL_POSITION_TOLERANCE_M; t=undefined;
        for(const candidate of list){const distance=fallPlaceDistance(f,candidate);if(distance<best){best=distance;t=candidate;}}
      }
      if(!t)continue;
      this.down.set(t,f);
      if(postBends.has(t)){
        for(const other of frameSupports.get(t)??[t]){this.broken.add(other);this.active.get(other)?.setEnabled(false);}
        postBends.get(t)?.(f);
      }else{
        falls.set(t.source??t,f);
        if(f.angle>=(f.rest??Math.PI/2))this.land(t,f);
        else this.active.get(t)?.setEnabled(false);
      }
    }
  }
  standAgain(){
    for(const t of this.broken)this.restorePost(t);
    for(const t of this.down.keys()){falls.delete(t.source??t);this.active.get(t)?.setHalfHeight((t.heightM+BELOW_GROUND_M)/2);}
    this.down.clear();this.savedFalls.clear();standWiresAgain();this.dirty=true;changedTrees();
    for(const [trunk,collider] of this.active){collider.setEnabled(true);collider.setRotation({x:0,y:0,z:0,w:1});collider.setTranslation(this.localCentre(trunk));}
  }
  readonly down = new Map<SolidTrunk,Fall>();

  /** Swept front of the chassis, restricted to the cells beside it. Remove
   * the vertical cylinder before the solver can also charge a wall impact. */
  strike(car:VehicleState,body:RigidBody,dt:number){
    if(!this.active.size||car.speedMps<1)return;
    const v=body.linvel(),speed=Math.hypot(v.x,v.z),{x,z}=car.position;
    if(speed<1)return;
    let impact:ReturnType<typeof fell>;
    for(let i=Math.floor((x-6)/CELL_M);i<=Math.floor((x+6)/CELL_M);i++)
      for(let j=Math.floor((z-6)/CELL_M);j<=Math.floor((z+6)/CELL_M);j++){
        const list=this.cells.get(cellKey(i,j));if(!list)continue;
        for(const tree of list){
          if(!meetsTrunk(car,speed,dt,tree)||!this.active.has(tree)||this.down.has(tree)||this.broken.has(tree))continue;
          const hit=fell(car,body,tree);if(!hit)continue;
          if(postBends.has(tree)){
            for(const support of frameSupports.get(tree)??[tree]){
              this.broken.add(support);
              this.active.get(support)?.setEnabled(false);
            }
            hit.fall.atX=tree.x;hit.fall.atZ=tree.z;this.down.set(tree,hit.fall);
          }else{
            this.active.get(tree)!.setEnabled(false);
            hit.fall.atX=tree.x;hit.fall.atZ=tree.z;this.down.set(tree,hit.fall);falls.set(tree.source??tree,hit.fall);
          }
          // A bumper can meet two adjacent posts on the same tick. Leave
          // neither as a second, rigid impact for the contact solver.
          if(impact){impact.deltaVMps+=hit.deltaVMps;impact.harmMps+=hit.harmMps;}else impact=hit;
        }
      }
    return impact;
  }
  advance(dt:number,ground?:Parameters<typeof restingAngle>[2],sweep?:(t:SolidTrunk,f:Fall)=>void,inTheWay?:InTheWay){
    for(const [tree,f] of this.down){
      if(!fallOn(tree,f,dt,ground,inTheWay))continue;
      if(this.broken.has(tree)){postBends.get(tree)?.(f);continue;}
      sweep?.(tree,f);
      if(f.angle>=f.rest!)this.land(tree,f);
    }
  }
  private land(tree:SolidTrunk,f:Fall){const collider=this.active.get(tree);if(collider)layDown(collider,tree,f,this.origin);}

  /** Called after the physics origin moved by `delta`: keep active trunks where they stand. */
  rebase(): void {
    for (const [trunk, collider] of this.active) {
      const f=this.down.get(trunk);
      if(!this.broken.has(trunk) && f && f.angle>=(f.rest??Math.PI/2))this.land(trunk,f);else collider.setTranslation(this.localCentre(trunk));
    }
  }

  get stats(): TreeColliderStats {
    return { known: this.known, active: this.active.size, peakActive: this.peakActive, created: this.created, refreshes: this.refreshes };
  }

  /** Forget every collider without touching the (already freed) world. */
  dispose(): void {
    for(const t of this.broken)if(this.down.has(t))postBends.get(t)?.();
    standWiresAgain();
    this.broken.clear();
    for(const tree of this.down.keys())falls.delete(tree.source??tree);this.down.clear();
    this.remotePosts.clear(); this.requiredPosts.clear();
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
    if(this.broken.has(trunk))collider.setEnabled(false);
    this.active.set(trunk, collider);
    const f=this.down.get(trunk);
    if(f&&!this.broken.has(trunk)){
      if(f.angle>=(f.rest??Math.PI/2))this.land(trunk,f);
      else collider.setEnabled(false);
    }
    this.byHandle.set(collider.handle, trunk);
  }

  private release(trunk: SolidTrunk): void {
    const collider = this.active.get(trunk);
    if (!collider) return;
    collider.setRotation({x:0,y:0,z:0,w:1});
    this.active.delete(trunk);
    this.byHandle.delete(collider.handle);
    collider.setEnabled(false);
    this.pool.push(collider);
  }
}
