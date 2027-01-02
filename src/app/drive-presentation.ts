import type { VehicleState } from '../vehicles';

type PosedState = Pick<VehicleState, 'position' | 'heading' | 'rotation'>;
/** Anything drawn while driving that moves with the fixed step (the helicopter, the support truck). */
export interface MovingPose { x: number; y: number; z: number; heading: number; rotation?: VehicleState['rotation'] }

/** What the renderer asks for the bodies of the current frame. */
export type BodyPresenter = Pick<DrivePresentation, 'present' | 'presentPose'>;

/** Poses kept per body: enough for the longest catch-up a late frame looks back over. */
const KEPT = 16;
const STRIDE = 9;
/** Extra delay taken on while the simulation is behind is given back at this share of real time. */
const LAG_RECOVERY = 0.03;
/** The player's own track. */
const PLAYER = '';

/** The last KEPT fixed-step poses of one body, in one array so recording allocates nothing. */
class PoseTrack {
  private readonly data = new Float64Array(KEPT * STRIDE);
  private head = 0;
  count = 0;
  /** Step on which this track was last written; a body that left is dropped. */
  seen = 0;
  clear() { this.count = 0; }
  shiftTime(ms: number) { for (let i = 0; i < this.count; i++) this.data[this.at(i)]! += ms; }
  private at(i: number) { return ((this.head - this.count + i + 2 * KEPT) % KEPT) * STRIDE; }
  push(time: number, x: number, y: number, z: number, heading: number, q: VehicleState['rotation']) {
    const d = this.data;
    if (this.count) {
      const last = this.at(this.count - 1);
      // A recovery or teleport must never be drawn travelling across the world.
      if (Math.hypot(x - d[last + 1]!, y - d[last + 2]!, z - d[last + 3]!) > 3) this.count = 0;
    }
    const o = this.head * STRIDE;
    d[o] = time; d[o + 1] = x; d[o + 2] = y; d[o + 3] = z; d[o + 4] = heading;
    // No rotation recorded: NaN marks a heading-only pose.
    d[o + 5] = q ? q.x : NaN; d[o + 6] = q ? q.y : 0; d[o + 7] = q ? q.z : 0; d[o + 8] = q ? q.w : 1;
    this.head = (this.head + 1) % KEPT; if (this.count < KEPT) this.count++;
  }
  get earliest() { return this.count ? this.data[this.at(0)]! : Infinity; }
  get latest() { return this.count ? this.data[this.at(this.count - 1)]! : -Infinity; }
  /** The pose at a time, or null when nothing recorded reaches that far. */
  sample(time: number): Required<Pick<PosedState, 'position' | 'heading'>> & { rotation: VehicleState['rotation'] } | null {
    const d = this.data;
    let i = 0;
    while (i < this.count && d[this.at(i)]! < time) i++;
    if (i === this.count) return null;
    const b = this.at(i), a = i ? this.at(i - 1) : b, t = a === b ? 0 : (time - d[a]!) / (d[b]! - d[a]!);
    const mix = (k: number) => d[a + k]! + (d[b + k]! - d[a + k]!) * t;
    const turn = d[b + 4]! - d[a + 4]!;
    const heading = d[a + 4]! + Math.atan2(Math.sin(turn), Math.cos(turn)) * t;
    let rotation: VehicleState['rotation'];
    const hasA=!Number.isNaN(d[a+5]!),hasB=!Number.isNaN(d[b+5]!);
    if(hasA||hasB){
      // A heading-only pose has the yaw that was recorded for that step,
      // not the rotation belonging to a later physics update.
      const ax=hasA?d[a+5]!:0,ay=hasA?d[a+6]!:Math.sin(d[a+4]!/2),az=hasA?d[a+7]!:0,aw=hasA?d[a+8]!:Math.cos(d[a+4]!/2);
      const bx=hasB?d[b+5]!:0,by=hasB?d[b+6]!:Math.sin(d[b+4]!/2),bz=hasB?d[b+7]!:0,bw=hasB?d[b+8]!:Math.cos(d[b+4]!/2);
      // q and -q represent the same orientation. Blend along the short arc.
      const sign=ax*bx+ay*by+az*bz+aw*bw<0?-1:1;
      const x=ax+(sign*bx-ax)*t,y=ay+(sign*by-ay)*t,z=az+(sign*bz-az)*t,w=aw+(sign*bw-aw)*t,norm=Math.hypot(x,y,z,w)||1;
      rotation={x:x/norm,y:y/norm,z:z/norm,w:w/norm};
    }
    return { position: { x: mix(1), y: mix(2), z: mix(3) }, heading, rotation };
  }
}

