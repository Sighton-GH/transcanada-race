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
      export { LocalFrame } from './src/world/geodesy';
      export { TerrainGrid } from './src/world/terrain';
      export { buildRoadGeometry, buildRoadStrip } from './src/world/road-surface';
      export { buildGroundGeometry } from './src/world/ground-surface';
      export { SurfaceSampler } from './src/world/surface-sampler';
    `,
    resolveDir: root,
  },
  bundle: true, write: false, format: 'esm', platform: 'node', target: 'node24',
});
const { WorldRoute, LocalFrame, TerrainGrid, buildRoadGeometry, buildRoadStrip, buildGroundGeometry, SurfaceSampler } = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].contents).toString('base64')}`);

function reframe(positions, transform) {
  for (let k = 0; k < positions.length; k += 3) {
    const {x, y, z} = transform.point({x: positions[k], y: positions[k + 1], z: positions[k + 2]});
    // Retain sub-millimetre seam precision across independently anchored tiles.
    positions[k] = Math.round(x * 1e6) / 1e6;
    positions[k + 1] = Math.round(y * 1e6) / 1e6;
    positions[k + 2] = Math.round(z * 1e6) / 1e6;
  }
}

function buildClippedRoadStrip(route, interval, seam, crossfall) {
  const [start, end] = interval;
  const knots = route.points;
  if (interval.length !== 2 || !(knots[0].chainage <= start && start < seam && seam < end && end <= route.length)
      || crossfall !== undefined) throw new Error('Invalid clipped road window');
  // Anchor each joined edge in its own tangent plane, independent of the window frame.
  const edges = knots.map((point, i) => {
    const frame = new LocalFrame(point);
    const before = i > 0 ? frame.toLocal(knots[i - 1]) : null;
    const after = i + 1 < knots.length ? frame.toLocal(knots[i + 1]) : null;
    const incoming = before ? Math.atan2(-before.x, -before.z) : Math.atan2(after.x, after.z);
    const outgoing = after ? Math.atan2(after.x, after.z) : incoming;
    const half = Math.atan2(Math.sin(outgoing - incoming), Math.cos(outgoing - incoming)) / 2;
    const scale = 1 / Math.cos(half);
    if (!(scale <= 2)) throw new Error(`Road corner is too sharp at ${point.chainage} m (${point.sourceId})`);
    const heading = incoming + half;
    const radius = point.width * scale / 2;
    return [-1, 1].map(side => route.frame.ecefToLocal(frame.localToEcef({
      x: side * radius * Math.cos(heading), y: 0, z: -side * radius * Math.sin(heading),
    })));
  });
  const anchors = [...new Set([start, seam, end, ...knots.map(p => p.chainage).filter(s => start < s && s < end)])]
    .sort((a, b) => a - b);
  const stations = [start];
  for (let i = 1; i < anchors.length; i++) {
    const a = anchors[i - 1], b = anchors[i], legs = Math.ceil((b - a) / 8);
    for (let j = 1; j < legs; j++) stations.push(a + (b - a) * j / legs);
    stations.push(b);
  }
  const atKnot = new Map(knots.map(point => [point.chainage, point]));
  const points = stations.map(station => ({ ...route.sample(station), ...atKnot.get(station) }));
  const road = buildRoadStrip(points, 0);
  let leg = 0;
  for (const [i, station] of stations.entries()) {
    while (leg + 2 < knots.length && knots[leg + 1].chainage <= station) leg++;
    const a = knots[leg].chainage, b = knots[leg + 1].chainage;
    const t = (station - a) / (b - a);
    for (let side = 0; side < 2; side++) {
      const p = edges[leg][side], q = edges[leg + 1][side], j = 6 * i + 3 * side;
      road.positions[j] = p.x + (q.x - p.x) * t;
      road.positions[j + 1] = p.y + (q.y - p.y) * t;
      road.positions[j + 2] = p.z + (q.z - p.z) * t;
    }
  }
  return { points, road };
}

