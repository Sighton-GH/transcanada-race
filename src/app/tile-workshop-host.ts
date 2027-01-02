import {trials as pack3} from '../trials/pack-3';
import {setGroundTier} from '../world/ground-tier';
import { buffersOf, parcels } from './tile-parcels';
import { TileTimer, tileClocks } from './tile-workshop-timing';
import {postBends} from '../world/roadside-damage';
/**
 * The worker's side of the tile workshop (tile-workshop.ts). It opens the same streaming installer as the page,
 * over the same packages, with a physics world and a renderer that only write down what they are given. A tile stays
 * "installed" here while the page uses it, so the next tile joins its ground to it exactly as on the page.
 */
import { RACE_FRAME_ORIGIN } from '../race/legs';
import { laidPaint } from '../render/pavement-paint';
import type { MarkingLine, Point } from '../render/road-markings';
import type { SurfaceMesh } from '../render/world';
import { LocalFrame, type Vec3 } from '../world/geodesy';
import type { NationalTileData } from '../world/national-data';
import type { NationalInstalledTile } from '../world/national-streaming';
import { loadRaceSections, RACE_ROUTE_ID } from '../world/race-world';
import type { WorldRoute } from '../world/route';
import type { PhysicsWorld } from './physics-world';
import type { PilotSection } from './race-section-tiles';
import type { PlannedPaint, WorkshopReply, WorkshopRequest, WorkshopSurface, WorkshopTile } from './tile-workshop';
import { prepareRenderBuffers } from './tile-render-buffers';
import type { SolidTrunk } from './tree-colliders';
import { WorldStreamingPilot, type WorkshopParts } from './world-streaming-pilot';

/** Read tiles kept until they are prepared; more than the page ever has under way. */
const READ_TILES_KEPT = 6;

/** Open the same checked route shells as the page. A later terrain outage must not disable the whole worker. */
async function loadSections(fetcher: typeof fetch): Promise<PilotSection[]> {
  return (await loadRaceSections(fetcher)).map(section => ({
    route: section.world.route, startM: section.startM, endM: section.endM, offsetM: section.offsetM,
    routeSha256: section.world.manifest.route.sha256, terrainSha256: section.world.manifest.terrain!.sha256,
    fetch: section.fetch, servedAt: section.leg.servedAt, terrainReady: section.terrainReady,
    get grading() { const terrain = section.world.terrain; return terrain ? { waterLevelLocal: terrain.waterLevelLocal, ground: (x: number, z: number) => terrain.sampleHeight(x, z) } : undefined; },
  }));
}
/** A line planned in route coordinates, from the tile's anchor. */
function movedTo(line: MarkingLine, { x, y, z }: Readonly<Vec3>): MarkingLine {
  const moved = (p: Point): Point => [p[0] - x, p[1] - y, p[2] - z];
  return { ...line, rows: line.rows.map(row => ({ left: moved(row.left), right: moved(row.right), v: row.v })) };
}

