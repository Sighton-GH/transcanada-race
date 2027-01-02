/**
 * Makes the cars on parking lots solid near the vehicles (src/world/parked-cars.ts), and lets them go when they are hit:
 * each stands with the weight of a real one, slides and turns over as a body, is dented where it was struck, and lies
 * where it stopped for the rest of the drive.
 */
import { forgetProps, MAX_MOVING, SceneBody } from './scene-body';
import { standsIn, type PlanOfCar } from './land-solids';
import type { PhysicsWorld } from './physics-world';
import { displaced } from '../world/scene-impact';
import { moveStruck, PARKED_KINDS, struckCars, type ParkedCar } from '../world/parked-cars';
import type { SceneItem } from '../world/road-scene-layout';
import type { WorldRoute } from '../world/route';
import { applyCollision, createVehicleState, dentBody, getVehicleDefinition, type Vec3, type VehicleState } from '../vehicles';
import { blowDamage } from '../vehicles/contact';

/** Solid around the player and around any other vehicle, metres; the set is made anew every so many steps. */
const PLAYER_M = 60, OTHERS_M = 16, KEEP_M = 25, REFRESH_STEPS = 12;

interface Standing { readonly car: ParkedCar; readonly item: SceneItem; readonly body: SceneBody; readonly middleM: number; /** Only its damage is used. */ readonly state: VehicleState; seen: boolean }

export class ParkedField {
  private readonly tiles = new Map<string, readonly ParkedCar[]>();
  private readonly active = new Map<string, Standing>();
  private steps = REFRESH_STEPS;
  private readonly near: ParkedCar[] = [];
  private route!: WorldRoute;
  /** Time of the drive, as its replay counts it. */
  nowS = 0;
  constructor(private readonly physics: PhysicsWorld) {}
  addTile(id: string, cars: readonly ParkedCar[], route: WorldRoute): void { this.removeTile(id); this.route = route; this.tiles.set(id, cars); this.steps = REFRESH_STEPS; }
  removeTile(id: string): void { if (!this.tiles.delete(id)) return; for (const [key, one] of this.active) if (key.startsWith(id + ':')) this.drop(key, one); this.steps=REFRESH_STEPS; }
  get count(): number { return this.active.size; }

