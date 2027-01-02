// @vitest-environment happy-dom
// The How to play panel (src/ui/interface.ts, howToPlay): the short version of the game, in the game's own voice.
import { describe, expect, it } from 'vitest';
import { GameUI } from '../src/ui/interface';
import { DEFAULT_BINDINGS } from '../src/app/settings';

const open = (touch: boolean, bindings = DEFAULT_BINDINGS) => {
  document.body.innerHTML = '<div id="app"></div>';
  const ui = new GameUI(() => undefined);
  ui.howToPlay(touch, bindings);
  const panel = document.querySelector<HTMLElement>('.dialog-how-to-play')!;
  return { ui, panel, text: panel.textContent!, html: panel.innerHTML };
};

describe('the How to play panel', () => {
  it('names the keys the player has bound, not a fixed set', () => {
    const { ui, text } = open(false);
    expect(text).toContain('Drive with W and S');
    expect(text).toContain('pause with Esc');
    expect(text).not.toContain('W, A, S, D');
    ui.dispose();
  });

  it('follows a rebound key', () => {
    const { ui, text } = open(false, { ...DEFAULT_BINDINGS, throttle: 'ArrowUp', brake: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', pause: 'KeyP', repair: 'KeyJ', service: 'KeyH' });
    expect(text).toContain('pause with P');
    expect(text).toContain('press J to repair them');
    expect(text).toContain('Press H for the support truck');
    ui.dispose();
  });

  it('says Tap and the on-screen button names on a touch screen', () => {
    const { ui, text } = open(true);
    expect(text).toContain('Tap Support');
    expect(text).toContain('tap Repair');
    expect(text).not.toContain('press H');
    ui.dispose();
  });

  it('answers the four things a first drive needs, and points at Controls', () => {
    const { ui, text, html } = open(false);
    for (const heading of ['Fuel and charge', 'Parts and damage', 'Checkpoints', 'Freeplay']) expect(text).toContain(heading);
    expect(text).toContain('A fill costs money at a stop');
    expect(text).toContain('come every 10 km');
    expect(text).toContain('lets the autopilot drive');
    expect(html).toContain('data-action="controls"');
    ui.dispose();
  });
});
