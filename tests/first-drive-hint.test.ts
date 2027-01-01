import { describe, expect, it } from 'vitest';
import { FIRST_DRIVE_HINT_S, firstDriveHint } from '../src/app/first-drive-hint';

const waiting = { started: true, elapsedS: FIRST_DRIVE_HINT_S, used: false, autopilot: false, touch: false, throttleKey: 'W' };

describe('the first-drive nudge', () => {
  it('says which pedal to press once the car has stood still after GO', () => {
    expect(firstDriveHint(waiting, false)).toBe('Press W or ↑ to drive.');
  });
  it('names the on-screen pedal on a touch screen', () => {
    expect(firstDriveHint({ ...waiting, touch: true }, false)).toBe('Hold GAS to drive.');
  });
  it('says nothing before the countdown is over', () => {
    expect(firstDriveHint({ ...waiting, started: false }, false)).toBeNull();
  });
  it('says nothing while the clock is still inside the wait', () => {
    expect(firstDriveHint({ ...waiting, elapsedS: FIRST_DRIVE_HINT_S - 0.5 }, false)).toBeNull();
  });
  it('says nothing to a player who has used the controls', () => {
    expect(firstDriveHint({ ...waiting, used: true }, false)).toBeNull();
  });
  it('says nothing while the autopilot is driving', () => {
    expect(firstDriveHint({ ...waiting, autopilot: true }, false)).toBeNull();
  });
  it('says it once', () => {
    expect(firstDriveHint(waiting, true)).toBeNull();
  });
  it('ignores a clock that is not a number', () => {
    expect(firstDriveHint({ ...waiting, elapsedS: Number.NaN }, false)).toBeNull();
  });
});
