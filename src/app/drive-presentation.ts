import type { VehicleState } from '../vehicles';

type Pose = Pick<VehicleState, 'position' | 'heading' | 'rotation'>;

/** Draw two fixed steps behind real time so a 60 Hz timer can supply smooth
 * motion even when display refresh and simulation callbacks are out of phase. */
export class DrivePresentation {
  private readonly poses: (Pose & { time: number })[] = [];
  private time = 0;

  reset(time: number, state: VehicleState) {
    this.poses.length = 0;
    this.time = time;
    this.record(state, 0);
  }

  record(state: VehicleState, dt: number) {
    const { position, heading, rotation } = state;
    const previous = this.poses.at(-1)?.position;
    // A recovery or teleport must never be drawn travelling across the world.
    if (previous && Math.hypot(position.x-previous.x, position.y-previous.y, position.z-previous.z) > 3) this.poses.length = 0;
    this.time += dt * 1000;
    this.poses.push({ time: this.time, position: {...position}, heading, rotation: rotation && {...rotation} });
    if (this.poses.length > 6) this.poses.shift();
  }

  /** Real time that was dropped rather than driven (a hitch): the recorded poses move up to now. */
  drop(ms: number) {
    this.time += ms;
    for (const pose of this.poses) pose.time += ms;
  }

  sample(now: number, stepSeconds: number, state: VehicleState): VehicleState {
    const time = now - 2000 * stepSeconds;
    const i = this.poses.findIndex(p => p.time >= time);
    if (i < 0) return state;
    const a = this.poses[Math.max(0,i-1)]!, b = this.poses[i]!;
    const t = i === 0 ? 0 : (time-a.time)/(b.time-a.time);
    const mix = (x: number, y: number) => x + (y-x)*t;
    const position = { x: mix(a.position.x,b.position.x), y: mix(a.position.y,b.position.y), z: mix(a.position.z,b.position.z) };
    const delta = b.heading - a.heading;
    const heading = a.heading + Math.atan2(Math.sin(delta),Math.cos(delta))*t;
    const q = a.rotation, r = b.rotation;
    let rotation = b.rotation;
    if (q && r) {
      // q and -q represent the same orientation. Blend along the short arc.
      const sign = q.x*r.x + q.y*r.y + q.z*r.z + q.w*r.w < 0 ? -1 : 1;
      const x=mix(q.x,sign*r.x), y=mix(q.y,sign*r.y), z=mix(q.z,sign*r.z), w=mix(q.w,sign*r.w);
      const norm = Math.hypot(x,y,z,w) || 1;
      rotation = { x:x/norm, y:y/norm, z:z/norm, w:w/norm };
    }
    return {...state, position, heading, rotation};
  }
}
