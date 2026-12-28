import {delayedCards,LateCards} from './tile-workshop-late';
import {Receiver,type Packet} from './tile-workshop-stream';
import {attach,type Slice} from './tile-workshop-pieces';
import {cacheKey,recall,remember} from './tile-workshop-cache';
import {Pair} from './tile-workshop-pool';
import {pack4,groundTier} from '../trials/pack-4';
import {trials} from '../trials/pack-3';
import {events} from '../diagnostics/events';
/**
 * Prepares road tiles in a Web Worker: download, checks, decoding, earthworks, buildings, signs, trees and the
 * render buffers, so none of it holds up a frame. The worker (tile-workshop-host.ts) runs the very same installer
 * code as the page and sends back what it would have installed; the page then only creates colliders and buffers,
 * a few milliseconds at a time (world-streaming-pilot.ts, stageTile).
 *
 * The page can always do the work itself: every answer may be null (no worker, not ready yet, or it broke), which
 * means "do it here".
 */
import type { PreparedRoadMarkings } from '../render/pavement-paint';
import type { MarkingLine } from '../render/road-markings';
import type { SurfaceMesh } from '../render/world';
import type { Vec3 } from '../world/geodesy';
import type { NationalTileData } from '../world/national-data';
import type { SolidTrunk } from './tree-colliders';

/** One surface of a prepared tile, as the installer would have given it to the physics world and the renderer. */
export interface WorkshopSurface { kind: string; mesh: SurfaceMesh; uvs: readonly number[]; anchor: Vec3; solid: boolean }
export interface WorkshopTile { timings?:Record<string,number>; surfaces: WorkshopSurface[]; trunks: SolidTrunk[]; /** The road's paint, when the request planned it. */ roadMarkings?: PreparedRoadMarkings }

/** The main line's lines over a tile, planned by the page in route coordinates and laid on the tile's pavement by the worker (render/pavement-paint.ts). */
export interface PlannedPaint { interval: readonly [number, number]; lines: readonly MarkingLine[] }

export type WorkshopRequest =
  | { type: 'open'; lengthM: number; pack3?:typeof trials; pack4?:typeof pack4 }
  | { type: 'read' | 'prepare'; id: number; tileId: string; paint?: PlannedPaint; detail?:number }
  /** A tile the page prepared itself: the worker makes it too, for the ground of the tiles beside it. No answer. */
  | { type: 'stand'; id: number; tileId: string }
  /** Stop caring about a request: a tile it prepared, or is preparing, is let go. */
  | { type: 'release'; id: number };
export type WorkshopReply =
  | { type: 'ready' }
  | { type: 'broken'; message: string }
  | {type:'near';id:number;tile:WorkshopTile}
  | {type:'block';id:number;packet:Packet}
  | {type:'header';id:number;header:unknown;index:number}
  | {type:'slice';id:number;index:number;slice:Slice}
  | {type:'piece';id:number;surface:WorkshopSurface}
  | { type: 'done'; id: number; tile: NationalTileData | WorkshopTile }
  | { type: 'failed'; id: number; name: string; message: string };

