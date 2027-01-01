// @vitest-environment happy-dom
// What the player reads when the game cannot start (src/ui/interface.ts, error()). A browser that refuses
// WebAssembly - one from before 2022, or a Content Security Policy without 'wasm-unsafe-eval' - is told its browser
// is too old, not that the road is unavailable, because retrying the same browser can never work.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GameUI } from '../src/ui/interface';

const $ = (selector: string) => document.querySelector<HTMLElement>(selector)!;
let ui: GameUI;
beforeEach(() => { document.body.innerHTML = '<div id="app"></div>'; ui = new GameUI(() => {}); });
afterEach(() => { ui.dispose(); });

const text = () => `${$('#dialog-title').textContent} ${$('.dialog-body').textContent}`;

describe('a drive that cannot start', () => {
  it('says the browser is too old when it refuses WebAssembly, and asks for an update', () => {
    // The wording Chromium and Firefox use when a Content Security Policy blocks the physics module.
    ui.error("WebAssembly.instantiate(): Refused to compile or instantiate WebAssembly module because 'wasm-unsafe-eval' is not an allowed source of script in the following Content Security Policy directive: \"script-src 'self'\"");
    expect($('#dialog-title').textContent).toBe('This browser is too old to run the game.');
    expect(text()).toMatch(/Update the browser/);
    expect(text()).toMatch(/current Chrome, Edge, Firefox or Safari/);
    expect(text()).toMatch(/wasm-unsafe-eval/);
    expect(text()).not.toMatch(/temporarily unavailable|Check your connection/);
  });
  it('keeps the connection wording for a file that did not come', () => {
    ui.error('Failed to fetch the road package');
    expect($('#dialog-title').textContent).toBe('The road is temporarily unavailable.');
    expect(text()).toMatch(/Check your connection and try again/);
    expect(text()).not.toMatch(/too old/);
  });
  it('still says a browser without 3D graphics cannot show them, with the graphics advice', () => {
    ui.error('WebGL 2 is unavailable in this browser');
    expect($('#dialog-title').textContent).toBe('This browser can’t show 3D graphics.');
    expect(text()).toMatch(/hardware acceleration/);
    expect(text()).not.toMatch(/too old/);
  });
});
