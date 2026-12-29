import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { reference } from './verification.ts';
import { build } from './build.ts';
import { madeUp, cases } from './made-up.ts';
import { importMap } from './import-cli.ts';
import { readMap } from './read-map.ts';
import { checkMap } from './check-map.ts';
import type { Atlas, Props } from './types.ts';
export async function main(args: string[]) {
  const flag = (name: string) => args.includes('--' + name) ? args[args.indexOf('--' + name) + 1] : undefined;
  if (args[0]?.startsWith('import-'))
    return importMap(args[0], flag);
  if (args[0] === 'reference') {
    // After npm run audit:map on Highway 1, with its length in --km: what a made road is held against.
    writeFileSync('scripts/map-maker/highway-1-faults.json', JSON.stringify(reference(JSON.parse(readFileSync(flag('audit') ?? 'audit-map.json', 'utf8')), Number(flag('km'))), null, 1) + '\n');
    return;
  }
  const rows: Props[] = [];
  async function make(m: Atlas) {
    for (const interval of m.meta.build) {
      const input = { ...m, meta: { ...m.meta, build: [interval] }, notes: m.notes.slice() };
      try {
        const root = await build(input, args);
        const path = root + '/report.json';
        const report = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined;
        rows.push({
          map: m.meta.id, road: interval.road, status: report?.status ?? 'Complete', root, issues: report?.checks?.faults?.length, shift: report?.moved?.mostM, MBperKm: report?.tileMBperKm, drives: report?.driving?.length
        });
      }
      catch (e) {
        process.exitCode = 1;
        console.error(String(e));
        rows.push({ map: m.meta.id, road: interval.road, status: String(e) });
      }
    }
  }
  if (args[0] === 'compare') {
    for (const name of cases) {
      const m = madeUp(name);
      if (checkMap(m).counts.stop) {
        rows.push({ map: name, status: 'input stopped' });
        if (!['missing', 'loop'].includes(name))
          process.exitCode = 1;
      }
      else
        await make(m);
    }
    console.table(rows);
    return;
  }
  const m = flag('fixture') ? madeUp(flag('fixture')) : readMap(flag('map') ?? '.');
  const result = checkMap(m);
  if (args.includes('--json'))
    console.log(JSON.stringify(result));
  else {
    for (const n of result.notes)
      console.log(n.level.toUpperCase(), n.where, n.what, n.why);
    console.table(result.counts);
  }
  if (result.counts.stop)
    process.exitCode = 1;
  else if (args[0] === 'build') {
    await make(m);
    console.table(rows);
  }
}
