/**
 * The driving side of the standing start (src/race/race-start.ts): the player's pedals are
 * held on the brake until GO, and the HUD and a tone mark each step of the countdown.
 */
import { countdownCue, type CountdownCue } from '../race/race-start';
import type { CampaignState } from '../race/types';
import type { VehicleInput } from '../vehicles';

/** Before GO the throttle, nitro, reverse and cruise do nothing and the brakes stay on. Steering still turns the wheels. */
export function heldAtStart(input: VehicleInput): VehicleInput {
  return { ...input, throttle: 0, brake: 1, nitro: false, reverse: false, handbrake: false, cruiseToggle: false, shiftUp: false, shiftDown: false };
}

export interface CountdownView { countdown(cue: CountdownCue | null): void }
export interface CountdownSound { playUI(kind: 'countdown' | 'go'): void }

/** Shows the current countdown cue and sounds each new number and GO once. */
export class StartCountdown {
  private last: CountdownCue | null = null;
  /** Pass null when the drive is not on screen (menu, pause, photo, replay): nothing is shown. */
  present(campaign: Pick<CampaignState, 'start' | 'elapsedS'> | null, view: CountdownView, sound: CountdownSound): CountdownCue | null {
    const cue = campaign ? countdownCue(campaign) : null;
    if (cue !== this.last && cue !== null && cue !== 'ready') sound.playUI(cue === 'GO' ? 'go' : 'countdown');
    this.last = cue;
    view.countdown(cue);
    return cue;
  }
}
