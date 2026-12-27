import {trials as pack3} from '../trials/pack-3';
import {trials as pack2} from '../trials/pack-2';
import {SkyGrid} from '../render/openness'
import {postBends} from '../world/roadside-damage';
/**
 * The worker's side of the tile workshop (tile-workshop.ts). It opens the same streaming installer as the page,
 * over the same packages, with a physics world and a renderer that only write down what they are given. A tile stays
 * "installed" here while the page uses it, so the next tile joins its ground to it exactly as on the page.
 */
import { RACE_FRAME_ORIGIN, RACE_SECTIONS, legWorldFetch } from '../race/legs';
import { laidPaint } from '../render/pavement-paint';
import type { MarkingLine, Point } from '../render/road-markings';
import type { SurfaceMesh } from '../render/world';
import { LocalFrame, type Vec3 } from '../world/geodesy';
import { loadWorld } from '../world/load-world';
import type { NationalTileData } from '../world/national-data';
import type { NationalInstalledTile } from '../world/national-streaming';
import { matchJoinWidths, RACE_ROUTE_ID } from '../world/race-world';
import type { WorldRoute } from '../world/route';
import type { PhysicsWorld } from './physics-world';
import type { PilotSection } from './race-section-tiles';
import {solidPart,surfacePieces} from './surface-pieces'
import type { PlannedPaint, WorkshopReply, WorkshopRequest, WorkshopSurface, WorkshopTile } from './tile-workshop';
import { prepareRenderBuffers } from './tile-render-buffers';
import type { SolidTrunk } from './tree-colliders';
import { WorldStreamingPilot, type WorkshopParts } from './world-streaming-pilot';

/** Read tiles kept until they are prepared; more than the page ever has under way. */
const READ_TILES_KEPT = 6;

/** Every section's package, one after another; only what tile preparation reads is kept. */
async function loadSections(fetcher: typeof fetch): Promise<PilotSection[]> {
  const sections: PilotSection[] = [];
  for (const section of RACE_SECTIONS) {
    const read = legWorldFetch(section.leg, fetcher), { route, manifest, terrain } = await loadWorld(read, 'hope-preview');
    sections.push({ route, startM: section.startM, endM: section.endM, offsetM: section.offsetM, routeSha256: manifest.route.sha256, terrainSha256: manifest.terrain!.sha256,
      fetch: read, servedAt: section.leg.servedAt, grading: { waterLevelLocal: terrain.waterLevelLocal, ground: (x: number, z: number) => terrain.sampleHeight(x, z) } } as PilotSection);
  }
  matchJoinWidths(sections);
  return sections;
}
/** The buffers of a prepared tile that are handed over rather than copied, each once. */
export function buffersOf(value: unknown, found = new Set<ArrayBuffer>(), seen = new Set<object>()): Set<ArrayBuffer> {
  if (!value || typeof value !== 'object' || seen.has(value)) return found;
  seen.add(value);
  if (ArrayBuffer.isView(value)) { if (value.buffer instanceof ArrayBuffer) found.add(value.buffer); } else if (Array.isArray(value)) {
    // Long plain lists are numbers.
    if (value.length && typeof value[0] === 'object') for (const item of value) buffersOf(item, found, seen);
  } else for (const item of Object.values(value)) buffersOf(item, found, seen);
  return found;
}

/** A line planned in route coordinates, from the tile's anchor. */
function movedTo(line: MarkingLine, { x, y, z }: Readonly<Vec3>): MarkingLine {
  const moved = (p: Point): Point => [p[0] - x, p[1] - y, p[2] - z];
  return { ...line, rows: line.rows.map(row => ({ left: moved(row.left), right: moved(row.right), v: row.v })) };
}

