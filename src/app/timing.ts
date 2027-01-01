/** Fixed SI timestep. A suspension is a pause, never a giant physics step. */
export type StallSource = 'simulation-clock' | 'timer-presentation-age' | 'raf-presentation-age' | 'raf-interval';
/**
 * Longest hitch that is ridden out. A shader compile, a garbage collection or a slow frame can hold
 * the page for part of a second: most of that time is dropped (the car and the race clock stand still)
 * and driving goes on. Longer than this the page was really suspended, and the race pauses.
 */
export const MAX_HITCH_MS = 2000;
/** Time beyond this is never simulated in one go. */
export const MAX_CATCH_UP_MS = 250;
/** After a hitch this much is still driven, so a computer that is slow on every frame keeps moving, in slow motion. */
export const HITCH_KEPT_MS = 100;
/** The car waits once the display has shown no new frame for this long. */
export const MAX_UNSEEN_MS = 1000;
/**
 * Whether a long gap between two frames is a slow display rather than a suspended page. A page
 * whose last two frames were each longer than `MAX_UNSEEN_MS` is drawing, just slowly: the drive
 * goes on in slow motion (as it already does below `MAX_HITCH_MS`) instead of pausing for a
 * suspension that never happened. A hidden page, or a long gap after normal frames, is a real
 * suspension and still pauses.
 */
export function slowFramesOnly(lastFrameMs: number, previousFrameMs: number, visibility: string | undefined): boolean {
  return visibility !== 'hidden' && lastFrameMs > MAX_UNSEEN_MS && previousFrameMs > MAX_UNSEEN_MS;
}
/** Shortest time one task may spend stepping the simulation before the page may draw. */
export const SIMULATION_SLICE_MS = 12;
/** Longest, however slow the frames are. */
export const MAX_SIMULATION_SLICE_MS = 40;
/**
 * How long one drawn frame may step the simulation. A fixed 12 ms slice per frame is hidden slow motion on a slow
 * computer: at 3 ms a step and 60 ms a frame it holds 4 of the 7 steps that pass. Up to half the frame may go to
 * steps, so a frame can never grow past twice its drawing time and the catch-up cannot feed on itself.
 */
