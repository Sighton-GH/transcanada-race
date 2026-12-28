/**
 * How hard a crash is, added up from the first touch to the last (docs/DAMAGE.md, "How a hit is judged").
 * Speed into a thing makes the hit, speed along it only the scrape: the angle between the two decides which it is.
 */

/** 0 for a scrape (up to some 10 degrees), 1 for a crash (from some 30 degrees), smooth in between. */
export function incidence(normal: number, slide: number): number {
  const t = Math.min(1, Math.max(0, (Math.atan2(normal, slide) * 180 / Math.PI - 10) / 20));
  return t * t * (3 - 2 * t);
}

/** What is left of a hit's strength for a pure scrape: a light dent, no more. */
const SCRAPE_SHARE = .045;
/** Paint and panel worn off for each metre per second of push along the wall, for each m/s of slide. */
const RUB = 1.8e-5, RUB_TOP_MPS = 60;
/** Damage grows with the energy taken up: a change of speed of 34 m/s does all there is to do. */
const ENERGY = 1150;
/** Damage of a blow straight into something that takes `dv` off the car at once. */
export const blowDamage = (dv: number): number => dv * dv / ENERGY;
/** After this long apart the next touch is another crash. */
export const APART_S = .1;
/** A push that goes on (a car held against a wall) wears off as a blow within this time. */
const BLOW_S = .15;
/** Below this change of speed a touch is a scuff: it marks the car, and nobody hears of a crash. */
export const REPORT_MPS = 1.5;

/** One crash of one car with one other thing. */
/** A nose that crumples takes up to a tenth of a second: the crash is told once, with nearly all of it. */
const TELL_S = .11;
export class Crash {
  last = -Infinity;
  /** Change of speed by the blow so far, m/s. */
  sum = 0;
  private weight = 0; private hardest = 0; private crossed = Infinity; private reported = 0;
  /** `dv`: change of speed into the thing in this step. Returns the damage it adds, 0 to 1 and more. */
  add(now: number, dv: number, normal: number, slide: number, material = 1): number {
    const gap = now - this.last;
    if (gap > APART_S || gap < 0) { this.sum = this.weight = this.hardest = this.reported = 0; this.crossed = Infinity; }
    // While the nose gives way, over a tenth of a second, it is all one blow; leaning on a thing afterwards is not.
    else if (dv < 1 || dv < .2 * this.hardest || gap > .02) this.sum *= Math.exp(-gap / BLOW_S);
    this.last = now;
    // What the car still did while it was pushed off the wall is no new angle.
    if (dv > .25 * this.hardest) this.weight = Math.max(this.weight, incidence(normal, slide));
    this.hardest = Math.max(this.hardest, dv);
    const before = this.sum; this.sum += dv;
    if (this.sum >= REPORT_MPS && this.crossed === Infinity) this.crossed = now;
    return (SCRAPE_SHARE + (1 - SCRAPE_SHARE) * this.weight) * material * (this.sum * this.sum - before * before) / ENERGY + Math.min(slide, RUB_TOP_MPS) * dv * RUB;
  }
  /** Whether this step is the one to tell the game of the crash: its worst is over, or it goes on for long. Told again only of a much harder blow. */
  report(dv: number, now: number): boolean {
    // A step that brings no contact at all (`dv` 0) ends it too: a blow is often over in one.
    if (this.sum < Math.max(REPORT_MPS, this.reported * 1.6 + 2) || dv > .35 * this.hardest && now - this.crossed < TELL_S) return false;
    this.reported = this.sum; return true;
  }
}

/** The solver spreads one blow on a wall over several steps: told once it goes quiet, or at once when it is through. */
export class WallLoad {
  private last: number;
  sum = 0;
  constructor(private readonly first: number) { this.last = first; }
  add(now: number, axial: number): void { this.last = now; this.sum += Math.max(0, axial); }
  ready(now: number): boolean { return this.sum >= 12 || now - this.last > .075 || now - this.first >= .18; }
}
