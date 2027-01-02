/** Streams race-route tiles through the real installer, as the game does, and keeps every surface a tile draws. */
import { afterAll } from 'vitest';
import { WorldStreamingPilot, type PilotSection } from '../../src/app/world-streaming-pilot';
import type { SurfaceMesh } from '../../src/render/world';
import type { Vec3 } from '../../src/world/geodesy';
import { loadRaceWorldWithTerrains, type RaceWorld, type RaceWorldWithTerrains } from '../../src/world/race-world';
import { raceWorldFetch } from './race-world-fetch';

export interface DrawnSurface { kind: string; positions: Float32Array; indices: Uint32Array; uvs?: readonly number[]; blocks?: readonly [number, number] }
export interface DrawnTile { id: string; interval: readonly [number, number]; anchor: Vec3; surfaces: DrawnSurface[]; prepareMs: number; /** The ground as the renderer gets it, with its trees, cards and things. */ ground?: SurfaceMesh }

export function pilotSections(race: RaceWorld): PilotSection[] {
  return race.sections.map(section => ({ route: section.world.route, startM: section.startM, endM: section.endM, offsetM: section.offsetM,
    routeSha256: section.world.manifest.route.sha256, terrainSha256: section.world.manifest.terrain!.sha256, fetch: section.fetch, servedAt: section.leg.servedAt, terrainReady: section.terrainReady,
    grading: { get waterLevelLocal() { return section.world.terrain?.waterLevelLocal; }, ground: (x: number, z: number) => section.world.terrain?.sampleHeight(x, z) } }));
}

let world: Promise<RaceWorldWithTerrains> | undefined;
export const raceWorld = (): Promise<RaceWorldWithTerrains> => world ??= loadRaceWorldWithTerrains(raceWorldFetch());

type CollisionObserver = (surface: { positions: Float32Array; indices: Uint32Array }, terrain: boolean) => void;

async function collector(race: RaceWorld, collided?: CollisionObserver) {
  const { route, manifest } = race, tiles = new Map<string, DrawnTile>(), began = new Map<string, number>(), took = new Map<string, number>();
  const physics = { addSurface: (mesh: SurfaceMesh, _anchor: Vec3, terrain: boolean) => { collided?.(mesh, terrain); return {}; }, removeSurface: () => {}, trees: { addTile: () => {}, removeTile: () => {} } } as unknown as Parameters<typeof WorldStreamingPilot.install>[3];
  const renderer = {
    useStreamedSurfaces() {},
    installStreamedSurface(id: string, kind: string, mesh: SurfaceMesh, uvs: readonly number[], anchor?: Readonly<Vec3>) {
      let tile = tiles.get(id);
      if (!tile) tiles.set(id, tile = { id, interval: [0, 0], anchor: { x: 0, y: 0, z: 0 }, surfaces: [], prepareMs: 0 });
      if (!tile.surfaces.some(s => s.kind === kind)) tile.surfaces.push({ kind, positions: mesh.positions, indices: Uint32Array.from(mesh.indices), ...(mesh.blocks ? { blocks: mesh.blocks } : {}), ...(kind === 'road' ? { uvs } : {}) });
      if (kind === 'terrain') tile.ground ??= mesh;
      if (mesh.interval) tile.interval = mesh.interval;
      if (anchor) tile.anchor = { ...anchor };
      return () => {};
    },
  };
  const mark = (phase: string) => {
    const m = /^tile:(.*):mesh:(.*)$/.exec(phase); if (!m) return;
    if (m[2] === 'begin') began.set(m[1]!, performance.now());
    if (m[2] === 'end') took.set(m[1]!, performance.now() - began.get(m[1]!)!);
  };
  const pilot = await WorldStreamingPilot.install(route, manifest.route.sha256, manifest.terrain!.sha256, physics, renderer, new AbortController().signal, mark, 'handoff', undefined, { waterLevelLocal: race.terrain.waterLevelLocal }, undefined, pilotSections(race));
  const launchEnd = Math.max(...Array.from(tiles.values(), t => t.interval[1]));
  return { pilot, tiles, took, launchEnd, clear() { pilot.resetCoverage(); tiles.clear(); began.clear(); took.clear(); } };
}

// A serial reader can reuse the installer after releasing every surface.
// Keep startup observations for near-start ranges and collision observers.
let idle: Awaited<ReturnType<typeof collector>> | undefined;
afterAll(() => { idle?.pilot.dispose(); idle = undefined; });

/** Every tile that touches one of the chainage ranges, with the tiles beside it, in road order. */
export async function drawnTiles(ranges: ReadonlyArray<readonly [number, number]>, collided?: CollisionObserver): Promise<{ race: RaceWorld; tiles: DrawnTile[] }> {
  const race = await raceWorld(), { route } = race;
  const reuse = !collided && idle && ranges.every(([a]) => a - 1100 > idle!.launchEnd) ? idle : undefined;
  if (reuse) idle = undefined;
  const reader = reuse ?? await collector(race, collided);
  const { pilot, tiles, took } = reader;
  let saved = false;
  try {
    for (const [from, to] of ranges) {
      pilot.resetCoverage();
      for (let c = Math.max(0, from), last = Math.min(route.length, to); ; c = Math.min(last, c + 1000)) {
        const ready = await pilot.prepareCoverage({ chainage: c, velocityMps: 0, latencySeconds: 0, brakingDecelerationMps2: 6 });
        if (!ready.ready) throw new Error(`Tiles at ${c} m were not ready`);
        if (c >= last) break;
      }
    }
    for (const tile of tiles.values()) tile.prepareMs = took.get(tile.id) ?? 0;
    const wanted = [...tiles.values()].filter(t => ranges.some(([a, b]) => t.interval[1] >= a - 1100 && t.interval[0] <= b + 1100));
    if (!collided && !idle) {
      reader.clear();
      idle = reader;
      saved = true;
    }
    return { race, tiles: wanted.sort((a, b) => a.interval[0] - b.interval[0]) };
  } finally { if (!saved) pilot.dispose(); }
}
