import {trials} from '../trials/pack-1'
import type { VehicleState } from '../vehicles';

type PosedState = Pick<VehicleState, 'position' | 'heading' | 'rotation'>;
/** Anything drawn while driving that moves with the fixed step (the helicopter, the support truck). */
export interface MovingPose { x: number; y: number; z: number; heading: number; rotation?: VehicleState['rotation'] }

/** What the renderer asks for the bodies of the current frame. */
export type BodyPresenter = Pick<DrivePresentation, 'present' | 'presentPose'> & Partial<Pick<DrivePresentation,'packed'>>;

/** Poses kept per body: enough for the longest catch-up a late frame looks back over. */
const KEPT = 16;
const STRIDE = 9;
/** Extra delay taken on while the simulation is behind is given back at this share of real time. */
const LAG_RECOVERY = 0.03;
/** The player's own track. */
const PLAYER = '';

/** The last KEPT fixed-step poses of one body, in one array so recording allocates nothing. */
const pooled=trials.reuse==='b'||trials.reuse==='c'||trials.garbage==='b'
const wheelKeys=['frontLeft','frontRight','rearLeft','rearRight'] as const
/** World-space xyz plus a quaternion. No rebasing until the renderer consumes it. */
export function packTransform(out:Float64Array,{position:p,rotation:q,heading}:PosedState){
 out[0]=p.x;out[1]=p.y;out[2]=p.z
 out[3]=q?.x??0;out[4]=q?.y??Math.sin(heading/2);out[5]=q?.z??0;out[6]=q?.w??Math.cos(heading/2)
 return out
}
function interpolate(d:Float64Array,a:number,b:number,t:number,k:number,sign=1){
 return d[a+k]+(sign*d[b+k]-d[a+k])*t
}
class PoseTrack {
  packedValid=false
  readonly buffer=trials.garbage==='b'?new Float64Array(7):null
  private readonly rotation={x:0,y:0,z:0,w:1}
  private readonly pose={position:{x:0,y:0,z:0},heading:0,rotation:undefined as VehicleState['rotation']}
  private visual?:VehicleState
  private source?:VehicleState
  private readonly wheels={} as VehicleState['wheels']
  // Only transient renderer views are borrowed. The underlying simulation and replay own their data.
  view(state:VehicleState,pose:PosedState,back:number){
    if(!this.visual||this.source!==state){
      this.source=state
      this.visual={...state}
      for(const key of wheelKeys)this.wheels[key]={...state.wheels[key]}
    }
    const view=Object.assign(this.visual,state)
    for(const key of wheelKeys){
      const wheel=Object.assign(this.wheels[key],state.wheels[key])
      if(back&&wheel.angularSpeedRad)wheel.angleRad-=wheel.angularSpeedRad*back
    }
    view.position=pose.position;view.heading=pose.heading;view.rotation=pose.rotation??state.rotation
    view.wheels=this.wheels
    if(this.buffer){packTransform(this.buffer,view);this.packedValid=true}
    return view
  }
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
  get latest() { return this.count ? this.data[this.at(this.count - 1)]! : -Infinity; }
  /** The pose at a time, or null when nothing recorded reaches that far. */
  sample(time: number): Required<Pick<PosedState, 'position' | 'heading'>> & { rotation: VehicleState['rotation'] } | null {
    const d = this.data;
    let i = 0;
    while (i < this.count && d[this.at(i)]! < time) i++;
    if (i === this.count) return null;
    const b = this.at(i), a = i ? this.at(i - 1) : b, t = a === b ? 0 : (time - d[a]!) / (d[b]! - d[a]!);
    const turn = d[b + 4]! - d[a + 4]!;
    const heading = d[a + 4]! + Math.atan2(Math.sin(turn), Math.cos(turn)) * t;
    let rotation: VehicleState['rotation'];
    if (!Number.isNaN(d[b + 5]!)) {
      if (Number.isNaN(d[a + 5]!)) {
        const q=pooled?this.rotation:{x:0,y:0,z:0,w:1}
        q.x=d[b+5];q.y=d[b+6];q.z=d[b+7];q.w=d[b+8];rotation=q
      }
      else {
        // q and -q represent the same orientation. Blend along the short arc.
        const sign = d[a + 5]! * d[b + 5]! + d[a + 6]! * d[b + 6]! + d[a + 7]! * d[b + 7]! + d[a + 8]! * d[b + 8]! < 0 ? -1 : 1;
        const x = interpolate(d,a,b,t,5,sign), y = interpolate(d,a,b,t,6,sign), z = interpolate(d,a,b,t,7,sign), w = interpolate(d,a,b,t,8,sign), norm = Math.hypot(x, y, z, w) || 1;
        const q=pooled?this.rotation:{x:0,y:0,z:0,w:1}
        q.x=x/norm;q.y=y/norm;q.z=z/norm;q.w=w/norm;rotation=q
      }
    }
    if(pooled){
      const p=this.pose
      p.position.x=interpolate(d,a,b,t,1);p.position.y=interpolate(d,a,b,t,2);p.position.z=interpolate(d,a,b,t,3)
      p.heading=heading;p.rotation=rotation
      return p
    }
    return { position: { x: interpolate(d,a,b,t,1), y: interpolate(d,a,b,t,2), z: interpolate(d,a,b,t,3) }, heading, rotation };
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

  /** A buffer belongs to its track until the next sample. Saved and replay cars bypass it. */
  packed(id:string){
    const track=this.tracks.get(id)
    return this.shown!==null&&track?.packedValid?track.buffer:null
  }
  /** Another car's state as drawn in the current frame; unknown bodies are drawn as they are. */
  present(id: string, state: VehicleState): VehicleState {
    const track = this.tracks.get(id);
    if(track)track.packedValid=false
    if (!track?.count || this.shown === null) return state;
    // Poses older than the track (a car that has just appeared) show its first pose.
    const pose = track.sample(this.shown);
    if (!pose) return state;
    // The wheels turn with the body: wind the spin back by the same delay.
    const back = Math.max(0, track.latest - this.shown) / 1000
    if(pooled)return track.view(state,pose,back)
    const wheels = { ...state.wheels };
    if (back) for (const key of Object.keys(wheels) as (keyof typeof wheels)[]) {
      const wheel = wheels[key];
      if (wheel.angularSpeedRad) wheels[key] = { ...wheel, angleRad: wheel.angleRad - wheel.angularSpeedRad * back };
    }
    return { ...state, position: pose.position, heading: pose.heading, rotation: pose.rotation ?? state.rotation, wheels };
  }
  /** The helicopter's or support truck's pose in the current frame. */
  presentPose(id: string): MovingPose | null {
    const pose = this.shown === null ? null : this.tracks.get(id)?.sample(this.shown);
    return pose ? { ...pose.position, heading: pose.heading, ...(pose.rotation ? { rotation: pose.rotation } : {}) } : null;
  }
}