/**
 * One time base for everything drawn while driving. The simulation runs in fixed 1/120 s steps; a
 * frame shows the car, the other cars, the helicopter and the support truck where they were one
 * step before the frame's own timestamp, between the two steps around it. So however the display's
 * refresh and the steps line up (60, 90, 120 or 144 Hz, or uneven frames) equal time between frames
 * is equal motion on screen, and cars keep still relative to each other.
 *
 * The game steps the simulation up to the present before each frame, so one step of delay always
 * has poses on both sides. When it could not (a slow computer yields part-way through its
 * catch-up), the delay grows by what is missing and is given back a little at a time, instead of
 * freezing the car for a frame and then jumping it.
 */
export class DrivePresentation {
  private readonly tracks = new Map<string, PoseTrack>();
  private time = 0;
  private stamp = 0;
  /** Delay behind the frame timestamp, ms; at least one step. */
  private lagMs = 0;
  private lastNow: number | null = null;
  private shown: number | null = null;
  /** Presented time between the last two frames, for cameras and effects that follow the car. */
  frameSeconds = 0;

  private track(id: string): PoseTrack {
    let track = this.tracks.get(id);
    if (!track) { track = new PoseTrack(); this.tracks.set(id, track); }
    return track;
  }

  reset(time: number, state: PosedState) {
    this.tracks.clear();
    this.time = time; this.lagMs = 0; this.lastNow = null; this.shown = null; this.frameSeconds = 0;
    this.record(state, 0);
  }

  /** After a fixed step: the player and every other physical car. */
  record(state: PosedState, dt: number, bodies?: ReadonlyMap<string, PosedState>) {
    this.time += dt * 1000; this.stamp++;
    this.push(PLAYER, state.position.x, state.position.y, state.position.z, state.heading, state.rotation);
    if (bodies) for (const [id, body] of bodies) this.push(id, body.position.x, body.position.y, body.position.z, body.heading, body.rotation);
    // Bodies that left the simulation some steps ago.
    if (this.stamp % 120 === 0) for (const [id, track] of this.tracks) if (this.stamp - track.seen > KEPT) this.tracks.delete(id);
  }
  /** After record(), for something that moves with the step but is not a physical car. */
  recordPose(id: string, pose: Readonly<MovingPose>) { this.push(id, pose.x, pose.y, pose.z, pose.heading, pose.rotation); }
  private push(id: string, x: number, y: number, z: number, heading: number, rotation: VehicleState['rotation']) {
    const track = this.track(id);
    // It was away for a while (demoted and promoted again): do not blend across the gap.
    if (this.stamp - track.seen > 1) track.clear();
    track.seen = this.stamp;
    track.push(this.time, x, y, z, heading, rotation);
  }

  /** Real time that was dropped rather than driven (a hitch): the recorded poses move up to now. */
  drop(ms: number) {
    this.time += ms;
    if (this.shown !== null) this.shown += ms;
    for (const track of this.tracks.values()) track.shiftTime(ms);
  }

  /** Start a frame at its timestamp and return the player's state as drawn. */
  sample(now: number, stepSeconds: number, state: VehicleState): VehicleState {
    const stepMs = stepSeconds * 1000, elapsed = this.lastNow === null ? 0 : Math.max(0, now - this.lastNow);
    this.lastNow = now;
    this.lagMs = Math.max(stepMs, this.lagMs - elapsed * LAG_RECOVERY);
    // Never past the last simulated step, and never backwards.
    let at = now - this.lagMs;
    if (at > this.time) { at = this.time; this.lagMs = now - at; }
    if (this.shown !== null && at < this.shown) at = Math.min(this.shown, this.time);
    this.frameSeconds = this.shown === null ? 0 : (at - this.shown) / 1000;
    this.shown = at;
    return this.present(PLAYER, state);
  }

  /** Another car's state as drawn in the current frame; unknown bodies are drawn as they are. */
  present(id: string, state: VehicleState): VehicleState {
    const track = this.tracks.get(id);
    if (!track?.count || this.shown === null) return state;
    // Poses older than the track (a car that has just appeared) show its first pose.
    const pose = track.sample(this.shown);
    if (!pose) return state;
    // The wheels turn with the body: wind the spin back by the same delay.
    const back = Math.max(0, track.latest - Math.max(this.shown,track.earliest)) / 1000, wheels = { ...state.wheels };
    if (back) for (const key of Object.keys(wheels) as (keyof typeof wheels)[]) {
      const wheel = wheels[key];
      if (wheel.angularSpeedRad) wheels[key] = { ...wheel, angleRad: wheel.angleRad - wheel.angularSpeedRad * back };
    }
    return { ...state, position: pose.position, heading: pose.heading, rotation: pose.rotation, wheels };
  }
  /** The helicopter's or support truck's pose in the current frame. */
  presentPose(id: string): MovingPose | null {
    const pose = this.shown === null ? null : this.tracks.get(id)?.sample(this.shown);
    return pose ? { ...pose.position, heading: pose.heading, ...(pose.rotation ? { rotation: pose.rotation } : {}) } : null;
  }
}
