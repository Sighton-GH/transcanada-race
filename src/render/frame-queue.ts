/** Bounded WebGL submission. Poll once on the next animation task; never wait
 * synchronously and never let a slow GPU accumulate obsolete driving frames.
 * Simulation, input and audio continue while a cosmetic draw is deferred.
 */
export class WebGLFrameQueue {
  private pending: { sync: WebGLSync; submittedMs: number } | null = null;
  private completedMs: number[] = [];
  private submitted = 0;
  private deferred = 0;
  constructor(private readonly gl: WebGL2RenderingContext, private readonly now: () => number = () => performance.now()) {}

  canSubmit(): boolean {
    if (this.gl.isContextLost()) { this.clear(); throw new Error('WebGL context lost while presenting.'); }
    if (!this.pending) return true;
    const pending = this.pending, status = this.gl.clientWaitSync(pending.sync, 0, 0);
    if (status === this.gl.TIMEOUT_EXPIRED) {
      if (this.now() - pending.submittedMs > 10000) { this.clear(); throw new Error('WebGL frame did not complete.'); }
      this.deferred++; return false;
    }
    this.clear();
    if (status !== this.gl.ALREADY_SIGNALED && status !== this.gl.CONDITION_SATISFIED) throw new Error('WebGL frame completion failed.');
    this.completedMs.push(Math.max(0, this.now() - pending.submittedMs));
    if (this.completedMs.length > 120) this.completedMs.shift();
    return true;
  }

  submittedFrame(): void {
    if (this.pending) throw new Error('Cannot queue another frame before completion.');
    const sync = this.gl.fenceSync(this.gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) throw new Error('Could not track WebGL frame completion.');
    this.pending = { sync, submittedMs: this.now() }; this.submitted++;
    this.gl.flush();
  }

  /** Releasing a sync does not cancel commands. Paused warmup separately drains
   * the complete stream before using this to reset its already-completed fence.
   */
  clear(): void { if (this.pending) this.gl.deleteSync(this.pending.sync); this.pending = null; }
  diagnostics() {
    return { inFlight: this.pending ? 1 : 0, submitted: this.submitted, deferred: this.deferred,
      completedMs: [...this.completedMs], timingScope: 'submission-to-next-signaled-animation-task; includes scheduling, not isolated GPU time' };
  }
}
