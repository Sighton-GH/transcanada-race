/**
 * Decides what a frame gap over the 250 ms safety limit does. The limit itself is
 * unchanged and the fixed clock still never steps physics across the gap: the lost
 * time is dropped. After a single short hitch on a visible, focused page (a tile
 * install, a shader compile, a garbage collection) the drive carries on at the next
 * presented frame instead of stopping behind the pause menu; with no frame within
 * maxGapMs it pauses as before. A long gap, a hidden or unfocused page, or
 * repeated hitches still pause, the last with advice to lower the graphics quality.
 */
export type HitchDecision = 'continue' | 'pause' | 'pause-slow';

export class HitchPolicy {
  private recent: number[] = [];
  skipped = 0;
  constructor(readonly maxGapMs = 2000, readonly windowMs = 10_000, readonly maxSkipsInWindow = 2) {}
  reset(): void { this.recent = []; }
  decide(gapMs: number, nowMs: number, visibleAndFocused: boolean): HitchDecision {
    if (!visibleAndFocused || !Number.isFinite(gapMs) || gapMs < 0 || gapMs > this.maxGapMs) return 'pause';
    this.recent = this.recent.filter(at => nowMs - at < this.windowMs);
    if (this.recent.length >= this.maxSkipsInWindow) { this.recent = []; return 'pause-slow'; }
    this.recent.push(nowMs); this.skipped++;
    return 'continue';
  }
}

export const SIMULATION_INTERRUPTED = 'The simulation was interrupted. Your car and the race clock are paused.';
export const SLOW_DEVICE_PAUSE = 'The game stalled several times in a row, so it paused. A lower graphics quality in Settings should keep the drive smooth.';
