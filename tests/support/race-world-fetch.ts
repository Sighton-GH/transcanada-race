import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const LEGS = JSON.parse(readFileSync('tools/legs/highway-1-legs.json', 'utf8')) as { legs: Array<{ servedAt: string; world: string }> };
/** Serves `/world/...` from the packaged leg folders, as the build lays them out under dist/world/. */
export function raceWorldFetch(fetched?: string[]): typeof fetch {
  const folders = LEGS.legs.map(leg => ({ prefix: leg.servedAt, folder: leg.world })).sort((a, b) => b.prefix.length - a.prefix.length);
  return async input => {
    const path = String(input);
    if (!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error(`Unexpected world URL ${path}`);
    const match = folders.find(f => path.startsWith(f.prefix))!;
    if (path.endsWith('.bin')) fetched?.push(path);
    return new Response(Uint8Array.from(readFileSync(join(match.folder, path.slice(match.prefix.length)))));
  };
}
