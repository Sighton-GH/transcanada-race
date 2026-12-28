/**
 * Crash presentation state (G06/G12), kept headless so it can be tested without a GPU.
 *
 * Every impact gives a camera jolt scaled with its severity and a burst of sparks and debris for
 * the renderer (src/render/crash-effects.ts). A totalled car (src/vehicles/totalled.ts) plays a
 * short sequence: a moment of slow motion, a freeze, the camera pulling back and circling the
 * wreck with a "TOTALLED" message, then the game puts the player back at the last checkpoint.
 * Reduced motion keeps the message and the reset but drops the shake and the camera circle.
 */
import type { TotalledCause } from '../vehicles';

export type CrashSide = 'front' | 'rear' | 'left' | 'right' | 'bottom';
/** Total length of the totalled sequence, seconds of simulation time. */
export const TOTALLED_SEQUENCE_S = 3.2;
/** The first part of the sequence runs the physics in slow motion, then the moment freezes. */
export const TOTALLED_SLOW_MOTION_S = 1.2;
export const TOTALLED_TIME_SCALE = 0.25;
/** Impacts below this velocity change get no burst or jolt (a scuff). */
export const IMPACT_EFFECT_MIN_DV_MPS = 2;

export interface CrashBurst {
  /** 0 to 1: drives the number and speed of sparks and debris. */
  severity: number;
  side: CrashSide;
  /** World position of the impact (the car's centre when no better point is known). */
  position: { x: number; y: number; z: number };
  /** The car's heading, so the burst flies out from the struck side. */
  heading: number;
  /** Sliding along something at this many m/s: `position` is then the very place where it rubs. */
  scrapeMps?: number;
  sparks: number;
  debris: number;
}

export interface CrashView {
  /** Camera offset this frame, metres (already zero with reduced motion). */
  shake: { x: number; y: number; z: number };
  /** Set while the totalled sequence circles the wreck. */
  orbit: { angleRad: number; distanceM: number; heightM: number } | null;
  /** On-screen message while totalled. */
  message: string | null;
}

const CAUSE_TEXT: Readonly<Record<TotalledCause, string>> = {
  'violent-crash': 'The impact was too violent for the car to drive on.',
  'high-speed-rollover': 'The car rolled over at speed.',
  'accumulated-damage': 'Vehicle durability reached zero.',
};

export function impactSeverity(deltaVMps: number): number {
  if (!Number.isFinite(deltaVMps) || deltaVMps < IMPACT_EFFECT_MIN_DV_MPS) return 0;
  return Math.min(1, (deltaVMps - IMPACT_EFFECT_MIN_DV_MPS) / 23);
}

export class CrashSequence {
  private shakeAmplitude = 0;
  private shakeTimeS = 0;
  private totalledS = -1;
  private cause: TotalledCause | null = null;
  private pending: CrashBurst[] = [];
  private stepCount = 0;
  /** Off in the settings: a wreck goes straight to the still picture. */
  slowMotion = true;
  constructor(private reducedMotion = false) {}

  setReducedMotion(value: boolean): void { this.reducedMotion = value; }

  /** An impact on the player's car: a jolt and a burst, both scaled with severity. */
  impact(deltaVMps: number, side: CrashSide, position: { x: number; y: number; z: number }, heading = 0): CrashBurst | null {
    const severity = impactSeverity(deltaVMps);
    if (severity <= 0) return null;
    this.shakeAmplitude = Math.max(this.shakeAmplitude, 0.08 + 0.5 * severity);
    this.shakeTimeS = 0;
    const burst: CrashBurst = { severity, side, position: { ...position }, heading, sparks: Math.round(4 + 20 * severity), debris: severity > 0.15 ? Math.round(2 + 12 * severity) : 0 };
    this.pending.push(burst);
    if (this.pending.length > 8) this.pending.shift();
    return burst;
  }

  /** The car rubs along a wall or a barrier: a few sparks where it touches, no jolt. Asked for some fifteen times a second. */
  scrape(at: { x: number; y: number; z: number }, side: CrashSide, slideMps: number, pushMps2: number, heading: number): void {
    const sparks = Math.min(5, Math.round(slideMps * pushMps2 / 90)); if (slideMps < 6 || !sparks || this.pending.length > 7) return;
    this.pending.push({ severity: 0, side, position: { ...at }, heading, scrapeMps: slideMps, sparks, debris: 0 });
  }

  /** Bursts not yet handed to the renderer. */
  drainBursts(): CrashBurst[] { const out = this.pending; this.pending = []; return out; }

  /** Starts the totalled sequence (once). */
  startTotalled(cause: TotalledCause): void {
    if (this.totalledS >= 0) return;
    this.totalledS = this.slowMotion ? 0 : TOTALLED_SLOW_MOTION_S; this.cause = cause; this.stepCount = 0;
    this.shakeAmplitude = Math.max(this.shakeAmplitude, 0.6); this.shakeTimeS = 0;
  }

  get totalledActive(): boolean { return this.totalledS >= 0 && this.totalledS < TOTALLED_SEQUENCE_S; }
  get totalledFinished(): boolean { return this.totalledS >= TOTALLED_SEQUENCE_S; }
  get totalledCause(): TotalledCause | null { return this.cause; }
  get phase(): 'idle' | 'slow-motion' | 'frozen' | 'finished' {
    if (this.totalledS < 0) return 'idle';
    if (this.totalledS >= TOTALLED_SEQUENCE_S) return 'finished';
    return this.totalledS < TOTALLED_SLOW_MOTION_S ? 'slow-motion' : 'frozen';
  }

  /**
   * Advances one fixed step of the totalled sequence. Returns whether the physics should run this
   * step (slow motion runs one step in four; the frozen moment runs none).
   */
  advanceTotalled(dt: number): boolean {
    if (!this.totalledActive) return false;
    const slow = this.totalledS < TOTALLED_SLOW_MOTION_S;
    this.totalledS += dt;
    this.stepCount++;
    return slow && this.stepCount % Math.round(1 / TOTALLED_TIME_SCALE) === 0;
  }

  /** Clears everything (after the reset to the checkpoint, or a new drive). */
  reset(): void {
    this.shakeAmplitude = 0; this.shakeTimeS = 0; this.totalledS = -1; this.cause = null; this.pending = []; this.stepCount = 0;
  }

  /** Camera effects for this rendered frame; `dt` is frame time. */
  view(dt: number): CrashView {
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    this.shakeTimeS += step;
    // A jolt decays within about half a second.
    this.shakeAmplitude *= Math.exp(-step * 7);
    if (this.shakeAmplitude < 0.002) this.shakeAmplitude = 0;
    const a = this.reducedMotion ? 0 : this.shakeAmplitude, t = this.shakeTimeS;
    const shake = { x: a * Math.sin(t * 47) * 0.6, y: a * Math.sin(t * 61 + 1.3), z: a * Math.sin(t * 37 + 2.1) * 0.4 };
    let orbit: CrashView['orbit'] = null, message: string | null = null;
    if (this.totalledS >= 0) {
      message = ['TOTALLED.', this.cause ? CAUSE_TEXT[this.cause] : null, 'Back to the last checkpoint.'].filter(Boolean).join(' ');
      if (!this.reducedMotion) {
        const s = Math.min(this.totalledS, TOTALLED_SEQUENCE_S), pull = Math.min(1, s / 1.4);
        orbit = { angleRad: 0.9 * s, distanceM: 7 + 5 * pull, heightM: 2.2 + 2.6 * pull };
      }
    }
    return { shake, orbit, message };
  }
}
