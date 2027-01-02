import {keepFalls} from '../race/surroundings';
import {shell,cutWall} from '../world/wall-cut';
import {onBreach} from '../world/roadside-damage';
/**
 * Makes the land beside the road solid near the cars (src/world/solid-land.ts): fixed cylinders and boxes from a pool,
 * switched on around the player and, closer, around the other vehicles, and switched off behind them. A tile arrives with
 * its index by place, so adding one takes no time and no more than a few hundred colliders are ever on. Trees break and
 * fall as the planted ones do (tree-fall.ts), and lie there until their tile goes.
 *
 * They are in the trees' collision group, which the wheels' rays skip: something to hit, never ground to stand on.
 */
import RAPIER, { type Collider, type RigidBody, type World } from '@dimforge/rapier3d-compat';
import { itemsAround, THING_STRIDE, TREE_STRIDE, trunkOf, type SolidLand } from '../world/solid-land';
import { changedTrees, landFalls, fallHasPlace, fallPlaceDistance, FALL_POSITION_TOLERANCE_M, type Fall } from '../world/tree-fall';
import type { Vec3, VehicleState } from '../vehicles';
import { SMOOTH_WALL, TREE_COLLISION_GROUPS, type SolidTrunk } from './tree-colliders';
import { fallOn, fell, layDown, meetsTrunk, type InTheWay, type restingAngle } from './tree-landing';

/** A vehicle as seen from above, in the route's frame. */
export interface PlanOfCar { readonly x: number; readonly z: number; readonly heading: number; readonly halfLengthM: number; readonly halfWidthM: number }
/** Solid around the player, and around any other vehicle, metres. */
const PLAYER_M = 45, OTHERS_M = 14;
/** The set is made anew when the player has gone this far, or after this many steps (a tenth of a second). */
const REFRESH_M = 8, REFRESH_STEPS = 12;
/** From a car's middle to beyond its nose, metres. */
const NOSE_M = 6;
const BELOW_GROUND_M = 1, THINGS = 2 ** 24, TILE = 2 ** 25;

interface Tile { /** Things that somebody else makes solid. */ readonly without?: ReadonlySet<number>; readonly number: number; readonly forest: Float32Array; readonly forestCount: number; readonly land: SolidLand }
interface Solid { /** In the route's frame. */ readonly at: Vec3; readonly halfHeight: number; readonly halfLength: number; readonly halfWidth: number; readonly turn: number; /** The way up, where it is not y. */ readonly up?: Vec3; readonly tree?: SolidTrunk }
export interface LandSolidStats { readonly tiles: number; readonly active: number; readonly peakActive: number; readonly created: number; readonly refreshes: number }

export class LandSolidField {
  /** What was knocked down on tiles that are gone, as in TreeColliderField. */
  private readonly savedFalls=new Map<string,Map<number,Fall>>();
  private readonly tiles = new Map<string, Tile>();
  private readonly active = new Map<number, { solid: Solid; collider: Collider }>();
  private readonly trees = new Map<number, SolidTrunk>();
  /** Trees that fall or lie, by their number. */
  private readonly felled = new Map<number, SolidTrunk>();
  /** The same with how they fall, for whoever drives round them. */
  readonly down = new Map<SolidTrunk, Fall>();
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

