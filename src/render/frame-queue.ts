/** Bounded WebGL submission. Poll on each animation task; never wait synchronously and never
 * let a slow GPU accumulate obsolete driving frames. Simulation, input and audio continue while
 * a cosmetic draw is deferred.
 *
 * Up to MAX_FRAMES_IN_FLIGHT frames may be on the GPU at once. With one, the browser could not
 * prepare the next frame while the GPU drew the last (a fence is only seen signalled on a later
 * task), so any frame that took more than one display interval end to end dropped the rate to
 * a half or a third: measured in Chromium, 21 frames a second with one in flight against 35
 * with two for the same GPU work. A third frame bought nothing more.
 */
export const MAX_FRAMES_IN_FLIGHT = 2;
export class WebGLFrameQueue {
  private pending: { sync: WebGLSync; submittedMs: number }[] = [];
  private completedMs: number[] = [];
  private submitted = 0;
  private deferred = 0;
  constructor(private readonly gl: WebGL2RenderingContext, private readonly now: () => number = () => performance.now(), private readonly depth = MAX_FRAMES_IN_FLIGHT) {
    if (!Number.isInteger(depth) || depth < 1) throw new Error('Invalid frame queue depth.');
  }

  canSubmit(): boolean {
    if (this.gl.isContextLost()) { this.clear(); throw new Error('WebGL context lost while presenting.'); }
    // Retire every frame the GPU has finished, oldest first.
    while (this.pending.length) {
      const oldest = this.pending[0]!, status = this.gl.clientWaitSync(oldest.sync, 0, 0);
      if (status === this.gl.TIMEOUT_EXPIRED) {
        if (this.now() - oldest.submittedMs > 10000) { this.clear(); throw new Error('WebGL frame did not complete.'); }
        break;
      }
      this.gl.deleteSync(oldest.sync); this.pending.shift();
      if (status !== this.gl.ALREADY_SIGNALED && status !== this.gl.CONDITION_SATISFIED) { this.clear(); throw new Error('WebGL frame completion failed.'); }
      this.completedMs.push(Math.max(0, this.now() - oldest.submittedMs));
      if (this.completedMs.length > 120) this.completedMs.shift();
    }
    if (this.pending.length >= this.depth) { this.deferred++; return false; }
    return true;
  }

  submittedFrame(): void {
    if (this.pending.length >= this.depth) throw new Error('Cannot queue another frame before completion.');
    const sync = this.gl.fenceSync(this.gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) throw new Error('Could not track WebGL frame completion.');
    this.pending.push({ sync, submittedMs: this.now() }); this.submitted++;
    this.gl.flush();
  }

  /** Releasing a sync does not cancel commands. Paused warmup separately drains
   * the complete stream before using this to reset its already-completed fences.
   */
  clear(): void { for (const frame of this.pending) this.gl.deleteSync(frame.sync); this.pending = []; }
  diagnostics() {
    return { inFlight: this.pending.length, depth: this.depth, submitted: this.submitted, deferred: this.deferred,
      completedMs: [...this.completedMs], timingScope: 'submission-to-next-signaled-animation-task; includes scheduling, not isolated GPU time' };
  }
}
