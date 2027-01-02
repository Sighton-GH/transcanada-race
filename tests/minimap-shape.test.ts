/* The corner map's decoder reads delta-coded pairs and silently drops a trailing half point, so the build refuses an
 * asset whose coordinate lists are not whole points rather than writing one the game would quietly shorten. */
import { describe, expect, it } from 'vitest';
import { assertCodedPairs, assertMapShape } from '../scripts/minimap.mjs';

const map = (over: Partial<{ roads: number[][]; areas: { label: number[]; rings: number[][] }[]; places: { name?: string; at: number[] }[]; water: number[][] }> = {}) =>
  ({ roads: [], areas: [], places: [], water: [], ...over });

describe('map asset shape', () => {
  it('accepts whole coordinate pairs, with a road\'s leading class code', () => {
    expect(() => assertMapShape(map({ roads: [[0, 1, 2, 3, 4]] }))).not.toThrow();
    expect(() => assertMapShape(map({ water: [[1, 2, 3, 4, 5, 6, 7, 8]] }))).not.toThrow();
    expect(() => assertCodedPairs('at', [1, 2])).not.toThrow();
  });

  it('refuses a list that is not whole points', () => {
    expect(() => assertMapShape(map({ roads: [[0, 1, 2, 3]] }))).toThrow(/whole points/);
    expect(() => assertMapShape(map({ water: [[1, 2, 3]] }))).toThrow(/whole points/);
    expect(() => assertCodedPairs('at', [1, 2, 3])).toThrow(/whole points/);
  });

  it('refuses a ring with fewer than four points and a label with none', () => {
    expect(() => assertMapShape(map({ water: [[1, 2, 3, 4, 5, 6]] }))).toThrow(/fewer than 4/);
    expect(() => assertMapShape(map({ places: [{ name: 'Hope', at: [] }] }))).toThrow(/fewer than 1/);
  });

  it('refuses coordinates that are not integers', () => {
    expect(() => assertCodedPairs('at', [1, 2.5])).toThrow(/integers/);
  });
});
