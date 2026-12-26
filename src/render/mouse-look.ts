/**
 * Looking around with the mouse while driving: hold the left button and drag, as in watch mode. From outside
 * the camera turns around the car; in the driver's seat the head turns. The view stays where it was left
 * for a moment, then swings back to the road once the car is moving. At a standstill it stays.
 * Angles are relative to the normal driving view, so the car's turning carries the look along.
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
const SETTLED_RAD = .001;
const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));
const wrap = (n: number) => Math.atan2(Math.sin(n), Math.cos(n));

export class MouseLook {
  /** Right of straight ahead, and below the normal view; both 0 while nobody looks around. */
  yaw = 0; pitch = 0;
  private held = false; private restS = 0;
  get active(): boolean { return this.held || this.yaw !== 0 || this.pitch !== 0; }
  get holding(): boolean { return this.held; }
  hold(): void { this.held = true; this.restS = 0; }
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
  /** Once a frame. With reduced motion the view cuts back instead of swinging. */
  update(dt: number, speedMps: number, reducedMotion: boolean): void {
    if (this.held || !this.active || !(dt > 0)) return;
    if (Math.abs(speedMps) < MOUSE_LOOK.movingMps) { this.restS = 0; return; }
    this.restS += dt; if (this.restS < MOUSE_LOOK.holdS) return;
    const left = reducedMotion ? 0 : Math.exp(-MOUSE_LOOK.returnPerS * dt);
    this.yaw *= left; this.pitch *= left;
    if (Math.abs(this.yaw) < SETTLED_RAD && Math.abs(this.pitch) < SETTLED_RAD) this.yaw = this.pitch = 0;
  }
}

/** Lets a mouse or pen dragged over `canvas` move `look` while `seat` says which driving view is on (null: none). Fingers have the touch controls. Returns the way to stop. */
export function followMouse(canvas: HTMLElement, look: MouseLook, seat: () => boolean | null): () => void {
  let pointer: number | null = null, x = 0, y = 0;
  const end = () => { pointer = null; look.release(); };
  const on: Record<string, (event: PointerEvent) => void> = {
    pointerdown: event => {
      if (event.pointerType === 'touch' || event.button !== 0 || pointer !== null || seat() === null) return;
      pointer = event.pointerId; x = event.clientX; y = event.clientY; look.hold();
      try { canvas.setPointerCapture(pointer); } catch { /* the pointer has already gone */ }
    },
    pointermove: event => {
      if (event.pointerId !== pointer) return;
      // The button was let go where no event reached the page, or the game itself ended the look.
      if (!event.buttons || seat() === null || !look.holding) { end(); return; }
      look.drag(event.clientX - x, event.clientY - y, seat()!); x = event.clientX; y = event.clientY;
    },
    pointerup: event => { if (event.pointerId === pointer) end(); },
    pointercancel: event => { if (event.pointerId === pointer) end(); },
    lostpointercapture: event => { if (event.pointerId === pointer) end(); },
  };
  for (const [type, listener] of Object.entries(on)) canvas.addEventListener(type, listener as EventListener);
  return () => { end(); for (const [type, listener] of Object.entries(on)) canvas.removeEventListener(type, listener as EventListener); };
}
