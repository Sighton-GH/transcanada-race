import { describe, expect, it } from 'vitest';
import { DrivePresentation } from '../src/app/drive-presentation';
import { createVehicleState } from '../src/vehicles';
import { ChaseFollow } from '../src/render/chase-camera';
import { simulateDisplay } from './support/display-motion';

it('G16 fills frames between physics samples without moving the simulation or crossing a reset', () => {
  const view = new DrivePresentation(), car = createVehicleState('atlas-v16'), dt = 1/120;
  car.heading = Math.PI-.01;
  car.rotation = {x:0,y:1,z:0,w:0};
  view.reset(0, car);
  car.position.x = 1;
  car.heading = -Math.PI+.01;
  car.rotation.y = -1;
  view.record(car, dt);
  const half = view.sample(1500*dt, dt, car);
  expect(half.position.x).toBeCloseTo(.5);
  expect(half.heading).toBeCloseTo(Math.PI);
  expect(half.rotation?.y).toBeCloseTo(1);
  expect(car.position.x).toBe(1);
  expect(view.sample(100, dt, car).position.x).toBe(1);
  car.position.x = 50;
  view.record(car, dt);
  expect(view.sample(2500*dt, dt, car).position.x).toBe(50);
});

/** Displays the game is played on, and an uneven one (late and early frames, one 40 ms frame in 25). */
const DISPLAYS = [
  { hz: 60, jitterMs: 0 }, { hz: 90, jitterMs: 0 }, { hz: 120, jitterMs: 0 }, { hz: 144, jitterMs: 0 },
  { hz: 60, jitterMs: 3 }, { hz: 90, jitterMs: 2 }, { hz: 144, jitterMs: 1.5 }, { hz: 60, jitterMs: 2, spikeMs: 40 },
] as const;

describe('G16 equal time is equal motion on every display', () => {
  it.each(DISPLAYS)('at $hz Hz with $jitterMs ms of jitter', display => {
    const speed = 50, r = simulateDisplay({ ...display, speedMps: speed, seconds: 12 }, () => new DrivePresentation());
    // The drawn car moves by speed times the time between frames, whatever the phase of the steps.
    expect(r.carErrorM).toBeLessThan(1e-6);
    // A rival at the same speed stays exactly beside it, and the camera keeps its distance.
    expect(r.rivalJitterM).toBeLessThan(1e-6);
    expect(r.cameraJitterM).toBeLessThan(1e-3);
    // Drawn one step behind the frame and no more.
    expect(r.delayMs).toBeLessThan(8.4);
  });
  it('spreads a missed catch-up over later frames instead of stopping the car and jumping it', () => {
    const view = new DrivePresentation(), car = createVehicleState('atlas-v16'), dt = 1/120, speed = 50;
    view.reset(0, car);
    let steps = 0, last = 0, worst = 0, smallest = Infinity;
    for (let now = 16; now < 3000; now += 16) {
      // The simulation falls 20 ms behind for a third of a second (it yields part-way), then keeps up again.
      const reached = now > 500 && now < 830 ? now - 20 : now;
      while ((steps + 1) * dt * 1000 <= reached) { steps++; car.position.z = steps * dt * speed; view.record(car, dt); }
      const z = view.sample(now, dt, car).position.z;
      if (now > 100) { worst = Math.max(worst, z - last); smallest = Math.min(smallest, z - last); }
      last = z;
    }
    // One uneven frame when it falls behind; afterwards never more than 3% fast.
    expect(worst).toBeLessThanOrEqual(.016 * speed * 1.031);
    expect(smallest).toBeGreaterThanOrEqual(0);
  });
  it('keeps the chase distance independent of the frame rate', () => {
    const settle = (fps: number) => {
      const follow = new ChaseFollow(), camera = { x: 0, y: 0, z: 0 }, dt = 1/fps;
      for (let i = 0; i <= fps * 4; i++) follow.follow(camera, { x: 0, y: 0, z: i * dt * 50 }, i ? dt : 0);
      return 200 - camera.z;
    };
    expect(settle(144)).toBeCloseTo(50 / 7, 6); expect(settle(30)).toBeCloseTo(50 / 7, 6);
  });
  it('carries the camera through a floating-origin shift without a jump', () => {
    const follow = new ChaseFollow(), camera = { x: 0, y: 0, z: 1990 };
    follow.follow(camera, { x: 0, y: 0, z: 2000 }, 0); follow.follow(camera, { x: 0, y: 0, z: 2001 }, .02);
    const lag = 2001 - camera.z, shift = { x: 0, y: 0, z: 2048 };
    camera.z -= shift.z; follow.shift(shift); follow.follow(camera, { x: 0, y: 0, z: -46 }, .02);
    expect(Math.abs((-46 - camera.z) - lag)).toBeLessThan(.5);
  });
});

