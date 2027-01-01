import { describe, expect, it, vi } from 'vitest';
import { DRIVE_ZOOM, MOUSE_LOOK, MouseLook, followMouse } from '../src/render/mouse-look';

const run = (look: MouseLook, seconds: number, speed: number, reduced = false) => { for (let t = 0; t < seconds; t += 1 / 60) look.update(1 / 60, speed, reduced); };

class Canvas extends EventTarget {
  captured: number[] = [];
  setPointerCapture(id: number): void { this.captured.push(id); }
  send(type: string, x: number, y = 0, more: object = {}): void {
    this.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, pointerType: 'mouse', button: type === 'pointermove' ? -1 : 0, buttons: 1, clientX: x, clientY: y, ...more }));
  }
}

describe('looking around with the mouse while driving', () => {
  it('turns with the drag: right looks right, down looks down', () => {
    const look = new MouseLook(); look.drag(100, 0, false); expect(look.active).toBe(false);
    look.hold(); look.drag(100, 50, false);
    expect(look.yaw).toBeCloseTo(100 * MOUSE_LOOK.radPerPx); expect(look.pitch).toBeCloseTo(50 * MOUSE_LOOK.radPerPx);
  });

  it('goes all the way round the car, but a head does not, and neither goes under the road', () => {
    const look = new MouseLook(); look.hold();
    look.drag(Math.PI * 1.5 / MOUSE_LOOK.radPerPx, -9999, false);
    expect(look.yaw).toBeCloseTo(-Math.PI / 2); expect(look.pitch).toBe(-MOUSE_LOOK.outside.up);
    look.reset(); look.hold(); look.drag(9999, 9999, true);
    expect(look.yaw).toBe(MOUSE_LOOK.seat.yaw); expect(look.pitch).toBe(MOUSE_LOOK.seat.down);
  });

  it('stays while the button is held, waits, then swings back to exactly the normal view', () => {
    const look = new MouseLook(); look.hold(); look.drag(300, 20, false); const turned = look.yaw;
    run(look, 5, 30); expect(look.yaw).toBe(turned);
    look.release(); run(look, MOUSE_LOOK.holdS - .1, 30); expect(look.yaw).toBe(turned);
    run(look, .5, 30); expect(look.yaw).toBeLessThan(turned); expect(look.yaw).toBeGreaterThan(0);
    run(look, 3, 30); expect(look.yaw).toBe(0); expect(look.pitch).toBe(0); expect(look.active).toBe(false);
  });

  it('stays at a standstill and cuts back with reduced motion', () => {
    const look = new MouseLook(); look.hold(); look.drag(200, 0, false); look.release();
    run(look, 20, 0); expect(look.yaw).toBeCloseTo(1.2);
    run(look, MOUSE_LOOK.holdS - .1, 10, true); expect(look.yaw).toBeCloseTo(1.2);
    run(look, .2, 10, true); expect(look.yaw).toBe(0);
  });

  it('follows one mouse over the picture, also past its edge, and one finger the same way', () => {
    const canvas = new Canvas(), look = new MouseLook(); let seat: boolean | null = false;
    const stop = followMouse(canvas as unknown as HTMLElement, look, () => seat);
    canvas.send('pointermove', 50); expect(look.yaw).toBe(0);
    // One finger on the picture looks round (driving-touches.ts) and the mouse's part leaves it alone: lifted, it holds nothing.
    canvas.send('pointerdown', 0, 0, { pointerType: 'touch', pointerId: 7 }); canvas.send('pointermove', 50, 0, { pointerType: 'touch', pointerId: 7 }); expect(look.yaw).toBeCloseTo(.3);
    canvas.send('pointermove', 400); expect(look.yaw).toBeCloseTo(.3);
    canvas.send('pointerup', 50, 0, { pointerType: 'touch', pointerId: 7 }); expect(look.holding).toBe(false); look.reset(); canvas.captured.length = 0;
    canvas.send('pointerdown', 0, 0, { button: 2, buttons: 2 }); canvas.send('pointermove', 50, 0, { buttons: 2 }); expect(look.active).toBe(false);
    canvas.send('pointerdown', 100); expect(canvas.captured).toEqual([1]);
    canvas.send('pointermove', 700, 0, { pointerId: 2 }); expect(look.yaw).toBe(0);
    canvas.send('pointermove', 150); expect(look.yaw).toBeCloseTo(.3);
    canvas.send('pointerup', 150); expect(look.holding).toBe(false);
    canvas.send('pointermove', 300); expect(look.yaw).toBeCloseTo(.3);
    // The button let go outside the window: the next move without a button ends it.
    canvas.send('pointerdown', 0); canvas.send('pointermove', 90, 0, { buttons: 0 }); expect(look.holding).toBe(false); expect(look.yaw).toBeCloseTo(.3);
    // A pause, a crash or another camera ends it in the middle of a drag, and moving on does not take it up again.
    canvas.send('pointerdown', 0); look.reset(); canvas.send('pointermove', 90); canvas.send('pointermove', 190); expect(look.active).toBe(false);
    canvas.send('pointerdown', 0); seat = null; canvas.send('pointermove', 90); expect(look.holding).toBe(false); expect(look.yaw).toBe(0);
    canvas.send('pointerdown', 0); expect(look.holding).toBe(false);
    seat = true; stop(); canvas.send('pointerdown', 0); canvas.send('pointermove', 90); expect(look.active).toBe(false);
  });

  it('zooms with the wheel in each view by itself, within limits, and keeps it when the look goes back', () => {
    const look = new MouseLook(); look.scroll(200, false); run(look, 2, 30);
    expect(look.zoom.outside).toBeCloseTo(Math.exp(200 * DRIVE_ZOOM.perPx)); expect(look.zoom.seat).toBe(1); expect(look.active).toBe(false);
    look.reset(); run(look, 1, 30); expect(look.zoom.outside).toBeGreaterThan(1.2);
    for (let n = 0; n < 40; n++) look.scroll(9999, false);
    run(look, 2, 30); expect(look.zoom.outside).toBe(DRIVE_ZOOM.outside.far);
    // On the way in it stops once at the normal view.
    const seen: number[] = []; for (let n = 0; n < 40; n++) { look.scroll(-100, false); run(look, 2, 30); seen.push(look.zoom.outside); }
    expect(seen.filter(zoom => zoom === 1)).toHaveLength(1); expect(look.zoom.outside).toBe(DRIVE_ZOOM.outside.near);
    for (let n = 0; n < 40; n++) look.scroll(-100, true);
    run(look, 2, 0); expect(look.zoom.seat).toBe(DRIVE_ZOOM.seat.near);
    look.scroll(NaN, true); expect(look.zoom.seat).toBe(DRIVE_ZOOM.seat.near);
  });

  it('takes the wheel only in a driving view, and keeps the page from scrolling then', () => {
    const canvas = new Canvas(), look = new MouseLook(); let seat: boolean | null = null;
    const wheel = (deltaY: number, deltaMode = 0) => { const event = Object.assign(new Event('wheel', { cancelable: true }), { deltaY, deltaMode }); canvas.dispatchEvent(event); run(look, 2, 30); return event.defaultPrevented; };
    const stop = followMouse(canvas as unknown as HTMLElement, look, () => seat);
    expect(wheel(100)).toBe(false); expect(look.zoom).toEqual({ outside: 1, seat: 1 });
    seat = false; expect(wheel(3, 1)).toBe(true); expect(look.zoom.outside).toBeCloseTo(Math.exp(99 * DRIVE_ZOOM.perPx)); expect(look.zoom.seat).toBe(1);
    seat = true; expect(wheel(-100)).toBe(true); expect(look.zoom.seat).toBeCloseTo(Math.exp(-.1));
    stop(); expect(wheel(-100)).toBe(false);
  });
});

