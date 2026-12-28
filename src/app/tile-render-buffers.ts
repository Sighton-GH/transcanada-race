/** Render buffers of a prepared surface, built off the page and uploaded as they are (render/world.ts). */
import {Canopy} from '../render/canopy'
import {FILL_STRIDE} from '../render/look/forest-fill'
import {HILL,HILL_WIDE} from '../world/ground-cover'
import {bakeSky,type SkyGrid} from '../render/openness'
import { groundNormals, packPartition, partitionStreamedSurface } from '../render/mesh-geometry';
import { landCoordinates } from '../world/land-place';
import type { WorkshopSurface } from './tile-workshop';

export function prepareRenderBuffers(surface: WorkshopSurface,light?:'a'|'b'|'c',trees=false,grid?:SkyGrid): void {
  const { kind, mesh, uvs, anchor } = surface, { land } = mesh;
  // Sign faces are cut by their atlas page, which only the renderer knows.
  if (kind === 'sign') return;
  const cover = mesh.groundCover && Object.keys(mesh.groundCover).length ? mesh.groundCover : undefined, normals = cover ? groundNormals(mesh.positions, mesh.indices) : undefined;
  const build = (indices: ArrayLike<number>) => partitionStreamedSurface(kind, mesh.positions, indices, uvs, [], normals).map(part => ({ ...packPartition(part), ...(land ? { land: landCoordinates(part.positions, anchor, land) } : {}) }));
  mesh.prepared = cover ? { cover: Object.fromEntries(Object.entries(cover).map(([key, indices]) => [key, build(indices)])) } : { surface: build(mesh.indices) };
  // Only the open land: the ground beside the road has a shader with no room left for a colour.
  const hills=cover?[HILL,HILL_WIDE].map(key=>mesh.prepared!.cover![key]??[]):[]
  if(light&&kind==='terrain'){
    for(const parts of hills){
      for(const part of parts)if(!part.colors.length){part.colors=bakeSky(part,light==='b',grid,anchor);part.skyBaked=true}
    }
  }
  if(trees&&kind==='terrain'&&(mesh.trees?.length||mesh.forest?.length)){
    // The trees of the forest, a few numbers each, and those placed one by one.
    const list=mesh.forest??[],stand=[...mesh.trees??[]] as {x:number;z:number;heightM:number}[]
    for(let i=0;i+FILL_STRIDE<=list.length;i+=FILL_STRIDE)stand.push({x:list[i],z:list[i+2],heightM:list[i+3]})
    const canopy=new Canopy(stand)
    for(const parts of hills){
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
  // The renderer reads only the prepared parts; keep the names, which choose the materials.
  if (cover) mesh.groundCover = Object.fromEntries(Object.keys(cover).map(key => [key, []]));
}
