import { ground } from './index.ts';
import { preservation } from './retention.ts';
import type { Atlas } from '../types.ts';
import { trials } from '../trials.ts';
export function compareTerrain(m: Atlas, selection: string[], exhaustive = false) {
  const table = [];
  for (const mode of selection) {
    const input = { ...m, notes: [] };
    const row = preservation(input, ground(input, mode), exhaustive);
    table.push({
      mode, checked: row.checked, heights: row.maxChangeOutsideBeds, includingBeds: row.maxChangeIncludingBeds,
      coast: row.coasts.reduce((v, c) => Math.max(v, c.maxVerticalChangeM), 0), fall: row.rivers.reduce((v, c) => Math.max(v, Math.abs(c.changeOfFallM)), 0),
      rise: row.rivers.reduce((v, c) => Math.max(v, c.worstBedRiseM), 0), description: trials.ground[mode]
    });
  }
  return table;
}
export function terrainTable(rows: ReturnType<typeof compareTerrain>) {
  return [
    '## Ground retention in metres', '|Trial|Samples|Land|Including beds|Coast height|Change in fall|Uphill step|', '|---|---:|---:|---:|---:|---:|---:|', ...rows.map(r => '|' + [r.mode + ' ' + r.description, r.checked, ...[r.heights, r.includingBeds, r.coast, r.fall, r.rise].map(n => n.toFixed(3))].join('|') + '|')
  ].join('\n');
}
