import { buildSync } from 'esbuild';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import type { Plan } from './write-leg.ts';
import type { measure } from './drive.ts';
export async function drives(work: string, root: string, plan: Plan) {
  const outfile = resolve(root, 'drive.cjs');
  buildSync({
    absWorkingDir: work, entryPoints: ['scripts/map-maker/drive.ts'], platform: 'node', format: 'cjs', bundle: true, packages: 'external', outfile
  });
  const run: typeof measure = createRequire(import.meta.url)(outfile).measure;
  const rows = [];
  for (const [i, leg] of plan.spec.legs.entries()) {
    const pkg = JSON.parse(readFileSync(leg.world + '/route.json', 'utf8'));
    const bank = plan.parts[i].map(q => q.fall);
    for (const reverse of [false, true])
      for (const speed of [60, 100, 140, 200]) {
        console.error('Autopilot', leg.id, speed, reverse ? 'reverse' : 'forward');
        rows.push({ leg: leg.id, ...await run(pkg, bank, reverse, speed) });
      }
  }
  return rows;
}
