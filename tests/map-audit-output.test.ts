// Run the real map-audit CLI with a one-tile fixture, avoiding the full world mesh build.
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';

function checkOutput(out: string, water: string) {
  const root = mkdtempSync(join(tmpdir(), 'tcr-map-audit-'));
  try {
    function write(path: string, content: string) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), content);
    }
    write('scripts/audit-map.mjs', readFileSync(resolve('scripts/audit-map.mjs'), 'utf8'));
    write('scripts/route-input.mjs', 'export const legsFile="legs.json";');
    write('legs.json', JSON.stringify({ legs: [{ id: 'fixture', routeId: 'fixture', world: '/world/' }] }));
    write('scripts/audit-land.mjs', 'export const inspectLand=()=>{};');
    write('src/world/outline.mjs', 'export const outline=()=>{},duplicates=()=>false;');
    write('scripts/map-source.mjs', `export const fetcher=()=>{},m={trials:{},select:()=>({}),
      loadRaceWorld:async()=>({sections:[{world:{route:{id:'fixture'}},offsetM:0,startM:0,endM:100}]}),
      linkPlans:()=>[],OSM_ROADSIDE_BY_ROUTE:{},courseAt:()=>[],inspectMeshes:async()=>{},
      samples:new Map([['tile',{leg:'fixture',mapped:4,drawn:3}]]),coverage:new Map([['tile',{}]])};`);
    mkdirSync(dirname(join(root, out)), { recursive: true });
    const result = spawnSync(process.execPath, ['scripts/audit-map.mjs', '--out', out], { cwd: root, encoding: 'utf8', timeout: 10_000 });
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(readFileSync(join(root, out), 'utf8'))).toEqual([]);
    expect(JSON.parse(readFileSync(join(root, water), 'utf8'))).toMatchObject({ stepM: 2, legs: { fixture: { mapped: 4, drawn: 3, tiles: 1, fraction: .75 } } });
  } finally { rmSync(root, { recursive: true, force: true }); }
}

it.each([
  ['audit-map.json', 'audit-water.json'],
  ['custom.json', 'custom-water.json'],
  ['map-results/audit-map.json', 'map-results/audit-water.json'],
  ['map-results/custom.json', 'map-results/custom-water.json'],
  ['map-results/results', 'map-results/results-water'],
])('preserves both map and water audit evidence with --out %s', checkOutput);
