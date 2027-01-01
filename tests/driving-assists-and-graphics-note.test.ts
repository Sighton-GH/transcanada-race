// @vitest-environment happy-dom
// Two things a new player meets before they know anything else: the name of the assists, and why the
// better graphics engine was not used. Neither is worth a message over the first drive.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GameUI } from '../src/ui/interface';
import { PAGE } from '../src/ui/page';
import { defaultSettings } from '../src/app/settings';

let ui: GameUI;
beforeEach(() => { document.body.innerHTML = '<div id="app"></div>'; localStorage.clear(); ui = new GameUI(() => {}); });
afterEach(() => { ui.dispose(); });

describe('what the menus call the assists', () => {
  it('names the section Driving assists, not Driving help', () => {
    ui.settings(defaultSettings());
    const tabs = [...document.querySelectorAll<HTMLElement>('[data-tab]')].map(tab => tab.textContent!.trim());
    expect(tabs).toContain('Driving assists');
    expect(tabs).not.toContain('Driving help');
  });
  it('describes the Settings row in the main menu the same way', () => {
    expect(PAGE).toContain('Graphics, sound, driving assists');
    expect(PAGE).not.toContain('driving help');
  });
});

describe('why the better graphics engine was not used', () => {
  it('is said in the pause menu, where it can be read and copied', () => {
    ui.graphicsNote = 'WebGPU adapter unavailable; using WebGL 2.';
    ui.pause('Your journey is paused.', { canResume: true, canRestore: false, canSave: false });
    const note = document.querySelector('.graphics-note');
    expect(note?.textContent).toContain('WebGPU adapter unavailable');
  });
  it('is left out when the better engine was used', () => {
    ui.pause('Your journey is paused.', { canResume: true, canRestore: false, canSave: false });
    expect(document.querySelector('.graphics-note')).toBeNull();
  });
});
