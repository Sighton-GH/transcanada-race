/**
 * Menus and dialogs from a controller: D-pad or left stick moves the focus, A presses, B goes back,
 * Start pauses and resumes, and the shoulder buttons and triggers zoom a map. Driving itself stays in src/app/input.ts. Runs only while a controller
 * is connected.
 */
import { connectedGamepad } from '../app/gamepad';

export type FocusDirection = 'up' | 'down' | 'left' | 'right';
export interface FocusBox { left: number; right: number; top: number; bottom: number }

/** Index of the nearest box in a direction, or -1. Boxes level with the current one win over closer diagonal ones. */
export function nextFocus(from: FocusBox, boxes: readonly FocusBox[], direction: FocusDirection): number {
  const cx = (from.left + from.right) / 2, cy = (from.top + from.bottom) / 2, vertical = direction === 'up' || direction === 'down', sign = direction === 'up' || direction === 'left' ? -1 : 1;
  let best = -1, bestCost = Infinity;
  boxes.forEach((box, i) => {
    const along = sign * (vertical ? (box.top + box.bottom) / 2 - cy : (box.left + box.right) / 2 - cx);
    if (along < 4) return;
    // Distance across the direction of travel: none when the boxes overlap on that axis.
    const across = vertical ? Math.max(0, box.left - from.right, from.left - box.right) : Math.max(0, box.top - from.bottom, from.top - box.bottom);
    const offset = vertical ? Math.abs((box.left + box.right) / 2 - cx) : Math.abs((box.top + box.bottom) / 2 - cy);
    const cost = along + across * 3 + offset * .15;
    if (cost < bestCost) { best = i; bestCost = cost; }
  });
  return best;
}

export const FOCUSABLE = 'button:not([disabled]),input:not([disabled]),select:not([disabled],[tabindex="-1"]),a[href]';
const availableControl = (item: HTMLElement) => item.tabIndex >= 0 && !item.closest('[hidden],[inert],[aria-hidden="true"]') && item.getClientRects().length > 0;
/** The same real, tabbable controls for keyboard focus traps and controller navigation. */
export function focusableControls(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(availableControl);
}
function activeControl(root:HTMLElement):HTMLElement|null {
  const active=document.activeElement;
  return active instanceof HTMLElement&&root.contains(active)&&active.matches(FOCUSABLE)&&availableControl(active)?active:null;
}

