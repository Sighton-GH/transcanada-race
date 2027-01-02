import {cargoKind,loads,type Load} from '../world/scene-loads';
import {absorb,type Collapse} from '../vehicles/crumple';
import {rubble,settle,sweep,pushFragments} from '../world/scene-rubble';
import {keepProps,keepScars,validSurroundings,type Surroundings} from '../race/surroundings';
import {wallHistory} from '../world/roadside-damage';
import {savedProps,restoreProps} from './scene-body';
import {rim,wheelOff} from "../vehicles/puncture";
import {damageZones} from '../render/damage-shape';
import type {FacadeMesh} from "../world/facade-mesh";
import {cableForce,recoveryAngle} from '../ai/incident';
import {cutWall} from '../world/wall-cut';
import { cladding, clearWalls, materialAt, mendWalls, onBreach, strikeWall, wallDepth, hole, wallHardness, type Surface } from '../world/roadside-damage';
import { blowDamage, Crash, WallLoad } from '../vehicles/contact';
import {units,isRig,segments,advanceHitches,type Segment} from '../vehicles/traffic-rigs';
import { patchGrip } from '../vehicles/contact-patch';
import { immersion, WaterSheets } from './water-contact';
import { hitByTree, type InTheWay } from './tree-landing';
import RAPIER, { type Collider, type RigidBody, type World } from '@dimforge/rapier3d-compat';
import { solidPart } from './surface-pieces';
import type { SurfaceMesh } from '../render/world';
import { suspensionCompressionVelocity } from '../vehicles/suspension';
import { RolloverWatch } from './rollover-watch';
import { applyCollision, dentBody, getVehicleDefinition, GRAVITY, helpedDefinition, IDLE_INPUT, stepVehicle, validateVehicleState, VEHICLE_FIXED_DT, WHEEL_IDS } from '../vehicles';
import type { CollisionEvent, TotalledCause, Vec3, VehicleEnvironment, VehicleInput, VehicleState, VehicleTelemetry, WheelContact, WheelId } from '../vehicles';
import { TruckBody } from './truck-body';
import { BELT_GROUPS, BODY_GROUPS, CAR_GROUPS, FLOOR_GROUPS, GROUND_GROUPS, ON_ROAD_GROUPS, PLAYER_CAR_GROUPS, SOLID_GROUPS, STEEP_GROUPS, TreeColliderField, WHEEL_RAY_GROUPS, SMOOTH_WALL } from './tree-colliders';
import { LandSolidField, type PlanOfCar } from './land-solids';
import { TALL_VEHICLE_M } from './camera-solids';
import { ParkedField } from './parked-solids';

/** How much of a car's length and width is crushed in all, metres. */
const crushed=(z:Readonly<Collapse>)=>z.front+z.rear+z.left+z.right;
/** Where a wheel came off, the car stands on the hub: lower by this share of the wheel's radius and with little grip. It scrapes along, but it goes. */
const HUB_DROP=.5,HUB_GRIP=.35;
/** Compare motion into the contact plane. A stationary car cannot ram anyone.
 * For a side swipe, use only lateral approach to avoid counting tyre friction. */
export function droveIntoContact(before: Vec3, other: Vec3 | undefined, force: Vec3): boolean {
  const normal = normalized({ x: force.x, y: 0, z: force.z });
  const approach = -dot(before, normal), incoming = other ? dot(other, normal) : 0;
  return approach > .5 && approach > incoming && approach + incoming > .5;
}

type Rotation = { x: number; y: number; z: number; w: number };
const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const scale = (a: Vec3, n: number): Vec3 => ({ x: a.x * n, y: a.y * n, z: a.z * n });
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const length = (v: Vec3) => Math.hypot(v.x, v.y, v.z);
const normalized = (v: Vec3): Vec3 => scale(v, 1 / Math.max(1e-9, length(v)));
function rotate(q: Rotation, v: Vec3): Vec3 {
  const tx = 2 * (q.y * v.z - q.z * v.y), ty = 2 * (q.z * v.x - q.x * v.z), tz = 2 * (q.x * v.y - q.y * v.x);
  return { x: v.x + q.w * tx + q.y * tz - q.z * ty, y: v.y + q.w * ty + q.z * tx - q.x * tz, z: v.z + q.w * tz + q.x * ty - q.y * tx };
}
const inverse = (q: Rotation): Rotation => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });
const tangent = (direction: Vec3, normal: Vec3) => normalized(sub(direction, scale(normal, dot(direction, normal))));
/** Radius of a car body's corners: a sharp one digs in where a round one slides. */
const CORNER_M = .14;
/** Radius of the runners under a car, as a share of its height. */
const FLOOR_ROUND = .26;
/** Buildings, barriers and other fixed things beside the road, but not the ground. */
const STANDING_GROUPS = 0x0001_0003;
/** Steeper than some 66 degrees is a wall to a car, not ground. */
const WALL_UP = .4;
/** Banks and walls of earth are met by two more runners, this high up (a share of the car's height) and this round: a lower step stops no car, its round floor rides up over the edge. */
const BELT_AT = .74, BELT_ROUND = .15;
/**
 * The ground of a surface that is mostly ground (pavement, shoulders, terrain), and the steep faces in it apart; null for
 * barriers, buildings and girders, thin walls that stay solid from both sides as they are.
 * On ground Rapier keeps a contact's direction to that of the ground itself. Without that, a car whose floor scraped the
 * road (one wheel off the edge of the pavement is enough) could catch the seam between two triangles and stop dead, as if it had hit a wall.
 * A steep face must not have that: the slope that closes a road's edge ends level with the pavement, and a car whose floor
 * slid over the top of it was held against the way that the face looks: sideways, and it stopped dead there too.
 */
function groundParts({ positions: p, indices }: SurfaceMesh, terrain: boolean): { ground: SurfaceMesh['indices']; steep: Uint32Array | null} | null {
  const steep: number[] = []; let flat = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]! * 3, b = indices[i + 1]! * 3, c = indices[i + 2]! * 3;
    const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!, vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!;
    const up = uz * vx - ux * vz, size = Math.hypot(uy * vz - uz * vy, up, ux * vy - uy * vx);
    // A sliver without an area faces nowhere.
    if (size <= 1e-6) continue;
    // A narrow return at a verge can have a diagonal normal. Rapier then
    // pushes the floor straight back even when the lip is only a palm high.
    // Use its horizontal altitude (twice projected area divided by longest
    // side) to distinguish that face from an ordinary, climbable bank.
    const lip = terrain && up < size * .92 && up > 0 &&
      up < .45 * Math.max(Math.hypot(ux, uz), Math.hypot(vx, vz), Math.hypot(ux - vx, uz - vz));
    if (up < size * WALL_UP || lip) steep.push(i); else flat++;
  }
  if (!steep.length) return flat ? { ground: indices, steep: null } : null;
  if (!terrain && flat < steep.length) return null;
  const walls = new Uint32Array(steep.length * 3), ground = new Uint32Array(indices.length - steep.length * 3); let g = 0, w = 0, next = 0;
  for (let i = 0; i < indices.length; i += 3) { const wall = steep[next] === i; if (wall) next++; for (let k = 0; k < 3; k++) if (wall) walls[w++] = indices[i + k]!; else ground[g++] = indices[i + k]!; }
  return { ground, steep: walls };
}
/** Painted steel along concrete, steel rail or a house wall; Rapier takes the mean of this and the car's. */
const WALL_FRICTION = .25;
let initialization: Promise<void> | undefined;

function createRapierWorld(): World {
  const world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = VEHICLE_FIXED_DT;
  world.numSolverIterations = 8;
  world.numInternalPgsIterations = 2;
  world.maxCcdSubsteps = 4;
  return world;
}

function warmRapierSolver(): void {
  const world = createRapierWorld();
  let events: RAPIER.EventQueue | undefined;
  try {
    events = new RAPIER.EventQueue(true);
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0, 0.6, 0).setCcdEnabled(true).setCanSleep(false));
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.8, 0.3, 2)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS | RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS), body);
    world.createCollider(RAPIER.ColliderDesc.trimesh(
      new Float32Array([-3, 0, -3, -3, 0, 3, 3, 0, -3, 3, 0, 3]),
      new Uint32Array([0, 1, 2, 2, 1, 3]),
    ));
    // Exercise the first Wasm step before any live clock can enter the solver.
    world.step(events);
  } finally {
    events?.free();
    world.free();
  }
}

export interface VehicleAgentHandle {
  readonly sunk?: boolean;
  readonly state: VehicleState;
  readonly body: RigidBody;
}
interface AgentRecord extends VehicleAgentHandle {
  train?:TrailerTrain;
  immersionS?: number;
  colliders: Collider[];
  input: VehicleInput;
  environment: VehicleEnvironment;
  rolledOverS: number;
  roll: RolloverWatch;
  /** Where each wheel last met the ground, found every other step (agentGround). */
  ground: Partial<Record<WheelId, GroundPlane>>; groundStep: number;
  /** All its wheels stand on pavement: it need not look for steep ground, which costs the solver. */
  onRoad?: boolean;
  /** Moved along its lane by its driver (coastAgent): its body is out of the simulation, its state is written directly. */
  coasting?: boolean;
}

/** The ground under a wheel as a plane: a point of it in the route frame, and which collider it is. */
interface GroundPlane { normal: Vec3; at: Vec3; collider: Collider }

export interface PhysicsImpact extends CollisionEvent {
  elapsedS: number;
  position: Vec3;
  otherActorId: string | null;
  /** Closing motion before the solver, independent of the direction of rebound. */
  atFault?: boolean;
  /** Set when this impact (or roll-over) totalled the car; see src/vehicles/totalled.ts. */
  totalled?: TotalledCause;
  /** Set when the car hit a tree trunk: where the tree stands (route frame) and its species index. */
  tree?: { x: number; y: number; z: number; speciesIndex: number };
}

/** Whose collider it is. */
interface Owner { id: string; state: VehicleState; body: RigidBody }
/** What one car feels of one other thing in one step. */
interface Touch { actor: Owner; target: Owner | undefined; handle: number; other: number; force: Vec3; size: number; most: number }
export interface Scrape { at: Vec3; slideMps: number; pushMps2: number; side: CollisionEvent['side']; elapsedS: number }

/** Ground this far above a car that stands on a road deck is a hillside over the road, not a car sunk into the ground. */
const DECK_COVER_M = 1;