it('can immediately start a new drag after a reset, without waiting for the old pointer to move', () => {
  const canvas = new Canvas(), look = new MouseLook(), stop = followMouse(canvas as unknown as HTMLElement, look, () => false);
  try {
    canvas.send('pointerdown', 0);
    canvas.send('pointermove', 50);
    look.reset(); // a pause, crash or camera change cancels the game-side look
    canvas.send('pointerdown', 100, 0, { pointerId: 2 });
    canvas.send('pointermove', 150, 0, { pointerId: 2 });
    expect(look.holding).toBe(true);
    expect(look.yaw).toBeCloseTo(.3);
  } finally { stop(); }
});

it('stops the drag when the left button is released while the right is still held', () => {
  const canvas = new Canvas(), look = new MouseLook(), stop = followMouse(canvas as unknown as HTMLElement, look, () => false);
  try {
    canvas.send('pointerdown', 0);
    canvas.send('pointermove', 50);
    canvas.send('pointermove', 80, 0, { buttons: 2 });
    expect(look.holding).toBe(false);
    expect(look.yaw).toBeCloseTo(.3);
  } finally { stop(); }
});

it('does not leave a held camera drag when pointer capture fails', () => {
  const canvas = new Canvas(), look = new MouseLook(), stop = followMouse(canvas as unknown as HTMLElement, look, () => false);
  try {
    canvas.setPointerCapture = () => { throw new Error('pointer inactive'); };
    canvas.send('pointerdown', 0);
    expect(look.holding).toBe(false);
  } finally { stop(); }
});