/** Moves the focus inside `root`; the first control when nothing there has it. */
export function moveFocus(root: HTMLElement, direction: FocusDirection): boolean {
  const items = focusableControls(root); if (!items.length) return false;
  const active = document.activeElement as HTMLElement | null;
  if (!active || !items.includes(active)) { items[0]!.focus(); return true; }
  const others = items.filter(item => item !== active), found = nextFocus(active.getBoundingClientRect(), others.map(item => item.getBoundingClientRect()), direction);
  if (found < 0) return false;
  others[found]!.focus(); others[found]!.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  return true;
}
/** Left and right on a slider or a list change its value, as the arrow keys do. */
export function adjustControl(element: Element | null, step: -1 | 1): boolean {
  if (element instanceof HTMLSelectElement) {
    const next = element.selectedIndex + step; if (next < 0 || next >= element.options.length) return true;
    element.selectedIndex = next;
  } else if (element instanceof HTMLInputElement && element.type === 'range') {
    if (step > 0) element.stepUp(); else element.stepDown();
  } else return false;
  if (element instanceof HTMLInputElement) element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

export interface GamepadMenuHost {
  /** The menu or dialog on screen, or null while driving. */
  root(): HTMLElement | null;
  back(): void;
  /** Start: pause while driving, resume from the pause menu. */
  start(): void;
  /** Shoulder buttons and triggers: right closer, left wider. */
  zoom?(direction: 1 | -1): void;
}
const REPEAT_FIRST_MS = 380, REPEAT_MS = 130, POLL_MS = 50;

export class GamepadMenu {
  private padIndex = -1; private padId: string | null = null; private timer = 0; private held = new Set<string>(); private repeatAt = 0; private zoomAt = 0; private readonly abort = new AbortController();
  constructor(private readonly host: GamepadMenuHost) {
    window.addEventListener('gamepadconnected', () => this.startPolling(), { signal: this.abort.signal });
    window.addEventListener('gamepaddisconnected', () => { if (!this.pad()) this.stop(); }, { signal: this.abort.signal });
    // Controller access can disappear temporarily while another page has focus. Recheck on return
    // as well as connection, without keeping a permanent empty polling interval.
    const resumePolling=()=>{if(this.pad())this.startPolling();};
    window.addEventListener('focus',resumePolling,{signal:this.abort.signal});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)resumePolling();},{signal:this.abort.signal});
    // The connection event may precede this UI's construction.
    resumePolling();
  }
  private startPolling() { if (!this.timer) this.timer = window.setInterval(() => this.poll(performance.now()), POLL_MS); }
  private pad(): Gamepad | null {
    const pad = connectedGamepad(this.padIndex), index = pad?.index ?? -1, id = pad?.id ?? null;
    // Button edges and repeat timing belong to the selected physical device.
    if (index !== this.padIndex || id !== this.padId) { this.held.clear(); this.repeatAt = 0; this.zoomAt = 0; }
    this.padIndex = index; this.padId = id; return pad;
  }
  private stop() { clearInterval(this.timer); this.timer = 0; this.held.clear(); }
  /** Reads the controller once; public for tests. */
  poll(now: number): void {
    const pad = this.pad();
    // A browser may update its controller list before (or without) dispatching disconnect.
    // The connection event will restart polling; do not keep an empty 20 Hz interval alive.
    if (!pad) { this.stop(); return; }
    const pressed = (i: number) => !!pad.buttons[i]?.pressed, x = pad.axes[0] ?? 0, y = pad.axes[1] ?? 0, down = new Set<string>();
    if (pressed(0)) down.add('press'); if (pressed(1)) down.add('back'); if (pressed(9)) down.add('start');
    if (pressed(12) || y < -.6) down.add('up'); else if (pressed(13) || y > .6) down.add('down'); else if (pressed(14) || x < -.6) down.add('left'); else if (pressed(15) || x > .6) down.add('right');
    if (pressed(5) || pressed(7)) down.add('closer'); else if (pressed(4) || pressed(6)) down.add('wider');
    const fresh = (name: string) => down.has(name) && !this.held.has(name), root = this.host.root();
    const direction = (['up', 'down', 'left', 'right'] as const).find(name => down.has(name));
    const move = direction && (fresh(direction) || now >= this.repeatAt) ? direction : null;
    if (move) this.repeatAt = now + (fresh(move) ? REPEAT_FIRST_MS : REPEAT_MS);
    const zoom = (['closer', 'wider'] as const).find(name => down.has(name)), zooms = zoom && (fresh(zoom) || now >= this.zoomAt) ? zoom : null;
    if (zooms) this.zoomAt = now + (fresh(zooms) ? REPEAT_FIRST_MS : REPEAT_MS);
    const start = fresh('start'), press = fresh('press'), back = fresh('back');
    this.held = down;
    if (start) { this.host.start(); return; }
    if (!root) return;
    if (zooms) this.host.zoom?.(zooms === 'closer' ? 1 : -1);
    // Focus can remain on a setting behind a newly opened modal. Only the
    // active menu may consume adjustment inputs, just as for button presses.
    if (move && !((move === 'left' || move === 'right') && adjustControl(activeControl(root), move === 'left' ? -1 : 1))) moveFocus(root, move);
    if (press) { const active = activeControl(root); if (active) active.click(); else moveFocus(root, 'down'); }
    if (back) this.host.back();
  }
  dispose() { this.stop(); this.abort.abort(); }
}
