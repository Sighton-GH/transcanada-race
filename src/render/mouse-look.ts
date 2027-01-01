import {drivingTouches} from './driving-touches'
/**
 * Looking around with the mouse while driving: hold the left button and drag, as in watch mode. From outside
 * the camera turns around the car; in the driver's seat the head turns. The view stays where it was left
 * for a moment, then swings back to the road once the car is moving. At a standstill it stays.
 * Angles are relative to the normal driving view, so the car's turning carries the look along.
 * The wheel zooms: outside the camera comes nearer or goes farther, in the driver's seat the view narrows.
 * Each view keeps its zoom until it is changed again.
 */
export const MOUSE_LOOK = {
  radPerPx: .006,
  /** How long the view stays after the button is let go, and how fast it then swings back (per second). */
  holdS: 1.5, returnPerS: 5,
  /** Slower than this counts as standing still: nothing ahead needs the driver's eyes. */
  movingMps: 1.5,
  /** Up and down from the normal view, in radians. From outside, low stays above the road. */
  outside: { yaw: Math.PI, down: 1.1, up: .1 }, seat: { yaw: 2.1, down: .5, up: .6 },
} as const;
/** Times the normal distance (outside) or the normal angle of view (seat), per pixel of the wheel, and how fast the view follows it (per second). */
export const DRIVE_ZOOM = { perPx: .001, followPerS: 12, outside: { near: .6, far: 2.5 }, seat: { near: .45, far: 1.15 } } as const;
const SETTLED_RAD = .001;
const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));
const wrap = (n: number) => Math.atan2(Math.sin(n), Math.cos(n));

export class MouseLook {
  /** Right of straight ahead, and below the normal view; both 0 while nobody looks around. */
  yaw = 0; pitch = 0;
  /** Where the zoom of each view is now, 1 the normal view, and where the wheel wants it. */
  readonly zoom = { outside: 1, seat: 1 }; private readonly wanted = { outside: 1, seat: 1 };
  private held = false; private restS = 0; private holdId = 0;
  get active(): boolean { return this.held || this.yaw !== 0 || this.pitch !== 0; }
  get holding(): boolean { return this.held; }
  hold(): number { this.held = true; this.restS = 0; return ++this.holdId; }
  ownsHold(id: number): boolean { return this.held && this.holdId === id; }
  release(): void { this.held = false; this.restS = 0; }
  /** Straight back to the normal view: another camera, a crash or a car that was moved. */
  reset(): void { this.held = false; this.restS = this.yaw = this.pitch = 0; }
  /** Mouse right looks right, mouse down looks down, as in watch mode. */
  drag(dx: number, dy: number, seat: boolean): void {
    if (!this.held || !Number.isFinite(dx) || !Number.isFinite(dy)) return;
    const limit = seat ? MOUSE_LOOK.seat : MOUSE_LOOK.outside, yaw = this.yaw + dx * MOUSE_LOOK.radPerPx;
    this.yaw = seat ? clamp(yaw, -limit.yaw, limit.yaw) : wrap(yaw);
    this.pitch = clamp(this.pitch + dy * MOUSE_LOOK.radPerPx, -limit.up, limit.down);
  }
  /** The wheel toward the driver goes farther out, as in watch mode. One turn never jumps the whole way. */
  scroll(px: number, seat: boolean): void {
    if (!Number.isFinite(px)) return;
    const view = seat ? 'seat' : 'outside', { near, far } = DRIVE_ZOOM[view], next = this.wanted[view] * Math.exp(clamp(px, -240, 240) * DRIVE_ZOOM.perPx);
    // Stops at the normal view on the way past it, so that it is easy to find again.
    const past = (this.wanted[view] - 1) * (next - 1) < 0 && Math.abs(this.wanted[view] - 1) > 1e-6;
    this.wanted[view] = past ? 1 : clamp(next, near, far);
  }
  /** Once a frame. With reduced motion the view cuts back instead of swinging. */
  update(dt: number, speedMps: number, reducedMotion: boolean): void {
    if (dt > 0) for (const view of ['outside', 'seat'] as const) {
      const to = this.wanted[view], left = (this.zoom[view] - to) * (reducedMotion ? 0 : Math.exp(-DRIVE_ZOOM.followPerS * dt));
      this.zoom[view] = Math.abs(left) < .0005 ? to : to + left;
    }
    if (this.held || !this.active || !(dt > 0)) return;
    if (Math.abs(speedMps) < MOUSE_LOOK.movingMps) { this.restS = 0; return; }
    this.restS += dt; if (this.restS < MOUSE_LOOK.holdS) return;
    const left = reducedMotion ? 0 : Math.exp(-MOUSE_LOOK.returnPerS * dt);
    this.yaw *= left; this.pitch *= left;
    if (Math.abs(this.yaw) < SETTLED_RAD && Math.abs(this.pitch) < SETTLED_RAD) this.yaw = this.pitch = 0;
  }
}

/** Lets a mouse or pen dragged over `canvas`, and its wheel, move `look` while `seat` says which driving view is on (null: none). One finger looks round and two zoom (driving-touches.ts); the touch controls lie over the canvas and keep theirs. Returns the way to stop. */
export function followMouse(canvas: HTMLElement, look: MouseLook, seat: () => boolean | null): () => void {
  const stopTouches=drivingTouches(canvas,look,seat);
  let pointer: number | null = null, x = 0, y = 0, own = 0;
  const end = () => { if (pointer !== null) { pointer = null; if (look.ownsHold(own)) look.release(); } };
  const on: Record<string, (event: PointerEvent) => void> = {
    pointerdown: event => {
      if (event.pointerType === 'touch' || event.button !== 0 || seat() === null) return;
      // A game-side reset can occur without another pointer event.
      if (!look.ownsHold(own)) pointer = null;
      if (pointer !== null || look.holding) return;
      pointer = event.pointerId; x = event.clientX; y = event.clientY; own = look.hold();
      try { canvas.setPointerCapture(pointer); } catch { end(); /* the pointer has already gone */ }
    },
    pointermove: event => {
      if (event.pointerId !== pointer) return;
      // The button was let go where no event reached the page, or the game itself ended the look.
      if (!(event.buttons & 1) || seat() === null || !look.ownsHold(own)) { end(); return; }
      look.drag(event.clientX - x, event.clientY - y, seat()!); x = event.clientX; y = event.clientY;
    },
    pointerup: event => { if (event.pointerId === pointer) end(); },
    pointercancel: event => { if (event.pointerId === pointer) end(); },
    lostpointercapture: event => { if (event.pointerId === pointer) end(); },
  };
  const wheel = (event: WheelEvent) => {
    const view = seat(); if (view === null) return;
    // The page must not scroll or, with Ctrl (a pinch on a touchpad), grow.
    event.preventDefault(); look.scroll(event.deltaY * (event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? 240 : 1), view);
  };
  for (const [type, listener] of Object.entries(on)) canvas.addEventListener(type, listener as EventListener);
  canvas.addEventListener('wheel', wheel, { passive: false });
  const focus = typeof window !== 'undefined' ? window : undefined;
  focus?.addEventListener('blur', end);
  return () => { stopTouches(); end(); focus?.removeEventListener('blur', end); canvas.removeEventListener('wheel', wheel); for (const [type, listener] of Object.entries(on)) canvas.removeEventListener(type, listener as EventListener); };
}
