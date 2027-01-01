// Run the real map-audit CLI with a one-tile fixture, avoiding the full world mesh build.
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';

function checkOutput(out: string, water: string, strict = false) {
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
      linkPlans:()=>[],OSM_ROADSIDE_BY_ROUTE:{},courseAt:()=>[],inspectMeshes:async(_race,_a,_b,report)=>{${strict?'report(20,1,\'step\',2,\'fixture worsening\',\'a\');report(30,1,\'step\',5,\'fixture second fault\',\'b\');':''}},
      samples:new Map([['tile',{leg:'fixture',mapped:4,drawn:3}]]),coverage:new Map([['tile',{}]])};`);
    if(strict)write('tools/audit/known-faults.json',JSON.stringify(['fixture|step|right|0']));
    mkdirSync(dirname(join(root, out)), { recursive: true });
    if(strict){
      const normal=spawnSync(process.execPath,['scripts/audit-map.mjs','--out',out],{cwd:root,encoding:'utf8',timeout:10_000});
      expect(normal.status,normal.stderr).toBe(0);expect(normal.stdout).toContain('2 faults, 0 of them new');
    }
    const result = spawnSync(process.execPath, ['scripts/audit-map.mjs', '--out', out,...(strict?['--strict']:[])], { cwd: root, encoding: 'utf8', timeout: 10_000 });
    expect(result.status, result.stderr).toBe(strict?1:0);
    const faults=JSON.parse(readFileSync(join(root, out), 'utf8'));
    if(strict){expect(faults).toHaveLength(2);expect(result.stdout).toContain('fixture worsening');expect(result.stdout).toContain('fixture second fault');}
    else expect(faults).toEqual([]);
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

it('strict audit fails on every reported fault even inside a previously known bucket',()=>checkOutput('audit-map.json','audit-water.json',true));
