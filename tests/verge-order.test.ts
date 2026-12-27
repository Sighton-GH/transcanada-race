import { expect, it } from 'vitest';
import { BladeOrder } from '../src/render/look/blade-order';

// G16. Keys, including their precision and range, follow the actual clump generator.
// Repeated words, upper bits set and pairs separated by one low bit exercise stability.
it('preserves exact density order and ties across large, small and reused clump lists', () => {
  const order = new BladeOrder();
  let seed = 374572;
  for (const count of [257, 6357, 1305, 12, 128, 3017]) {
    order.length = 0;
    const plain: { index: number; own: number }[] = [];
    for (let i = 0; i < count; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const h = Math.imul(seed ^ (seed >>> 15), 2246822519);
      const word = ((h ^ (h >>> 13)) >>> 0);
      const key = i % 5 === 0 ? 0x80000001 : i % 7 === 0 ? 0x80000000 : i % 11 === 0 ? 0xffffffff : i % 17 === 0 ? 0 : word;
      const own = key / 4294967296;
      order.add(own, 1, 0, .5, 450000 + i / 1000, 0, 0, 0, 1, 1, i);
      plain.push({ index: i, own });
    }
    const expected = plain.sort((a, b) => a.own - b.own).map(c => c.index);
    const sorted = order.sorted();
    expect(Array.from(sorted, k => k / 10)).toEqual(expected);
    expect(Array.from(sorted, k => order.tints[k / 10 * 4])).toEqual(expected);
    expect(Array.from(sorted, k => order.values[k + 4])).toEqual(expected.map(i => 450000 + i / 1000));
  }
});