it('does not rewind visible wheel rotation to before a teleport’s first available pose',()=>{
 const car=createVehicleState('atlas-v16'),view=new DrivePresentation(),dt=1/120;
 view.reset(0,car);
 car.position.x=1;view.record(car,dt);
 view.sample(1.5*dt*1000,dt,car);
 car.position.x=50;
 car.wheels.frontLeft.angleRad=5;car.wheels.frontLeft.angularSpeedRad=30;
 view.record(car,dt);
 const shown=view.sample(2*dt*1000,dt,car);
 expect(shown.position.x).toBe(50);
 expect(shown.wheels.frontLeft.angleRad).toBe(5);
 expect(car.wheels.frontLeft.angleRad).toBe(5);
});

it('still winds the wheel back by the same interpolated time inside the retained pose history',()=>{
 const car=createVehicleState('atlas-v16'),view=new DrivePresentation(),dt=1/120;
 view.reset(0,car);car.position.x=1;car.wheels.frontLeft.angleRad=5;car.wheels.frontLeft.angularSpeedRad=30;
 view.record(car,dt);
 const shown=view.sample(1.5*dt*1000,dt,car);
 expect(shown.position.x).toBeCloseTo(.5);
 expect(shown.wheels.frontLeft.angleRad).toBeCloseTo(5-30*dt/2);
 expect(car.wheels.frontLeft.angleRad).toBe(5);
});

it('blends from a heading-only pose into a recorded rotation without a one-frame orientation jump',()=>{
 const car=createVehicleState('atlas-v16'),view=new DrivePresentation(),dt=1/120;
 delete car.rotation;car.heading=0;view.reset(0,car);
 car.heading=Math.PI/2;car.rotation={x:0,y:Math.SQRT1_2,z:0,w:Math.SQRT1_2};view.record(car,dt);
 const shown=view.sample(1.5*dt*1000,dt,car);
 expect(shown.heading).toBeCloseTo(Math.PI/4);
 expect(shown.rotation?.y).toBeCloseTo(Math.sin(Math.PI/8));
 expect(shown.rotation?.w).toBeCloseTo(Math.cos(Math.PI/8));
});

it('does not draw a later physics rotation when sampling an older heading-only interval',()=>{
 const car=createVehicleState('atlas-v16'),view=new DrivePresentation(),dt=1/120;
 delete car.rotation;car.heading=0;view.reset(0,car);
 car.heading=.2;view.record(car,dt);
 car.heading=1;car.rotation={x:0,y:Math.sin(.5),z:0,w:Math.cos(.5)};view.record(car,dt);
 const shown=view.sample(1.5*dt*1000,dt,car);
 expect(shown.heading).toBeCloseTo(.1);
 expect(shown.rotation).toBeUndefined();
});

it('also blends a rotation into the next heading-only pose',()=>{
 const car=createVehicleState('atlas-v16'),view=new DrivePresentation(),dt=1/120;
 car.heading=Math.PI/2;car.rotation={x:0,y:Math.SQRT1_2,z:0,w:Math.SQRT1_2};view.reset(0,car);
 car.heading=0;delete car.rotation;view.record(car,dt);
 const shown=view.sample(1.5*dt*1000,dt,car);
 expect(shown.heading).toBeCloseTo(Math.PI/4);
 expect(shown.rotation?.y).toBeCloseTo(Math.sin(Math.PI/8));
 expect(shown.rotation?.w).toBeCloseTo(Math.cos(Math.PI/8));
});