export class TileWorkshopHost {
  private readonly horizons=new Map<number,{lo:number;hi:number;grid:SkyGrid}>()
  private opened: Promise<WorkshopParts> | null = null;
  private readonly tiles = new Map<string, NationalTileData>();
  private readonly prepared = new Map<number, NationalInstalledTile>();
  private readonly running = new Map<number, AbortController>();
  /** Tiles of the page's own making still to be made here. */
  private standing = 0;
  private capture: { surfaces: WorkshopSurface[]; solids: Set<SurfaceMesh>; trunks: SolidTrunk[] } | null = null;
  /** One preparation at a time, in the order asked: each joins the ground of those before it. */
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private readonly post: (reply: WorkshopReply, transfer: Transferable[]) => void, private readonly fetcher: typeof fetch = (input, init) => fetch(input, init)) {}

  receive(request: WorkshopRequest): void {
    if (request.type === 'open') {
      if(request.pack2)Object.assign(pack2,request.pack2);
      if(request.pack3)Object.assign(pack3,request.pack3);
      this.horizons.clear()
      this.opened = this.open(request.lengthM);
      // Ready once the tiles that stand on the page are known here: the next one joins its ground to theirs.
      this.opened.then(async () => { while (this.standing) await this.queue; this.post({ type: 'ready' }, []); }).catch((error: unknown) => { this.post({ type: 'broken', message: String(error) }, []); });
      return;
    }
    if (request.type === 'stand') {
      const { id, tileId } = request, controller = new AbortController();
      this.running.set(id, controller);
      this.standing++;
      // Without it the next tile meets the ground beside it less exactly; nothing else depends on it.
      this.queue = this.queue.then(() => this.install(id, tileId, controller.signal)).catch(() => undefined).then(() => { this.standing--; this.running.delete(id); });
      return;
    }
    if (request.type === 'release') {
      this.running.get(request.id)?.abort();
      const installed = this.prepared.get(request.id);
      this.horizons.delete(request.id)
      this.prepared.delete(request.id);
      installed?.dispose();
      return;
    }
    const { id, tileId } = request, controller = new AbortController();
    this.running.set(id, controller);
    const work = request.type === 'read' ? this.read(tileId, controller.signal).then(tile => { const { pilotSurfaces: _raw, ...light } = tile; return light as NationalTileData; })
      : (this.queue = this.queue.then(() => this.prepare(id, tileId, controller.signal, request.paint, request.type==="prepare" && request.split,request.light,request.trees,request.chunks)));
    void Promise.resolve(work as Promise<NationalTileData | WorkshopTile>).then(tile => {
      this.post({ type: 'done', id, tile }, request.type === 'prepare' ? [...buffersOf(tile)] : []);
    }, (error: unknown) => {
      const known = error instanceof Error || error instanceof DOMException;
      this.post({ type: 'failed', id, name: known ? error.name : 'Error', message: known ? error.message : String(error) }, []);
    }).finally(() => { this.running.delete(id); });
    this.queue = this.queue.catch(() => undefined);
  }

  private async open(lengthM: number): Promise<WorkshopParts> {
    const sections = await loadSections(this.fetcher);
    // The joined route itself is not needed here (each tile is prepared in its own package), only its size and frame.
    const route = { id: RACE_ROUTE_ID, length: lengthM, frame: new LocalFrame(RACE_FRAME_ORIGIN), sections, data: {}, points: [] } as unknown as WorldRoute;
    const physics = {
      addSurface: (mesh: SurfaceMesh) => { this.capture?.solids.add(mesh); return {}; }, removeSurface: () => undefined,
      // The page rebuilds post callbacks from the transferred vertex ranges.
      trees: { addTile: (_id: string, trunks: SolidTrunk[]) => { this.capture?.trunks.push(...trunks.filter(t => !postBends.has(t))); }, removeTile: () => undefined },
    } as unknown as PhysicsWorld;
    const renderer = {
      useStreamedSurfaces: () => undefined,
      installStreamedSurface: (_id: string, kind: string, mesh: SurfaceMesh, uvs: readonly number[], anchor?: Readonly<Vec3>) => {
        this.capture?.surfaces.push({ kind, mesh, uvs, anchor: { x: anchor?.x ?? 0, y: anchor?.y ?? 0, z: anchor?.z ?? 0 }, solid: this.capture.solids.has(mesh) });
        return () => undefined;
      },
    };
    return WorldStreamingPilot.workshop(route, physics, renderer, sections);
  }
  private async read(tileId: string, signal: AbortSignal): Promise<NationalTileData> {
    const parts = await this.opened!, descriptor = parts.descriptors.get(tileId);
    if (!descriptor) throw new Error(`Unknown road tile ${tileId}`);
    const tile = await parts.readTile(descriptor, signal);
    this.tiles.delete(tileId); this.tiles.set(tileId, tile);
    for (const old of [...this.tiles.keys()].slice(0, -READ_TILES_KEPT)) this.tiles.delete(old);
    return tile;
  }
  /** Prepares a tile and keeps it as installed until its request is released; returns what it would have installed. */
  private async install(id: number, tileId: string, signal: AbortSignal) {
    const parts = await this.opened!;
    const abandon = () => { if (signal.aborted) throw new DOMException('Tile preparation cancelled', 'AbortError'); };
    abandon();
    const tile = this.tiles.get(tileId) ?? await this.read(tileId, signal);
    const stage = await parts.installer.prepare(tile, { frame: parts.frame, generation: 0, signal, maximumResidentBytes: Number.MAX_SAFE_INTEGER });
    const capture = this.capture = { surfaces: [] as WorkshopSurface[], solids: new Set<SurfaceMesh>(), trunks: [] as SolidTrunk[] };
    let installed: NationalInstalledTile;
    try { installed = stage.commit(); } catch (error) { stage.discard(); throw error; } finally { this.capture = null; }
    this.tiles.delete(tileId);
    if (signal.aborted) { installed.dispose(); abandon(); }
    this.prepared.set(id, installed);
    return capture;
  }
  private async prepare(id: number, tileId: string, signal: AbortSignal, paint?: PlannedPaint, split=false,light?:'a'|'b'|'c',trees=false,chunks=false): Promise<WorkshopTile> {
    const capture = await this.install(id, tileId, signal);
    const facades = capture.surfaces.some(surface => 'facades' in surface.mesh);
    // Copies go to the page: the arrays kept here may still be read by the next tile's joins.
    const surfaces = capture.surfaces.map(surface => structuredClone(surface));
    const grid=light==='b'?new SkyGrid():undefined
    if(grid)for(const surface of surfaces){
      if(/^(terrain|road|structure|building|roof|bridge|wall)/.test(surface.kind))grid.surface(surface.mesh.positions,surface.mesh.indices,surface.anchor)
    }
    const extent=surfaces.find(s=>s.kind==='road')?.mesh.interval??surfaces.find(s=>s.kind==='terrain')?.mesh.interval
    if(grid&&extent)for(const previous of this.horizons.values()){
      if(Math.abs(previous.hi-extent[0])<1||Math.abs(previous.lo-extent[1])<1)grid.join(previous.grid)
    }
    for (const surface of surfaces) if (!facades || (surface.kind !== 'building' && surface.kind !== 'roof')) prepareRenderBuffers(surface,light,trees,grid,chunks);
    grid?.detach()
    if(grid&&extent&&!signal.aborted){
      this.horizons.set(id,{lo:extent[0],hi:extent[1],grid})
      if(this.horizons.size>4)this.horizons.delete(this.horizons.keys().next().value!)
    }
    if(split) for(const surface of surfaces) if(surface.solid){
      const solid=solidPart(surface.mesh,surface.uvs)
      surface.pieces=solid ? Array.from(surfacePieces(solid,900)) : []
    }
    const road = capture.surfaces.find(surface => surface.kind === 'road'), interval = road?.mesh.interval;
    const roadMarkings = road && paint && interval?.[0] === paint.interval[0] && interval[1] === paint.interval[1] ? laidPaint(paint.lines.map(line => movedTo(line, road.anchor)), road.mesh) : undefined;
    return { surfaces, trunks: capture.trunks, ...(roadMarkings ? { roadMarkings } : {}) };
  }
}
