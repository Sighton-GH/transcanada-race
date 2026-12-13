// @vitest-environment happy-dom
// Opt-in measurement run (TCR_STEERING_MEASURE=<out.json>): writes the keyboard steering metrics and,
// with TCR_STEERING_TRACES=<out.json>, time traces for plots. Same harness as tests/steering-feel.test.ts.
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { laneChange, measureCar, SteeringRig } from './support/steering-harness';

const out = process.env.TCR_STEERING_MEASURE;
const traces = process.env.TCR_STEERING_TRACES;
const DEG = 180 / Math.PI;
describe.skipIf(!out)('keyboard steering measurement', () => {
  it('measures the default car and a fast rear-drive car', async () => {
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, writable: true, value: () => [] });
    const cars = (process.env.TCR_STEERING_CARS ?? 'atlas-v16,northstar-rs').split(',');
    const results = [];
    for (const car of cars) results.push(await measureCar(car));
    writeFileSync(out!, JSON.stringify(results, null, 1));
    expect(results.length).toBe(cars.length);
    if (!traces) return;
    const runs: Record<string, { t: number; yawDegS: number; betaDeg: number; x: number; z: number }[]> = {};
    for (const car of cars) for (const [name, kmh, hold] of [['hold1s', 130, 1], ['tap02', 100, 0.2]] as const) {
      const rig = await SteeringRig.create(car, kmh);
      rig.press('right'); rig.run(hold); rig.press(null); rig.run(4);
      runs[`${car}:${name}@${kmh}`] = rig.trace.filter((_, i) => i % 4 === 0).map(s => ({ t: s.t, yawDegS: s.yawRate * DEG,
        betaDeg: Math.atan2(s.lateral, Math.max(0.5, Math.abs(s.speed))) * DEG, x: s.x, z: s.z }));
      rig.dispose();
    }
    writeFileSync(traces, JSON.stringify({ runs, lane: Object.fromEntries(await Promise.all(cars.map(async car => [car, await laneChange(car, 100)]))) }));
  }, 600000);
});
