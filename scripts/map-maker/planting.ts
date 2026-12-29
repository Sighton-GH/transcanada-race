import { TREE_SPECIES, type VegetationSpec, type VegetationStretch, type VegetationLayer } from '../../src/world/vegetation-spec.ts';
import type { Plan } from './write-leg.ts';
import type { Atlas, Ground, Design } from './types.ts';
import { inside } from './geometry.ts';
import { foliage } from './warm.ts';
export function planting(m: Atlas, d: Design, g: Ground, plan: Plan) {
  const vegetation: Record<string, VegetationSpec> = {};
  if (!m.styles.some(s => s.plants?.length))
    return vegetation;
  for (const [i, rows] of plan.parts.entries()) {
    const id = plan.spec.legs[i].routeId, offset = rows[0].s, end = rows.at(-1)!.s;
    const profiles: VegetationSpec['profiles'] = { open: { label: 'Open', layers: [] } }, heightsM: VegetationSpec['heightsM'] = {}, stretches: VegetationStretch[] = [];
    for (let j = 0; j < rows.length - 1; j++) {
      const q = rows[j];
      function profile(side: number) {
        const x = q.e + side * Math.cos(q.heading) * 35, y = q.n - side * Math.sin(q.heading) * 35;
        const kind = g.cover(x, y);
        if (q.structure !== 'road' || ['sea', 'lake', 'river', 'built-up', 'snow', 'rock'].includes(kind))
          return 'open';
        const style = m.styles.find(s => s.ring && inside([x, y], s.ring)) ?? m.styles.find(s => !s.ring);
        if (!style)
          return 'open';
        const key = 'plant-' + style.id + '-' + kind;
        if (!profiles[key]) {
          const layers: VegetationLayer[] = [];
          for (const group of style.plants ?? []) {
            if (group.cover !== kind && group.cover !== '*')
              continue;
            const weights = foliage({ plants: [group] });
            const species: VegetationLayer['species'] = {};
            for (const name of TREE_SPECIES)
              if (weights[name] > 0) {
                species[name] = weights[name];
                heightsM[name] = group.heightM ?? [5, 16];
              }
            if (!Object.keys(species).length) {
              d.notes.push({
                level: 'left-out', where: style.id, what: 'Unrecognised planting ' + Object.keys(weights).join(', '), why: 'Supply a recognised tree or fallback'
              });
              continue;
            }
            const row = kind === 'plantation' || kind === 'farmland';
            layers.push({
              arrangement: row ? 'row-along' : 'scatter', perKm: Math.min(350, group.perKm ?? (row ? 90 : 180)), offsetM: [9, 75], species, ...(row ? { rowSpacingM: 8, rowGaps: .12 } : { nearBias: 1.2 })
            });
          }
          profiles[key] = { label: kind, layers };
        }
        return key;
      }
      const left = profile(-1), right = profile(1), prev = stretches.at(-1);
      if (prev?.left === left && prev.right === right)
        prev.toM = rows[j + 1].s - offset;
      else
        stretches.push({ fromM: q.s - offset, toM: rows[j + 1].s - offset, left, right, place: id, evidence: 'Mapped cover and climate' });
    }
    const waterSpans = d.structures.filter(v => v.over && v.to > offset && v.from < end).map(v => ({
      fromM: Math.max(0, v.from - offset), toM: Math.min(end, v.to) - offset, name: v.over!, halfWidthM: 120, evidence: 'Water crossing'
    }));
    vegetation[id] = {
      routeId: id, status: 'modelled', checked: plan.spec.checked, licences: plan.spec.licences, profiles, heightsM, stretches, waterSpans
    };
  }
  return vegetation;
}
