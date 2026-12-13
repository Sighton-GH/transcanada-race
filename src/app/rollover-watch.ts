/**
 * Watches one car's roll. A car that goes over (more than about 80° from upright) reports the
 * speed it had while still upright, so totalled.ts can tell a slow tip onto the roof (the game
 * rights the car) from a high-speed roll-over (a write-off).
 */
export class RolloverWatch {
  private uprightSpeedMps = 0;
  private over = false;
  /** The speed at the start of the roll when the car has just gone over this step, otherwise null. */
  update(upY: number, speedMps: number): number | null {
    if (!Number.isFinite(upY) || !Number.isFinite(speedMps)) return null;
    if (upY >= 0.5) { this.uprightSpeedMps = Math.abs(speedMps); this.over = false; return null; }
    if (upY < 0.15 && !this.over) { this.over = true; return this.uprightSpeedMps; }
    return null;
  }
  reset(): void { this.uprightSpeedMps = 0; this.over = false; }
}