/** Near-field authoritative 3D rigid-body vehicle. No normal-driving transform writes. */
function assertSurface({ positions, indices }: SurfaceMesh): void {
  let valid = positions.length >= 9 && positions.length % 3 === 0 && indices.length >= 3 && indices.length % 3 === 0;
  const vertices = positions.length / 3;
  for (let i = 0; valid && i < positions.length; i++) valid = Number.isFinite(positions[i]!);
  for (let i = 0; valid && i < indices.length; i++) valid = indices[i]! < vertices;
  if (!valid) throw new Error('Invalid physical surface mesh');
}
/** Bounds of an installed surface in route coordinates. */
interface SurfaceExtent { lowest: number; top: number; minX: number; maxX: number; minZ: number; maxZ: number }
/** Room for a box however it is turned. */
function boxExtent(center: Vec3, half: Vec3): SurfaceExtent {
  const reach = Math.hypot(half.x, half.z);
  return { lowest: center.y - half.y, top: center.y + half.y, minX: center.x - reach, maxX: center.x + reach, minZ: center.z - reach, maxZ: center.z + reach };
}
/** A piece of wall narrower than this, beside a hole or between two windows, is a post. */
const POST_M = .5;
export class PhysicsWorld {
  readonly water = new WaterSheets();
  private submerged = 0;
  private wet = false;
  get inWater() { return this.wet; }
  splash: { position: Vec3; depthM: number; speedMps: number } | null = null;
  get sunk() { return this.submerged >= 5; }
  readonly world: World;
  private playerBody: RigidBody | null = null;
  get body(): RigidBody {
    if (!this.playerBody) throw new Error('No player body is installed');
    return this.playerBody;
  }
  state: VehicleState;
  readonly origin: Vec3 = { x: 0, y: 0, z: 0 };
  /** True vertical at the player in the route frame (src/world/race-vertical.ts); gravity pulls against it. */
  private gravityUp: Vec3 = { x: 0, y: 1, z: 0 };
  readonly sceneVehicles = new Map<number,string>();
  lastImpact: PhysicsImpact | null = null;
  impactCount = 0;
  peakImpactDeltaVMps = 0;
  private queryNeedsRefresh = true;
  private chassisColliders: Collider[] = [];
  readonly shoulders = new WeakSet<Collider>();
  /** Pavement that belongs to the ground's mesh: rest stops and fuel stations (src/world/paved-ground.ts). */
  pavedGround: ((x: number, z: number) => boolean) | null = null;
  private terrainTops = new Map<Collider, SurfaceExtent>();
  /** The player's wheels stood on something other than terrain (a road deck, a bridge) in the last step. */
  private onDeck = false;
  private surfaces = new Map<Collider, number>();
  /** Surfaces built ahead of time: in the world but switched off, until enableSurface. */
  private staged = new Map<Collider, { extent: SurfaceExtent; terrain: boolean }>();
  /** The steep faces of a surface, solid with it. */
  private buildingCleanup=new Map<Collider,()=>void>();
  private readonly wallHits=new Map<string,{p:Vec3;n:Vec3;load:WallLoad;surface:Collider;peak:number}>();
  private readonly breaking = new Map<RigidBody, { way: Vec3; slowing: number }>();
  private skins=new WeakMap<Collider,{parts:readonly FacadeMesh[];anchor:Readonly<Vec3>}>();
  /** All that crashes knocked down or broke is whole again: a new drive, or one taken up from a save. */
  surroundings(at:number,recording=false):Surroundings{
    const eye=this.state.position,cargo:import('../world/scene-loads').CargoPose[]=[];
    if(!recording)for(const [body,load] of this.cargo)
      cargo.push({...load,q:{...load.q},velocity:{...body.linvel()},spin:{...body.angvel()}});
    return {at,walls:keepScars(wallHistory(),eye),cargo,trees:this.trees.saveFalls(eye),land:this.land.saveFalls(eye),props:keepProps(savedProps(this),eye)};
  }
  restoreSurroundings(s?:Surroundings,replay=false){
    this.mendSurroundings(replay);
    if(!s||!validSurroundings(s))return;
    const data=structuredClone(s);
    for(const h of data.walls)strikeWall({x:h.x,y:h.y,z:h.z},{x:h.nx,y:0,z:h.nz},h.dv,h.material);
    settle(this.debrisFloor);
    this.trees.restoreFalls(data.trees);this.land.restoreFalls(data.land);
    restoreProps(this,data.props);
    if(!replay&&data.cargo)for(const p of data.cargo){
      const b=this.spawnCargo(p.kind,sub(p,this.origin));
      b.setRotation(p.q,true);
      if(p.velocity)b.setLinvel(p.velocity,true);
      if(p.spin)b.setAngvel(p.spin,true);
      this.cargo.set(b,p);loads.add(p);
    }
  }
  mendSurroundings(replay=false): void { if(!replay)this.moveLoads(true); this.trees.standAgain(); this.land.standAgain(); this.parked.standAgain(); mendWalls(); this.queryNeedsRefresh = true; }
  registerBuilding(c:Collider,s:SurfaceMesh,anchor:Readonly<Vec3>,parts:readonly FacadeMesh[]=[]){
    this.skins.set(c,{parts,anchor});
    let points:ArrayLike<number>=s.positions,faces:ArrayLike<number>=s.indices;
    const stop=onBreach(h=>{
      if(!h){points=s.positions;faces=s.indices;c.setEnabled(true);c.setShape(new RAPIER.TriMesh(Float32Array.from(points),Uint32Array.from(faces),SMOOTH_WALL));this.queryNeedsRefresh=true;return;}
      const cut=cutWall(points,faces,anchor,h);
      if(!cut)return;
      points=cut.points;faces=cut.faces;
      if(!cut.faces.length){c.setEnabled(false);return;}
      c.setShape(new RAPIER.TriMesh(cut.points,cut.faces,SMOOTH_WALL));
      this.queryNeedsRefresh=true;
    },anchor);
    this.buildingCleanup.set(c,stop);
  }
  private steep = new Map<Collider, Collider>();
  private obstacles = new Map<Collider, number>();
  private fixtures = new Set<Collider>();
  /** Where every fixed thing stands, in the route frame: what is not under a wheel is left out before it is asked. */
  private readonly extents = new Map<Collider, SurfaceExtent>();
  private lowest: number | null | undefined;
  private events: RAPIER.EventQueue;
  private readonly crashes = new Map<string, Crash>();
  /** The player's crashes that were still going on in the last step, to be told once they are over. */
  private readonly untold = new Map<Crash, Parameters<PhysicsWorld['tell']>>();
  private readonly touches: Touch[] = [];
  private readonly landedAt = new Map<string, number>();
  /** The player's car sliding along something, as of `elapsedS`: for sparks and the sound of it. */
  scrape: Scrape | null = null;
  private agents = new Map<string, AgentRecord>();
  /** Changes whenever a vehicle gains or loses its body. */
  bodyRevision = 0;
  get agentCount(): number { return this.agents.size; }
  private rolledOverS = 0;
  private readonly playerRoll = new RolloverWatch();
  private readonly preStepVelocity = new Map<number, Vec3>();
  /** Set after the player's car has rested upside down or on its side for 2 s; cleared by setVehicle. */
  playerRolledOver = false;
  private disposed = false;
  /** Solid trunks of the streamed roadside trees around the player (tree-colliders.ts). */
  readonly trees: TreeColliderField;
  /** The rest of the forest, farther buildings and other things on the land beside the road (land-solids.ts). */
  readonly land: LandSolidField;
  /** The cars on the parking lots. */
  readonly parked: ParkedField;
  /** The refuelling truck beside the player (truck-body.ts). */
  readonly truck: TruckBody;
  /** Player impacts against tree trunks. */
  treeImpactCount = 0;

  static async create(roadSurface: SurfaceMesh | null, terrainSurface: SurfaceMesh | null, vehicleState: VehicleState, maxAgents = 31): Promise<PhysicsWorld> {
    initialization ??= RAPIER.init().then(warmRapierSolver); await initialization;
    const instance = new PhysicsWorld(vehicleState, maxAgents);
    try {
      if (roadSurface) instance.addSurface(roadSurface);
      if (terrainSurface) instance.addSurface(terrainSurface, undefined, true);
      instance.setVehicle(vehicleState);
      return instance;
    } catch (error) { instance.dispose(); throw error; }
  }

  /** `maxAgents`: vehicles besides the player's that may have a body at once. */
  private constructor(state: VehicleState, readonly maxAgents: number) {
    this.state = state;
    this.world = createRapierWorld();
    this.events = new RAPIER.EventQueue(true);
    this.trees = new TreeColliderField(this.world, this.origin);
    this.land = new LandSolidField(this.world, this.origin);
    this.parked = new ParkedField(this);
    this.truck = new TruckBody(this.world, this.origin);
  }

  /**
   * Points gravity down the true vertical. A local frame's y axis is the vertical at its origin
   * only; 300 km away it leans 2.7 degrees, which would roll a parked car downhill on level road.
   */
  setGravityUp(up: Vec3): void {
    this.assertLive();
    const n = Math.hypot(up.x, up.y, up.z);
    if (!Number.isFinite(n) || Math.abs(n - 1) > 1e-3 || up.y < .99) throw new Error('Invalid gravity direction');
    this.gravityUp = { x: up.x / n, y: up.y / n, z: up.z / n };
    this.world.gravity = { x: -this.gravityUp.x * GRAVITY, y: -this.gravityUp.y * GRAVITY, z: -this.gravityUp.z * GRAVITY };
  }

  /** The opening water plane is not at sea level in distant parts of the route frame. */
  belowStreamedFloor(vehicleY: number): boolean {
    const floor = this.lowestStaticCollisionY;
    return floor === null || vehicleY < floor - 3;
  }

  get lowestStaticCollisionY(): number | null {
    if (this.lowest !== undefined) return this.lowest;
    let lowest = Infinity;
    for (const y of this.surfaces.values()) lowest = Math.min(lowest, y);
    for (const y of this.obstacles.values()) lowest = Math.min(lowest, y);
    return this.lowest = lowest === Infinity ? null : lowest;
  }

