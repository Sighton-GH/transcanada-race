// Run the same geometry builders as the game. Do not port the surface math to Python.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../../', import.meta.url));
const bundled = await build({
  absWorkingDir: root,
  stdin: {
    contents: `
      export { WorldRoute } from './src/world/route';
      export { TerrainGrid } from './src/world/terrain';
      export { buildRoadGeometry } from './src/world/road-surface';
      export { buildGroundGeometry } from './src/world/ground-surface';
    `,
    resolveDir: root,
  },
  bundle: true, write: false, format: 'esm', platform: 'node', target: 'node24',
});
const { WorldRoute, TerrainGrid, buildRoadGeometry, buildGroundGeometry } = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].contents).toString('base64')}`);
const [routeFile, terrainFile, seamText] = process.argv.slice(2);
const route = new WorldRoute(JSON.parse(readFileSync(routeFile, 'utf8')));
const terrainGrid = new TerrainGrid(JSON.parse(readFileSync(terrainFile, 'utf8')));
const road = buildRoadGeometry(route);
const ground = buildGroundGeometry(terrainGrid, road.samples);
const seam = Number(seamText);
const row = road.samples.findIndex(p => p.chainage === seam);
if (row <= 0 || row >= road.samples.length - 1) throw new Error('Seam must be an interior road mesh station');

function strip(kind, layer, start, end) {
  const first = start * 2;
  return {
    kind,
    positions: layer.positions.slice(first * 3, (end + 1) * 6).map(Math.fround),
    indices: layer.indices.slice(start * 6, end * 6).map(n => n - first),
    uvs: layer.uvs.slice(first * 2, (end + 1) * 4),
  };
}
const { x, z, heading } = road.samples[row];
const basisX = Math.sin(heading), basisZ = Math.cos(heading);
const opposite = index => {
  const positions = ground.terrain.positions;
  return (positions[index * 3] - x) * basisX + (positions[index * 3 + 2] - z) * basisZ;
};
const grouped = [[], []];
for (let i = 0; i < ground.terrain.indices.length; i += 3) {
  const triangle = ground.terrain.indices.slice(i, i + 3);
  grouped[+(triangle.reduce((sum, j) => sum + opposite(j), 0) >= 0)].push(...triangle);
}
function terrainSubset(oldIndices) {
  const positions = [], indices = [], uvs = [], vertexMap = new Map();
  for (const old of oldIndices) {
    if (!vertexMap.has(old)) {
      vertexMap.set(old, positions.length / 3);
      positions.push(...ground.terrain.positions.slice(old * 3, old * 3 + 3).map(Math.fround));
      uvs.push(...ground.terrain.uvs.slice(old * 2, old * 2 + 2));
    }
    indices.push(vertexMap.get(old));
  }
  if (indices.length === 0) throw new Error('No terrain triangles on one side of seam');
  return {kind: 'terrain', positions, indices, uvs};
}
const shoulders = {
  ...ground.shoulder,
  uvs: ground.shoulder.positions.flatMap((_, i, ary) => i % 3 === 0 ? [ary[i], ary[i + 2]] : []),
};
const tiles = [[0, row], [row, road.samples.length - 1]].map(([start, end], i) => [
  strip('road', road, start, end),
  terrainSubset(grouped[i]),
  strip('shoulder', shoulders, start, end),
]);
process.stdout.write(JSON.stringify(tiles));
