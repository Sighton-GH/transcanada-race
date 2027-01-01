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
/**
 * With a full queue and no frame known to finish for this long, one more frame is drawn. Some drivers
 * never signal a finished frame's fence; the fence of the frame after it tells that both are done.
 */
export const FRAME_OVERDUE_MS = 1000;
/** With no frame known to finish for this long, the graphics device is lost. */
export const DEVICE_SILENT_MS = 10000;
export class WebGLFrameQueue {
  private lastSignalMs = -Infinity;
  private overdue = 0;
  private pending: { sync: WebGLSync; submittedMs: number }[] = [];
  private completedMs: number[] = [];
  private submitted = 0;
  private deferred = 0;
  /** Frames the graphics device is known to have finished. A number that keeps rising means the device is making progress. */
  private completed = 0;
  constructor(private readonly gl: WebGL2RenderingContext, private readonly now: () => number = () => performance.now(), private readonly depth = MAX_FRAMES_IN_FLIGHT) {
    if (!Number.isInteger(depth) || depth < 1) throw new Error('Invalid frame queue depth.');
  }

  /** How long the frames in flight have gone without one of them being known to finish. */
  private silentMs(): number { return this.pending.length ? this.now() - Math.max(this.lastSignalMs, this.pending[0]!.submittedMs) : 0; }

  canSubmit(): boolean {
    if (this.gl.isContextLost()) { this.clear(); throw new Error('WebGL context lost while presenting.'); }
    this.retireFinished();
    const silent = this.silentMs();
    if (silent > DEVICE_SILENT_MS) { this.clear(); throw new Error('WebGL frame did not complete.'); }
    // At most one frame over the depth: a slow graphics card must never be handed frames faster than it finishes them.
    if (this.pending.length > this.depth || (this.pending.length === this.depth && silent <= FRAME_OVERDUE_MS)) { this.deferred++; return false; }
    return true;
  }

  /** Retires the frames the GPU has finished. It draws them in order, so a finished frame also finishes the ones before it. */
  private retireFinished(): void {
    let finished = 0;
    for (let i = 0; i < this.pending.length; i++) {
      const status = this.gl.clientWaitSync(this.pending[i]!.sync, 0, 0);
      if (status === this.gl.TIMEOUT_EXPIRED) { if (this.pending.length > this.depth) continue; break; }
      if (status !== this.gl.ALREADY_SIGNALED && status !== this.gl.CONDITION_SATISFIED) { this.clear(); throw new Error('WebGL frame completion failed.'); }
      finished = i + 1;
    }
    if (!finished) return;
    const now = this.now(); this.lastSignalMs = now; this.completed += finished;
    for (const frame of this.pending.splice(0, finished)) {
      this.gl.deleteSync(frame.sync); this.completedMs.push(Math.max(0, now - frame.submittedMs));
      if (this.completedMs.length > 120) this.completedMs.shift();
    }
  }

  submittedFrame(): void {
    if (this.pending.length > this.depth || (this.pending.length === this.depth && this.silentMs() <= FRAME_OVERDUE_MS)) throw new Error('Cannot queue another frame before completion.');
    if (this.pending.length === this.depth) this.overdue++;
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
    return { inFlight: this.pending.length, depth: this.depth, submitted: this.submitted, completed: this.completed, deferred: this.deferred, overdue: this.overdue,
      completedMs: [...this.completedMs], timingScope: 'submission-to-next-signaled-animation-task; includes scheduling, not isolated GPU time' };
  }
}
