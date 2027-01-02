/**
 * The frame rate limit. A screen can only show a picture on one of its own refreshes, so the game draws
 * on every refresh, or every second, third and so on, always the same number: evenly spaced frames look
 * smooth, and the wrong rounding costs half the frame rate (a limit of 60 used to give 37.5 on a 75 Hz
 * screen). The limit picks the number whose rate comes closest to it without falling far below.
 */

/** A rate this share of the limit is not far below it. */
const NEAR_LIMIT = .9;
/** Nor is any rate from here up. */
const PLENTY_FPS = 100;
/** Refreshes measured before they are trusted, and kept: about a second. */
const LEAST_REFRESHES = 20, KEPT_REFRESHES = 90;
const NORMAL_REFRESH_MS = 1000 / 60;
/** Slower screens than 50 Hz are rare; a slower beat is a busy computer, which must not pass for a slow screen. */
const SLOWEST_SCREEN_MS = 20;

/** Draw on every how many refreshes of a screen with this refresh rate. `limitFps` 0 is no limit. */
export function refreshesPerFrame(refreshHz: number, limitFps: number): number {
  if (!(limitFps > 0) || !(refreshHz > 0)) return 1;
  const least = Math.min(limitFps * NEAR_LIMIT, PLENTY_FPS);
  let best = 1, distance = Infinity;
  for (let every = 1; every === 1 || refreshHz / every >= least; every++) {
    const off = Math.abs(Math.log(refreshHz / every / limitFps));
    if (off < distance) { best = every; distance = off; }
  }
  return best;
}

export class FramePace {
  private gaps: number[] = [];
  private sinceMeasured = 0;
  /** Time between animation callbacks now. */
  private refreshMs = NORMAL_REFRESH_MS;
  /** The shortest it has been: the screen's own refresh, also while the computer cannot keep up with it. */
  private screenMs: number | null = null;
  private screenWidth = 0; private screenHeight = 0;

  /** One animation callback, `gapMs` after the last. */
  observe(gapMs: number, display?: Readonly<{ width: number; height: number }>): void {
    // A real change of screen geometry permits a new estimate. Slower callbacks on an
    // unchanged screen still indicate a busy computer, not a slower monitor.
    if (display && display.width > 0 && display.height > 0) {
      if (this.screenWidth && (display.width !== this.screenWidth || display.height !== this.screenHeight)) {
        this.gaps.length = 0; this.sinceMeasured = 0; this.refreshMs = NORMAL_REFRESH_MS; this.screenMs = null;
      }
      this.screenWidth = display.width; this.screenHeight = display.height;
    }
    // A gap this long is a pause or a hitch, not a refresh.
    if (!(gapMs > 2 && gapMs < 100)) return;
    this.gaps.push(gapMs); if (this.gaps.length > KEPT_REFRESHES) this.gaps.shift();
    if (this.gaps.length < LEAST_REFRESHES || ++this.sinceMeasured < LEAST_REFRESHES) return;
    this.sinceMeasured = 0;
    // The middle gap, averaged with those near it, because some browsers round the time to a whole millisecond.
    const middle = [...this.gaps].sort((a, b) => a - b)[this.gaps.length >> 1]!, near = this.gaps.filter(gap => Math.abs(gap - middle) < middle * .3);
    this.refreshMs = near.reduce((sum, gap) => sum + gap, 0) / near.length;
    this.screenMs = Math.min(this.screenMs ?? Infinity, this.refreshMs);
  }

  /** Whether to draw on this refresh, `sinceDrawnMs` after the last drawn one. Half a refresh of slack absorbs timing noise. */
  due(sinceDrawnMs: number, limitFps: number): boolean {
    return sinceDrawnMs >= (refreshesPerFrame(1000 / this.refreshMs, limitFps) - .5) * this.refreshMs;
  }

  get screenHz(): number { return 1000 / Math.min(SLOWEST_SCREEN_MS, this.screenMs ?? NORMAL_REFRESH_MS); }
  /** Whether the limit, and not the screen, sets the frame rate. */
  limits(limitFps: number): boolean { return refreshesPerFrame(this.screenHz, limitFps) > 1; }
  /** The frame rate to judge the computer by: the limit, or less where the screen or even spacing gives less. */
  wantedFps(limitFps: number): number { return Math.min(limitFps || 60, this.screenHz / refreshesPerFrame(this.screenHz, limitFps)); }
}