function buildRoadWindow({ route: data, crossfall, seam, ground, interval }) {
  const route = new WorldRoute(data);
  let points, road;
  if (interval === undefined) {
    points = route.points.map(point => ({...route.sample(point.chainage), ...point}));
    road = buildRoadStrip(points, 0, crossfall);
  } else {
    ({ points, road } = buildClippedRoadStrip(route, interval, seam, crossfall));
  }
  const row = points.findIndex(point => point.chainage === seam);
  if (row <= 0 || row >= points.length - 1) throw new Error('Window seam must be an interior mesh station');
  const tiles = [[0, row], [row, points.length - 1]].map(([start, end]) => {
    const center = route.sample((points[start].chainage + points[end].chainage) / 2);
    const origin = {lat: center.lat, lon: center.lon, height: center.height};
    const surface = strip('road', road, start, end, value => value);
    reframe(surface.positions, route.frame.transformTo(new LocalFrame(origin)));
    return { origin, startChainage: points[start].chainage, endChainage: points[end].chainage, surface };
  });
  if (ground === undefined) return tiles;

  function inRouteFrame({ origin, surface }) {
    const toRoute = new LocalFrame(origin).transformTo(route.frame);
    const positions = [];
    for (let i = 0; i < surface.positions.length; i += 3) {
      const { x, y, z } = toRoute.point({ x: surface.positions[i], y: surface.positions[i + 1], z: surface.positions[i + 2] });
      if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) > 10000) throw new Error('Unexpected mesh extent in bounded road window');
      positions.push(x, y, z);
    }
    return { positions, indices: surface.indices };
  }
  const [left, right] = tiles.map(inRouteFrame);
  const edge = left.positions.slice(-6);
  const roadSeamGapMetres = Math.max(...[0, 3].map(i => Math.hypot(
    edge[i] - right.positions[i], edge[i + 1] - right.positions[i + 1], edge[i + 2] - right.positions[i + 2])));
  if (roadSeamGapMetres > .002) throw new Error('Road window edge exceeds the pilot seam tolerance');

  const reversedTriangles = [];
  for (const [mesh, first] of [[left, 0], [right, row]]) {
    const {positions: p, indices} = mesh;
    for (let j = 0; j < indices.length; j += 3) {
      const [a, b, c] = indices.slice(j, j + 3).map(index => index * 3);
      if ((p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2]) > 0) continue;
      const i = first + Math.floor(j / 6);
      reversedTriangles.push({ startChainage: points[i].chainage, endChainage: points[i + 1].chainage,
        sourceId: points[i].sourceId, triangle: (j / 3) % 2 });
    }
  }
  const terrain = new SurfaceSampler(ground.map(inRouteFrame)), asphalt = new SurfaceSampler([left, right]);
  const probes = [];
  for (const [i, point] of points.entries()) {
    const [mesh, j] = i <= row ? [left, 6 * i] : [right, 6 * (i - row)];
    const p = mesh.positions;
    for (const fraction of [.05, .5, .95]) {
      // Probe between the exported edge vertices, including at the two end caps.
      const x = p[j] + fraction * (p[j + 3] - p[j]), z = p[j + 2] + fraction * (p[j + 5] - p[j + 2]);
      const offsetM = (fraction - .5) * point.width;
      const groundY = terrain.sampleHeight(x, z) ?? null, roadY = asphalt.sampleHeight(x, z) ?? null;
      probes.push({ chainageMetres: point.chainage, sourceId: point.sourceId, offsetM, terrainUpMetres: groundY, roadUpMetres: roadY,
        terrainMinusRoadMetres: groundY === null || roadY === null ? null : groundY - roadY });
    }
  }
  return { tiles, roadSeamGapMetres, reversedTriangles, probes };
}

if (process.argv[2] === '--road-window') {
  process.stdout.write(JSON.stringify(buildRoadWindow(JSON.parse(readFileSync(0, 'utf8')))));
} else if (process.argv[2] === '--road-geometry') {
  const route = new WorldRoute(JSON.parse(readFileSync(0, 'utf8')));
  process.stdout.write(JSON.stringify(buildRoadGeometry(route)));
} else {
  process.stdout.write(JSON.stringify(buildPilot(...process.argv.slice(2))));
}

function strip(kind, layer, start, end, round = Math.fround) {
  const first = start * 2;
  return {
    kind,
    positions: layer.positions.slice(first * 3, (end + 1) * 6).map(round),
    indices: layer.indices.slice(start * 6, end * 6).map(n => n - first),
    uvs: layer.uvs.slice(first * 2, (end + 1) * 4),
  };
}

function buildPilot(routeFile, terrainFile, seamText) {
  const route = new WorldRoute(JSON.parse(readFileSync(routeFile, 'utf8')));
  const terrainGrid = new TerrainGrid(JSON.parse(readFileSync(terrainFile, 'utf8')));
  const road = buildRoadGeometry(route);
  const ground = buildGroundGeometry(terrainGrid, road.samples);
  const seam = Number(seamText);
  const row = road.samples.findIndex(p => p.chainage === seam);
  if (row <= 0 || row >= road.samples.length - 1) throw new Error('Seam must be an interior road mesh station');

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
  return [[0, row], [row, road.samples.length - 1]].map(([start, end], i) => {
    const center = route.sample((Math.max(0, road.samples[start].chainage) + road.samples[end].chainage) / 2);
    const origin = {lat: center.lat, lon: center.lon, height: center.height};
    const toTile = route.frame.transformTo(new LocalFrame(origin));
    const surfaces = [
      strip('road', road, start, end),
      terrainSubset(grouped[i]),
      strip('shoulder', shoulders, start, end),
    ];
    for (const {positions} of surfaces) reframe(positions, toTile);
    return {origin, surfaces};
  });
}
