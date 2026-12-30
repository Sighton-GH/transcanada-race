import type { RouteLook } from '../../src/world/styles/route.ts';
import { readFileSync } from 'node:fs';
import highway from './highway-1-faults.json' with { type: 'json' };
import { join } from 'node:path';
import type { Note, Props, Atlas, Design } from './types.ts';
import type { Plan } from './write-leg.ts';
import { signPlan } from './signs.ts';
/** The kind of a fault, without the direction it was found in. */
const kind = (f: Props) => String(f.fault).replace(/ (forward|reverse|[-±]?1)$/, '');
const size = (f: Props) => Math.abs(typeof f.size === 'number' ? f.size : parseFloat(f.size) || 0);
/** Here the size is what is left of the width, so a small one is no better: only the number counts. */
const thin = 'narrow pavement';
export interface Reference {
  /** How long the road is that was looked at, and what was found on it: how often, and the size that one in twenty exceeds. */
  km: number;
  /** How often on the whole road, how often at most within 10 km, and how large. */
  kinds: Record<string, { n: number; dense: number; most: number }>;
}
/** What the map check finds on a road, by kind. Highway 1's own list is kept beside this file. */
export function reference(rows: Props[], km: number): Reference {
  const kinds: Reference['kinds'] = {};
  for (const k of [...new Set(rows.map(kind))].sort()) {
    const those = rows.filter(f => kind(f) === k), sizes = those.map(size).sort((a, b) => a - b), at = those.map(f => Number(f.km)).sort((a, b) => a - b);
    let dense = 0, first = 0;
    at.forEach((q, i) => {
      while (q - at[first]! > 10)
        first++;
      dense = Math.max(dense, i - first + 1);
    });
    kinds[k] = { n: sizes.length, dense, most: sizes[Math.floor(.95 * (sizes.length - 1))] };
  }
  return { km: Math.round(km * 10) / 10, kinds };
}
/**
 * What the map check found on a made road, held against Highway 1. A fault that Highway 1 does not have, one that is
 * larger than its usual ones there, or a kind that comes more often stops the road. A short road may have as many as
 * Highway 1's busiest 10 km, since a town has more junctions than the forest. The rest is noted.
 */
export function newFaults(rows: Props[], km: number, known: Reference = highway): Note[] {
  const often = new Map<string, number>(), notes: Note[] = [];
  for (const f of rows)
    often.set(kind(f), (often.get(kind(f)) ?? 0) + 1);
  for (const f of [...rows].sort((a, b) => size(b) - size(a))) {
    const k = kind(f), usual = known.kinds[k], many = usual && often.get(k)! > Math.max(3, usual.dense, 1.5 * usual.n / known.km * km);
    const larger = usual && k !== thin && size(f) > usual.most * 1.001, worse = !usual || larger || many;
    notes.push({
      level: worse ? 'stop' : 'note', where: f.leg + ' km ' + Number(f.km).toFixed(3) + ' ' + f.side, what: f.fault + ' ' + f.size, why: (f.cause ?? 'Inspect generated scene') + (!usual ? '. Highway 1 has none' : larger ? '. Highway 1 has up to ' + usual.most : many ? '. Highway 1 has fewer' : '. As on Highway 1')
    });
  }
  return notes;
}
export const sceneFaults = (work: string, km: number) => newFaults(JSON.parse(readFileSync(join(work, 'audit-map.json'), 'utf8')), km);
export function identity(m: Atlas, d: Design, plan: Plan, look: RouteLook) {
  const notes: Note[] = [];
  const stop = (where: string, what: string) => notes.push({ level: 'stop', where, what, why: 'Check route style and source attribution' });
  const ids = new Set(['neutral', ...m.styles.map(s => s.id)]);
  for (const id of plan.spec.generator.regions)
    if (!ids.has(id))
      stop(id, 'Unknown region');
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
