/** Fixed SI timestep. A suspension is a pause, never a giant physics step. */
export type StallSource = 'simulation-clock' | 'simulation-backlog' | 'timer-presentation-age' | 'raf-presentation-age' | 'raf-interval';
export class FixedClock {
  readonly stepSeconds = 1 / 120;
  private lastMs: number | null = null;
  private accumulator = 0;
  paused = true;
  totalSteps = 0;
  stalls = 0;
  lastStall: { elapsedMs: number; previousMs: number; nowMs: number; source: StallSource } | null = null;
  constructor(private readonly step: (dt: number) => void | false, private readonly onStall: () => void = () => {}) {}
  resume() { this.paused = false; this.lastMs = null; this.accumulator = 0; }
  pause() { this.paused = true; this.lastMs = null; this.accumulator = 0; }
  reportStall(previousMs: number, nowMs: number, source: StallSource = 'simulation-clock'): void {
    if (this.paused) return;
    this.lastStall = { elapsedMs: nowMs - previousMs, previousMs, nowMs, source };
    this.stalls++;
    this.pause();
    this.onStall();
  }
  advance(nowMs: number, shouldYield?: () => boolean): number {
    if (!Number.isFinite(nowMs)) throw new Error('Non-finite frame timestamp');
    if (this.paused) { this.lastMs = nowMs; return 0; }
    if (this.lastMs === null) { this.lastMs = nowMs; return 0; }
    const previousMs = this.lastMs;
    const elapsed = (nowMs - previousMs) / 1000;
    this.lastMs = nowMs;
    if (elapsed < 0 || elapsed > 0.25) {
      this.reportStall(previousMs, nowMs);
      return 0;
    }
    const wasBehind = this.accumulator + 1e-10 >= this.stepSeconds;
    this.accumulator += elapsed;
    if (wasBehind && this.accumulator > .25 + 1e-10) {
      this.reportStall(nowMs - this.accumulator * 1000, nowMs, 'simulation-backlog');
      return 0;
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