/** The part of Worker used here (tests join client and host directly). */
export interface WorkshopPort {
  postMessage(message: WorkshopRequest): void;
  onmessage: ((event: MessageEvent<WorkshopReply>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  terminate(): void;
}
interface Waiting { progress():void; settle(reply: WorkshopReply | null): void }

/** A worker that has not answered a request for this long is given up. */
const SILENT_MS = 30_000;

export class TileWorkshop {
  private readonly streaming=new Map<number,WorkshopSurface[]>();
  private endStream(id:number){this.streaming.delete(id);this.receivers.delete(id);}
  private readonly receivers=new Map<number,Receiver>();
  private readonly partial=new Map<number,WorkshopSurface[]>();
  readonly timings:Record<string,number>={};
  private state: 'opening' | 'ready' | 'broken' = 'opening';
  private readonly waiting = new Map<number, Waiting>();
  private nextId = 1;
  /** Tiles the page prepared itself, by the request that told the worker. */
  private readonly standing = new Map<string, number>();
  readonly counts = { read: 0, prepared: 0, here: 0 };
  constructor(private readonly port: WorkshopPort, private readonly lengthM: number) {
    port.onmessage = event => {
      const reply = event.data;
      if(reply.type==='near'){
        const list=this.partial.get(reply.id);
        if(!list||!this.waiting.has(reply.id))return;
        for(const s of list)if(s.kind==='terrain')delayedCards.set(s.mesh,new LateCards());
        this.streaming.set(reply.id,list);
        reply.tile.surfaces=list;
        Object.assign(this.timings,reply.tile.timings);
        this.waiting.get(reply.id)?.settle({type:'done',id:reply.id,tile:reply.tile});
        return;
      }
      if((reply.type==='done'||reply.type==='failed')&&this.streaming.has(reply.id)){
        if(reply.type==='done'&&'surfaces' in reply.tile)Object.assign(this.timings,reply.tile.timings);
        this.endStream(reply.id);return;
      }
      if(reply.type==='block'||reply.type==='header'||reply.type==='slice'||reply.type==='piece')
        this.waiting.get(reply.id)?.progress();
      if(reply.type==='block'||reply.type==='header'){
        if(!this.waiting.has(reply.id)&&!this.streaming.has(reply.id))return;
        const reader=this.receivers.get(reply.id)??new Receiver();
        this.receivers.set(reply.id,reader);
        if(reply.type==='block')reader.append(reply.packet);
        else{
          const late=this.streaming.get(reply.id);
          if(late){
            const slice=reader.finish<Slice>(reply.header);
            if(slice.kind==='cards')for(const part of slice.items)delayedCards.get(late[reply.index].mesh)?.push(part);
            return;
          }
          const list=this.partial.get(reply.id)??[];
          if(reply.index<0)list.push(reader.finish<WorkshopSurface>(reply.header));
          else attach(list[reply.index],reader.finish<Slice>(reply.header));
          this.partial.set(reply.id,list);
        }
        return;
      }
      if(reply.type==='slice'){
        const feed=this.streaming.get(reply.id)?.[reply.index];
        if(feed&&reply.slice.kind==='cards'){
          for(const part of reply.slice.items)delayedCards.get(feed.mesh)?.push(part);
          return;
        }
        const target=this.partial.get(reply.id)?.[reply.index];
        if(target)attach(target,reply.slice);
        return;
      }
      if(reply.type==='piece'){
        if(!this.waiting.has(reply.id))return;
        const list=this.partial.get(reply.id)??[];
        list.push(reply.surface);this.partial.set(reply.id,list);return;
      }
      if(reply.type==='done'&&'surfaces' in reply.tile){
        const list=this.partial.get(reply.id);
        if(list)reply.tile.surfaces=list.concat((reply.tile as WorkshopTile).surfaces);
        Object.assign(this.timings,reply.tile.timings);
      }
      if (reply.type === 'ready') { if (this.state === 'opening') this.state = 'ready'; } else if (reply.type === 'broken') this.fail(reply.message);
      else this.waiting.get(reply.id)?.settle(reply);
    };
    port.onerror = event => { this.fail(event.message || 'The worker stopped'); };
    port.postMessage({ type: 'open', lengthM, pack3:trials, pack4 });
  }
  /** Null where workers are unavailable or the device has little memory to spare for a second copy of the road data. */
  static start(lengthM: number): TileWorkshop | null {
    const memoryGb = typeof navigator === 'undefined' ? undefined : (navigator as { deviceMemory?: number }).deviceMemory;
    if (typeof Worker === 'undefined' || (memoryGb !== undefined && memoryGb < 3)) return null;
    try {
      const spawn=()=>new Worker(new URL('./tile-workshop.worker.ts', import.meta.url), { type: 'module', name: 'road tiles' }) as unknown as WorkshopPort;
      const first=spawn();
      if(pack4.tiles==='a'){try{return new TileWorkshop(new Pair([first,spawn()]),lengthM);}catch{first.terminate();throw new Error('Worker pair unavailable');}}
      return new TileWorkshop(first,lengthM);
    } catch (error) { console.warn('Road tiles are prepared on the page: no worker', error); return null; }
  }
  get ready(): boolean { return this.state === 'ready'; }
  get diagnostics() { return { state: this.state, waiting: this.waiting.size, ...this.counts }; }

  /** The tile's checked data without its raw surfaces, or null to read it on the page. */
  async read(tileId: string, signal: AbortSignal): Promise<NationalTileData | null> {
    const reply = await this.ask('read', tileId, signal);
    if (reply?.type !== 'done') return null;
    this.counts.read++;
    return reply.tile as NationalTileData;
  }
  /** The tile's finished surfaces, or null to prepare it on the page. Call `release` once when the tile goes. */
  async prepare(tileId: string, signal: AbortSignal, paint?: PlannedPaint,revision=""): Promise<(WorkshopTile & { release(): void }) | null> {
    const key=pack4.tiles==='c'?cacheKey(tileId,this.lengthM,paint,revision):undefined;
    if(key){
      const began=performance.now(),hit=await recall(key);
      this.timings.cache=performance.now()-began;
      signal.throwIfAborted();
      if(hit&&!signal.aborted&&this.ready){
        this.stand(tileId);
        return {...hit,release:()=>this.leave(tileId)};
      }
    }
    const reply = await this.ask('prepare', tileId, signal, paint).catch((error: unknown) => {
      if (signal.aborted) throw error;
      console.warn(`Tile ${tileId} could not be prepared in the worker; the page prepares it`, error);
      return null;
    });
    if (reply?.type !== 'done') { this.counts.here++; return null; }
    if(key)void remember(key,reply.tile as WorkshopTile);
    this.counts.prepared++;
    const { id } = reply;
    return { ...(reply.tile as WorkshopTile), release: () => { this.endStream(id);if (this.state === 'ready') this.port.postMessage({ type: 'release', id }); } };
  }
  /** The page prepared this tile itself. Its ground is a neighbour the worker's next tiles have to meet. */
  stand(tileId: string): void {
    if (this.state === 'broken' || this.standing.has(tileId)) return;
    const id = this.nextId++;
    this.standing.set(tileId, id);
    this.port.postMessage({ type: 'stand', id, tileId });
  }
  /** A tile given to `stand` has gone. */
  leave(tileId: string): void {
    const id = this.standing.get(tileId);
    if (id === undefined) return;
    this.standing.delete(tileId);
    if (this.state !== 'broken') this.port.postMessage({ type: 'release', id });
  }
  private ask(type: 'read' | 'prepare', tileId: string, signal: AbortSignal, paint?: PlannedPaint): Promise<WorkshopReply | null> {
    if (signal.aborted) return Promise.reject(new DOMException('Tile preparation cancelled', 'AbortError'));
    if (this.state !== 'ready') return Promise.resolve(null);
    const id = this.nextId++;
    const started=performance.now();
    events.record?.(type,tileId);
    return new Promise((resolve, reject) => {
      const finish = () => { clearTimeout(timer); signal.removeEventListener('abort', cancel); this.waiting.delete(id);this.partial.delete(id);this.receivers.delete(id); };
      const cancel = () => {
        finish();
        this.port.postMessage({ type: 'release', id });
        reject(new DOMException('Tile preparation cancelled', 'AbortError'));
      };
      let last=started;
      const check=()=>{
        const remaining=SILENT_MS-(performance.now()-last);
        if(remaining>0)timer=setTimeout(check,remaining);
        else this.fail(`no answer for ${SILENT_MS/1000} s`);
      };
      let timer=setTimeout(check,SILENT_MS);
      signal.addEventListener('abort', cancel, { once: true });
      this.waiting.set(id, { progress:()=>{last=performance.now();},settle: reply => {
        finish();
        events.record?.(reply?.type==='done'?'loaded':'failed',[tileId,performance.now()-started]);
        if (reply?.type === 'failed') {
          // Keep the kind of failure: the coordinator repeats a download that failed for a passing reason.
          reject(reply.name === 'TypeError' ? new TypeError(reply.message) : reply.name === 'Error' ? new Error(reply.message) : new DOMException(reply.message, reply.name));
        } else resolve(reply);
      } });
      this.port.postMessage({ type, id, tileId, detail:groundTier(), ...(paint ? { paint } : {}) });
    });
  }
  private fail(message: string): void {
    if (this.state === 'broken') return;
    this.state = 'broken';
    console.warn(`The road tile worker stopped (${message}); tiles are prepared on the page`);
    this.streaming.clear();this.receivers.clear();this.port.terminate();
    for (const entry of [...this.waiting.values()]) entry.settle(null);
  }
  dispose(): void {
    if (this.state === 'broken') return;
    this.state = 'broken';
    this.streaming.clear();this.receivers.clear();this.port.terminate();
    for (const entry of [...this.waiting.values()]) entry.settle(null);
  }
}
