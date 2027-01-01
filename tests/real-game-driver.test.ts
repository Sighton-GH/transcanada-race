// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';
import { drive } from './support/simulation-driver';

it('does not call simulation steps while the live clock is stopped for road loading', async () => {
  const game = { mode: 'driving', clock: { paused: false }, step: vi.fn((): boolean => true) };
  let callsWhenResumed = 0;
  game.step.mockImplementationOnce(() => {
    game.clock.paused = true;
    setTimeout(() => { callsWhenResumed = game.step.mock.calls.length; game.clock.paused = false; }, 25);
    return false;
  });
  expect(await drive(game, 3)).toBe(3);
  expect(callsWhenResumed).toBe(1);
  expect(game.step).toHaveBeenCalledTimes(4);
});

it('returns without advancing when a road failure changes the mode to paused', async () => {
  const game = { mode: 'driving', clock: { paused: false }, step: vi.fn((): boolean => true) };
  game.step.mockImplementationOnce(() => {
    game.clock.paused = true;
    setTimeout(() => { game.mode = 'paused'; }, 15);
    return false;
  });
  expect(await drive(game, 3)).toBe(0);
  expect(game.step).toHaveBeenCalledTimes(1);
});
