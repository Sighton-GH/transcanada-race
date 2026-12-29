import { Worker, parentPort, workerData } from 'node:worker_threads';
import type { Atlas, Design, Ground } from './types.ts';
import { ground } from './ground/index.ts';
import type { Plan } from './write-leg.ts';
import type { Save } from './write-package.ts';
import { terrainTiles, extent, assemble, type Extent, type TileGroup } from './horizon.ts';
interface Batch {
  group: TileGroup;
  files: [
    string,
    Uint8Array
  ][];
}
export function partition(e: Extent, i: number, n: number) {
  const slice = (a: string[]) => a.slice(Math.floor(i * a.length / n), Math.floor((i + 1) * a.length / n));
  return { ...e, far: slice(e.far), near: slice(e.near) };
}
if (parentPort && workerData?.task === 'map-terrain') {
  const { atlas, part, mode } = workerData;
  const files: Batch['files'] = [];
  const group = terrainTiles(atlas, ground(atlas, mode), part, (path, b) => files.push([path, b]));
  parentPort.postMessage({ files, group });
}
export async function horizon(m: Atlas, source: Atlas, d: Design, g: Ground, plan: Plan, emit: Save, mode: string, requested: number) {
  if (!Number.isInteger(requested) || requested < 1 || requested > 8)
    throw Error('--workers expects 1 to 8');
  const e = extent(m, d, plan);
  const features = source.features.filter(f => ['water', 'roads', 'coast', 'cover'].includes(f.layer));
  const atlas = { ...source, features, notes: [] };
  const cost = features.reduce((s, f) => s + f.path.length * 120, 0) + [...m.grids, ...m.cover].reduce((s, v) => s + v.values.length * 8, 0);
  const n = Math.min(requested, Math.max(1, Math.floor(1.4e9 / (cost + 90e6))), Math.max(e.far.length, e.near.length));
  if (n <= 1) {
    assemble(m, d, plan, [terrainTiles(source, g, e, emit)], emit);
    return;
  }
  const workers: Worker[] = [];
  try {
    const batches = await Promise.all(Array.from({ length: n }, (_, i) => new Promise<Batch>((done, fail) => {
      const worker = new Worker(new URL('./workers.ts', import.meta.url), { workerData: { task: 'map-terrain', atlas, part: partition(e, i, n), mode } });
      workers.push(worker);
      worker.once('message', done);
      worker.once('error', fail);
      worker.once('exit', code => fail(Error('Terrain worker stopped before returning data (' + code + ')')));
    })));
    for (const batch of batches)
      for (const [path, b] of batch.files)
        emit(path, Buffer.from(b));
    assemble(m, d, plan, batches.map(b => b.group), emit);
  }
  finally {
    await Promise.all(workers.map(w => w.terminate()));
  }
}
