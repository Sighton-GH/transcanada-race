import { it, expect } from 'vitest';
import { selection } from '../scripts/map-maker/stages.ts';
it('selects ordered stages', () => {
  expect(selection(['--only', 'horizon'])).toEqual(['horizon']);
  expect(selection(['--from', 'leg', '--to', 'audit'])).toEqual(['leg', 'audit']);
  expect(() => selection(['--from', 'audit', '--to', 'ground'])).toThrow();
});
import { choices, defaults, trials } from '../scripts/map-maker/trials.ts';
it('documents a default and baseline for every trial', () => {
  expect(choices()).toEqual(defaults);
  for (const key of Object.keys(trials)) {
    expect(trials[key][defaults[key]]).toBeTruthy();
    expect(choices('now')[key]).toBe('now');
  }
  expect(() => choices('line:b:bad')).toThrow();
});
