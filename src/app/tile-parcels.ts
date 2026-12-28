import type {RenderPartition} from '../render/mesh-geometry';
import {SharedTopology} from './tile-workshop-share';
import {pack7} from '../trials/pack-7';
const topology=new SharedTopology();
import {expandPart,visitParts} from './tile-workshop-codec';
import type { WorkshopSurface } from './tile-workshop';

/**
 * A prepared tile on its way from the worker to the page. The browser unpacks a message in one go, between two frames, and a
 * plain list costs it far more than a typed array does: a tile of Vancouver in one message held the picture for 30 ms.
 * So every part of a surface is a message of its own, and long plain lists of numbers travel as typed arrays.
 */
export interface Parcel {
  visual?:{cover?:string;part:RenderPartition};
  /** Which surface of the tile. */
  readonly surface: number;
  /** The surface itself without its parts: comes first. */
  readonly bare?: WorkshopSurface;
  /** Its texture coordinates ('uvs') and parts of its mesh ('mesh.…'). Parts that lie in the same memory come together. */
  readonly parts?: Record<string, unknown>;
  /** Those that were plain lists. */
  readonly lists?: readonly string[];
}
/** Shorter lists are not worth a second copy. */
const LONG_LIST = 512;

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

export function* parcels({ mesh, uvs, ...rest }: WorkshopSurface, surface: number): Generator<readonly [Parcel, Set<ArrayBuffer>]> {
  yield [{ surface, bare: { ...rest, uvs: [], mesh: {} as WorkshopSurface['mesh'] } }, new Set()];
  if(pack7.parcels==='d'&&mesh.prepared){
    const prepared=mesh.prepared;
    for(const part of prepared.surface??[])yield [{surface,visual:{part}},buffersOf(part)];
    for(const [cover,parts] of Object.entries(prepared.cover??{}))
      for(const part of parts)yield [{surface,visual:{part,cover}},buffersOf(part)];
    mesh={...mesh,prepared:undefined};
  }
  const groups: { parts: Record<string, unknown>; lists: string[]; buffers: Set<ArrayBuffer> }[] = [];
  for (const [part, value] of [['uvs', uvs] as const, ...Object.entries(mesh).map(([key, own]) => [`mesh.${key}`, own] as const)]) {
    if (value === undefined) continue;
    const list = Array.isArray(value) && value.length >= LONG_LIST && typeof value[0] === 'number', sent: unknown = list ? Float64Array.from(value as number[]) : value;
    const group: (typeof groups)[number] = { parts: { [part]: sent }, lists: list ? [part] : [], buffers: buffersOf(sent) };
    for (let k = groups.length; k--;) if ([...groups[k]!.buffers].some(buffer => group.buffers.has(buffer))) {
      const [other] = groups.splice(k, 1);
      Object.assign(group.parts, other!.parts); group.lists.push(...other!.lists); for (const buffer of other!.buffers) group.buffers.add(buffer);
    }
    groups.push(group);
  }
  for (const { parts, lists, buffers } of groups) yield [{ surface, parts, ...(lists.length ? { lists } : {}) }, buffers];
}
/** Puts the parts back where they were, each as the kind of list it was. */
export function unpack(tile: WorkshopSurface[], { surface, bare, parts, lists, visual }: Parcel): void {
  if (bare) tile[surface] = bare;
  const own = tile[surface]; if(!own)return;
  if(visual){
    const {part,cover}=visual;
    expandPart(part);
    topology.share(part);
    const data=(own.mesh.prepared??={}) as {surface?:RenderPartition[];cover?:Record<string,RenderPartition[]>};
    if(cover===undefined)(data.surface??=[]).push(part);
    else ((data.cover??=Object.create(null))[cover]??=[]).push(part);
    return;
  }
  if(!parts)return;
  for (const [part, value] of Object.entries(parts)) {
    let put = value;
    if(part==="mesh.prepared"&&value)visitParts(value as Parameters<typeof visitParts>[0],expandPart);
    if (lists?.includes(part)) { const from = value as Float64Array, list = new Array<number>(from.length); for (let i = 0; i < list.length; i++) list[i] = from[i]!; put = list; }
    if (part === 'uvs') own.uvs = put as number[]; else (own.mesh as unknown as Record<string, unknown>)[part.slice(5)] = put;
  }
}
