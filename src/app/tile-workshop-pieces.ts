import type {RenderPartition} from '../render/mesh-geometry';
import type {WorkshopSurface} from './tile-workshop';
import type {SurfaceMesh} from '../render/world';

export type Slice =
  | {kind:'surface';items:RenderPartition[]}
  | {kind:'cover';material:string;items:RenderPartition[]}
  | {kind:'facades';items:NonNullable<SurfaceMesh['facades']>}
  | {kind:'cards';items:NonNullable<SurfaceMesh['cards']>};

/** Detach independent renderer batches before transferring the collision body.
 * Preserve the original surface order and the renderer's partition keys. */
export function* slices(mesh:SurfaceMesh):Generator<Slice>{
  const {prepared,facades,cards}=mesh;
  if(prepared?.surface){
    mesh.prepared={surface:[]};
    for(const item of prepared.surface)yield {kind:'surface',items:[item]};
  }
  if(prepared?.cover){
    mesh.prepared={cover:Object.fromEntries(Object.keys(prepared.cover).map(k=>[k,[]]))};
    for(const [material,parts] of Object.entries(prepared.cover))
      for(const part of parts)yield {kind:'cover',material,items:[part]};
  }
  if(facades){
    mesh.facades=[];
    for(let i=0;i<facades.length;i+=4)yield {kind:'facades',items:facades.slice(i,i+4)};
  }
  if(cards){
    mesh.cards=[];
    for(let i=0;i<cards.length;i+=8)yield {kind:'cards',items:cards.slice(i,i+8)};
  }
}
export function attach(surface:WorkshopSurface,slice:Slice){
  const m=surface.mesh;
  switch(slice.kind){
    case 'surface':(m.prepared!.surface as RenderPartition[]).push(...slice.items);break;
    case 'cover':(m.prepared!.cover![slice.material] as RenderPartition[]).push(...slice.items);break;
    case 'facades':(m.facades as Array<typeof slice.items[number]>).push(...slice.items);break;
    case 'cards':(m.cards as Array<typeof slice.items[number]>).push(...slice.items);break;
  }
}
