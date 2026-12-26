// Where the files of the race road are: used by the build (preview-hope.mjs) and the source server (vite.config.ts).
// The page asks for every file by the name and checksum in src/race/generated/race-index.ts (npm run race:bake).
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { cp, readFile } from 'node:fs/promises';
import { dirname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RACE = { servedAt: '/world/race/', folder: resolve(ROOT, 'assets/geodata/race') };
const INDEX = 'src/race/generated/race-index.ts';

/** Every folder of the race road and where it is served, the most particular first; the Hope drive is /world/ itself. */
export function raceFolders() {
  const legs = JSON.parse(readFileSync(resolve(ROOT, 'tools/legs/highway-1-legs.json'), 'utf8')).legs;
  return [RACE, ...legs.map(leg => ({ servedAt: leg.servedAt, folder: resolve(ROOT, leg.world) }))].sort((a, b) => b.servedAt.length - a.servedAt.length);
}
/** The race index as the game has it. */
export async function readRaceIndex() {
  const { code } = await transform(await readFile(resolve(ROOT, INDEX), 'utf8'), { loader: 'ts', format: 'esm' });
  return (await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))).RACE_INDEX;
}
/** Every file the race index names, as the page asks for it. */
export function namedFiles(index) {
  const legs = new Map(JSON.parse(readFileSync(resolve(ROOT, 'tools/legs/highway-1-legs.json'), 'utf8')).legs.map(leg => [leg.routeId, leg.servedAt]));
  return [index.line, index.road, ...index.sections.flatMap(section => [section.route, section.terrain, section.tiles, section.companions, section.water].filter(Boolean)
    .map(file => ({ ...file, url: legs.get(section.routeId) + file.url.slice('/world/'.length) })))];
}
/** Puts the baked race road into a build and checks that everything the index names is in it. */
export async function shipRace(outDir) {
  await cp(RACE.folder, join(outDir, RACE.servedAt.slice(1)), { recursive: true });
  const files = namedFiles(await readRaceIndex());
  for (const file of files) {
    const bytes = await readFile(join(outDir, file.url.slice(1))).catch(() => null);
    if (!bytes || bytes.length !== file.bytes || createHash('sha256').update(bytes).digest('hex') !== file.sha256) throw new Error(`${file.url} is not the file in the race index; run npm run race:bake`);
  }
  return files.length;
}
const TYPES = { '.json': 'application/json', '.bin': 'application/octet-stream', '.png': 'image/png', '.webp': 'image/webp' };
/** Vite plugin: the source server answers /world/ from the packages themselves. Without the race build only the race's own
 * folders are added, and /world/ stays the short road in public/world. */
export function raceRoad() {
  return {
    name: 'race-road-files', apply: 'serve',
    configureServer(server) {
      const folders = raceFolders().filter(f => f.servedAt !== '/world/' || process.env.VITE_TCR_ENABLE_WORLD_PILOT === 'handoff');
      server.middlewares.use((request, response, next) => {
        const path = decodeURIComponent((request.url ?? '').split('?')[0]), at = folders.find(f => path.startsWith(f.servedAt));
        if (!at) { next(); return; }
        const file = normalize(join(at.folder, path.slice(at.servedAt.length)));
        const found = file.startsWith(at.folder + sep) ? statSync(file, { throwIfNoEntry: false }) : undefined;
        if (!found?.isFile()) { response.statusCode = 404; response.end('Not found'); return; }
        response.setHeader('Content-Type', TYPES[/\.\w+$/.exec(file)?.[0] ?? ''] ?? 'application/octet-stream'); response.setHeader('Content-Length', found.size);
        createReadStream(file).pipe(response);
      });
    },
  };
}
