import { earth, offsets as sectionOffsets } from './sections.ts';
import { ROAD_SURFACE_RISE_M } from '../../src/world/road-surface.ts';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { LocalFrame } from '../../src/world/geodesy.ts';
import type { Ground, Station } from './types.ts';
import type { Plan } from './write-leg.ts';
export const bytes = (v: unknown) => Buffer.from(JSON.stringify(v));
export const sha = (v: Buffer) => createHash('sha256').update(v).digest('hex');
export type Save = (path: string, data: Buffer) => void;
export function tileCuts(stations: number, rows = 200) {
  const n = Math.max(3, Math.round((stations - 1) / rows));
  return Array.from({ length: n + 1 }, (_, i) => Math.round(i * (stations - 1) / n));
}
export function writePackage({ spec, parts, geo }: Plan, g: Ground, save: Save, mode = 'now') {
  const json = (path: string, v: unknown) => save(path, bytes(v));
  for (const [k, stations] of parts.entries()) {
    const leg = spec.legs[k], { routeId: id, title } = leg, sourceId = 'map', datum = 'WGS84 ellipsoidal';
    const offset = stations[0].s, length = stations.at(-1)!.s - offset;
    const point = (q: Station, t = 0, h = q.z) => geo([q.e + Math.cos(q.heading) * t, q.n - Math.sin(q.heading) * t], h);
    const origin = point(stations[Math.floor(stations.length / 2)]), frame = new LocalFrame(origin);
    const points = stations.map(q => ({
      ...point(q, 0, q.z - ROAD_SURFACE_RISE_M), chainage: q.s - offset, width: q.widthM, structure: q.structure, sourceId
    }));
    const route = {
      schemaVersion: 1, id, title, fullRouteComplete: false, elevationStatus: 'modelled', sourceIds: [sourceId], origin, points, undivided: true, meshVertexJoinsFromM: 0, meshStationSpacingM: 12, nationalChainageOffsetMetres: offset
    };
    const xs = stations.map(q => q.e), ys = stations.map(q => q.n), x0 = Math.min(...xs) - 1000, y0 = Math.min(...ys) - 1000;
    const step = 500, columns = Math.ceil((Math.max(...xs) + 1000 - x0) / step) + 1, rows = Math.ceil((Math.max(...ys) + 1000 - y0) / step) + 1, positions: number[] = [];
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < columns; i++) {
        const x = x0 + i * step, y = y0 + j * step, p = frame.toLocal(geo([x, y], g.height(x, y)));
        positions.push(p.x, p.y, p.z);
      }
    const terrain = {
      schemaVersion: 1, id: id + '-ground', sourceId, origin, columns, rows, positions, waterLevelLocal: -3000, heightDatum: datum, nativeResolutionMetres: step, renderGridSpacingMetres: [step, step]
    };
    function asset(name: string, v: unknown) {
      const data = bytes(v), file = name + '.json';
      save(join(leg.world, file), data);
      return { url: '/world/' + file, bytes: data.length, sha256: sha(data) };
    }
    const manifest = {
      schemaVersion: 1, id, title, fullRouteComplete: false, totalLength: length, coverage: title, attribution: spec.licences,
      knownLimitations: [spec.note], route: { id, startChainage: 0, endChainage: length, ...asset('route', route) }, terrain: asset('terrain', terrain)
    };
    json(join(leg.world, 'route-manifest.json'), manifest);
    if (!k)
      json(spec.survey, { routeFile: join(leg.world, 'route.json'), routeId: id });
    const common = {
      schemaVersion: 1, pilotMeshSchema: 2, fullRouteComplete: false, productionReady: false,
      candidateContentSha256: sha(bytes(spec)), maximumGeometrySpacingMetres: 12
    };
    const tiles = [];
    // Tiles of equal length near 2 km, none a remnant. The game's loader needs at least three.
    const cuts = tileCuts(stations.length);
    for (const [tile, first] of cuts.slice(0, -1).entries()) {
      const rows = stations.slice(first, cuts[tile + 1] + 1), start = rows[0].s - offset, end = rows.at(-1)!.s - offset;
      const middle = (start + end) / 2;
      const j = points.findIndex((p, i) => i > first && p.chainage >= middle);
      const a = points[j - 1], b = points[j], ratio = (middle - a.chainage) / (b.chainage - a.chainage);
      const linear = (l: number, h: number) => l + (h - l) * ratio;
      const pilotMeshOrigin = { lat: linear(a.lat, b.lat), lon: linear(a.lon, b.lon), height: linear(a.height, b.height) };
      const tileFrame = new LocalFrame(pilotMeshOrigin);
      function surface(kind: string, across: number[]) {
        const positions: number[] = [], indices: number[] = [], uvs: number[] = [], stride = across.length;
        for (const q of rows)
          for (let j = 0; j < stride; j++) {
            const sign = j === 0 ? -1 : 1;
            const t = kind === 'terrain' ? across[j] + Math.sign(across[j]) * q.widthM / 2 : sign * (q.widthM / 2 + across[j]), i = positions.length / 3;
            const h = kind === 'terrain' ? earth(q, t, g, mode) : q.z + q.fall * t - (kind === 'shoulder' ? .08 : 0);
            const p = tileFrame.toLocal(point(q, t, h));
            positions.push(p.x, p.y, p.z);
            uvs.push(kind === 'road' ? j * q.widthM / 3 : p.x, kind === 'road' ? q.s / 3 : p.z);
            if (j && i >= stride)
              indices.push(i - stride - 1, i - 1, i - stride, i - stride, i - 1, i);
          }
        return { kind, positions, indices, uvs };
      }
      const road = surface('road', [0, 0]), shoulder = surface('shoulder', [1.8, 1.8]);
      const edge = (m: typeof road) => ({ start: m.positions.slice(0, 6), end: m.positions.slice(-6) });
      const samples = rows.map(q => { const p = point(q), z = g.height(q.e, q.n); return [p.lon, p.lat, q.s - offset, z, z, q.z]; });
      const offsets = sectionOffsets(mode);
      const terrain = surface('terrain', offsets.map(t => -t).reverse()), right = surface('terrain', offsets);
      const baseIndex = terrain.positions.length / 3;
      for (const i of right.indices)
        terrain.indices.push(i + baseIndex);
      terrain.positions.push(...right.positions);
      terrain.uvs.push(...right.uvs);
      const sections = [];
      let startIndex = 0;
      for (let k = 1; k < rows.length; k++) {
        if (k < rows.length - 1 && rows[k].lanes === rows[startIndex].lanes)
          continue;
        sections.push({
          startChainage: rows[startIndex].s - offset, endChainage: rows[k].s - offset, sourceId, sourceLaneCount: rows[startIndex].lanes, direction: 'Both'
        });
        startIndex = k;
      }
      const base = {
        id: leg.id + '-' + first, startChainage: start, endChainage: end, productionReady: false, collisionReady: false
      };
      const data = {
        ...common, ...base, kind: 'development-national-world-tile', roadSurfaceReady: false,
        coordinateReferenceSystem: 'EPSG:4979', heightDatum: datum, blockers: [], pilotMeshOrigin, samples,
        sampleFields: [
          'longitude', 'latitude', 'canonicalChainageMetres', 'groundCGVD2013Metres', 'groundWGS84EllipsoidalMetres', 'roadSurfaceWGS84EllipsoidalMetres'
        ],
        sourceSections: sections, pilotRoadEdges: edge(road), pilotShoulderEdges: edge(shoulder),
        pilotSurfaces: [road, terrain, shoulder],
        laneEvidence: sections.map(section => ({ ...section, laneCount: section.sourceLaneCount, permitStatus: 'unverified' })), measuredSourceIds: [sourceId], estimates: [spec.note]
      };
      const raw = bytes(data), compressed = gzipSync(raw), digest = sha(compressed), file = 'tile-' + digest + '.bin';
      save(join(leg.world, 'stream-pilot', file), compressed);
      tiles.push({
        ...base, path: 'world/stream-pilot/' + file, sampleCount: samples.length, sourceSectionCount: sections.length, bytes: compressed.length,
        sha256: digest, contentSha256: sha(raw), contentBytes: raw.length, encoding: 'gzip'
      });
    }
    const stream = {
      ...common, kind: 'development-national-world-manifest', publicRuntimeManifest: false,
      canonicalLengthMetres: length, nationalChainageOffsetMetres: offset, pilotRouteSha256: manifest.route.sha256, pilotTerrainSha256: manifest.terrain.sha256,
      pilotRoadObservationsSha256: common.candidateContentSha256, tileCount: tiles.length, tiles, totalPackageBytes: tiles.reduce((s, t) => s + t.bytes, 0),
      generatedMeshMetres: length, collisionVerifiedMetres: 0, continuouslyPlayableMetres: 0, attribution: spec.licences, knownLimitations: [spec.note]
    };
    const manifestBytes = bytes(stream);
    if (manifestBytes.length > 65536)
      throw Error(leg.id + ' tile manifest exceeds 64 KiB. Shorten the build interval.');
    save(join(leg.world, 'stream-pilot/manifest.json'), manifestBytes);
  }
}
