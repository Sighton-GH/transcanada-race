import type { RouteFollowerObstacle as Car } from './physical-agents';
import type { OffenceKind } from '../race/types';

/** Seconds out of a closed lane before going into one counts anew. */
const CLOSED_LANE_AGAIN_S = 10;
/** Compare actual motion over a short interval. Do not infer a cut-off simply
 * because somebody is following too closely. */
export class DrivingEvents {
  private previous = new Map<string, Car>();
  private nextS = 0;
  private following = '';
  private sinceS = 0;
  /** When the player was last in a closed lane: out past a cone and back in at once is the same offence. */
  private closedAtS = -Infinity;
  private closedReported = false;
  private cooldownS = 0;

  sample(now: number, cars: readonly Car[], closed: boolean, outside: boolean): OffenceKind | undefined {
    if (now < this.nextS) return;
    this.nextS = now + .1;
    const p = cars[0]!, before = this.previous.get(p.id);
    if (now - this.closedAtS > CLOSED_LANE_AGAIN_S) this.closedReported = false;
    let event: OffenceKind | undefined = closed && !this.closedReported && p.speedMps > 3 ? 'closed-lane' : undefined;
    if (closed) this.closedAtS = now;
    let following = '';
    for (const a of cars) {
      if (a === p || a.standOffM !== undefined || a.direction !== 1) continue;
      const gap = a.progressM - p.progressM, side = Math.abs(a.laneOffsetM - p.laneOffsetM);
      if (Math.abs(gap) > 50) continue;
      const old = this.previous.get(a.id);
      if (gap > 5 && gap < 5 + p.speedMps * .45 && side < 1.5 && p.speedMps > 22 && p.speedMps >= a.speedMps - 1) following = a.id;
      if (!old || !before) continue;
      if (outside && gap <= 0 && old.progressM > before.progressM && p.speedMps > a.speedMps + 3 && side < 8) event ??= 'dangerous-pass';
      if (gap < -4 && gap > -4 - a.speedMps * .65 && side < 2 &&
          Math.abs(before.laneOffsetM - a.laneOffsetM) > side + .08 &&
          (old.speedMps - a.speedMps > .45 || Math.abs(old.laneOffsetM - a.laneOffsetM) > .2)) event ??= 'cut-off';
    }
    if (following !== this.following) { this.following = following; this.sinceS = now; }
    if (following && now - this.sinceS >= 3) { event ??= 'tailgating'; this.sinceS = now + 12; }
    this.previous.clear();
    for (const car of cars) this.previous.set(car.id, car);
    if (event && now >= this.cooldownS) {
      if (event === 'closed-lane') this.closedReported = true;
      this.cooldownS = now + 3; return event;
    }
  }
}
