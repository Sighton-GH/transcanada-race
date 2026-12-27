import {uploadChunks} from '../render/upload-chunks'
/** Render buffers of a prepared surface, built off the page and uploaded as they are (render/world.ts). */
import {Canopy} from '../render/canopy'
import {bakeSky,type SkyGrid} from '../render/openness'
import { groundNormals, packPartition, partitionStreamedSurface } from '../render/mesh-geometry';
import { landCoordinates } from '../world/land-place';
import type { WorkshopSurface } from './tile-workshop';

export function prepareRenderBuffers(surface: WorkshopSurface,light?:'a'|'b'|'c',trees=false,grid?:SkyGrid,chunks=false): void {
  const { kind, mesh, uvs, anchor } = surface, { land } = mesh;
  // Sign faces are cut by their atlas page, which only the renderer knows.
  if (kind === 'sign') return;
  const cover = mesh.groundCover && Object.keys(mesh.groundCover).length ? mesh.groundCover : undefined, normals = cover ? groundNormals(mesh.positions, mesh.indices) : undefined;
  const build = (indices: ArrayLike<number>) => partitionStreamedSurface(kind, mesh.positions, indices, uvs, [], normals).map(part => ({ ...packPartition(part), ...(land ? { land: landCoordinates(part.positions, anchor, land) } : {}) }));
  mesh.prepared = cover ? { cover: Object.fromEntries(Object.entries(cover).map(([key, indices]) => [key, build(indices)])) } : { surface: build(mesh.indices) };
  if(light&&/^(terrain|road|shoulder|structure)/.test(kind)){
    for(const parts of mesh.prepared.cover?Object.values(mesh.prepared.cover):[mesh.prepared.surface??[]]){
      for(const part of parts)if(!part.colors.length){part.colors=bakeSky(part,light==='b',grid,anchor);part.skyBaked=true}
    }
  }
  if(trees&&kind==='terrain'&&mesh.trees?.length){
    const canopy=new Canopy(mesh.trees)
    for(const parts of mesh.prepared.cover?Object.values(mesh.prepared.cover):[mesh.prepared.surface??[]]){
      for(const part of parts){
        if(!part.colors.length)part.colors=new Float32Array(part.positions.length/3*4).fill(1)
        const p=part.positions,c=part.colors
        for(let i=0,k=0;i<p.length;i+=3,k+=4){
          const v=canopy.visibility(anchor.x+p[i],anchor.z+p[i+2])
          c[k]*=v;c[k+1]*=v;c[k+2]*=v
        }
        part.skyBaked=true
      }
    }
  }
  if(chunks){
    const prepared=mesh.prepared
    if(prepared.surface)mesh.prepared={surface:prepared.surface.flatMap(part=>uploadChunks(part))}
    else if(prepared.cover)mesh.prepared={cover:Object.fromEntries(
      Object.entries(prepared.cover).map(([key,parts])=>[key,parts.flatMap(part=>uploadChunks(part))])
    )}
  }
  // The renderer reads only the prepared parts; keep the names, which choose the materials.
  if (cover) mesh.groundCover = Object.fromEntries(Object.keys(cover).map(key => [key, []]));
}
