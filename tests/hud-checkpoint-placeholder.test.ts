// @vitest-environment happy-dom
// The driving overlay's first paint, before the game has sent it a campaign: the checkpoint line must already say
// the distance the race really uses (src/race/checkpoints.ts), not a leftover from the older 25 km build.
import { describe, expect, it } from 'vitest';
import { GameUI } from '../src/ui/interface';
import { INTERVAL_CHECKPOINT_M } from '../src/race/checkpoints';

describe('the driving overlay before its first update', () => {
  it('shows the first checkpoint at the race interval, not the old 25 km one', () => {
    document.body.innerHTML = '<div id="app"></div>';
    const ui = new GameUI(() => {});
    const text = document.querySelector('#hud-checkpoint')!.textContent!;
    expect(text).toBe(`NEXT SAVE · ${INTERVAL_CHECKPOINT_M / 1000} KM`);
    expect(text).toBe('NEXT SAVE · 10 KM');
    expect(text).not.toContain('25');
    ui.dispose();
  });
});
