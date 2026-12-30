/**
 * Where each person of a crew stands, frame by frame. The crew's clock (src/ai/crew-motion.ts) says where they should be;
 * here they get there the way people do. They step out of their seat, turn before they walk, never cover more ground than
 * their legs, walk round a vehicle instead of through it, and climb back in. Nobody appears, jumps or slides.
 */
export interface Plan { x: number; z: number; heading: number }
export interface CarBox extends Plan { speedMps: number; halfLengthM: number; halfWidthM: number }
/** `face`: the way they look while they stand still. */
export interface Aim extends Plan { y: number }
export const CREW = {
  /** Seconds to get out of a seat, or back in. */
  exitS: .8,
  /** Fastest walk, when somebody has to catch up, and a run for the door or out of a car's way, m/s. */
  walkMps: 1.9, runMps: 4.6,
  /** A turn on the spot, radians a second. */
  turnPerS: 5.5,
  /** Room between a person's middle and a vehicle's side. */
  besideM: .38,
  /** A longer way than this in one frame is a scene that was loaded or moved, not a walk. */
  newSceneM: 40,
} as const;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)), ease = (t: number) => t * t * (3 - 2 * t);

/** The nearest place beside a vehicle for somebody who would stand in it, or the same place. */
export function besideCar(at: { x: number; z: number }, car: CarBox, roomM: number = CREW.besideM): { x: number; z: number } {
  const s = Math.sin(car.heading), c = Math.cos(car.heading), dx = at.x - car.x, dz = at.z - car.z, along = dx * s + dz * c, across = dx * c - dz * s;
  const l = car.halfLengthM + roomM, w = car.halfWidthM + roomM; if (Math.abs(along) >= l || Math.abs(across) >= w) return at;
  // Out by the shorter way.
  const a = l - Math.abs(along) < w - Math.abs(across) ? Math.sign(along || 1) * l : along, b = a === along ? Math.sign(across || 1) * w : across;
  return { x: car.x + s * a + c * b, z: car.z + c * a - s * b };
}

