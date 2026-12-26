import { describe, expect, it } from 'vitest';
import { MOUSE_LOOK, MouseLook, followMouse } from '../src/render/mouse-look';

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

  it('follows one mouse over the picture, also past its edge, and leaves fingers to the touch controls', () => {
    const canvas = new Canvas(), look = new MouseLook(); let seat: boolean | null = false;
    const stop = followMouse(canvas as unknown as HTMLElement, look, () => seat);
    canvas.send('pointermove', 50); expect(look.yaw).toBe(0);
    canvas.send('pointerdown', 0, 0, { pointerType: 'touch' }); canvas.send('pointermove', 50); expect(look.active).toBe(false);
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
});
