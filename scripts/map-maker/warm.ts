import { trees, dwelling, field } from '../../src/world/styles/warm.ts';
import type { Atlas } from './types.ts';
export function warm(m: Atlas) {
  const models: Record<string, unknown> = {};
  for (const s of m.styles) {
    for (const group of s.plants ?? [])
      for (const name in group.kinds)
        if (Object.hasOwn(trees, name)) {
          const [fallback, cards] = trees[name as keyof typeof trees];
          models[name] = { fallback, cards, cardTriangles: cards * 2 };
        }
    for (const kind of ['banana', 'fruit', 'rubber', 'rice', 'vegetables', 'grass'] as const)
      if (s.crops?.[kind])
        models[kind + '-field'] = field(kind, 24, 24);
    for (const b of s.buildings ?? [])
      for (const kind of ['shop', 'stilt', 'block', 'house'] as const)
        if (b.shapes?.[kind])
          models[kind] = dwelling(kind, b.levels?.[1] ?? 3, s.climate?.rain > 1200 ? 'wet' : s.climate?.rain < 500 ? 'dry' : 'warm');
  }
  return models;
}