export class CrewFigure {
  x = 0; y = 0; z = 0; heading = 0;
  /** Metres walked, for the legs, and how far they swing: 0 standing. */
  walked = 0; swing = 0;
  /** 0 in the seat, 1 on their feet beside the vehicle. */
  out = 0;
  private known = false;
  private feet = { x: 0, z: 0 };
  get shown(): boolean { return this.out > 0; }
  /** How far they are still bent from the seat, 0..1. */
  get crouch(): number { return 1 - ease(this.out); }
  /** How far from the place they walk to. */
  leftM = 0;
  /**
   * One frame. `seat` is where they sit and `door` where they stand when they are out of it; `aim` is where they should be,
   * or null when they should be in their seat. `floor` gives the height of the ground.
   */
  step(dt: number, seat: Aim, door: Aim, aim: Aim | null, hurry: boolean, cars: readonly CarBox[], floor?: (x: number, z: number, y: number) => number | undefined): void {
    if (!this.known || Math.hypot(this.feet.x - door.x, this.feet.z - door.z) > CREW.newSceneM + 60) { this.known = true; this.feet = { x: door.x, z: door.z }; this.out = 0; this.heading = seat.heading; this.y = seat.y; this.walked = this.swing = 0; }
    // A long picture is walked in short steps; after a gap in time they are where they should be.
    if (dt > 2) { this.out = aim ? 1 : 0; const to = aim ?? door; this.feet = { x: to.x, z: to.z }; this.heading = to.heading; this.swing = 0; dt = 0; }
    const steps = Math.max(1, Math.ceil(dt / .05)); for (let n = 0; n < steps; n++) this.move(dt > 0 ? dt / steps : 0, seat, door, aim, hurry, cars, floor);
  }
  private move(dt: number, seat: Aim, door: Aim, aim: Aim | null, hurry: boolean, cars: readonly CarBox[], floor?: (x: number, z: number, y: number) => number | undefined): void {
    const home = Math.hypot(this.feet.x - door.x, this.feet.z - door.z), want = aim ?? door;
    // Out of the seat, or into it once they stand at the door.
    if (aim) this.out = Math.min(1, this.out + dt / CREW.exitS); else if (home < .3 || this.out < 1) this.out = Math.max(0, this.out - dt / CREW.exitS);
    let moved = 0;
    if (aim ? this.out >= .75 : this.out === 1) {
      let to = { x: want.x, z: want.z };
      for (const car of cars) to = besideCar(to, car);
      const dx = to.x - this.feet.x, dz = to.z - this.feet.z, left = this.leftM = Math.hypot(dx, dz), reach = Math.min(left, dt * (hurry ? CREW.runMps : CREW.walkMps));
      if (left > 1e-6) {
        let next = { x: this.feet.x + dx / left * reach, z: this.feet.z + dz / left * reach };
        for (const car of cars) next = this.round(next, car, to);
        moved = Math.hypot(next.x - this.feet.x, next.z - this.feet.z);
        if (moved > 1e-5 && dt > 0 && moved / dt > .25) this.turn(Math.atan2(next.x - this.feet.x, next.z - this.feet.z), dt); else this.turn(want.heading, dt);
        this.feet = next;
      } else this.turn(want.heading, dt);
    } else { if (!aim) { const k = Math.min(1, dt * CREW.walkMps / Math.max(1e-6, home)); this.feet = { x: this.feet.x + (door.x - this.feet.x) * k, z: this.feet.z + (door.z - this.feet.z) * k }; } this.turn(aim ? door.heading : seat.heading, dt); this.leftM = 0; }
    this.walked += moved; const walking = dt > 0 ? Math.min(1, moved / dt / .6) : this.swing; this.swing += (walking - this.swing) * (1 - Math.exp(-10 * dt));
    const share = ease(this.out), ground = floor?.(this.feet.x, this.feet.z, want.y) ?? want.y;
    this.x = seat.x + (this.feet.x - seat.x) * share; this.z = seat.z + (this.feet.z - seat.z) * share;
    const y = seat.y + (ground - seat.y) * share; this.y = this.out < 1 || !dt ? y : this.y + (y - this.y) * (1 - Math.exp(-14 * dt));
  }
  /** Along a vehicle's side, toward the corner that is nearer to where they go. */
  private round(next: { x: number; z: number }, car: CarBox, to: { x: number; z: number }): { x: number; z: number } {
    const free = besideCar(next, car); if (free === next) return next;
    const step = Math.hypot(next.x - this.feet.x, next.z - this.feet.z), s = Math.sin(car.heading), c = Math.cos(car.heading), local = (p: { x: number; z: number }) => ({ a: (p.x - car.x) * s + (p.z - car.z) * c, b: (p.x - car.x) * c - (p.z - car.z) * s });
    const me = local(this.feet), goal = local(to), l = car.halfLengthM + CREW.besideM, w = car.halfWidthM + CREW.besideM, inside = Math.abs(me.a) < l - .02 && Math.abs(me.b) < w - .02;
    // A vehicle that came to stand on them: out of it, however far that is.
    if (inside) return free;
    const beside = Math.abs(me.b) >= w - .021; let a = me.a, b = me.b;
    if (beside) a += step * (Math.sign(goal.b) === Math.sign(me.b) ? Math.sign(goal.a - me.a) : Math.sign((Math.abs(l - me.a) + Math.abs(l - goal.a) < Math.abs(l + me.a) + Math.abs(l + goal.a) ? 1 : -1)));
    else b += step * (Math.sign(goal.a) === Math.sign(me.a) ? Math.sign(goal.b - me.b) : Math.sign((Math.abs(w - me.b) + Math.abs(w - goal.b) < Math.abs(w + me.b) + Math.abs(w + goal.b) ? 1 : -1)));
    return { x: car.x + s * a + c * b, z: car.z + c * a - s * b };
  }
  private turn(heading: number, dt: number): void { const d = wrap(heading - this.heading), most = CREW.turnPerS * dt; this.heading = wrap(this.heading + Math.min(most, Math.max(-most, d * Math.min(1, 9 * dt) + Math.sign(d) * most * .15))); if (Math.abs(wrap(heading - this.heading)) < most * .2) this.heading = heading; }
}
