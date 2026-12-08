// Run the same terrain geometry builder as the game; do not port the surface math.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../../', import.meta.url));
const bundled = await build({
  absWorkingDir: root,
  stdin: {
    contents: `
      export { TerrainGrid } from './src/world/terrain';
      export { buildTerrainGeometry } from './src/world/terrain-surface';
    `,
    resolveDir: root,
  },
  bundle: true, write: false, format: 'esm', platform: 'node', target: 'node24',
});
const { TerrainGrid, buildTerrainGeometry } = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].contents).toString('base64')}`);

export function terrainSurface(terrain, uvOrigin) {
  if (!Array.isArray(uvOrigin) || uvOrigin.length !== 2 || !uvOrigin.every(Number.isFinite)) {
    throw new Error('Invalid projected terrain UV origin');
  }
  const grid = new TerrainGrid(terrain);
  const { positions, indices } = buildTerrainGeometry(grid, []);
  const uvs = [];
  for (let j = 0; j < grid.rows; j++) {
    for (let i = 0; i < grid.columns; i++) {
      uvs.push((uvOrigin[0] + i * terrain.renderGridSpacingMetres[0]) / 600,
               (uvOrigin[1] + j * terrain.renderGridSpacingMetres[1]) / 600);
    }
  }
  return { kind: 'terrain', positions, indices, uvs };
}

if (process.argv[1] !== undefined && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const input = JSON.parse(readFileSync(0, 'utf8'));
  process.stdout.write(JSON.stringify(terrainSurface(input.terrain, input.uvOrigin)));
}
