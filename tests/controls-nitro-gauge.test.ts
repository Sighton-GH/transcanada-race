// HUD nitro gauge and remap guard (round 4 controls). G07.05/G08.01.
import { describe, expect, it } from 'vitest';
import { nitroGauge } from '../src/ui/nitro-gauge';
import { arrowAlternateConflict } from '../src/app/settings';
import { createVehicleState } from '../src/vehicles';

function car() { const v = createVehicleState('northstar-rs', { x: 0, y: 0, z: 0 }); v.nitro = 80; v.nitroCooldownS = 0; v.nitroActive = false; v.temperatureC = 90; return v; }

describe('nitro gauge label', () => {
  it('says BOOST while boosting and flags a grip limit', () => {
    const v = car(); v.nitroActive = true;
    expect(nitroGauge(v, { held: true, throttleHeld: true })).toEqual({ state: 'active', label: 'NITRO · BOOST' });
    expect(nitroGauge(v, { held: true, throttleHeld: true, gripLimited: true }).state).toBe('grip');
  });
  it('explains why holding nitro does nothing', () => {
    const v = car();
    expect(nitroGauge(v).label).toBe('NITRO');
    expect(nitroGauge(v, { held: true, throttleKey: 'Z' }).label).toBe('NITRO · + Z');
    expect(nitroGauge(v, { held: true, throttleHeld: true, brakeHeld: true }).label).toBe('NITRO · BRAKE');
    expect(nitroGauge(v, { held: true, throttleHeld: true, cornerAssist: true }).label).toBe('NITRO · CORNER');
    expect(nitroGauge(v, { held: true, throttleHeld: true, reverse: true }).label).toBe('NITRO · IN R');
    v.temperatureC = 140;
    expect(nitroGauge(v, { held: true, throttleHeld: true }).state).toBe('hot');
    v.temperatureC = 90; v.limiterEnabled = true; v.limiterTargetMps = 20; v.speedMps = 20;
    expect(nitroGauge(v, { held: true, throttleHeld: true }).label).toBe('NITRO · LIMITER');
  });
  it('shows cooldown and low reserve before anything else', () => {
    const v = car(); v.nitro = 0; v.nitroCooldownS = 2.2;
    expect(nitroGauge(v, { held: true, throttleHeld: true }).label).toBe('NITRO · 3 S');
    v.nitroCooldownS = 0; v.nitro = 5;
    expect(nitroGauge(v, { held: true, throttleHeld: true }).state).toBe('low');
  });
});

describe('remapping onto a built-in arrow key', () => {
  it('refuses an arrow that already drives a different action, allows its own', () => {
    expect(arrowAlternateConflict('nitro', 'ArrowUp')).toBe('throttle');
    expect(arrowAlternateConflict('left', 'ArrowRight')).toBe('right');
    expect(arrowAlternateConflict('throttle', 'ArrowUp')).toBeNull();
    expect(arrowAlternateConflict('nitro', 'ShiftRight')).toBeNull();
  });
});