export function simulationSliceMs(frameMs: number): number {
  return Math.min(MAX_SIMULATION_SLICE_MS, Math.max(SIMULATION_SLICE_MS, Number.isFinite(frameMs) ? frameMs / 2 : 0));
}
/** Simulated time over real time, over the last few seconds and over the whole drive: 1 is real time, below it slow motion. */
export class SimulationRate {
  private samples: { nowMs: number; steps: number }[] = [];
  private realMs = 0;
  private simulatedMs = 0;
  lowest = 1;
  constructor(private readonly stepMs = 1000 / 120, private readonly windowMs = 3000) {}
  /** Starts a stretch of driving; the time since the last one does not count. */
  restart(nowMs: number, steps: number): void { this.samples = [{ nowMs, steps }]; }
  sample(nowMs: number, steps: number): void {
    const last = this.samples.at(-1);
    if (!last) { this.restart(nowMs, steps); return; }
    if (nowMs - last.nowMs < 100) return;
    this.realMs += nowMs - last.nowMs; this.simulatedMs += (steps - last.steps) * this.stepMs;
    this.samples.push({ nowMs, steps });
    while (this.samples.length > 2 && nowMs - this.samples[1]!.nowMs >= this.windowMs) this.samples.shift();
    if (nowMs - this.samples[0]!.nowMs >= this.windowMs) this.lowest = Math.min(this.lowest, this.recent);
  }
  get recent(): number {
    const first = this.samples[0], last = this.samples.at(-1);
    return first && last && last.nowMs > first.nowMs ? (last.steps - first.steps) * this.stepMs / (last.nowMs - first.nowMs) : 1;
  }
  diagnostics() { return { recent: this.recent, lowest: this.lowest, drive: this.realMs ? this.simulatedMs / this.realMs : 1, realS: this.realMs / 1000, simulatedS: this.simulatedMs / 1000 }; }
}
/** The share of the time that the page's own work took since it was last asked: near 1, the processor is what the frames wait for. */
export class ProcessorBusy {
  private workMs = 0;
  private sinceMs: number | null = null;
  add(ms: number): void { this.workMs += ms; }
  take(nowMs: number): number {
    const share = this.sinceMs === null || nowMs <= this.sinceMs ? 0 : Math.min(1, this.workMs / (nowMs - this.sinceMs));
    this.workMs = 0; this.sinceMs = nowMs; return share;
  }
}
export class FixedClock {
  readonly stepSeconds = 1 / 120;
  private lastMs: number | null = null;
  private accumulator = 0;
  paused = true;
  /** Set from `slowFramesOnly`: the display is slow but the page is running, so a long gap is ridden out, not a suspension. */
  slowFrames = false;
  totalSteps = 0;
  stalls = 0;
  /** Hitches ridden out and the time dropped for them. */
  hitches = 0;
  droppedMs = 0;
  lastStall: { elapsedMs: number; previousMs: number; nowMs: number; source: StallSource } | null = null;
  constructor(private readonly step: (dt: number) => void | false, private readonly onStall: () => void = () => {},
    private readonly onDropped: (ms: number) => void = () => {}) {}
  resume() { this.paused = false; this.lastMs = null; this.accumulator = 0; }
  pause() { this.paused = true; this.lastMs = null; this.accumulator = 0; }
  reportStall(previousMs: number, nowMs: number, source: StallSource = 'simulation-clock'): void {
    if (this.paused) return;
    this.lastStall = { elapsedMs: nowMs - previousMs, previousMs, nowMs, source };
    this.stalls++;
    this.pause();
    this.onStall();
  }
  /** Drop the time not simulated by `nowMs`, all but `keepMs` of it; the drive continues from there. */
  drop(nowMs: number, keepMs = HITCH_KEPT_MS): void {
    if (this.paused) return;
    const ms = (this.lastMs === null ? 0 : Math.max(0, nowMs - this.lastMs)) + this.accumulator * 1000;
    const kept = Math.min(ms, keepMs), dropped = ms - kept;
    this.lastMs = nowMs; this.accumulator = kept / 1000;
    if (dropped <= 0) return;
    this.hitches++; this.droppedMs += dropped;
    this.onDropped(dropped);
  }
  /** Stands still for this moment (nothing can be drawn), unless the page itself was suspended. */
  hold(nowMs: number): void {
    if (!this.paused && !this.slowFrames && this.lastMs !== null && nowMs - this.lastMs > MAX_HITCH_MS) this.reportStall(this.lastMs, nowMs);
    else this.drop(nowMs, 0);
  }
  advance(nowMs: number, shouldYield?: () => boolean): number {
    if (!Number.isFinite(nowMs)) throw new Error('Non-finite frame timestamp');
    if (this.paused) { this.lastMs = nowMs; return 0; }
    if (this.lastMs === null) { this.lastMs = nowMs; return 0; }
    const previousMs = this.lastMs;
    const elapsed = (nowMs - previousMs) / 1000;
    if (elapsed < 0 || (elapsed * 1000 > MAX_HITCH_MS && !this.slowFrames)) {
      this.reportStall(previousMs, nowMs);
      return 0;
    }
    if (elapsed * 1000 > MAX_CATCH_UP_MS) this.drop(nowMs);
    else {
      this.lastMs = nowMs;
      const wasBehind = this.accumulator + 1e-10 >= this.stepSeconds;
      this.accumulator += elapsed;
      // The computer cannot keep up: run slower than real time rather than stop.
      if (wasBehind && this.accumulator > MAX_CATCH_UP_MS / 1000 + 1e-10) this.drop(nowMs);
    }
    let steps = 0;
    while (this.accumulator + 1e-10 >= this.stepSeconds && steps < 30 && !this.paused) {
      if (this.step(this.stepSeconds) === false) { this.pause(); break; }
      if (!this.paused) this.accumulator -= this.stepSeconds;
      this.totalSteps++; steps++;
      if (this.accumulator + 1e-10 >= this.stepSeconds && shouldYield?.()) break;
    }
    return Math.max(0, this.accumulator / this.stepSeconds);
  }
}
