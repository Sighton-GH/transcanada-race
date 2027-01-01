/**
 * The one nudge a first drive gives a player who has not found the throttle.
 *
 * The standing start holds the pedals until GO (src/app/start-countdown.ts), and nothing after it
 * tells a player who does not yet know the keys what to press: the field simply drives away. A player
 * who has used no driving control at all for a few seconds after GO is told which pedal to press. It is
 * said once in a drive, and never to a player who has already used the controls or to the autopilot.
 *
 * The car's own creep is deliberately not a reason to stay quiet: with the automatic gearbox it rolls
 * a few km/h on its own, and a player watching it roll is exactly the player who needs to be told.
 */
export const FIRST_DRIVE_HINT_S = 8;
export interface FirstDriveHintInput {
  /** GO has been given, or the drive has no countdown. */
  started: boolean;
  /** Seconds on the drive clock, which starts at GO. */
  elapsedS: number;
  /** Any driving input since GO: throttle, brake, steering, handbrake or nitro. */
  used: boolean;
  /** The autopilot is driving, so no input is expected from the player. */
  autopilot: boolean;
  /** A touch screen names its own pedals on the screen. */
  touch: boolean;
  /** The key that accelerates, as the player's keyboard prints it. */
  throttleKey: string;
}
/** The hint to say now, or null. `shown` is the caller's record that it has already been said. */
export function firstDriveHint(state: FirstDriveHintInput, shown: boolean): string | null {
  if (shown || !state.started || state.used || state.autopilot) return null;
  if (!Number.isFinite(state.elapsedS) || state.elapsedS < FIRST_DRIVE_HINT_S) return null;
  return state.touch ? 'Hold GAS to drive.' : `Press ${state.throttleKey} or ↑ to drive.`;
}
