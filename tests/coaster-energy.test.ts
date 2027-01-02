import { expect, it } from 'vitest';
import { Coaster } from '../src/ai/far-traffic';
import { createVehicleState } from '../src/vehicles';
import { LocalFrame } from '../src/world/geodesy';
import { WorldRoute } from '../src/world/route';

const origin = { lat: 49.3, lon: -123.1, height: 0 }, frame = new LocalFrame(origin);
const route = new WorldRoute({
  schemaVersion: 1, id: 'coaster-energy-fixture', title: 'Energy fixture', fullRouteComplete: false,
  elevationStatus: 'test fixture', sourceIds: ['fixture'], origin, undivided: true,
  points: [0, 500, 1000].map(chainage => ({ ...frame.toGlobal({ x: 0, y: 0, z: chainage }), chainage, width: 9, sourceId: 'fixture' })),
});
const level = (h: number) => ({ x: 0, y: Math.sin(h / 2), z: 0, w: Math.cos(h / 2) });
function police(id: string, speed = 20) {
  const s = 500, at = route.sample(s), state = createVehicleState(id, { x: at.x - 2, y: at.y + .5, z: at.z });
  state.heading = at.heading + Math.PI; state.rotation = level(state.heading); state.speedMps = speed;
  return { state, coaster: new Coaster(state, route, s, -1, 0, level) };
}
it('accelerates electric police during a simplified-road crossing and draws battery energy, not petrol', () => {
  const { state, coaster } = police('police-electric'), before = state.batteryKwh;
  expect(state.fuelL).toBe(0);
  for (let i = 0; i < 120; i++) { coaster.look(state, i / 120, 2, () => 30); coaster.move(state, -2, 1 / 120, true); }
  expect(state.speedMps).toBeGreaterThan(21.9);
  expect(state.batteryKwh).toBeLessThan(before);
  expect(state.energyUsedKwh).toBeCloseTo(before - state.batteryKwh, 8);
  expect(state.fuelUsedL).toBe(0);
  state.batteryKwh = 0;
  coaster.look(state, 2, 2, () => 30); const speed = state.speedMps;
  coaster.move(state, -2, 1 / 120, true);
  expect(state.speedMps).toBeLessThan(speed);
  expect(state.batteryKwh).toBe(0);
});
it('preserves petrol consumption and acceleration of a combustion police car', () => {
  const { state, coaster } = police('police-sedan'), before = state.fuelL;
  coaster.look(state, 0, 2, () => 30); coaster.move(state, -2, .1, true);
  expect(state.speedMps).toBeCloseTo(20.2);
  expect(state.fuelL).toBeLessThan(before);
  expect(state.batteryKwh).toBe(0);
});