export class TileWorkshopHost {
  private opened: Promise<WorkshopParts> | null = null;
  private broken=false;
  private readonly tiles = new Map<string, NationalTileData>();
  private readonly prepared = new Map<number, NationalInstalledTile>();
  private readonly running = new Map<number, AbortController>();
  /** Tiles of the page's own making still to be made here. */
  private standing = 0;
  private capture: { surfaces: WorkshopSurface[]; solids: Set<SurfaceMesh>; trunks: SolidTrunk[] } | null = null;
  /** One preparation at a time, in the order asked: each joins the ground of those before it. */
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private readonly post: (reply: WorkshopReply, transfer: Transferable[]) => void, private readonly fetcher: typeof fetch = (input, init) => fetch(input, init)) {}

  private deliver(reply:WorkshopReply,transfer:Transferable[]):boolean{
    if(this.broken)return false;
    try{this.post(reply,transfer);return true;}catch(error){this.fail(error);return false;}
  }
  private fail(error:unknown):void{
    if(this.broken)return;this.broken=true;
    for(const controller of this.running.values())controller.abort();
    for(const installed of this.prepared.values()){try{installed.dispose();}catch{/* The worker is being retired. */}}
    this.prepared.clear();this.tiles.clear();
    try{this.post({type:'broken',message:String(error)},[]);}catch{/* The page also has a worker silence deadline. */}
  }
  receive(request: WorkshopRequest): void {
    if(this.broken)return;
    if (request.type === 'open') {
      if(request.pack3)Object.assign(pack3,request.pack3);
      this.opened = this.open(request.lengthM);
      // Ready once the tiles that stand on the page are known here: the next one joins its ground to theirs.
      this.opened.then(async () => { while (this.standing&&!this.broken) await this.queue; if(!this.broken)this.deliver({ type: 'ready' }, []); }).catch((error: unknown) => this.fail(error));
      return;
    }
    if (request.type === 'stand') {
      const { id, tileId } = request, controller = new AbortController();
      this.running.set(id, controller);
      this.standing++;
      // A missing standing neighbor can change a future tile's road seam. Use the page's installed neighbors instead of accepting a different worker result.
      this.queue = this.queue.then(() => this.install(id, tileId, controller.signal)).catch((error:unknown)=>{if(!controller.signal.aborted)this.fail(error);}).then(() => { this.standing--; this.running.delete(id); });
      return;
    }
    if (request.type === 'release') {
      this.running.get(request.id)?.abort();
      const installed = this.prepared.get(request.id);
      this.prepared.delete(request.id);
      installed?.dispose();
      return;
    }
    const { id, tileId } = request, controller = new AbortController();
    this.running.set(id, controller);
    const work = request.type === 'read' ? this.read(tileId, controller.signal).then(tile => { const { pilotSurfaces: _raw, ...light } = tile; return light as NationalTileData; })
      : (this.queue = this.queue.then(() => { setGroundTier(request.detail ?? 2); return this.prepare(id, tileId, controller.signal, request.paint); }));
    void Promise.resolve(work as Promise<NationalTileData | WorkshopTile>).then(tile => {
      if(!this.broken&&!controller.signal.aborted)this.deliver({ type: 'done', id, tile }, request.type === 'prepare' ? [...buffersOf(tile)] : []);
    }, (error: unknown) => {
      const abandoned=this.prepared.get(id);
      if(abandoned){this.prepared.delete(id);abandoned.dispose();}
      const known = error instanceof Error || error instanceof DOMException;
      if(!this.broken&&!controller.signal.aborted)this.deliver({ type: 'failed', id, name: known ? error.name : 'Error', message: known ? error.message : String(error) }, []);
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
    const parts = await this.opened!;signal.throwIfAborted();const descriptor = parts.descriptors.get(tileId);
    if (!descriptor) throw new Error(`Unknown road tile ${tileId}`);
    const tile = await parts.readTile(descriptor, signal);signal.throwIfAborted();
    this.tiles.delete(tileId); this.tiles.set(tileId, tile);
    for (const old of [...this.tiles.keys()].slice(0, -READ_TILES_KEPT)) this.tiles.delete(old);
    return tile;
  }
  /** Prepares a tile and keeps it as installed until its request is released; returns what it would have installed. */
  private async install(id: number, tileId: string, signal: AbortSignal, timer?: TileTimer) {
    const parts = await this.opened!;
    const abandon = () => { if (signal.aborted) throw new DOMException('Tile preparation cancelled', 'AbortError'); };
    abandon();
    const tile = this.tiles.get(tileId) ?? await this.read(tileId, signal);
    timer?.mark('read');
    const stage = await parts.installer.prepare(tile, { frame: parts.frame, generation: 0, signal, maximumResidentBytes: Number.MAX_SAFE_INTEGER });
    timer?.mark('geometry');if(signal.aborted){stage.discard();abandon();}
    const capture = this.capture = { surfaces: [] as WorkshopSurface[], solids: new Set<SurfaceMesh>(), trunks: [] as SolidTrunk[] };
    let installed: NationalInstalledTile;
    try { installed = stage.commit(); } catch (error) { stage.discard(); throw error; } finally { this.capture = null; }
    this.tiles.delete(tileId);
    if (signal.aborted) { installed.dispose(); abandon(); }
    this.prepared.set(id, installed);
    return capture;
  }
  private async prepare(id: number, tileId: string, signal: AbortSignal, paint?: PlannedPaint): Promise<WorkshopTile> {
    const timer = new TileTimer(); tileClocks.set(signal, timer);
    const capture = await this.install(id, tileId, signal, timer).finally(() => { tileClocks.delete(signal); }); timer.mark('commit');
    const facades = capture.surfaces.some(surface => 'facades' in surface.mesh);
    const road = capture.surfaces.find(surface => surface.kind === 'road'), interval = road?.mesh.interval;
    const roadMarkings = road && paint && interval?.[0] === paint.interval[0] && interval[1] === paint.interval[1] ? laidPaint(paint.lines.map(line => movedTo(line, road.anchor)), road.mesh) : undefined;
    timer.mark('paint');
    // Copies go to the page: the arrays kept here may still be read by the next tile's joins. Each part goes on its own (tile-parcels.ts).
    for (const [index, original] of capture.surfaces.entries()) {
      const surface = structuredClone(original);
      if (!facades || (surface.kind !== 'building' && surface.kind !== 'roof')) prepareRenderBuffers(surface);
      for (const [parcel, buffers] of parcels(surface, index)) if(!this.deliver({ type: 'part', id, parcel }, [...buffers]))throw new DOMException('Tile delivery cancelled','AbortError');
      timer.mark(`buffers/${surface.kind}`);
    }
    return { timings: timer.times, surfaces: [], trunks: capture.trunks, ...(roadMarkings ? { roadMarkings } : {}) };
  }
}