  addTile(id: string, forest: Float32Array | undefined, land: SolidLand, without?: ReadonlySet<number>): void {
    this.removeTile(id); const trees = forest ?? new Float32Array(0);
    this.tiles.set(id, { ...(without?.size && { without }), number: this.nextTile++, forest: trees, forestCount: Math.floor(trees.length / TREE_STRIDE), land }); this.centre = null;
    this.readFalls(id);
  }
  removeTile(id: string): void {
    const tile = this.tiles.get(id); if (!tile) return;
    this.tiles.delete(id); this.centre = null;
    for (const key of [...this.active.keys()]) if (Math.floor(key / TILE) === tile.number) this.release(key);
    for (const [key, tree] of this.felled) if (Math.floor(key / TILE) === tile.number) {
      let records=this.savedFalls.get(id);if(!records)this.savedFalls.set(id,records=new Map());
      records.set(key%TILE,this.down.get(tree)!);
      this.felled.delete(key); this.down.delete(tree); }
    const forestChanged = landFalls.delete(tile.forest);
    if (landFalls.delete(tile.land.close) || forestChanged) changedTrees();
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
        itemsAround(tile.land.thingCells, car.x, car.z, reach, i => { if (!tile.without?.has(i)) wanted.add(first + THINGS + i); });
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
  /** Breaks the tree a car runs into in this step, if it has the energy for it. */
  strike(car: VehicleState, body: RigidBody, dt: number): ReturnType<typeof fell> {
    if (!this.active.size || car.speedMps < 1) return;
    const v = body.linvel(), speed = Math.hypot(v.x, v.z), { x, z } = car.position; if (speed < 1) return;
    let hit: ReturnType<typeof fell>;
    for (const tile of this.tiles.values()) itemsAround(tile.land.treeCells, x, z, NOSE_M, i => {
      const key = tile.number * TILE + i, entry = hit || this.felled.has(key) ? undefined : this.active.get(key), tree = entry?.solid.tree;
      if (!tree || !meetsTrunk(car, speed, dt, tree) || !(hit = fell(car, body, tree))) return;
      entry!.collider.setEnabled(false); this.felled.set(key, tree); hit.fall.atX=tree.x;hit.fall.atZ=tree.z;this.down.set(tree,hit.fall);
      const list = i < tile.forestCount ? tile.forest : tile.land.close; let falls = landFalls.get(list); if (!falls) landFalls.set(list, falls = new Map());
      falls.set(i < tile.forestCount ? i : i - tile.forestCount, hit.fall);
    });
    return hit;
  }
  advance(dt: number, ground?: Parameters<typeof restingAngle>[2], sweep?: (tree: SolidTrunk, fall: Fall) => void, inTheWay?: InTheWay): void {
    for (const [key, tree] of this.felled) {
      const fall = this.down.get(tree)!;
      if (!fallOn(tree, fall, dt, ground, inTheWay)) continue;
      sweep?.(tree, fall); const entry = this.active.get(key); if (entry && fall.angle >= fall.rest!) layDown(entry.collider, tree, fall, this.origin);
    }
  }
  /** Whether a tree or a thing stands within a radius of a place, switched on or not. */
  near(x: number, z: number, radius: number): boolean {
    let found = false;
    for (const tile of this.tiles.values()) {
      itemsAround(tile.land.treeCells, x, z, radius + 2, i => { if (found || this.felled.has(tile.number * TILE + i)) return; const { at, halfWidth } = this.read(tile, i)!; found = Math.hypot(at.x - x, at.z - z) < radius + halfWidth; });
      if (!found) itemsAround(tile.land.thingCells, x, z, radius, i => {
        if (found) return; const { at, halfLength, halfWidth, turn } = this.read(tile, THINGS + i)!, dx = x - at.x, dz = z - at.z, c = Math.cos(turn), s = Math.sin(turn);
        found = halfLength ? Math.hypot(Math.max(0, Math.abs(dx * c + dz * s) - halfLength), Math.max(0, Math.abs(dz * c - dx * s) - halfWidth)) < radius : Math.hypot(dx, dz) < radius + halfWidth;
      });
      if (found) return true;
    }
    return false;
  }
  /** What stands on each tile, for the cameras (camera-solids.ts). */
  *landTiles(): Generator<SolidLand> { for (const { land } of this.tiles.values()) yield land; }
  /** The tree a collider stands for, if it is one. */
  treeOf(handle: number): Solid['tree'] { return this.trees.get(handle); }
  /** After the physics origin moved: what is on stays where it stands. */
  rebase(): void { for (const [key, { solid, collider }] of this.active) if (!this.lie(key, solid, collider)) collider.setTranslation(this.local(solid)); }
  /** Lays a felled tree down again, for a collider that is new or moved. */
  private lie(key: number, { tree }: Solid, collider: Collider): boolean {
    const fall = tree && this.felled.has(key) ? this.down.get(this.felled.get(key)!) : undefined; if (!fall) return false;
    if (fall.angle >= (fall.rest ?? Infinity)) layDown(collider, tree!, fall, this.origin); else collider.setEnabled(false); return true;
  }
  get stats(): LandSolidStats { return { tiles: this.tiles.size, active: this.active.size, peakActive: this.peakActive, created: this.created, refreshes: this.refreshes }; }
  /** Forgets every collider without touching the (already freed) world. */
  /** As TreeColliderField.standAgain. */
  saveFalls(eye:{x:number;z:number}){
    const out:import('../race/surroundings').Fallen[]=[];
    for(const [id,list] of this.savedFalls)if(!this.tiles.has(id))for(const [i,f] of list)out.push([id,i,f]);
    for(const [id,tile] of this.tiles)for(const [k,t] of this.felled)
      if(Math.floor(k/TILE)===tile.number)out.push([id,k%TILE,this.down.get(t)!]);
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
    const records=this.savedFalls.get(id);
    if(records){
      const tile=this.tiles.get(id)!,resolved=new Map<number,Fall>();
      for(const [index,fall] of records){
        let i=index,tree=this.read(tile,i)?.tree;
        if(fallHasPlace(fall)&&(!tree||fallPlaceDistance(fall,tree)>FALL_POSITION_TOLERANCE_M)){
          let best=FALL_POSITION_TOLERANCE_M;tree=undefined;
          itemsAround(tile.land.treeCells,fall.atX,fall.atZ,FALL_POSITION_TOLERANCE_M,k=>{
            const candidate=this.read(tile,k)?.tree;if(!candidate)return;
            const distance=fallPlaceDistance(fall,candidate);if(distance<best){best=distance;i=k;tree=candidate;}
          });
        }
        if(!tree||resolved.has(i))continue;
        const key=tile.number*TILE+i;
        resolved.set(i,fall);this.felled.set(key,tree);this.down.set(tree,fall);
        const entry=this.active.get(key);if(entry)this.lie(key,entry.solid,entry.collider);
        const list=i<tile.forestCount?tile.forest:tile.land.close;
        let map=landFalls.get(list);if(!map)landFalls.set(list,map=new Map());
        map.set(i<tile.forestCount?i:i-tile.forestCount,fall);
      }
      this.savedFalls.set(id,resolved);
      changedTrees();
    }
  }
  standAgain(): void {
    for (const tile of this.tiles.values()) { landFalls.delete(tile.forest); landFalls.delete(tile.land.close); }
    for(const key of this.felled.keys()){const entry=this.active.get(key);if(entry)entry.collider.setHalfHeight(entry.solid.halfHeight);}
    this.felled.clear(); this.down.clear(); this.savedFalls.clear(); changedTrees();
    for (const { solid, collider } of this.active.values()) { collider.setEnabled(true); collider.setRotation(turnOf(solid)); collider.setTranslation(this.local(solid)); }
  }
  dispose(): void { for(const stop of this.unwatch.values())stop();this.unwatch.clear();for (const tile of this.tiles.values()) { landFalls.delete(tile.forest); landFalls.delete(tile.land.close); } changedTrees(); this.felled.clear(); this.down.clear(); this.tiles.clear(); this.active.clear(); this.trees.clear(); this.round.length = this.square.length = 0; }

  private read(tile: Tile, item: number): Solid | null {
    if (item >= THINGS) {
      const list = tile.land.things, at = (item - THINGS) * THING_STRIDE, up = list[at + 5]!, down = list[at + 6]!, middle = (up - down) / 2, lean = tile.land.up;
      return { at: { x: list[at]! + (lean?.x ?? 0) * middle, y: list[at + 1]! + (lean?.y ?? 1) * middle, z: list[at + 2]! + (lean?.z ?? 0) * middle }, halfHeight: (up + down) / 2, halfLength: list[at + 3]!, halfWidth: list[at + 4]!, turn: list[at + 7]!, up: lean };
    }
    const inForest = item < tile.forestCount, list = inForest ? tile.forest : tile.land.close, i = inForest ? item : item - tile.forestCount, trunk = trunkOf(list, i); if (!trunk) return null;
    const x = list[i * TREE_STRIDE]!, y = list[i * TREE_STRIDE + 1]!, z = list[i * TREE_STRIDE + 2]!;
    return { at: { x, y: y + (trunk.upM - BELOW_GROUND_M) / 2, z }, halfHeight: (trunk.upM + BELOW_GROUND_M) / 2, halfLength: 0, halfWidth: trunk.radiusM, turn: 0, tree: { x, y, z, radiusM: trunk.radiusM, heightM: trunk.upM, fullHeightM: trunk.tallM, speciesIndex: trunk.species } };
  }
  private local({ at }: Solid): Vec3 { return { x: at.x - this.origin.x, y: at.y - this.origin.y, z: at.z - this.origin.z }; }
  private unwatch=new Map<Collider,()=>void>();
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
    if(solid.halfLength>=1.3&&solid.halfWidth>=1.2&&solid.halfHeight>=1.3){
      const shape=collider;
      let mesh:ReturnType<typeof shell>|undefined;
      const whole=()=>{if(mesh)shape.setShape(new RAPIER.Cuboid(solid.halfLength,solid.halfHeight,solid.halfWidth));mesh=undefined;};
      const stop=onBreach(h=>{
        if(!h){whole();return;}
        const a=solid.at,dx=h.x-a.x,dz=h.z-a.z,cos=Math.cos(solid.turn),sin=Math.sin(solid.turn);
        const x=dx*cos+dz*sin,z=dz*cos-dx*sin;
        if(Math.abs(x)>solid.halfLength+.5||Math.abs(z)>solid.halfWidth+.5||Math.abs(h.y-a.y)>solid.halfHeight+.5)return;
        const source=mesh??shell(solid.halfLength,solid.halfHeight,solid.halfWidth);
        const result=cutWall(source.points,source.faces,{x:0,y:0,z:0},{...h,x,y:h.y-a.y,z,nx:h.nx*cos+h.nz*sin,nz:h.nz*cos-h.nx*sin});
        if(!result||!result.faces.length)return;
        mesh=result;shape.setShape(new RAPIER.TriMesh(result.points,result.faces,SMOOTH_WALL));
      },solid.at);
      this.unwatch.set(shape,()=>{stop();whole();});
    }
    this.active.set(key, { solid, collider }); this.lie(key, solid, collider); if (solid.tree) this.trees.set(collider.handle, solid.tree);
  }
  private release(key: number): void {
    const entry = this.active.get(key); if (!entry) return;
    this.unwatch.get(entry.collider)?.();this.unwatch.delete(entry.collider);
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
  if (!solid.halfLength) {
    // A round trunk or post has no solid material in the corners of its
    // bounding box. Only suppress an actually intersecting collider at spawn.
    const along=Math.max(0,Math.abs(dx*fx+dz*fz)-car.halfLengthM),across=Math.max(0,Math.abs(dx*fz-dz*fx)-car.halfWidthM);
    return along*along+across*across<long*long;
  }
  return Math.abs(dx * fx + dz * fz) < car.halfLengthM + long * a + solid.halfWidth * b && Math.abs(dx * fz - dz * fx) < car.halfWidthM + long * b + solid.halfWidth * a
    && Math.abs(dx * ux + dz * uz) < long + car.halfLengthM * a + car.halfWidthM * b && Math.abs(dx * uz - dz * ux) < solid.halfWidth + car.halfLengthM * b + car.halfWidthM * a;
}
