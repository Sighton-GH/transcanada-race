import { expect, it } from 'vitest';
import { field, dwelling } from '../src/world/styles/warm';
it('caps field geometry', () => expect(field('grass', 500, 500).triangles).toBeLessThanOrEqual(6144));
it('adds supporting posts for a raised floor', () => expect(dwelling('stilt', 1, 'wet').boxes.some(b => b[0] === 'post' && b[2] < 2)).toBe(true));