  /** With its picture coordinates, a surface's cables are left out (surface-pieces.ts). */
  addSurface(surface: SurfaceMesh, anchor: Readonly<Vec3> = { x: 0, y: 0, z: 0 }, terrain = false, uvs?: ArrayLike<number>): Collider {
    this.assertLive();
    if (![anchor.x, anchor.y, anchor.z].every(Number.isFinite)) throw new Error('Invalid physical surface anchor');
    assertSurface(surface);
    const { collider, extent } = this.createSurface(uvs && solidPart(surface, uvs) || surface, anchor, true, terrain);
    if (terrain) this.terrainTops.set(collider, extent);
    this.surfaces.set(collider, extent.lowest); this.extents.set(collider, extent); this.lowest = undefined; this.queryNeedsRefresh = true; return collider;
  }
  private createSurface(surface: SurfaceMesh, anchor: Readonly<Vec3>, enabled: boolean, terrain: boolean): { collider: Collider; extent: SurfaceExtent } {
    const found = groundParts(surface, terrain), parts = found?.ground.length ? found : null, solid = (indices: SurfaceMesh['indices'], flags: RAPIER.TriMeshFlags | undefined, groups: number, friction = .6) => this.world.createCollider(RAPIER.ColliderDesc.trimesh(surface.positions, indices as Uint32Array, flags)
      .setTranslation(anchor.x - this.origin.x, anchor.y - this.origin.y, anchor.z - this.origin.z).setFriction(friction).setRestitution(0).setEnabled(enabled).setCollisionGroups(groups));
    const collider = parts ? solid(parts.ground, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES, GROUND_GROUPS) : solid(surface.indices, SMOOTH_WALL, SOLID_GROUPS, WALL_FRICTION);
    if (parts?.steep) this.steep.set(collider, solid(parts.steep, undefined, STEEP_GROUPS));
    const extent: SurfaceExtent = { lowest: Infinity, top: -Infinity, minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity }, p = surface.positions;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i]! + anchor.x, y = p[i + 1]! + anchor.y, z = p[i + 2]! + anchor.z;
      if (y < extent.lowest) extent.lowest = y; if (y > extent.top) extent.top = y;
      if (x < extent.minX) extent.minX = x; if (x > extent.maxX) extent.maxX = x;
      if (z < extent.minZ) extent.minZ = z; if (z > extent.maxZ) extent.maxZ = z;
    }
    return { collider, extent };
  }
  /**
   * Builds a surface's collision (the costly part) while the drive goes on, switched off, so nothing can touch
   * it. enableSurface makes it solid in a moment; removeSurface drops it at any time.
   */
  stageSurface(surface: SurfaceMesh, anchor: Readonly<Vec3>, terrain = false): Collider {
    this.assertLive();
    if (![anchor.x, anchor.y, anchor.z].every(Number.isFinite)) throw new Error('Invalid physical surface anchor');
    assertSurface(surface);
    const { collider, extent } = this.createSurface(surface, anchor, false, terrain);
    this.staged.set(collider, { extent, terrain });
    return collider;
  }
  enableSurface(collider: Collider): void {
    const staged = this.staged.get(collider);
    if (!staged) throw new Error('Only a staged surface can be enabled');
    this.staged.delete(collider);
    collider.setEnabled(true); this.steep.get(collider)?.setEnabled(true);
    if (staged.terrain) this.terrainTops.set(collider, staged.extent);
    this.surfaces.set(collider, staged.extent.lowest); this.extents.set(collider, staged.extent); this.lowest = undefined; this.queryNeedsRefresh = true;
  }
  removeSurface(collider: Collider): void {
    this.buildingCleanup.get(collider)?.();this.buildingCleanup.delete(collider);
    this.terrainTops.delete(collider); this.extents.delete(collider); this.low.delete(collider); this.lids.delete(collider); this.lowest = undefined;
    if (this.surfaces.delete(collider) || this.staged.delete(collider)) {
      const steep = this.steep.get(collider); if (steep) { this.steep.delete(collider); this.world.removeCollider(steep, true); }
      this.world.removeCollider(collider, true);
    }
  }
  addBoxObstacle(center: Vec3, halfExtents: Vec3): Collider {
    this.assertLive();
    if (![center.x, center.y, center.z, halfExtents.x, halfExtents.y, halfExtents.z].every(Number.isFinite) || Math.min(halfExtents.x, halfExtents.y, halfExtents.z) <= 0) throw new Error('Invalid obstacle');
    const p = sub(center, this.origin);
    const collider = this.world.createCollider(RAPIER.ColliderDesc.cuboid(halfExtents.x, halfExtents.y, halfExtents.z)
      .setTranslation(p.x, p.y, p.z).setFriction(0.5).setRestitution(0.05).setCollisionGroups(SOLID_GROUPS));
    this.obstacles.set(collider, center.y - halfExtents.y); this.extents.set(collider, boxExtent(center, halfExtents)); this.lowest = undefined; this.queryNeedsRefresh = true; return collider;
  }
  removeObstacle(collider: Collider): void {
    this.extents.delete(collider); this.lowest = undefined;
    if (this.obstacles.delete(collider)) this.world.removeCollider(collider, true);
  }
  /**
   * A fixed roadside solid (a fuel-station pump, canopy column or shop, a sign post, an energy
   * pedestal): a box turned to a heading about the vertical, so its local +z runs along that
   * heading. Fixtures are placed for the whole route at once, so unlike streamed surfaces and
   * obstacles they do not lower the floor (lowestStaticCollisionY) far from the car.
   */
  addFixture(center: Vec3, halfExtents: Vec3, headingRad: number): Collider {
    this.assertLive();
    if (![center.x, center.y, center.z, halfExtents.x, halfExtents.y, halfExtents.z, headingRad].every(Number.isFinite) || Math.min(halfExtents.x, halfExtents.y, halfExtents.z) <= 0) throw new Error('Invalid fixture');
    const p = sub(center, this.origin);
    const collider = this.world.createCollider(RAPIER.ColliderDesc.cuboid(halfExtents.x, halfExtents.y, halfExtents.z)
      .setTranslation(p.x, p.y, p.z).setRotation({ x: 0, y: Math.sin(headingRad / 2), z: 0, w: Math.cos(headingRad / 2) }).setFriction(0.5).setRestitution(0.05).setCollisionGroups(SOLID_GROUPS));
    this.fixtures.add(collider); this.extents.set(collider, boxExtent(center, halfExtents)); this.queryNeedsRefresh = true; return collider;
  }
  removeFixture(collider: Collider): void {
    this.extents.delete(collider);
    if (this.fixtures.delete(collider)) this.world.removeCollider(collider, true);
  }

  /** Explicit paused relocation only; release the player before removing its road. */
  private readonly rigParts:Segment[]=[];
  private readonly rigLocal={x:0,y:0,z:0};
  private readonly rigTurn={x:0,y:0,z:0,w:1};
  private readonly debris=new Map<RigidBody,Map<number,RigidBody>>();
  private clearFragments(chassis:RigidBody){
    const parts=this.debris.get(chassis);
    if(parts)for(const body of parts.values())this.world.removeRigidBody(body);
    this.debris.delete(chassis);
  }
  private moveFragments(state:VehicleState,chassis:RigidBody):void {
    const d=state.damage;
    let fragments=this.debris.get(chassis);
    if(!d.loose&&d.structure<.61&&d.body<.53){
      if(fragments)this.clearFragments(chassis);
      return;
    }
    if(!fragments)this.debris.set(chassis,fragments=new Map());
    const def=getVehicleDefinition(state.definitionId),q=chassis.rotation(),zones=damageZones(d);
    for(let i=0;i<6;i++){
      const wheel=i<4,k=i*7,side=wheel?(i%2?1:-1):(i===4?1:-1);
      const bike=def.bodyStyle==='motorcycle';
      const damage=bike&&i<4?Math.max(rim(d,WHEEL_IDS[i&2]),rim(d,WHEEL_IDS[(i&2)+1])):wheel?rim(d,WHEEL_IDS[i]):0;
      const hit=bike&&(i>=4||i%2)?0:wheel?Math.min(damage,d.structure*1.4):i===4?zones.front:zones.rear;
      let body=fragments.get(i);
      if(hit<.86){
        if(body){this.world.removeRigidBody(body);fragments.delete(i);}
        d.loose?.fill(0,k,k+7);
        continue;
      }
      const a=d.loose??=Array(42).fill(0);
      if(!body){
        const saved=Math.hypot(a[k+3],a[k+4],a[k+5],a[k+6])>.5;
        const p=saved?sub({x:a[k],y:a[k+1],z:a[k+2]},this.origin):add(chassis.translation(),rotate(q,{
          x:wheel?side*(def.widthM*.5+.19):0,y:def.wheelRadiusM-def.cogHeightM+.1,
          z:wheel?(i<2?1:-1)*def.wheelbaseM*.5:side*(def.lengthM*.5+.22)}));
        if(Math.hypot(p.x,p.z)>600)continue;
        body=this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x,p.y,p.z)
          .setRotation(saved?{x:a[k+3],y:a[k+4],z:a[k+5],w:a[k+6]}:q).setCcdEnabled(true).setAngularDamping(.45));
        const shape=wheel?RAPIER.ColliderDesc.cylinder(.115,def.wheelRadiusM)
          .setRotation({x:0,y:0,z:Math.SQRT1_2,w:Math.SQRT1_2}):RAPIER.ColliderDesc.cuboid(def.widthM*.46,.12,.105);
        this.world.createCollider(shape.setMass(wheel?19:9).setCollisionGroups(0x0040ffff).setFriction(.7).setRestitution(.18),body);
        if(saved)body.sleep();
        else{
          body.setLinvel(add(chassis.velocityAtPoint(p),rotate(q,{x:wheel?side*2:0,y:1.6,z:wheel?0:side*2})),true);
          body.setAngvel(rotate(q,{x:wheel?state.speedMps/def.wheelRadiusM:3,y:side,z:side*2}),true);
        }
        fragments.set(i,body);
      }
      const p=body.translation(),r=body.rotation();
      if(Math.hypot(p.x,p.z)>600||p.y<chassis.translation().y-100){
        this.world.removeRigidBody(body);fragments.delete(i);continue;
      }
      a[k]=p.x+this.origin.x;a[k+1]=p.y+this.origin.y;a[k+2]=p.z+this.origin.z;
      a[k+3]=r.x;a[k+4]=r.y;a[k+5]=r.z;a[k+6]=r.w;
    }
  }

  releaseVehicle(): void {
    if(this.playerBody)this.clearFragments(this.playerBody);
    this.assertLive();
    if (!this.playerBody) return;
    this.world.removeRigidBody(this.playerBody); this.bodyRevision++;
    this.playerBody = null;
    this.chassisColliders = [];
    this.queryNeedsRefresh = true;
  }

  /** Only call for explicit spawn/checkpoint/garage change, never as a driving integrator. */
  setVehicle(state: VehicleState): void {
    this.assertLive();
    if (!validateVehicleState(state)) throw new Error('Invalid vehicle state');
    this.releaseVehicle();
    const actor = this.createActor(state, true);
    this.state = state; this.playerBody = actor.body; this.bodyRevision++; this.chassisColliders = actor.colliders;
    this.submerged = 0; this.wet = false; this.splash = null; this.wallHits.clear(); this.crashes.clear(); this.untold.clear(); this.landedAt.clear(); this.scrape = null; this.lastImpact = null; this.rolledOverS = 0; this.playerRoll.reset(); this.playerRolledOver = false; this.queryNeedsRefresh = true; this.peakImpactDeltaVMps = 0;
    this.events.clear(); this.world.propagateModifiedBodyPositionsToColliders();
  }

  private createActor(state: VehicleState, player = false): AgentRecord {
    const def = getVehicleDefinition(state.definitionId);
    const p = sub(state.position, this.origin);
    const q = state.rotation ?? { x: 0, y: Math.sin(state.heading / 2), z: 0, w: Math.cos(state.heading / 2) };
    const inertia = {
      x: def.massKg * (def.lengthM ** 2 + def.heightM ** 2) / 12,
      y: def.massKg * (def.lengthM ** 2 + def.widthM ** 2) / 12,
      z: def.massKg * (def.widthM ** 2 + def.heightM ** 2) / 12,
    };
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z)
      .setRotation(q).setCcdEnabled(true).setCanSleep(false).setLinearDamping(0).setAngularDamping(0.12)
      .setAdditionalMassProperties(def.massKg, { x: 0, y: 0, z: 0 }, inertia, { x: 0, y: 0, z: 0, w: 1 }));
    const listen = (shape: RAPIER.ColliderDesc, friction = .35) => this.world.createCollider(shape.setMass(0).setFriction(friction).setRestitution(0.05)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS | RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(def.massKg * 3), body);
    // The ground is touched with two long runners, as low, as wide and as long as the body. The corners of a box dug into every
    // seam and edge of the ground that they met, and the car stopped dead; a round one slides over them and up. The other cars keep to the road and to the box, which costs the solver a third less.
    // The rounded floor slides on earth. Giving it the body box friction
    // snags during suspension compression, even at a mesh partition.
    const round = def.heightM * FLOOR_ROUND, runner = () => RAPIER.ColliderDesc.capsule(def.lengthM * 0.46 - round, round).setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }).setCollisionGroups(FLOOR_GROUPS);
    // Allocate the contact shapes first. TrailerTrain takes ownership of the trailing units.
    const colliders = !player && isRig(def.id) ? segments(def,state.steeringAngleRad,state.hitches).map(part =>
      listen(RAPIER.ColliderDesc.cuboid(def.widthM*.49,def.heightM*.405,part.length*.5)
        .setTranslation(part.x,def.heightM*.585-def.cogHeightM,part.z)
        .setRotation({x:0,y:Math.sin(part.angle/2),z:0,w:Math.cos(part.angle/2)}).setCollisionGroups(CAR_GROUPS))) : [
      listen(RAPIER.ColliderDesc.roundCuboid(def.widthM * .455 - CORNER_M, def.heightM * .20 - CORNER_M, def.lengthM * .46 - CORNER_M, CORNER_M).setTranslation(0, def.heightM * 0.40 - def.cogHeightM, 0).setCollisionGroups(player ? BODY_GROUPS : CAR_GROUPS)),
      listen(RAPIER.ColliderDesc.cuboid(def.widthM * 0.28, def.heightM * 0.22, def.lengthM * 0.17).setTranslation(0, def.heightM * 0.76 - def.cogHeightM, -0.03).setCollisionGroups(player ? PLAYER_CAR_GROUPS : CAR_GROUPS)),
      ...(player ? [-1, 1] : []).map(side => listen(RAPIER.ColliderDesc.capsule(def.lengthM * 0.46 - def.heightM * BELT_ROUND, def.heightM * BELT_ROUND).setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }).setCollisionGroups(BELT_GROUPS)
        .setTranslation(side * (def.widthM * 0.455 - def.heightM * BELT_ROUND), def.heightM * BELT_AT - def.cogHeightM, 0), .12)),
      ...(player ? [-1, 1] : []).map(side => listen(runner().setTranslation(side * (def.widthM * 0.455 - round), def.heightM * 0.20 + round - def.cogHeightM, 0), .12)),
    ];
    const train=!player&&isRig(def.id)&&units[def.id].length>1?
      new TrailerTrain(this.world,body,state,units[def.id],colliders):undefined;
    if(state.collapse&&!isRig(def.id))this.shorten(body,state);
    body.recomputeMassPropertiesFromColliders();
    body.setLinvel(rotate(q, { x: state.lateralSpeedMps, y: state.verticalSpeedMps ?? 0, z: state.speedMps }), true);
    body.setAngvel(state.angularVelocity ?? { x: 0, y: state.yawRate, z: 0 }, true);
    train?.place();
    return { train,state, body, colliders, input: { ...IDLE_INPUT }, environment: {}, rolledOverS: 0, roll: new RolloverWatch(), ground: {}, groundStep: 0 };
  }

  addAgent(id: string, state: VehicleState): VehicleAgentHandle {
    this.assertLive();
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id) || id === 'player') throw new Error('Invalid physical agent ID');
    if (this.agents.has(id)) throw new Error(`Physical agent already exists: ${id}`);
    if (this.agents.size >= this.maxAgents) throw new Error('Physical agent budget exhausted');
    if (!validateVehicleState(state)) throw new Error('Invalid agent state');
    if (!state.carriedBy&&(this.overlaps(state, this.state) || [...this.agents.values()].some(actor => !actor.state.carriedBy&&this.overlaps(state, actor.state)))) throw new Error('Physical agent spawn overlaps another vehicle');
    const actor = this.createActor(structuredClone(state));
    this.agents.set(id, actor); if(state.carriedBy)this.coastAgent(id); this.bodyRevision++; this.queryNeedsRefresh = true;
    return { state: actor.state, body: actor.body };
  }
  private readonly pulls=new WeakMap<RigidBody,{time:number;x:number;z:number;heading:number;blocked:number}>();
  // A roadside recovery anchor operates when a truck cannot reach a queue.
  // Apply at the centre to avoid a second rollover during sideways recovery.
  pullToShoulder(id:string,anchor:Vec3){
    const actor=this.agents.get(id);
    if(!actor||actor.coasting)return false;
    const body=actor.body,d=sub(anchor,actor.state.position);
    d.y=0;
    const span=length(d);
    if(span<.15)return true;
    const at=actor.state.position,now=actor.state.elapsedS;
    let plan=this.pulls.get(body);
    if(!plan){
      plan={time:-Infinity,x:at.x,z:at.z,heading:0,blocked:0};
      this.pulls.set(body,plan);
    }
    const def=getVehicleDefinition(actor.state.definitionId);
    if(now-plan.time>=1.2){
      const progress=Math.hypot(at.x-plan.x,at.z-plan.z);
      if(Number.isFinite(plan.time)&&progress<.28)plan.blocked++;
      else if(progress>.9)plan.blocked=0;
      plan.x=at.x;plan.z=at.z;plan.time=now;
      const p=body.translation(),rightX=Math.cos(actor.state.heading),rightZ=-Math.sin(actor.state.heading);
      let best=-Infinity;const previousHeading=plan.heading;
      for(let j=0;j<=8;j++){
        const angle=recoveryAngle(j),c=Math.cos(angle),s=Math.sin(angle);
        const dir={x:(d.x*c+d.z*s)/span,y:0,z:(d.z*c-d.x*s)/span};
        const lateral=dir.x*rightX+dir.z*rightZ;
        const extent=(Math.abs(lateral)*def.widthM+Math.sqrt(Math.max(0,1-lateral*lateral))*def.lengthM)*.5;
        const reach=extent+Math.min(5,span+1);
        let free=reach;
        for(const shift of [-.35,0,.35]){
          const ray=new RAPIER.Ray({x:p.x+dir.z*def.widthM*shift,y:p.y,z:p.z-dir.x*def.widthM*shift},dir);
          const hit=this.world.castRay(ray,reach,true,undefined,CAR_GROUPS,undefined,body,
            collider=>!collider.isSensor()&&collider.collisionGroups()!==GROUND_GROUPS&&
              !actor.colliders.includes(collider));
          if(hit)free=Math.min(free,hit.timeOfImpact);
        }
        const previous=plan.blocked>0&&Math.abs(angle-previousHeading)<.3;
        const score=Math.min(2,free-extent)+c-(previous?2:0);
        if(score>best){best=score;plan.heading=angle;}
      }
    }
    const cos=Math.cos(plan.heading),sin=Math.sin(plan.heading);
    const axis={x:(d.x*cos+d.z*sin)/span,y:0,z:(d.z*cos-d.x*sin)/span};
    anchor.x=at.x+axis.x*span;anchor.z=at.z+axis.z*span;
    const speed=dot(axis,body.linvel());
    const acceleration=Math.min(13,Math.max(-6,(Math.min(2,span)-speed)*7));
    body.applyImpulse(scale(axis,body.mass()*acceleration/120),true);
    return true;
  }
  /** A secured wreck moves and collides with the chassis. Only the supported
   * fraction of a lifted car bears on the tow vehicle's suspension. */
  private readonly payloads=new WeakMap<RigidBody,Collider>();
  /** A load on the bed of a truck is part of its body: its weight, and what can touch it. */
  secureLoad(id:string,v:VehicleState,offset:number,rise:number){
    const a=this.agents.get(id);if(!a||this.payloads.has(a.body))return;
    const d=getVehicleDefinition(v.definitionId),truck=getVehicleDefinition(a.state.definitionId);
    const part=this.world.createCollider(RAPIER.ColliderDesc.cuboid(d.widthM*.47,d.heightM*.38,d.lengthM*.46)
      .setTranslation(0,rise+d.heightM*.52-truck.cogHeightM,-offset).setMass(d.massKg).setFriction(.43).setCollisionGroups(CAR_GROUPS)
      .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS),a.body);
    a.colliders.push(part);a.body.recomputeMassPropertiesFromColliders();this.payloads.set(a.body,part);this.bodyRevision++;
  }
  pullCable(truck:string,wreck:string,slack:number){
    const a=this.agents.get(truck),b=this.agents.get(wreck);
    if(!a||!b||a.coasting||b.coasting)return;
    const d=sub(a.body.translation(),b.body.translation()),span=length(d);
    if(span<=slack)return;
    const axis=scale(d,1/span),closing=dot(sub(b.body.linvel(),a.body.linvel()),axis);
    const push=scale(axis,cableForce(span,slack,closing,b.body.mass())/120);
    b.body.applyImpulse(push,true);a.body.applyImpulse(scale(push,-1),true);
  }
  getAgent(id: string): VehicleAgentHandle | undefined {
    const actor = this.agents.get(id); return actor ? { state: actor.state, body: actor.body, sunk: (actor.immersionS ?? 0) >= 5 } : undefined;
  }
  setAgentInput(id: string, input: VehicleInput, environment: VehicleEnvironment = {}): void {
    const actor = this.agents.get(id); if (!actor) throw new Error(`Unknown physical agent: ${id}`);
    actor.input = { ...input }; actor.environment = { ...environment };
  }
  /**
   * Takes a far-off agent's body out of the simulation; whoever drives it then moves its state itself, and `wakeAgent` puts the
   * body back where that state is, at its speed. Nothing can touch it meanwhile, so only for a car with nobody near.
   */
  coastAgent(id: string): void {
    const actor = this.agents.get(id); if (!actor || actor.coasting) return;
    if(actor.train){
      for(const u of actor.train.units)u.body.setEnabled(false);
      delete actor.state.trailerPoses;
    }
    this.clearFragments(actor.body);
    actor.coasting = true; actor.body.setEnabled(false);
  }
  isCoasting(id: string): boolean { return !!this.agents.get(id)?.coasting; }
  wakeAgent(id: string): void {
    const actor = this.agents.get(id); if (!actor?.coasting) return;
    const { state, body } = actor, q = state.rotation ?? { x: 0, y: Math.sin(state.heading / 2), z: 0, w: Math.cos(state.heading / 2) };
    delete actor.coasting; body.setEnabled(true);
    actor.groundStep=0;actor.ground={};
    body.setTranslation(sub(state.position, this.origin), true); body.setRotation(q, true);
    body.setLinvel(rotate(q, { x: state.lateralSpeedMps, y: state.verticalSpeedMps ?? 0, z: state.speedMps }), true);
    body.setAngvel(state.angularVelocity ?? { x: 0, y: state.yawRate, z: 0 }, true);
    actor.train?.place();
  }
  removeAgent(id: string): VehicleState | null {
    const actor = this.agents.get(id); if (!actor) return null;
    if (!actor.coasting) this.syncActor(actor.state, actor.body);
    this.clearFragments(actor.body);
    const preserved = structuredClone(actor.state);
    if(actor.train)for(const u of actor.train.units)this.world.removeRigidBody(u.body);
    this.world.removeRigidBody(actor.body); this.agents.delete(id); this.bodyRevision++; this.queryNeedsRefresh = true;
    for (const key of this.crashes.keys()) if (key.startsWith(`${id}:`) || key.endsWith(`:${id}`)) this.crashes.delete(key);
    this.landedAt.delete(id);
    return preserved;
  }
  private overlaps(a: VehicleState, b: VehicleState): boolean {
    const da = getVehicleDefinition(a.definitionId), db = getVehicleDefinition(b.definitionId);
    if (Math.abs(a.position.y - b.position.y) > Math.max(da.heightM, db.heightM)) return false;
    const ax = { x: Math.cos(a.heading), z: -Math.sin(a.heading) }, az = { x: Math.sin(a.heading), z: Math.cos(a.heading) };
    const bx = { x: Math.cos(b.heading), z: -Math.sin(b.heading) }, bz = { x: Math.sin(b.heading), z: Math.cos(b.heading) };
    const dx = a.position.x - b.position.x, dz = a.position.z - b.position.z;
    for (const axis of [ax, az, bx, bz]) {
      const extentA = Math.abs(axis.x * ax.x + axis.z * ax.z) * da.widthM * 0.455 + Math.abs(axis.x * az.x + axis.z * az.z) * da.lengthM * 0.46;
      const extentB = Math.abs(axis.x * bx.x + axis.z * bx.z) * db.widthM * 0.455 + Math.abs(axis.x * bz.x + axis.z * bz.z) * db.lengthM * 0.46;
      if (Math.abs(dx * axis.x + dz * axis.z) >= extentA + extentB + 0.15) return false;
    }
    return true;
  }

  /** Cast from above the tile, even if a wheel ray already starts below its surface.
   * Road decks and overhead structures are separate colliders and are never sampled. */
  private groundAt(x: number, z: number): number | undefined {
    let highest: number | undefined;
    const atX = x + this.origin.x, atZ = z + this.origin.z;
    for (const [collider,{top,lowest,minX,maxX,minZ,maxZ}] of this.terrainTops) {
      // Half a metre of margin: the collider's own coordinates are 32-bit.
      if (atX < minX - .5 || atX > maxX + .5 || atZ < minZ - .5 || atZ > maxZ + .5) continue;
      const y = top - this.origin.y + 1;
      const ray = new RAPIER.Ray({x,y,z},{x:0,y:-1,z:0});
      const hit = collider.castRayAndGetNormal(ray,top-lowest+2,true);
      if (hit) highest = Math.max(highest ?? -Infinity,y-hit.timeOfImpact);
    }
    return highest;
  }

  /** Surfaces, obstacles and fixtures within this distance of a place in the physics frame. */
  private fixedNear(at: Readonly<Vec3>, reachM: number): Collider[] {
    const x = at.x + this.origin.x, y = at.y + this.origin.y, z = at.z + this.origin.z, near: Collider[] = [];
    // Half a metre of margin: the collider's own coordinates are 32-bit.
    const reach = reachM + .5;
    for (const [collider, e] of this.extents) if (collider.collisionGroups()!==0 && x > e.minX - reach && x < e.maxX + reach && z > e.minZ - reach && z < e.maxZ + reach && y > e.lowest - reach && y < e.top + reach) near.push(collider);
    return near;
  }

  /** Surfaces that a camera looks over or through: barriers, railings, signs. */
  readonly low = new Set<Collider>();
  /** The lids of houses, whose faces look down. */
  readonly lids = new Set<Collider>();
  /** For the cameras (camera-solids.ts): what they may not go through, near a place in the route's frame. */
  *wallsNear(at: Readonly<Vec3>, reachM: number): Generator<Collider> {
    const reach = reachM + .5;
    for (const [collider, e] of this.extents) if (!this.low.has(collider) && !this.fixtures.has(collider) && collider.isEnabled() && at.x > e.minX - reach && at.x < e.maxX + reach && at.z > e.minZ - reach && at.z < e.maxZ + reach && at.y > e.lowest - reach && at.y < e.top + reach) {
      yield collider; const steep = this.steep.get(collider); if (steep) yield steep;
    }
  }
  *tallVehicles(): Generator<VehicleState> { for (const { state } of this.agents.values()) if (getVehicleDefinition(state.definitionId).heightM >= TALL_VEHICLE_M) yield state; }

  /** Height of the surface the wheels run on (road, shoulder or ground) at a place in the route frame, looked for from
   * `aboveM` over the expected height to as far under it. Walls, posts and vehicles do not count. */
  private readonly debrisFloor=(x:number,z:number,y:number)=>this.roadHeightAt(x,z,y,.6,8);
  roadHeightAt(x: number, z: number, expectedY: number, aboveM = .7, reachM = 2 * aboveM): number | undefined {
    const from = { x: x - this.origin.x, y: expectedY - this.origin.y + aboveM, z: z - this.origin.z }, ray = new RAPIER.Ray(from, { x: 0, y: -1, z: 0 });
    let reach: number | null = null;
    // As for the wheels: colliders added or moved since the last step are only found one by one.
    if (this.queryNeedsRefresh) {
      for (const collider of this.fixedNear(from, reachM + 1)) if (this.surfaces.has(collider)) { const at = collider.castRay(ray, reachM, true); if (at >= 0 && at <= reachM) reach = Math.min(reach ?? Infinity, at); }
    } else reach = this.world.castRay(ray, reachM, true, undefined, WHEEL_RAY_GROUPS, undefined, undefined, collider => this.surfaces.has(collider))?.timeOfImpact ?? null;
    return reach === null ? undefined : from.y - reach + this.origin.y;
  }

  /** Breaks the tree, pole or sign that a car runs into, if it is fast enough, and marks the car where it stood. */
  private breakThrough(state: VehicleState, body: RigidBody, dt: number) {
    const broken = this.trees.strike(state, body, dt) ?? this.land.strike(state, body, dt); if (!broken) return;
    const { tree, deltaVMps, harmMps } = broken, increment = blowDamage(harmMps), at = rotate(inverse(body.rotation()), { x: tree.x - state.position.x, y: 0, z: tree.z - state.position.z });
    dentBody(state, { at, side: 'front', dv: harmMps, increment, narrow: true });
    return { tree, deltaVMps, totalled: applyCollision(state, { deltaVMps: harmMps, side: 'front', increment }) };
  }
  /** The first building or wall in the way of a fall. */
  private readonly inTheWay: InTheWay = (x, y, z, dx, dz, reachM) => {
    const solid = (c: Collider) => !c.parent() && c.shapeType() !== RAPIER.ShapeType.Cylinder;
    const at = (up: number, far: number) => this.world.castRay(new RAPIER.Ray({ x: x - this.origin.x, y: y - this.origin.y + up, z: z - this.origin.z }, { x: dx, y: 0, z: dz }), far, true, undefined, STANDING_GROUPS, undefined, undefined, solid)?.timeOfImpact;
    const awayM = at(.6, reachM); if (awayM === undefined) return null;
    let highM = .8; for (let up = 1; up < reachM + 1 && at(up, awayM + .7) !== undefined; up += .7) highM = up + .35;
    return { awayM, highM };
  };

  private supportTerrain() {
    const p = this.body.translation();
    let floor = this.groundAt(p.x,p.z);
    if (floor === undefined) {
      // Interpolate only narrow cracks bounded by nearby terrain on both sides.
      for (const [dx,dz] of [[2,0],[0,2]] as const) {
        const a=this.groundAt(p.x-dx,p.z-dz), b=this.groundAt(p.x+dx,p.z+dz);
        if (a!==undefined && b!==undefined && Math.abs(a-b)<2) { floor=(a+b)/2; break; }
      }
    }
    if (floor===undefined || p.y>=floor+.12) return;
    // Where the next stretch's hillside loads over the road, a car on the road stays on it: standing it on
    // that ground threw it tens of metres into the air.
    if (this.onDeck && floor-p.y>DECK_COVER_M) return;
    const velocity=this.body.linvel();
    this.body.setTranslation({...p,y:floor+getVehicleDefinition(this.state.definitionId).cogHeightM},true);
    if (velocity.y<0) this.body.setLinvel({...velocity,y:0},true);
    this.queryNeedsRefresh=true;
  }

  /** The player's car and the vehicles around it, as seen from above: what beside the road has to be solid. */
  private readonly places: Vec3[] = [];
  /** The middles of the player's car and of every other that moves by itself. */
  get vehiclePlaces(): readonly Vec3[] { const all = this.places; all.length = 0; all.push(this.state.position); for (const actor of this.agents.values()) if (!actor.coasting) all.push(actor.state.position); return all; }
  /** The vehicles seen from above, the player's first. */
  carsNear(): PlanOfCar[] {
    const plan = (state: VehicleState): PlanOfCar => { const def = getVehicleDefinition(state.definitionId); return { x: state.position.x, z: state.position.z, heading: state.heading, halfLengthM: def.lengthM * .46, halfWidthM: def.widthM * .455 }; };
    const cars = [plan(this.state)], { x, z } = cars[0]!;
    for (const actor of this.agents.values()) if (!actor.coasting && Math.hypot(actor.state.position.x - x, actor.state.position.z - z) < this.trees.radiusM) cars.push(plan(actor.state));
    return cars;
  }

  /** Sets the horizontal part of the player's speed along a direction; called between steps, so it is no impact. */
  limitSpeedAlong(direction: Readonly<{ x: number; z: number }>, limit: (speedMps: number) => number): void {
    const v = this.body.linvel(), along = v.x * direction.x + v.z * direction.z, change = limit(along) - along;
    if (change) this.body.setLinvel({ x: v.x + direction.x * change, y: v.y, z: v.z + direction.z * change }, true);
  }

  step(input: VehicleInput, environment: VehicleEnvironment = {}, dt = VEHICLE_FIXED_DT, inTunnel = false): VehicleTelemetry {
    this.assertLive();
    if (Math.abs(dt - VEHICLE_FIXED_DT) > 1e-10) throw new Error('PhysicsWorld requires a fixed 120 Hz step');
    const at = this.body.translation();
    this.trees.update(at.x + this.origin.x, at.z + this.origin.z);
    this.trees.updateAgentPosts(this.agents.values());
    if (this.land.due(at.x + this.origin.x, at.z + this.origin.z)) this.land.update(this.carsNear());
    if(rubble.length){
      const v=this.state,drag=sweep(v.position,v.heading,v.speedMps,dt,environment.windForwardMps??0,this.debrisFloor);
      for(const actor of this.agents.values()){
        const a=actor.state;
        if(Math.abs(a.position.x-v.position.x)>125||Math.abs(a.position.z-v.position.z)>125)continue;
        const resistance=pushFragments(a.position,a.heading,a.speedMps);
        if(resistance)actor.body.applyImpulse(scale(actor.body.linvel(),-actor.body.mass()*resistance*dt/Math.max(1,Math.abs(a.speedMps))),true);
      }
      if(drag)this.body.applyImpulse(scale(this.body.linvel(),-this.body.mass()*drag*dt/Math.max(1,Math.abs(v.speedMps))),true);
    }
    this.parked.simulate();
    const telemetry = this.applyVehicleForces(this.state, this.body, input, environment, dt, undefined, inTunnel);
    for (const actor of this.agents.values()) if (!actor.coasting) this.applyVehicleForces(actor.state, actor.body, actor.input, actor.environment, dt, actor);
    for (const field of [this.trees, this.land]) if (field.down.size) field.advance(dt, (x, z, y) => this.roadHeightAt(x, z, y, 3), (tree, fall) => {
      const hit = hitByTree(tree, fall, this.state);
      if (hit) {
        this.impactCount++; this.treeImpactCount++; this.peakImpactDeltaVMps = Math.max(this.peakImpactDeltaVMps, hit.deltaVMps);
        this.lastImpact = { tree, side: hit.side, deltaVMps: hit.deltaVMps, elapsedS: this.state.elapsedS, position: { ...this.state.position }, otherActorId: null, ...(hit.totalled ? { totalled: hit.totalled } : {}) };
      }
      for (const a of this.agents.values()) if (!a.coasting) hitByTree(tree, fall, a.state);
    }, this.inTheWay);
    for (const a of this.agents.values()) if (!a.coasting) this.breakThrough(a.state, a.body, dt);
    const broken = this.breakThrough(this.state, this.body, dt);
    if (broken) {
      const { tree, deltaVMps, totalled } = broken;
      this.lastImpact = { deltaVMps, side: 'front', tree, elapsedS: this.state.elapsedS, position: { ...this.state.position }, otherActorId: null, ...(totalled ? { totalled } : {}) };
      this.impactCount++; this.treeImpactCount++; this.peakImpactDeltaVMps = Math.max(deltaVMps, this.peakImpactDeltaVMps);
    }
    if (this.breaking.size) this.slowInWalls(dt);
    // Chassis velocity before the solver runs: an impact's delta-v is bounded by how much the
    // chassis velocity actually changed. Rapier's contact force for one step includes position
    // correction and can read several times higher than the real change (a 60 km/h wall hit
    // reported 39 m/s), which would wrongly total cars at ordinary speeds.
    this.preStepVelocity.clear();
    this.preStepVelocity.set(this.body.handle, this.body.linvel());
    for (const actor of this.agents.values()) if (!actor.coasting) this.preStepVelocity.set(actor.body.handle, actor.body.linvel());
    this.world.timestep = dt;
    for(const actor of this.agents.values())if(!actor.coasting&&actor.train)
      for(const u of actor.train.units)this.preStepVelocity.set(u.body.handle,u.body.linvel());
    this.stepSolver(); this.queryNeedsRefresh = false;
    this.readImpacts(dt);
    if(this.cargo.size)this.moveLoads();
    if (!inTunnel && this.terrainTops.size) this.supportTerrain();
    const playerRotation=this.body.rotation(), playerVelocity=this.body.linvel();
    const upY=1-playerRotation.z*(2*playerRotation.z)-playerRotation.x*(2*playerRotation.x);
    const speedNow=length(playerVelocity);
    this.rolledOverS = upY < 0.15 && speedNow < 4 ? this.rolledOverS + dt : 0;
    const rollSpeed = this.playerRoll.update(upY, speedNow);
    if (rollSpeed !== null) {
      // Going over at speed can total the car (totalled.ts); a slow tip is righted by the game below.
      const totalled = applyCollision(this.state, { deltaVMps: 0, side: 'bottom', rollOver: true, rollOverSpeedMps: rollSpeed });
      this.impactCount++;
      this.lastImpact = { deltaVMps: rollSpeed, side: 'bottom', rollOver: true, rollOverSpeedMps: rollSpeed, elapsedS: this.state.elapsedS, position: add(this.body.translation(), this.origin), otherActorId: null, ...(totalled ? { totalled } : {}) };
    }
    // A car resting on its roof or side is put back on the road by the game, not written off.
    if (this.rolledOverS > 2) { this.playerRolledOver = true; this.rolledOverS = 0; }
    this.syncActor(this.state, this.body, playerRotation, playerVelocity);
    this.moveFragments(this.state,this.body);
    for (const actor of this.agents.values()) {
      if (actor.coasting) continue;
      const agentRotation=actor.body.rotation(), agentVelocity=actor.body.linvel();
      const actorUpY=1-agentRotation.z*(2*agentRotation.z)-agentRotation.x*(2*agentRotation.x);
      const actorSpeed=length(agentVelocity);
      actor.rolledOverS = actorUpY < 0.15 && actorSpeed < 4 ? actor.rolledOverS + dt : 0;
      const actorRollSpeed = actor.roll.update(actorUpY, actorSpeed);
      if (actorRollSpeed !== null) applyCollision(actor.state, { deltaVMps: 0, side: 'bottom', rollOver: true, rollOverSpeedMps: actorRollSpeed });
      if (actor.rolledOverS > 2) { applyCollision(actor.state, { deltaVMps: 0, side: 'bottom', rollOver: true }); actor.rolledOverS = 0; }
      this.syncActor(actor.state, actor.body, agentRotation, agentVelocity);
      actor.train?.capture();
      this.moveFragments(actor.state,actor.body);
    }
    return telemetry;
  }

  /** Where a wheel meets the plane it stood on a step ago; null when it does not reach it, or that ground is gone. */
  private sameGround(ground: GroundPlane | undefined, mount: Vec3, down: Vec3, reach: number): { timeOfImpact: number; normal: Vec3; collider: Collider } | null {
    if (!ground || !this.surfaces.has(ground.collider)) return null;
    const slope = dot(down, ground.normal); if (slope > -.2) return null;
    const timeOfImpact = dot(sub(sub(ground.at, this.origin), mount), ground.normal) / slope;
    return timeOfImpact > 0 && timeOfImpact <= reach ? { timeOfImpact, normal: ground.normal, collider: ground.collider } : null;
  }

  /**
   * One solver step. `World.step` afterwards looks through every body, collider and joint twice for ones the engine made or
   * removed by itself (torn soft bodies): there are none here, and with some 450 colliders that took a third of the solver's own time.
   */
  private stepSolver(): void {
    const w = this.world;
    w.physicsPipeline.step(w.gravity, w.integrationParameters, w.islands, w.broadPhase, w.narrowPhase, w.bodies, w.colliders, w.softBodies, w.impulseJoints, w.multibodyJoints, w.ccdSolver, this.events);
  }
  private applyVehicleForces(state: VehicleState, body: RigidBody, input: VehicleInput, environment: VehicleEnvironment, dt: number, agent?: AgentRecord, tunnel = false): VehicleTelemetry {
    if(state.collapse&&crushed(state.collapse)+.002<(this.shortened.get(body)??0))this.shorten(body,state);
    if(!state.collapse&&this.shortened.delete(body)){
      const d=getVehicleDefinition(state.definitionId),box=body.collider(0);
      box.setHalfExtents({x:d.widthM*.455-CORNER_M,y:d.heightM*.20-CORNER_M,z:d.lengthM*.46-CORNER_M});
      box.setTranslationWrtParent({x:0,y:d.heightM*.40-d.cogHeightM,z:0});
    }
    const def = helpedDefinition(getVehicleDefinition(state.definitionId), environment.autodriveHelp);
    const p = body.translation(), q = body.rotation(), inv = inverse(q);
    const up = rotate(q, { x: 0, y: 1, z: 0 });
    const forward = rotate(q, { x: 0, y: 0, z: 1 });
    const velocity = body.linvel(), localVelocity = rotate(inv, velocity), spin = body.angvel();
    const localAngular = rotate(inv, spin);
    // The body's mass sits at its origin (createActor), so a point's velocity and a force's moment are worked out here: every
    // vector handed to Rapier is an object of its own there, made and thrown away, some forty a car a step.
    const train=agent?.train;
    const com=train?body.worldCom():p;
    const down = scale(up, -1), reach = def.wheelRadiusM + def.suspensionTravelM;
    const wheelContacts: Partial<Record<WheelId, WheelContact>> = {};
    const hits = new Map<WheelId, { point: Vec3; normal: Vec3 }>(); let onDeck = false, paved = 0, beneath: Collider[] | null = null;
    for (const id of WHEEL_IDS) {
      const off=wheelOff(state,id),span=off?reach-def.wheelRadiusM*HUB_DROP:reach;
      const front = id.startsWith('front'), left = id.endsWith('Left');
      const staticLoad = def.massKg * GRAVITY * (front ? def.frontWeightFraction : 1 - def.frontWeightFraction) / 2;
      const mount = { x: (left ? -1 : 1) * def.trackM / 2,
        y: def.wheelRadiusM - def.cogHeightM + def.suspensionTravelM - staticLoad / def.springRateNPerM,
        z: (train?.nose??0)+(train?.base??def.wheelbaseM) * (front ? 1 - def.frontWeightFraction : -def.frontWeightFraction) };
      const mountWorld = add(p, rotate(q, mount));
      // Newly inserted/rebased colliders have not reached Rapier's broad phase yet.
      // Query their local BVHs directly for this one tick; this avoids an airborne rebase frame.
      let hit: { timeOfImpact: number; normal: Vec3; collider: Collider } | null = null;
      if (this.queryNeedsRefresh) {
        const ray=new RAPIER.Ray(mountWorld,down);
        for (const collider of beneath ??= this.fixedNear(p, def.lengthM + span)) {
          const candidate = collider.castRayAndGetNormal(ray, span, true);
          if (candidate && (!hit || candidate.timeOfImpact < hit.timeOfImpact)) hit = { timeOfImpact: candidate.timeOfImpact, normal: candidate.normal, collider };
        }
      } else if (agent && agent.groundStep & 1 && (hit = this.sameGround(agent.ground[id], mountWorld, down, span))) {
        // The other drivers' wheels look for the ground every other step and run on along the same plane in between, half a metre at most.
      } else {
        const ray=new RAPIER.Ray(mountWorld,down);
        hit = this.world.castRayAndGetNormal(ray, span, true, undefined, WHEEL_RAY_GROUPS, undefined, body);
        if (agent) { if (hit) agent.ground[id] = { normal: normalized(hit.normal), at: add(add(mountWorld, scale(down, hit.timeOfImpact)), this.origin), collider: hit.collider }; else delete agent.ground[id]; }
      }
      if (hit) hit.normal = normalized(hit.normal);
      if (hit && dot(hit.normal, up) > 0.2) {
        let compression = Math.max(0, Math.min(def.suspensionTravelM, span - hit.timeOfImpact));
        const point = add(mountWorld, scale(up, -hit.timeOfImpact));
        const wheelVelocity = add(velocity, cross(spin, sub(mountWorld, com)));
        const groundBody = hit.collider.parent();
        const groundVelocity = groundBody ? groundBody.velocityAtPoint(point) : { x: 0, y: 0, z: 0 };
        const ground = this.terrainTops.has(hit.collider);
        const shoulder = !ground && this.shoulders.has(hit.collider);
        const edge = environment.roadEdge, x = point.x+this.origin.x, z = point.z+this.origin.z;
        const strip = !!edge && Math.abs(Math.abs((x-edge.x)*edge.cos-(z-edge.z)*edge.sin)-edge.half+.2)<.16;
        const speed = Math.abs(localVelocity.z);
        const wet = environment.precipitation?.kind === 'rain' && !tunnel ? environment.precipitation.wetness : 0;
        const bare = ground && !this.pavedGround?.(x, z);
        const gripScale = patchGrip(bare,shoulder,strip,wet,speed,x,z);
        if (speed > 1 && (strip || shoulder || bare)) {
          const bump = strip && edge ? .005*Math.cos(8*((z-edge.z)*edge.cos+(x-edge.x)*edge.sin+edge.at))
            : (bare?.008:.004)*Math.sin(2.3*x+1.1*z)*Math.cos(.83*x-2*z);
          compression = Math.max(0,Math.min(def.suspensionTravelM,compression+bump*Math.min(1,speed/6)));
        }
        wheelContacts[id] = { grounded: true, gripScale: off ? gripScale * HUB_GRIP : gripScale, compressionM: compression, suspensionNormalDot: dot(hit.normal, up),
          compressionVelocityMps: suspensionCompressionVelocity(up, hit.normal, hit.timeOfImpact, wheelVelocity, groundVelocity, spin) };

        hits.set(id, { point, normal: hit.normal }); onDeck ||= !ground; if (agent && !ground && this.surfaces.has(hit.collider)) paved++;
      } else wheelContacts[id] = { grounded: false, compressionM: 0, compressionVelocityMps: 0 };
    }
    if (agent) {
      agent.groundStep++;
      if (paved === 4 !== !!agent.onRoad) { agent.onRoad = paved === 4; for (const collider of agent.colliders) collider.setCollisionGroups(agent.onRoad ? ON_ROAD_GROUPS : CAR_GROUPS); }
    } else this.onDeck = onDeck;
    const telemetry = stepVehicle(state, input, {
      ...environment, gradeRad: Math.asin(Math.max(-1, Math.min(1, dot(forward, this.gravityUp)))), integrateMotion: false, wheelContacts,
      externalMotion: { position: add(p, this.origin), heading: Math.atan2(forward.x, forward.z), speedMps: localVelocity.z, lateralSpeedMps: localVelocity.x, yawRate: localAngular.y },
    }, dt);
    if(train)train.suspend(input,environment.grip??1);
    else if (agent && isRig(def.id) && agent.colliders.length>1) {
      advanceHitches(def,state,dt);
      const pieces=segments(def,state.steeringAngleRad,state.hitches,this.rigParts);
      for(let i=0;i<pieces.length;i++){
        const shape=agent.colliders[i]!,part=pieces[i];
        const p=this.rigLocal,q=this.rigTurn;
        p.x=part.x;p.y=def.heightM*.585-def.cogHeightM;p.z=part.z;
        q.y=Math.sin(part.angle/2);q.w=Math.cos(part.angle/2);
        shape.setTranslationWrtParent(p);
        shape.setRotationWrtParent(q);
      }
    }
    body.resetForces(true); body.resetTorques(true);
    let lateralYawTorque = 0, total = add(scale(forward, -telemetry.dragForceN), scale(up, -telemetry.downforceN)), moment = { x: 0, y: 0, z: 0 };
    if (!agent || !onDeck || agent.immersionS) {
      const point = { ...state.position, y: state.position.y - def.cogHeightM };
      let depth = onDeck || tunnel ? 0 : this.water.depth(point);
      let currentX = this.water.vx, currentZ = this.water.vz;
      if (!onDeck && !tunnel && depth < .18) {
        for (const hit of hits.values()) {
          const wheel = this.water.depth(add(hit.point,this.origin));
          // A deep plunge starts when the chassis enters, not at the leading tyre.
          if (wheel < .65 && Math.min(.17,wheel) > depth) {
            depth = Math.min(.17,wheel);
            currentX = this.water.vx;
            currentZ = this.water.vz;
          }
        }
      }
      const elapsed = agent ? agent.immersionS ?? 0 : this.submerged;
      const immersed = depth > (elapsed ? .18 : .65) ? elapsed + dt : 0;
      const speed = Math.hypot(velocity.x, velocity.z);
      if (agent) agent.immersionS = immersed;
      else {
        this.submerged = immersed;
        this.splash = depth > 0 && !this.wet && speed > 1 ? { position: point, depthM: depth, speedMps: speed } : null;
        this.wet = depth > 0;
      }
      if (depth > 0) {
        const { drag, buoyancy } = immersion(depth, speed, immersed);
        const relative = {x:velocity.x-currentX,y:velocity.y,z:velocity.z-currentZ};
        total = add(total, scale(relative, -def.massKg * drag));
        // Centre of buoyancy is aft of the CG on nose-heavy cars.
        if (immersed > 0) {
          const arm = (def.frontWeightFraction-.5)*def.wheelbaseM;
          moment = scale(cross(up,forward),def.massKg*(arm*GRAVITY*buoyancy-localAngular.x*.93));
        }
        total = add(total, scale(this.gravityUp, def.massKg * GRAVITY * buoyancy));
      }
    }
    for (const wheel of telemetry.wheelForces) {
      const hit = hits.get(wheel.id);
      if (!hit || !wheel.grounded) continue;
      // Independently projecting the two chassis axes makes a non-orthogonal
      // frame on compound slopes, magnifying the already bounded tyre force.
      // normal × forward preserves right-handed road directions and its norm.
      // Supported contacts have normal·up > .2; because forward is perpendicular
      // to up, its projected length is also > .2 (never near-degenerate here).
      const tangentForward = tangent(forward, hit.normal), tangentRight = normalized(cross(hit.normal, tangentForward));
      // stepVehicle projects the axial suspension force into this actual normal
      // load. Support and tyre forces share one orthonormal contact frame.
      const share=train?.share??1;
      const drive=train&&input.brake>.01?share:1;
      const force = add(add(scale(tangentForward, wheel.forceLocalN.z*drive), scale(tangentRight, wheel.forceLocalN.x*share)), scale(hit.normal, wheel.forceLocalN.y*share));
      // The same push either way: handed over wheel by wheel for the player's car, summed first for the many others.
      if (agent) { total = add(total, force); moment = add(moment, cross(sub(hit.point, com), force)); } else body.addForceAtPoint(force, hit.point, true);
      lateralYawTorque += wheel.positionLocalM.z * wheel.forceLocalN.x;
    }
    // Gravity is applied by Rapier. Tire forces already include drive, brake, roll and engine braking.
    moment=add(moment,scale(up,(telemetry.yawTorqueNm-lateralYawTorque)*(train?.share??1)));
    body.addForce(total,true);
    body.addTorque(moment,true);
    return telemetry;
  }

  /** Shift all physics objects atomically while global saved position remains unchanged. */
  rebase(delta: Vec3): void {
    this.assertLive();
    if (![delta.x, delta.y, delta.z].every(Number.isFinite)) throw new Error('Invalid origin shift');
    this.origin.x += delta.x; this.origin.y += delta.y; this.origin.z += delta.z;
    this.world.forEachRigidBody(body => body.setTranslation(sub(body.translation(), delta), true));
    for (const collider of [...this.surfaces.keys(), ...this.staged.keys(), ...this.steep.values(), ...this.obstacles.keys(), ...this.fixtures]) collider.setTranslation(sub(collider.translation(), delta));
    this.trees.rebase(); this.land.rebase();
    this.world.propagateModifiedBodyPositionsToColliders(); this.queryNeedsRefresh = true; this.syncState();
    for (const actor of this.agents.values()) if (!actor.coasting) this.syncActor(actor.state, actor.body);
  }

  private syncState(): void { this.syncActor(this.state, this.body); }
  private syncActor(state: VehicleState, body: RigidBody, q=body.rotation(), velocity=body.linvel()): void {
    const p = body.translation(), inv = inverse(q), spin=body.angvel();
    const v = rotate(inv, velocity), w = rotate(inv, spin);
    const forward = rotate(q, { x: 0, y: 0, z: 1 });
    state.position = add(p, this.origin); state.heading = Math.atan2(forward.x, forward.z);
    state.speedMps = v.z; state.lateralSpeedMps = v.x; state.yawRate = w.y;
    state.rotation = { ...q }; state.verticalSpeedMps = v.y; state.angularVelocity = { ...spin };
  }

  private readonly cargo=new Map<RigidBody,Load>();
  private readonly spilled=new WeakSet<VehicleState>();
  private spawnCargo(kind:number,at:Vec3){
      const body=this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(at.x,at.y,at.z).setLinearDamping(.12).setAngularDamping(.9).setCcdEnabled(true));
      const shape=kind===0?RAPIER.ColliderDesc.cylinder(1.16,.2):kind===2?RAPIER.ColliderDesc.ball(.19):RAPIER.ColliderDesc.cuboid(.42,.33,.36);
      this.world.createCollider(shape.setMass([170,44,15,26][kind]).setFriction(.68).setRestitution(.13),body);
      return body;
  }
  private spill(v:VehicleState,b:RigidBody){
    const kind=cargoKind(v.definitionId);
    if(kind<0||this.spilled.has(v))return;
    this.spilled.add(v);
    const p=b.translation(),q=b.rotation(),speed=b.linvel();
    for(let i=0;i<4&&this.cargo.size<12;i++){
      const side=i%2?1:-1;
      const at=add(p,rotate(q,{x:side*1.7,y:1.5,z:-1-Math.floor(i/2)*2.7}));
      const body=this.spawnCargo(kind,at);
      const rot=kind===0?{x:.70710678,y:0,z:0,w:.70710678}:q;
      body.setRotation(rot,true);body.setLinvel(add(scale(speed,.62),rotate(q,{x:side*3,y:2,z:-1})),true);
      body.setAngvel({x:i+1,y:side,z:side*2},true);
      const load={...add(at,this.origin),kind,q:{...rot}};
      this.cargo.set(body,load);loads.add(load);
    }
  }
  private moveLoads(clear=false){
    for(const [body,load] of this.cargo){
      const p=body.translation();
      load.x=p.x+this.origin.x;load.y=p.y+this.origin.y;load.z=p.z+this.origin.z;
      Object.assign(load.q,body.rotation());
      if(clear||Math.hypot(load.x-this.state.position.x,load.z-this.state.position.z)>820||load.y<this.state.position.y-100){
        this.world.removeRigidBody(body);loads.delete(load);this.cargo.delete(body);
      }
    }
  }
  /** Bodies whose box is shorter than their car, and by how much in all: the box grows back while the car is mended. */
  private readonly shortened=new WeakMap<RigidBody,number>();
  private shorten(body:RigidBody,state:VehicleState){
    const z=state.collapse!;this.shortened.set(body,crushed(z));
    const def=getVehicleDefinition(state.definitionId),box=body.collider(0);
    const halfW=def.widthM*.455-(z.left+z.right)/2,halfL=def.lengthM*.46-(z.front+z.rear)/2;
    box.setHalfExtents({x:halfW-CORNER_M,y:def.heightM*.2-CORNER_M,z:halfL-CORNER_M});
    box.setTranslationWrtParent({x:(z.left-z.right)/2,y:def.heightM*.4-def.cogHeightM,z:(z.rear-z.front)/2});
  }

  private readImpacts(dt: number): void {
    // Most steps bring no such event: who owns which collider is looked up only when one does.
    let owners: Map<number, Owner> | null = null; const touches = this.touches; touches.length = 0;
    this.events.drainContactForceEvents(event => {
      if (!owners) {
        owners = new Map();
        for (const collider of this.chassisColliders) owners.set(collider.handle, { id: 'player', state: this.state, body: this.body });
        for (const [id, actor] of this.agents) for (const collider of actor.colliders) owners.set(collider.handle, { id, state: actor.state, body: collider.parent() ?? actor.body });
      }
      const one = event.collider1(), two = event.collider2(), total = event.totalForce();
      // Rapier's force acts on collider2 (a car driving into a wall as collider1 reads +forward); the force on collider1 is the opposite.
      for (const [handle, other, sign] of [[one, two, -1], [two, one, 1]] as const) {
        const actor = owners.get(handle); if (!actor) continue;
        const target = owners.get(other), force = scale(total, sign), size = length(force);
        // A car touches a thing with several of its shapes at once: that is one crash.
        const same = touches.find(t => t.actor.body === actor.body && (t.other === other || target && t.target?.id === target.id));
        if (!same) touches.push({ actor, target, handle, other, force, size, most: size });
        else { same.force = add(same.force, force); same.size += size; if (size > same.most) { same.most = size; same.handle = handle; same.other = other; } }
      }
    });
    for (const touch of touches) {
      const { actor, target, other, force } = touch, { state, body } = actor, before = this.preStepVelocity.get(body.handle), now = state.elapsedS;
      const size = Math.max(1e-6, length(force)), push = scale(force, 1 / size), change = before ? sub(body.linvel(), before) : null;
      // Rapier's force includes its correction of overlaps and can read several times too high: the car's own change of speed is the limit, shared by all that it touches.
      let all = 0; for (const t of touches) if (t.actor.body === body) all += t.size;
      const deltaV = Math.min(size * dt / Math.max(1, body.mass()), change ? length(change) * touch.size / all : Infinity);
      const touched = this.world.getCollider(other), key = `${actor.id}:${target?.id ?? other}`, local = rotate(inverse(body.rotation()), force);
      const side: CollisionEvent['side'] = Math.abs(local.y) > Math.max(Math.abs(local.x), Math.abs(local.z)) ? 'bottom' : Math.abs(local.x) > Math.abs(local.z) ? (local.x > 0 ? 'left' : 'right') : (local.z < 0 ? 'front' : 'rear');
      // The floor on the road, the verge or a bank, held up by it, is driving and no crash. Only a very hard landing counts.
      if (push.y > .55 && this.isGround(touched)) {
        // On its back or its side: the road presses the roof in.
        if (side === 'bottom' && local.y < 0 && deltaV > .5) dentBody(state, { at: { x: 0, y: 0, z: 0 }, side, dv: deltaV, increment: blowDamage(deltaV) });
        if (deltaV < 12 || now - (this.landedAt.get(actor.id) ?? -Infinity) < .2) continue;
        this.landedAt.set(actor.id, now); this.tell(touch, deltaV, side, false, applyCollision(state, { deltaVMps: deltaV - 2.5, side })); continue;
      }
      if (!before || !change) continue;
      // What is no car (a prop, a falling tree) keeps no record of its speed before the step: it follows from what the blow gave it.
      const thing = target ? null : touched.parent(), met = target ? this.preStepVelocity.get(target.body.handle) : thing?.isDynamic() ? add(thing.linvel(), scale(change, body.mass() / Math.max(.1, thing.mass()))) : undefined, relative = met ? sub(before, met) : before;
      let axis = push; const points: Vec3[] = [];
      this.world.contactPair(this.world.getCollider(touch.handle), touched, m => {
        if (!m.numSolverContacts()) return;
        const n = m.normal(); axis = dot(n, force) < 0 ? scale(n, -1) : n; const p = m.solverContactPoint(0); if (p) points.push(p);
      });
      // A blow that is over within one step leaves no contact to read: then the place on the thing nearest to the car.
      const point = points.at(-1) ?? touched.projectPoint(body.translation(), false)?.point;
      const closing = Math.max(0, -dot(relative, axis)), slide = Math.sqrt(Math.max(0, dot(relative, relative) - closing * closing)), axial = Math.min(deltaV, Math.abs(dot(change, axis)));
      const wall = !target && !touched.parent()?.isDynamic() && Math.abs(axis.y) < .32 && !!point, material = wall && axial > 1.5 ? this.wallMaterial(touched, point, axis) : undefined;
      // Straight into a wall that breaks: the car goes on into the hole. Anything less is added up and dents it.
      const broke = material && closing > slide && this.breakIn(body, touched, point!, axis, closing, material, before);
      if (wall && !broke && axial > .001) this.pressWall(key, touched, point, axis, axial);
      let crash = this.crashes.get(key); if (!crash) this.crashes.set(key, crash = new Crash());
      if(axial>7&&length(before)>17)this.spill(state,body);
      let returned=0;
      if(side!=='bottom'&&!broke&&!isRig(state.definitionId)&&(!wall||touch.handle===body.collider(0).handle)&&axial>1.8){
        const def=getVehicleDefinition(state.definitionId);
        const spare=absorb(state,def,side,Math.min(axial,closing),dt);
        if(state.collapse)this.shorten(body,state);
        // Dynamic pairs retain Rapier's equal and opposite impulses. Only a fixed
        // surface can give back travel without also changing the other body.
        if(wall&&spare>0){
          returned=spare;
          body.applyImpulse(scale(axis,-body.mass()*returned),true);
          if(slide>closing&&slide>30){
            const spin=body.angvel(),q=body.rotation(),localSpin=rotate(inverse(q),spin);
            localSpin.z*=.58;body.setAngvel(rotate(q,localSpin),true);
          }
        }
      }
      const increment = crash.add(now, axial-returned, closing, slide, material ? wallHardness(material) : this.hardness(body, touched, other, target));
      const at = point && rotate(inverse(body.rotation()), sub(point, body.translation()));
      if (at && (side !== 'bottom' || local.y < 0)) dentBody(state, { at, side, dv: axial, increment, narrow: !!(this.trees.trunkOf(other) || this.land.treeOf(other)) });
      if (actor.id === 'player' && side !== 'bottom' && slide > 3) this.scrape = { at: add(point ?? body.translation(), this.origin), slideMps: slide, pushMps2: axial / dt, side, elapsedS: now };
      const totalled = applyCollision(state, { deltaVMps: crash.sum, side, increment, along: at ? at.z / getVehicleDefinition(state.definitionId).lengthM : 0 });
      // Who drove into whom shows in the speeds at the first touch, before the blow evens them out, and is told with the crash.
      const atFault = !!this.untold.get(crash)?.[3] || side !== 'bottom' && droveIntoContact(before, target && this.preStepVelocity.get(target.body.handle), force);
      if (crash.report(axial-returned, now) || totalled) { this.untold.delete(crash); this.tell(touch, crash.sum, side, atFault, totalled); } else if (actor.id === 'player') this.untold.set(crash, [touch, crash.sum, side, atFault, null]);
    }
    // A crumpling nose touches every other step: over is what has been quiet for a moment.
    for (const [crash, news] of this.untold) if (crash.last < this.state.elapsedS - .02) { this.untold.delete(crash); if (crash.report(0, crash.last)) this.tell(...news); }
    for(const [key,hit] of this.wallHits){
      if(!hit.load.ready(this.state.elapsedS))continue;
      this.wallHits.delete(key);
      const dv=hit.load.sum;
      if(dv<1.5)continue;
      const run=Math.hypot(hit.n.x,hit.n.z);
      if(run>=.1){const way={x:hit.n.x/run,y:0,z:hit.n.z/run},material=this.wallMaterial(hit.surface,sub(hit.p,this.origin),hit.n);const at=this.withinWall(hit.surface,hit.p,way,dv,material);if(at)strikeWall(at,way,dv,material);}
    }
    this.events.drainCollisionEvents(() => { /* drained every step; damage uses actual contact impulses */ });
    for (const [key, crash] of this.crashes) if (Math.abs(this.state.elapsedS - crash.last) > 2) this.crashes.delete(key);
  }
  private isGround(collider: Collider): boolean { if (this.surfaces.has(collider)) return true; for (const steep of this.steep.values()) if (steep === collider) return true; return false; }
  /** How much of a blow a thing gives back to the car: a heavy lorry or a concrete wall more, a small car less. */
  private hardness(body: RigidBody, touched: Collider, other: number, target: Owner | undefined): number {
    if (target) return Math.min(1.3, .65 + target.body.mass() / (body.mass() + target.body.mass()));
    return this.skins.has(touched) ? 1.1 : this.trees.trunkOf(other) || this.land.treeOf(other) ? 1.05 : 1;
  }
  /** Tells the game of a crash of the player's car: its sound, its sparks and who was to blame. */
  private tell({ actor, target, other }: Touch, deltaVMps: number, side: CollisionEvent['side'], atFault: boolean, totalled: TotalledCause | null): void {
    if (actor.id !== 'player') return;
    const trunk = this.trees.trunkOf(other) ?? this.land.treeOf(other);
    this.impactCount++; this.peakImpactDeltaVMps = Math.max(this.peakImpactDeltaVMps, deltaVMps);
    this.lastImpact = { atFault, deltaVMps, side, elapsedS: actor.state.elapsedS, position: add(actor.body.translation(), this.origin), otherActorId: target?.id ?? this.sceneVehicles.get(other) ?? null, ...(totalled ? { totalled } : {}) };
    if (trunk) { this.treeImpactCount++; this.lastImpact.tree = { x: trunk.x, y: trunk.y, z: trunk.z, speciesIndex: trunk.speciesIndex }; }
  }
  private wallMaterial(surface: Collider, point: Vec3, n: Vec3): Surface | undefined {
    const skin = this.skins.get(surface), run = Math.hypot(n.x, n.z) || 1, p = add(point, this.origin), way = { x: n.x / run, y: 0, z: n.z / run };
    return skin ? cladding(skin.parts, skin.anchor, p, way) : materialAt({ ...p, nx: way.x, nz: way.z });
  }
  /** Moves a blow along its wall until the hole it makes ends short of the wall's corners: a corner keeps its post, and no slot is cut down its edge. Null on such a post, which gives no more. */
  private withinWall(surface: Collider, point: Vec3, way: Vec3, dv: number, material: Surface | undefined): Vec3 | null {
    // A wall segment already taken out of the world (broken earlier in this step) has no collider to cast against: Rapier traps
    // on a freed handle, so the blow simply finds no wall to break here.
    if (!this.surfaces.has(surface) && !this.obstacles.has(surface) && !this.fixtures.has(surface) && !this.staged.has(surface)) return null;
    const need = hole(wallDepth(material ?? 'concrete', dv), material ?? 'concrete').width + .12, at = sub(point, this.origin), side = { x: way.z, y: 0, z: -way.x }, STEP = .15;
    const reach = (way1: number) => {
      let s = 0;
      while (s < 2 * need) { const from = add(add(at, scale(side, way1 * (s + STEP))), scale(way, .4)), hit = surface.castRayAndGetNormal(new RAPIER.Ray(from, scale(way, -1)), .8, true); if (!hit || dot(hit.normal, way) < .86) break; s += STEP; }
      return s;
    };
    const right = reach(1), left = reach(-1); if (right >= need && left >= need) return point;
    if (right + left < POST_M) return null;
    return add(point, scale(side, right + left < 2 * need ? (right - left) / 2 : left < need ? need - left : right - need));
  }
  /** The blow breaks the wall, if it is hard enough: the car keeps its speed for now and loses it over the depth of the hole. */
  private breakIn(body: RigidBody, surface: Collider, point: Vec3, n: Vec3, closing: number, material: Surface, before: Vec3): boolean {
    const run = Math.hypot(n.x, n.z), way = { x: n.x / run, y: 0, z: n.z / run }, at = this.withinWall(surface, add(point, this.origin), way, closing, material), cut = at && strikeWall(at, way, closing, material); if (!cut) return false;
    const v = body.linvel(), spin = body.angvel(), back = dot(before, way) - dot(v, way);
    body.setLinvel(add(v, scale(way, back)), true); body.setAngvel(scale(spin, .3), true);
    this.breaking.set(body, { way, slowing: closing * closing / (2 * Math.max(.1, cut.depth - .12)) }); return true;
  }
  /** Cars on their way into a wall that broke. */
  private slowInWalls(dt: number): void {
    for (const [body, { way, slowing }] of this.breaking) {
      const v = body.isValid() ? body.linvel() : null, into = v ? -dot(v, way) : 0, less = Math.min(into, slowing * dt);
      if (!v || into <= .05) { this.breaking.delete(body); continue; }
      body.setLinvel(add(v, scale(way, less)), true);
    }
  }
  /** Adds up what presses on one place of a wall, two metres wide. */
  private pressWall(key: string, surface: Collider, point: Vec3, n: Vec3, axial: number): void {
    const p = add(point, this.origin), patch = `${key}/${Math.round(p.x / 2)}/${Math.round(p.y / 2)}/${Math.round(p.z / 2)}`; let hit = this.wallHits.get(patch);
    if (!hit) this.wallHits.set(patch, hit = { p, n, load: new WallLoad(this.state.elapsedS), surface, peak: axial });
    if (axial > hit.peak) { hit.p = p; hit.n = n; hit.peak = axial; }
    hit.load.add(this.state.elapsedS, axial);
  }

  dispose(): void {
    for(const stop of this.buildingCleanup.values())stop();
    this.buildingCleanup.clear();clearWalls();
    if (this.disposed) return;
    this.moveLoads(true);this.events.free(); this.trees.dispose(); this.land.dispose(); this.parked.dispose(); this.world.free(); this.disposed = true; this.playerBody = null;
    this.terrainTops.clear(); this.surfaces.clear(); this.staged.clear(); this.debris.clear();this.steep.clear(); this.obstacles.clear(); this.fixtures.clear(); this.extents.clear(); this.submerged = 0; this.wet = false; this.splash = null; this.crashes.clear(); this.agents.clear();
  }
  private assertLive(): void { if (this.disposed) throw new Error('Physics world has been disposed'); }
}

