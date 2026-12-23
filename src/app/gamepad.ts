/**
 * Which of the connected devices is the player's controller. Browsers list wheels, pedals, flight sticks and some
 * keyboards and mice as gamepads too, often before the controller, so the first one in the list is not good enough.
 */
const inUse = (pad: Gamepad) => (pad.buttons ?? []).some(b => b?.pressed || (b?.value ?? 0) > .3) || (pad.axes ?? []).slice(0, 2).some(a => Math.abs(a) > .5);
/** A controller the browser knows (its buttons are where the game expects them), then anything with sticks and buttons like one. */
const rank = (pad: Gamepad) => pad.mapping === 'standard' ? 2 : (pad.buttons?.length ?? 0) >= 8 && (pad.axes?.length ?? 0) >= 2 ? 1 : 0;

/** The controller to read. With two alike, the one being touched; `lastIndex` stays with the same one while neither is. */
export function pickGamepad(pads: readonly (Gamepad | null)[], lastIndex = -1): Gamepad | null {
  let best: Gamepad | null = null, bestScore = -1;
  for (const pad of pads) {
    if (!pad?.connected) continue;
    const score = rank(pad) * 4 + (inUse(pad) ? 2 : 0) + (pad.index !== undefined && pad.index === lastIndex ? 1 : 0);
    if (score > bestScore) { best = pad; bestScore = score; }
  }
  return best;
}
export function connectedGamepad(lastIndex = -1): Gamepad | null {
  try { return pickGamepad([...navigator.getGamepads?.() ?? []], lastIndex); } catch { return null; }
}

/** Worn triggers do not return to zero, and any brake at all holds the car back and stops nitro and cruise control. */
const TRIGGER_REST = .12;
/** How far a trigger is pulled; up to `TRIGGER_REST` it counts as let go. */
export function triggerValue(pad: Gamepad, button: number): number {
  const value = pad.buttons?.[button]?.value;
  return typeof value === 'number' && Number.isFinite(value) && value > TRIGGER_REST ? Math.min(1, value) : 0;
}
