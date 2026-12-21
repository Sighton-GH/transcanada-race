import {describe,expect,it} from 'vitest';
import {RIVAL_DRAW_RANGE_M,rivalVisualSource} from '../src/render/rival-visibility';
import type {RivalStatus} from '../src/race/types';

describe('rival visibility', () => {
  const statuses: RivalStatus[] = ['queued', 'racing', 'servicing', 'finished', 'failed'];
  it('draws every rival body near the player, whatever its status or reported progress', () => {
    for (const status of statuses) for (const progressM of [0, 449, 451, 5000, -5000]) {
      expect(rivalVisualSource({status, progressM}, 0, 3, false)).toBe('body');
      expect(rivalVisualSource({status, progressM}, 0, RIVAL_DRAW_RANGE_M, false)).toBe('body');
    }
  });
  it('G09 draws a distant body too, so a car shrinks into the distance instead of vanishing in view', () => {
    for (const distanceM of [RIVAL_DRAW_RANGE_M + 1, 900, 1300]) expect(rivalVisualSource({status: 'racing', progressM: 0}, 0, distanceM, false)).toBe('body');
  });
  it('keeps the saved-pose rules for rivals without a body', () => {
    expect(rivalVisualSource({status: 'racing', progressM: 100}, 0, null, true)).toBe('saved');
    expect(rivalVisualSource({status: 'racing', progressM: 100}, 0, null, false)).toBeNull();
    expect(rivalVisualSource({status: 'racing', progressM: 600}, 0, null, true)).toBeNull();
    expect(rivalVisualSource({status: 'failed', progressM: 10}, 0, null, true)).toBeNull();
    expect(rivalVisualSource({status: 'finished', progressM: 10}, 0, null, true)).toBeNull();
  });
});