type Unit={body:RigidBody;length:number;centreZ:number;mass:number;springs:number[]};
function product(a:Rotation,b:Rotation):Rotation{
 return {x:a.w*b.x+a.x*b.w+a.y*b.z-a.z*b.y,y:a.w*b.y-a.x*b.z+a.y*b.w+a.z*b.x,
  z:a.w*b.z+a.x*b.y-a.y*b.x+a.z*b.w,w:a.w*b.w-a.x*b.x-a.y*b.y-a.z*b.z};
}
/** The vehicle reference stays at the combination midpoint for route and
 * obstacle queries. Only the tractor mass sits forward of that reference.
 * Trailer origins are at their own centres of mass. */
/** From the tail of a trailer to its wheels, metres, front pair first. */
const bogie=(lengthM:number,wheel:number)=>lengthM<15?(wheel<2?3.32:2.44):(wheel<2?2.39:1.14);
/** Share of its length that a trailer's centre of mass lies in front of its wheels. */
const TONGUE_SHARE=.02;
class TrailerTrain {
 readonly units:Unit[]=[];
 readonly nose:number;
 readonly share:number;
 readonly base:number;
 private readonly def;
 private readonly ray=new RAPIER.Ray({x:0,y:0,z:0},{x:0,y:-1,z:0});
 constructor(private world:World,private tractor:RigidBody,private state:VehicleState,
   sizes:readonly number[],colliders:Collider[]){
  const def=this.def=getVehicleDefinition(state.definitionId);
  this.nose=(def.lengthM-sizes[0])/2;
  this.base=sizes[0]*.61;
  this.share=sizes[0]/def.lengthM;
  const mass=def.massKg*this.share,h=def.heightM,w=def.widthM,l=sizes[0];
  tractor.setAdditionalMassProperties(mass,{x:0,y:0,z:this.nose},
   {x:mass*(h*h+l*l)/12,y:mass*(w*w+l*l)/12,z:mass*(h*h+w*w)/12},{x:0,y:0,z:0,w:1},true);
  colliders[0].setTranslationWrtParent({x:0,y:h*.585-def.cogHeightM,z:this.nose});
  let prior=tractor,tail=this.nose-l/2;
  for(let i=1;i<sizes.length;i++){
   const length=sizes[i],mass=def.massKg*length/def.lengthM;
   // Loaded so that its own axles carry most of it: a tongue that pressed any harder on the tail would lift the tractor's nose.
   const centreZ=-length/2+(bogie(def.lengthM,0)+bogie(def.lengthM,2))/2+TONGUE_SHARE*length;
   const body=world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true).setAngularDamping(.32)
    .setAdditionalMassProperties(mass,{x:0,y:0,z:centreZ},{x:mass*(h*h+length*length)/12,y:mass*(w*w+length*length)/12,z:mass*(w*w+h*h)/12},{x:0,y:0,z:0,w:1}));
   world.removeCollider(colliders[i],false);
   colliders[i]=world.createCollider(RAPIER.ColliderDesc.roundCuboid(w*.49-.08,h*.405-.08,length*.5-.09,.08)
    .setTranslation(0,h*.585-def.cogHeightM,0).setMass(0).setFriction(.36).setCollisionGroups(CAR_GROUPS)
    .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(mass*3),body);
   body.recomputeMassPropertiesFromColliders();
   const joint=world.createImpulseJoint(RAPIER.JointData.spherical({x:0,y:0,z:tail},{x:0,y:0,z:length/2}),prior,body,true);
   joint.setContactsEnabled(false);
   this.units.push({body,mass,length,centreZ,springs:[0,0,0,0]});
   prior=body;tail=-length/2;
  }
 }
 place(){
  const t=this.tractor,q=t.rotation(),s=this.state,a=s.trailerPoses;
  let pivot=add(t.translation(),rotate(q,{x:0,y:0,z:this.nose*2-this.def.lengthM/2}));
  for(let i=0;i<this.units.length;i++){
   const {body,length}=this.units[i],k=i*17,angle=(s.hitches?.[2*i+2]??0)/2;
   const saved=a&&a.length===this.units.length*17;
   const turn=product(q,saved?{x:a[k+3],y:a[k+4],z:a[k+5],w:a[k+6]}:{x:0,y:Math.sin(angle),z:0,w:Math.cos(angle)});
   const reach=rotate(turn,{x:0,y:0,z:length/2}),at=sub(pivot,reach);
   body.setEnabled(true);body.setTranslation(at,true);body.setRotation(turn,true);
   if(saved)body.setLinvel({x:a[k+7],y:a[k+8],z:a[k+9]},true);
   const rate=t.angvel();
   const yaw=s.hitches?.[i*2+3]??rate.y;
   body.setAngvel(saved?{x:a[k+10],y:a[k+11],z:a[k+12]}:{x:rate.x,y:yaw,z:rate.z},true);
   if(!saved){
     // A coasting trailer follows the preceding coupling, not the
     // tractor's angular velocity extrapolated over the full train.
     const parent=i?this.units[i-1].body:t;
     const speed=parent.velocityAtPoint(pivot);
     body.setLinvel(sub(speed,cross(body.angvel(),rotate(turn,{x:0,y:0,z:length/2-this.units[i].centreZ}))),true);
   }
   pivot=sub(at,reach);
  }
 }
 suspend(input:VehicleInput,grip:number){
  const d=this.def;
  for(const u of this.units){
   const b=u.body,p=b.translation(),q=b.rotation(),up=rotate(q,{x:0,y:1,z:0}),forward=rotate(q,{x:0,y:0,z:1});
   b.resetForces(true);b.resetTorques(true);
   this.ray.dir=scale(up,-1);
   for(let i=0;i<4;i++){
    const z=-u.length/2+bogie(d.lengthM,i);
    const start=this.ray.origin=add(p,rotate(q,{x:(i%2?1:-1)*d.widthM*.41,y:.32,z}));
    const rest=d.cogHeightM+.32;
    const hit=this.world.castRayAndGetNormal(this.ray,rest+.26,true,undefined,WHEEL_RAY_GROUPS,undefined,b,
      c=>!c.parent()?.isDynamic());
    u.springs[i]=-.26;
    if(!hit||dot(hit.normal,up)<.25)continue;
    const travel=u.springs[i]=Math.min(.26,rest-hit.timeOfImpact);
    const at=add(start,scale(this.ray.dir,hit.timeOfImpact)),v=b.velocityAtPoint(at);
    // Each bogie carries its share of the static load. The hitch takes
    // the remaining tongue weight, including that from the next unit.
    const load=u.mass*.25*Math.max(0,Math.min(38,6.6+travel*115-dot(v,hit.normal)*14));
    const f=tangent(forward,hit.normal),right=cross(hit.normal,f);
    const brake=input.handbrake||this.state.destroyed?1:input.brake;
    const fx=-u.mass*dot(v,right)*1.65,fz=-u.mass*Math.max(-2.2,Math.min(2.2,dot(v,f)*2))*brake;
    const factor=Math.min(1,load*grip/Math.max(.001,Math.hypot(fx,fz)));
    b.addForceAtPoint(add(scale(hit.normal,load),add(scale(right,fx*factor),scale(f,fz*factor))),at,true);
   }
  }
 }
 capture(){
  const s=this.state,t=this.tractor,p=t.translation(),inv=inverse(t.rotation()),n=this.units.length;
  const a=s.trailerPoses?.length===n*17?s.trailerPoses:(s.trailerPoses=new Array(n*17).fill(0));
  const joints=s.hitches?.length===2*n+2?s.hitches:(s.hitches=new Array(2*n+2).fill(0));
  joints[0]=0;joints[1]=s.yawRate;
  for(let i=0;i<n;i++){
   const u=this.units[i],b=u.body,k=i*17,r=product(inv,b.rotation()),local=rotate(inv,sub(b.translation(),p)),v=b.linvel(),w=b.angvel();
   a[k]=local.x;a[k+1]=local.y;a[k+2]=local.z;
   a[k+3]=r.x;a[k+4]=r.y;a[k+5]=r.z;a[k+6]=r.w;
   a[k+7]=v.x;a[k+8]=v.y;a[k+9]=v.z;a[k+10]=w.x;a[k+11]=w.y;a[k+12]=w.z;
   for(let j=0;j<4;j++)a[k+13+j]=u.springs[j];
   joints[2*i+2]=Math.atan2(2*(r.w*r.y+r.x*r.z),1-2*(r.x*r.x+r.y*r.y));
   joints[2*i+3]=w.y;
  }
 }
}
