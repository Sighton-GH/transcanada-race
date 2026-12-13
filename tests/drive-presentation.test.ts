import { expect, it } from 'vitest';
import { DrivePresentation } from '../src/app/drive-presentation';
import { createVehicleState } from '../src/vehicles';

it('G16 fills frames between physics samples without moving the simulation or crossing a reset', () => {
  const view = new DrivePresentation(), car = createVehicleState('atlas-v16'), dt = 1/120;
  car.heading = Math.PI-.01;
  car.rotation = {x:0,y:1,z:0,w:0};
  view.reset(0, car);
  car.position.x = 1;
  car.heading = -Math.PI+.01;
  car.rotation.y = -1;
  view.record(car, dt);
  const half = view.sample(2500*dt, dt, car);
  expect(half.position.x).toBeCloseTo(.5);
  expect(half.heading).toBeCloseTo(Math.PI);
  expect(half.rotation?.y).toBeCloseTo(1);
  expect(car.position.x).toBe(1);
  expect(view.sample(100, dt, car).position.x).toBe(1);
  car.position.x = 50;
  view.record(car, dt);
  expect(view.sample(2500*dt, dt, car).position.x).toBe(50);
});
