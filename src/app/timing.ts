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
export class FixedClock {
  readonly stepSeconds = 1 / 120;
  private lastMs: number | null = null;
  private accumulator = 0;
  paused = true;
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
  /** Drop the time not simulated by `nowMs`, all but HITCH_KEPT_MS of it; the drive continues from there. */
  drop(nowMs: number): void {
    if (this.paused) return;
    const ms = (this.lastMs === null ? 0 : Math.max(0, nowMs - this.lastMs)) + this.accumulator * 1000;
    const kept = Math.min(ms, HITCH_KEPT_MS), dropped = ms - kept;
    this.lastMs = nowMs; this.accumulator = kept / 1000;
    if (dropped <= 0) return;
    this.hitches++; this.droppedMs += dropped;
    this.onDropped(dropped);
  }
  advance(nowMs: number, shouldYield?: () => boolean): number {
    if (!Number.isFinite(nowMs)) throw new Error('Non-finite frame timestamp');
    if (this.paused) { this.lastMs = nowMs; return 0; }
    if (this.lastMs === null) { this.lastMs = nowMs; return 0; }
    const previousMs = this.lastMs;
    const elapsed = (nowMs - previousMs) / 1000;
    if (elapsed < 0 || elapsed * 1000 > MAX_HITCH_MS) {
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
