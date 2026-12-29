import { trees, dwelling, field } from '../../src/world/styles/warm.ts';
import type { Atlas } from './types.ts';
/** The game draws thirteen crops. A crop of another climate is shown as the one that looks most like it. */
export const gameCrop = (crop: string) => ({ rice: 'grain', banana: 'orchard', rubber: 'orchard', fruit: 'orchard', grass: 'hay' } as Record<string, string>)[crop] ?? crop;
export function warm(m: Atlas) {
  const models: Record<string, unknown> = {};
  for (const s of m.styles) {
    for (const group of s.plants ?? [])
      for (const name in group.kinds)
        if (Object.hasOwn(trees, name)) {
          const [fallback, cards] = trees[name as keyof typeof trees];
          models[name] = {
            fallback, cards, cardTriangles: 2 * (cards + (name.startsWith('canopy-') ? 4 * 8 : ['banana', 'palm'].includes(name) ? 30 : 0))
          };
        }
    for (const kind of ['rice', 'vegetables'] as const)
      if (s.crops?.[kind])
        models[gameCrop(kind) + '-field'] = field(kind, 24, 24);
    for (const b of s.buildings ?? [])
      for (const kind of ['shop', 'stilt', 'block', 'house'] as const)
        if (b.shapes?.[kind])
          models[kind] = dwelling(kind, b.levels?.[1] ?? 3, s.climate?.rain > 1200 ? 'wet' : s.climate?.rain < 500 ? 'dry' : 'warm');
  }
  return models;
}
import type { Props } from './types.ts';
import type { Model } from '../../src/world/styles/route.ts';
// Bake the colours as well as the dimensions. Unselected models never enter a route.
export function library(style: Props | undefined) {
  if (!style)
    return;
  const palette: Record<string, [
    number,
    number,
    number
  ]> = {
    water: [65, 121, 128], ochre: [200, 147, 93], lime: [231, 221, 186], timber: [151, 108, 71], glass: [59, 81, 87], shutter: [84, 106, 94], tile: [169, 79, 48], post: [119, 78, 53], rail: [204, 190, 158], veranda: [165, 123, 86], 'red-earth': [152, 75, 47], grass: [194, 160, 83]
  };
  const result: Record<string, Model> = {};
  const models = warm({ styles: [style] } as Atlas);
  for (const [name, model] of Object.entries(models) as [
    string,
    ReturnType<typeof field>
  ][]) {
    if (!model.boxes)
      continue;
    result[name] = model.boxes.map(([material, ...dims]) => [palette[material] ?? [87, 124, 51], ...dims]);
  }
  return Object.keys(result).length ? result : undefined;
}
export function foliage(style: Props | undefined) {
  const mix: Record<string, number> = {};
  for (const group of style?.plants ?? [])
    for (const [name, weight] of Object.entries(group.kinds ?? {})) {
      const key = Object.hasOwn(trees, name) ? trees[name as keyof typeof trees][0] : name;
      mix[key] = (mix[key] ?? 0) + Number(weight);
    }
  return mix;
}
