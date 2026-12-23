import { FixedClock } from '../../src/app/timing';
import type { DrivePresentation } from '../../src/app/drive-presentation';
import { ChaseFollow } from '../../src/render/chase-camera';
import { createVehicleState } from '../../src/vehicles';

export interface DisplayCase { hz: number; jitterMs: number; spikeMs?: number; speedMps: number; seconds: number }
/** Worst frame-to-frame errors of the drawn motion, in metres. */
export interface DisplayMotion { carErrorM: number; rivalJitterM: number; cameraJitterM: number; delayMs: number }

/**
 * Drives a car and a rival at a steady speed through the game's own clock and presentation on a
 * simulated display, with a deterministic sequence of uneven frames, and measures how far the
 * drawn motion between two frames is from speed times the time between them.
 */
export function simulateDisplay(display: DisplayCase, presentation: () => DrivePresentation): DisplayMotion {
  const { hz, jitterMs, spikeMs, speedMps, seconds } = display;
  const car = createVehicleState('atlas-v16'), rival = createVehicleState('atlas-v16'), bodies = new Map([['rival-1', rival]]);
  const view = presentation(); let steps = 0;
  const clock = new FixedClock(dt => { steps++; car.position.z = steps * dt * speedMps; rival.position.z = car.position.z + 12; view.record(car, dt, bodies); }, undefined, ms => view.drop(ms));
  let seed = 7; const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  clock.resume(); view.reset(0, car); clock.advance(0);
  const follow = new ChaseFollow(), camera = { x: 0, y: 0, z: -14 };
  const out = { carErrorM: 0, rivalJitterM: 0, cameraJitterM: 0, delayMs: 0 };
  let vsync = 0, last = { at: 0, z: 0, gap: 0, lag: 0 };
  for (let i = 1; vsync < seconds * 1000; i++) {
    vsync += spikeMs && i % 25 === 0 ? spikeMs : 1000 / hz;
    const at = vsync + (random() - .5) * 2 * jitterMs, work = at + random() * 2;
    clock.advance(work);
    const shown = view.sample(at, clock.stepSeconds, car), other = view.present('rival-1', rival);
    follow.follow(camera, { x: 0, y: 0, z: shown.position.z - 8 }, view.frameSeconds);
    const now = { at, z: shown.position.z, gap: other.position.z - shown.position.z, lag: shown.position.z - camera.z };
    // Let the camera reach its distance first.
    if (at > 4000) {
      out.carErrorM = Math.max(out.carErrorM, Math.abs(now.z - last.z - (at - last.at) / 1000 * speedMps));
      out.rivalJitterM = Math.max(out.rivalJitterM, Math.abs(now.gap - last.gap));
      out.cameraJitterM = Math.max(out.cameraJitterM, Math.abs(now.lag - last.lag));
      out.delayMs = Math.max(out.delayMs, at - now.z / speedMps * 1000);
    }
    last = now;
  }
  return out;
}