it('releases a mouse drag on window blur and permits a fresh drag on return', () => {
  const focus = new EventTarget();
  vi.stubGlobal('window', focus);
  const canvas = new Canvas(), look = new MouseLook(), stop = followMouse(canvas as unknown as HTMLElement, look, () => false);
  try {
    canvas.send('pointerdown', 0);
    canvas.send('pointermove', 50);
    focus.dispatchEvent(new Event('blur'));
    expect(look.holding).toBe(false);
    canvas.send('pointerdown', 100);
    canvas.send('pointermove', 150);
    expect(look.yaw).toBeCloseTo(.6);
  } finally { stop(); vi.unstubAllGlobals(); }
});

it('gets a fresh touch drag immediately after a cancelled two-finger gesture', () => {
  const canvas = new Canvas(), look = new MouseLook(), stop = followMouse(canvas as unknown as HTMLElement, look, () => false);
  const touch = (type: string, id: number, x: number) => canvas.send(type,x,0,{pointerType:'touch',pointerId:id});
  try {
    touch('pointerdown',7,0); touch('pointerdown',8,100);
    look.reset();
    touch('pointerdown',9,100); touch('pointermove',9,150);
    touch('pointerup',7,0); touch('pointerup',8,100);
    expect(look.holding).toBe(true);
    expect(look.yaw).toBeCloseTo(.3);
  } finally { stop(); }
});

it('does not let an inactive touch release or move a newer mouse gesture', () => {
  const canvas = new Canvas(), look = new MouseLook(), stop = followMouse(canvas as unknown as HTMLElement, look, () => false);
  try {
    canvas.send('pointerdown',0,0,{pointerType:'touch',pointerId:7});
    look.reset();
    canvas.send('pointerdown',100);
    canvas.send('pointermove',80,0,{pointerType:'touch',pointerId:7});
    canvas.send('pointerup',80,0,{pointerType:'touch',pointerId:7});
    canvas.send('pointermove',150);
    expect(look.holding).toBe(true);
    expect(look.yaw).toBeCloseTo(.3);
  } finally { stop(); }
});

it('does not let a new touch take control of a held mouse drag', () => {
  const canvas = new Canvas(), look = new MouseLook(), stop = followMouse(canvas as unknown as HTMLElement, look, () => false);
  try {
    canvas.send('pointerdown',100);
    canvas.send('pointerdown',0,0,{pointerType:'touch',pointerId:7});
    canvas.send('pointermove',80,0,{pointerType:'touch',pointerId:7});
    canvas.send('pointerup',80,0,{pointerType:'touch',pointerId:7});
    canvas.send('pointermove',150);
    expect(look.holding).toBe(true);
    expect(look.yaw).toBeCloseTo(.3);
  } finally { stop(); }
});

it('does not let an old mouse release cancel a newer touch press after reset', () => {
  const canvas = new Canvas(), look = new MouseLook(), stop = followMouse(canvas as unknown as HTMLElement, look, () => false);
  try {
    canvas.send('pointerdown',100);
    look.reset();
    canvas.send('pointerdown',0,0,{pointerType:'touch',pointerId:7});
    canvas.send('pointerup',100);
    canvas.send('pointermove',50,0,{pointerType:'touch',pointerId:7});
    expect(look.holding).toBe(true);
    expect(look.yaw).toBeCloseTo(.3);
  } finally { stop(); }
});
