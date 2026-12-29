import { index, dist } from './geometry.ts';
import type { Atlas, Ground } from './types.ts';
import { buildSync } from 'esbuild';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import type { Plan } from './write-leg.ts';
import type { measure } from './drive.ts';
export async function drives(work: string, root: string, plan: Plan, m: Atlas, g: Ground) {
  const outfile = resolve(root, 'drive.cjs');
  buildSync({
    absWorkingDir: work, entryPoints: ['scripts/map-maker/drive.ts'], platform: 'node', format: 'cjs', bundle: true, packages: 'external', outfile
  });
  const run: typeof measure = createRequire(import.meta.url)(outfile).measure;
  const rows = [];
  const near = index(m.features.filter(f => f.layer === 'buildings'), f => f.path, 150);
  for (const [i, leg] of plan.spec.legs.entries()) {
    const pkg = JSON.parse(readFileSync(leg.world + '/route.json', 'utf8'));
    const buildings = new Set<Atlas['features'][number]>();
    for (const q of plan.parts[i])
      for (const f of near([[q.e, q.n]], 60))
        if (f.path.some(p => dist(p, [q.e, q.n]) < 80))
          buildings.add(f);
    const walls = [...buildings].map(f => ({ height: f.p.heightM ?? (f.p.levels ?? 2) * 3, ring: f.path.map(p => plan.geo(p, g.height(...p))) }));
    const bank = plan.parts[i].map(q => q.fall);
    for (const reverse of [false, true])
      for (const speed of [60, 100, 140, 200]) {
        console.error('Autopilot', leg.id, speed, reverse ? 'reverse' : 'forward');
        rows.push({ leg: leg.id, ...await run(pkg, bank, reverse, speed, leg.world, walls) });
      }
  }
  return rows;
}
