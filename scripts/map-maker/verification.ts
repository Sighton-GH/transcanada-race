import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Note, Props, Atlas, Design } from './types.ts';
import type { Plan } from './write-leg.ts';
import { signPlan } from './signs.ts';
export function newFaults(rows: Props[], known: string[]): Note[] {
  const allowed = new Set(known);
  return rows.filter(f => !allowed.has([f.leg, f.fault.replace(/ (forward|reverse|-?1)$/, ''), f.side, Math.round(f.km * 4) / 4].join('|'))).sort((a, b) => b.size - a.size).map(f => ({
    level: 'stop', where: f.leg + ' km ' + f.km + ' ' + f.side, what: f.fault + ' ' + f.size, why: f.cause ?? 'Inspect generated scene'
  }));
}
export function sceneFaults(work: string) {
  const path = join(work, 'audit-map.json'), baseline = join(work, 'tools/audit/known-faults.json');
  return newFaults(JSON.parse(readFileSync(path, 'utf8')), existsSync(baseline) ? JSON.parse(readFileSync(baseline, 'utf8')) : []);
}
export function identity(m: Atlas, d: Design, plan: Plan, styles: string) {
  const notes: Note[] = [];
  const stop = (where: string, what: string) => notes.push({ level: 'stop', where, what, why: 'Check route style and source attribution' });
  const ids = new Set(['neutral', ...m.styles.map(s => s.id)]);
  for (const id of plan.spec.generator.regions)
    if (!ids.has(id))
      stop(id, 'Unknown region');
  const look = JSON.parse(styles.split('RouteLook|undefined=')[1].split(';\nexport const banks')[0]);
  if (Math.abs(look.lat) > 90 || Math.abs(look.lon) > 180 || look.lat !== plan.spec.frameOrigin.lat)
    stop('Sun', 'Incorrect origin');
  const names = new Set(m.features.map(f => f.p.name).filter(Boolean));
  for (const place of look.places)
    if (!names.has(place))
      stop(place, 'Unknown place');
  for (const b of look.bands) {
    const style = m.styles.find(s => s.id === b.id);
    if (!style && b.id !== 'neutral')
      stop(b.id, 'Unknown biome');
    if (!style?.plants && Object.keys(b.trees ?? {}).length)
      stop(b.id, 'Unexpected trees');
  }
  const { signs } = signPlan(m, d, plan);
  for (const [leg, data] of Object.entries(signs))
    for (const item of data.signs)
      for (const face of item.faces)
        if (face.kind === 'route-marker')
          stop(leg, 'Foreign route marker');
  return notes;
}
