import {distantPasses,uploads,type DistantPass} from './tile-workshop-distance';
import {slices,type Slice} from './tile-workshop-pieces';
import {encodePacket} from './tile-workshop-stream';
import {TileTimer,tileClocks} from './tile-workshop-timing';
import {pack4,setGroundTier} from '../trials/pack-4';
import {trials} from '../trials/pack-3';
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
      if(request.pack3)Object.assign(trials,request.pack3);
      if(request.pack4)Object.assign(pack4,request.pack4);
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
      this.prepared.delete(request.id);
      installed?.dispose();
      return;
    }
    const { id, tileId } = request, controller = new AbortController();
    this.running.set(id, controller);
    // Serialize joins and collision commits only. A released tile can finish
    // sending its decorative batches while the next install is in progress.
    let release!:()=>void;
    const committed=new Promise<void>(resolve=>{release=resolve;});
    const work = request.type === 'read' ? this.read(tileId, controller.signal).then(tile => { const { pilotSurfaces: _raw, ...light } = tile; return light as NationalTileData; })
      : this.queue.then(() => {setGroundTier(request.detail??2);return this.prepare(id, tileId, controller.signal,release,request.paint);}).finally(release);
    if(request.type==='prepare')this.queue=committed;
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
  private async install(id: number, tileId: string, signal: AbortSignal,timer?:TileTimer) {
    const parts = await this.opened!;
    const abandon = () => { if (signal.aborted) throw new DOMException('Tile preparation cancelled', 'AbortError'); };
    abandon();
    const tile = this.tiles.get(tileId) ?? await this.read(tileId, signal);
    timer?.mark("read");
    const stage = await parts.installer.prepare(tile, { frame: parts.frame, generation: 0, signal, maximumResidentBytes: Number.MAX_SAFE_INTEGER });
    timer?.mark("geometry");
    const capture = this.capture = { surfaces: [] as WorkshopSurface[], solids: new Set<SurfaceMesh>(), trunks: [] as SolidTrunk[] };
    let installed: NationalInstalledTile;
    try { installed = stage.commit(); } catch (error) { stage.discard(); throw error; } finally { this.capture = null; }
    this.tiles.delete(tileId);
    if (signal.aborted) { installed.dispose(); abandon(); }
    this.prepared.set(id, installed);
    return capture;
  }
  private async prepare(id: number, tileId: string, signal: AbortSignal, release:()=>void, paint?: PlannedPaint): Promise<WorkshopTile> {
    const timer=new TileTimer();
    tileClocks.set(signal,timer);
    const capture = await this.install(id, tileId, signal,timer).finally(()=>tileClocks.delete(signal));
    timer.mark('commit');
    const facades = capture.surfaces.some(surface => 'facades' in surface.mesh);
    // Copies go to the page: the arrays kept here may still be read by the next tile's joins.
    const surfaces:WorkshopSurface[]=[];
    let index=0,bytes=0;
    const send=async(value:WorkshopSurface|Slice,position:number)=>{
      const {blocks,header}=encodePacket(value);
      for(const packet of blocks()){
        if(signal.aborted)throw new DOMException('Cancelled','AbortError');
        bytes+=packet.bytes.byteLength;
        this.post({type:'block',id,packet},[packet.bytes.buffer as ArrayBuffer]);
        if(bytes>=256*1024){bytes=0;await new Promise<void>(r=>setTimeout(r,0));}
      }
      this.post({type:'header',id,header,index:position},[]);
    };
    const split=pack4.tiles==='b';
    const delayed:{index:number;work:DistantPass}[]=[];
    const later:{index:number;slice:Slice}[]=[];
    for(let pass=0;pass<(split?2:1);pass++){
      for(const original of capture.surfaces){
        if(split&&Number(!original.solid)!==pass)continue;
        if(signal.aborted)throw new DOMException('Cancelled','AbortError');
        const surface=structuredClone(original);
        if(!facades||(surface.kind!=='building'&&surface.kind!=='roof'))prepareRenderBuffers(surface);
        if(split){
          surface.mesh.cardBytes=surface.mesh.cards?.reduce((sum,p)=>sum+p.positions.byteLength+p.shape.byteLength+p.kind.byteLength+p.indices.byteLength,0);
          const work=distantPasses.get(original.mesh.positions);
          if(work){
            delayed.push({index,work});
            distantPasses.delete(original.mesh.positions);
            surface.mesh.cardBytes=(surface.mesh.cardBytes??0)+farReserve;
          }
          const parts=Array.from(slices(surface.mesh));
          await send(surface,-1);
          for(const slice of parts){
            if(slice.kind!=='cards'){await send(slice,index);continue;}
            const near=slice.items.filter(p=>!p.key.endsWith('/far'));
            if(near.length)await send({kind:'cards',items:near},index);
            for(const part of slice.items)if(part.key.endsWith('/far'))later.push({index,slice:{kind:'cards',items:[part]}});
          }
          index++;
        }else surfaces.push(surface);
        timer.mark('buffers/'+original.kind);
      }
    }
    timer.mark('render transfer');
    const road = capture.surfaces.find(surface => surface.kind === 'road'), interval = road?.mesh.interval;
    const roadMarkings = road && paint && interval?.[0] === paint.interval[0] && interval[1] === paint.interval[1] ? laidPaint(paint.lines.map(line => movedTo(line, road.anchor)), road.mesh) : undefined;
    timer.mark("paint");
    const tile={timings:timer.times,surfaces,trunks:capture.trunks,...(roadMarkings?{roadMarkings}:{})};
    if(!later.length&&!delayed.length)return tile;
    this.post({type:'near',id,tile},[...buffersOf(tile)]);
    release();
    for(const {index,work} of delayed){
      await new Promise<void>(resolve=>setTimeout(resolve,0));
      let left=farReserve;
      for await(const part of work.stream(signal))for(const chunk of uploads(part)){
        const size=chunk.indices.byteLength+chunk.positions.byteLength+chunk.shape.byteLength+chunk.kind.byteLength;
        if(size>left)break;
        left-=size;
        signal.throwIfAborted();
        // This pass owns its buffers exclusively. Transfer them once.
        this.post({type:'slice',id,index,slice:{kind:'cards',items:[chunk]}},[...buffersOf(chunk)]);
        bytes+=size;
        if(bytes>=256*1024){bytes=0;await new Promise<void>(resolve=>setTimeout(resolve,0));}
      }
      timer.mark('cards/far');
    }
    for(const {index,slice} of later)await send(slice,index);
    timer.mark('distant transfer');
    return {timings:timer.times,surfaces:[],trunks:[]};
  }
}

const farReserve=4*1024*1024;
