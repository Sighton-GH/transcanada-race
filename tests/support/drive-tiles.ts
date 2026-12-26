/** Prepares tiles of a few neighbouring race sections through the tile workshop's own path, in any frame, without the rest of the route. */
import type { PilotSection, SectionSource } from '../../src/app/race-section-tiles';
import type { PhysicsWorld } from '../../src/app/physics-world';
import type { SolidTrunk } from '../../src/app/tree-colliders';
import { WorldStreamingPilot, type JoinedRoad } from '../../src/app/world-streaming-pilot';
import { RACE_SECTIONS, legWorldFetch } from '../../src/race/legs';
import type { SurfaceMesh } from '../../src/render/world';
import type { FrameLike } from '../../src/world/drive-frame';
import type { Vec3 } from '../../src/world/geodesy';
import { loadWorld } from '../../src/world/load-world';
import type { NationalTileDescriptor } from '../../src/world/national-data';
import { matchJoinWidths } from '../../src/world/race-world';
import { raceWorldFetch } from './race-world-fetch';

export interface PreparedSurface { kind: string; mesh: SurfaceMesh; uvs: readonly number[]; anchor: Vec3; solid: boolean }
/** A prepared tile; `startM`/`endM` count from the start of the run of sections. */
export interface PreparedTile { id: string; startM: number; endM: number; surfaces: PreparedSurface[]; trunks: SolidTrunk[] }

/** Consecutive race sections as the installer takes them, from the first one's start. */
export async function driveSections(first: string, last = first): Promise<PilotSection[]> {
  const at = (id: string) => RACE_SECTIONS.findIndex(s => s.leg.id === id), run = RACE_SECTIONS.slice(at(first), at(last) + 1), fromM = run[0]!.startM, sections: PilotSection[] = [];
  for (const section of run) {
    const fetcher = legWorldFetch(section.leg, raceWorldFetch()), { route, manifest, terrain } = await loadWorld(fetcher, 'hope-preview'), offsetM = section.offsetM - fromM;
    // The last section of the run is prepared to its package's own end, as the end of the race is.
    sections.push({ route, startM: section.startM - fromM, endM: section === run.at(-1) ? offsetM + route.length : section.endM - fromM, offsetM, routeSha256: manifest.route.sha256, terrainSha256: manifest.terrain!.sha256,
      fetch: fetcher, servedAt: section.leg.servedAt, grading: { waterLevelLocal: terrain.waterLevelLocal, ground: (x: number, z: number) => terrain.sampleHeight(x, z) } } as PilotSection);
  }
  matchJoinWidths(sections);
  return sections;
}

/** Prepares the tiles `pick` names, in that order; each stays installed while the next one is made, so its ground joins theirs. */
export async function prepareTiles(sections: readonly PilotSection[] | SectionSource, frame: FrameLike, pick: (tiles: readonly Readonly<NationalTileDescriptor>[]) => readonly Readonly<NationalTileDescriptor>[], road?: Pick<JoinedRoad, 'length' | 'sections'>): Promise<PreparedTile[]> {
  let surfaces: PreparedSurface[] = [], trunks: SolidTrunk[] = [];
  const solids = new Set<SurfaceMesh>(), signal = new AbortController().signal, installed: Array<{ dispose(): void }> = [], out: PreparedTile[] = [];
  const physics = { addSurface: (mesh: SurfaceMesh) => { solids.add(mesh); return {}; }, removeSurface: () => undefined,
    trees: { addTile: (_id: string, list: SolidTrunk[]) => { trunks.push(...list); }, removeTile: () => undefined } } as unknown as PhysicsWorld;
  const renderer = { useStreamedSurfaces: () => undefined, installStreamedSurface: (_id: string, kind: string, mesh: SurfaceMesh, uvs: readonly number[], anchor?: Readonly<Vec3>) => {
    surfaces.push({ kind, mesh, uvs, anchor: { ...anchor! }, solid: solids.has(mesh) }); return () => undefined;
  } };
  const parts = await WorldStreamingPilot.workshop({ ...(road ?? { length: (sections as readonly PilotSection[]).at(-1)!.endM, sections: sections as readonly PilotSection[] }), frame }, physics, renderer, sections);
  for (const tile of pick([...parts.descriptors.values()])) {
    const stage = await parts.installer.prepare(await parts.readTile(tile, signal), { frame: parts.frame, generation: 0, signal, maximumResidentBytes: Number.MAX_SAFE_INTEGER });
    surfaces = []; trunks = [];
    installed.push(stage.commit());
    out.push({ id: tile.id, startM: tile.startChainage, endM: tile.endChainage, surfaces, trunks });
  }
  for (const tile of installed) tile.dispose();
  return out;
}