  /** Once a step, before the solver. */
  simulate(): void {
    if (!this.tiles.size && !this.active.size && !struckCars.size) return;
    if (++this.steps >= REFRESH_STEPS) { this.steps = 0; this.refresh(this.physics.carsNear()); }
    if (!this.active.size) return;
    let moving = 0; for (const { body } of this.active.values()) if (body.moving) moving++;
    const vehicles = this.physics.vehiclePlaces, sliding: SceneBody[] = [];
    for (const one of this.active.values()) {
      const { body } = one; let near = false;
      for (const v of vehicles) if (body.close(v)) { near = true; break; }
      if (near && !body.moving && moving < MAX_MOVING) { body.wake(); if (body.moving) moving++; }
      if (!body.moving) continue;
      body.step(near); if (body.sliding) sliding.push(body);
      const { at, turn, loose } = body.pose;
      if (loose || displaced.has(one.item) && body.sliding) moveStruck(this.struck(one), { x: at.x, y: at.y, z: at.z, turn: { ...turn } }, this.nowS);
    }
    // A struck car can slide on into the next ones, far from any driver.
    if (!sliding.length) return;
    for (const { body } of this.active.values()) if (moving < MAX_MOVING && !body.moving && sliding.some(other => body.inReachOf(other))) { body.wake(); if (body.moving) moving++; }
  }
  private struck(one: Standing) {
    let entry = struckCars.get(one.car.id);
    if (!entry) struckCars.set(one.car.id, entry = { car: one.car, middleM: one.middleM, pose: { ...one.body.at, turn: { x: 0, y: 0, z: 0, w: 1 } }, track: [], damage: one.state.damage, hits: 0 });
    return entry;
  }
  private refresh(cars: readonly PlanOfCar[]): void {
    this.near.length = 0;
    const consider=(car:ParkedCar,position:Readonly<{x:number;z:number}>)=>{
      for(let n=0;n<cars.length;n++){
        const at=cars[n]!,reach=n?OTHERS_M+at.halfLengthM:PLAYER_M;
        if((position.x-at.x)**2+(position.z-at.z)**2<reach*reach){this.near.push(car);break;}
      }
    };
    // A wreck belongs to its current position, not the parking bay's streamed tile. Keep it
    // solid where the renderer draws it, even after the tile that originally owned it leaves.
    for(const entry of struckCars.values())if(entry.track.length)consider(entry.car,entry.pose);
    for(const list of this.tiles.values())for(const car of list)if(!struckCars.get(car.id)?.track.length)consider(car,car);
    for (const car of this.near) {
      const known = this.active.get(car.id); if (known) { known.seen = true; continue; }
      const kind = PARKED_KINDS[car.kind]!, half = { x: kind.wideM / 2, y: kind.highM / 2, z: kind.longM / 2 },before=struckCars.get(car.id),pose=before?.track.length?before.pose:undefined;
      // What a car already stands in, in a save from before, lets it go first. Use the wreck's
      // new footprint for this check, while keeping the original bay's key for SceneBody restoration.
      const q=pose?.turn,heading=q?Math.atan2(2*(q.x*q.z+q.y*q.w),1-2*(q.x*q.x+q.y*q.y)):car.heading;
      if (cars.some(at => standsIn(at, { at: pose??car, halfLength: half.z, halfWidth: half.x, turn: Math.PI / 2 - heading }))) continue;
      const middleM = half.y, s = this.route.project(car.x, car.z).chainage, item: SceneItem = { model: { kind: 'car', body: 'sedan', hit: 'none', crush: 0, paint: 0 } as SceneItem['model'], s, lateralM: 0, turnRad: 0, seed: seedOf(car.id) };
      const def = getVehicleDefinition(kind.def), state = createVehicleState(def, { x: car.x, y: car.y, z: car.z }); if (before) state.damage = before.damage;
      const blow = (change: Vec3): void => {
        const across = Math.abs(change.x) * kind.longM / kind.wideM > Math.abs(change.z) * 1.6, side = across ? change.x > 0 ? 'left' : 'right' : change.z > 0 ? 'rear' : 'front', dv = Math.hypot(change.x, change.z); if (dv < .8) return;
        const increment = blowDamage(dv); dentBody(state, { at: this.touching(one), side, dv, increment }); applyCollision(state, { deltaVMps: dv, side, increment }); this.struck(one).hits++;
      };
      const one: Standing = { car, item, middleM, state, seen: true, body: new SceneBody(this.physics, this.route, item, { x: car.x + (car.up?.x ?? 0) * middleM, y: car.y + (car.up?.y ?? 1) * middleM, z: car.z + (car.up?.z ?? 0) * middleM }, half, car.heading, { owner: this, massKg: kind.massKg, blow }) };
      this.active.set(car.id, one);
    }
    const player = cars[0];
    for (const [key, one] of this.active) {
      if (one.seen) { one.seen = false; continue; }
      const { x, z } = one.body.at; if (!one.body.moving && (!player || (x - player.x) ** 2 + (z - player.z) ** 2 > (PLAYER_M + KEEP_M) ** 2)) this.drop(key, one);
    }
  }
  /** Where the nearest vehicle is, in the car's own frame: it is the one that struck. */
  private touching({ body, car }: Standing): Vec3 {
    let best = Infinity, x = 0, z = 0; for (const v of this.physics.vehiclePlaces) { const d = (v.x - body.at.x) ** 2 + (v.z - body.at.z) ** 2; if (d < best) { best = d; x = v.x - body.at.x; z = v.z - body.at.z; } }
    const { turn: q } = body.pose, h = Math.atan2(2 * (q.x * q.z + q.y * q.w), 1 - 2 * (q.x * q.x + q.y * q.y)), s = Math.sin(h), c = Math.cos(h), { wideM, longM } = PARKED_KINDS[car.kind]!, clamp = (v: number, most: number) => Math.max(-most, Math.min(most, v));
    return { x: clamp(x * c - z * s, wideM / 2), y: 0, z: clamp(x * s + z * c, longM / 2) };
  }
  private drop(key: string, one: Standing): void { one.body.dispose(); this.active.delete(key); }
  /** Another drive: every car is back in its bay, unmarked. */
  standAgain(): void { for (const [key, one] of this.active) this.drop(key, one); forgetProps(this); struckCars.clear(); this.steps = REFRESH_STEPS; }
  dispose(): void { this.active.clear(); this.tiles.clear(); struckCars.clear(); }
}
const seedOf = (id: string): number => { let h = 2166136261; for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619); return h >>> 0; };
