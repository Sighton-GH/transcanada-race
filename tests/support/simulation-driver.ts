/**
 * Fixed steps as the clock runs them. Waits for road tiles as the live loop does; the drive's clock stands still
 * meanwhile, so a wait is no step: how far a drive gets never depends on how fast this computer loads.
 */
export async function drive(game: { mode: string; clock: { paused: boolean }; step(dt: number): unknown }, ticks: number, each?: (i: number) => boolean | void) {
  for (let i = 0, waitSince = 0; i < ticks; i++) {
    if (game.mode !== 'driving') return i;
    // In the live game stopSimulation() stops the timer and pauses the clock.
    // Calling step() repeatedly while a tile request is outstanding creates
    // redundant wait callbacks and work a player would never perform.
    if (game.clock.paused || game.step(1 / 120) === false) {
      if (game.mode !== 'driving') return i;
      waitSince ||= performance.now();
      if (performance.now() - waitSince > 30_000) throw new Error('simulation never resumed');
      await new Promise(r => setTimeout(r, 5)); i--; continue;
    }
    waitSince = 0;
    if (each?.(i)) return i;
    if (i % 600 === 0) await new Promise(r => setTimeout(r, 0));
  }
  return ticks;
}
