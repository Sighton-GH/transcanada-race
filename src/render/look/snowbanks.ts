import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { VERGE_COLUMNS } from './verge-strips';
import { withinReach, type TreeBounds } from './tree-bounds';

interface Strip { readonly points: Float32Array; readonly rows: number; readonly bounds: TreeBounds }
const profiles = [
  [0, .45, 1],
  [0, .24, .46, .69, 1],
  [0, .14, .28, .44, .58, .76, 1],
] as const;

/** A plough ridge between the first two checked points outside each gravel edge.
 * Work in camera-local metres to retain the narrow crest near the end of the route.
 * Missing samples stop a strip at ramps, portals, water and bridge decks. */
export function bankGeometry(tiles: Iterable<Strip>, x: number, z: number, depth: number, detail: number) {
  const positions: number[] = [], indices: number[] = [], uvs: number[] = [];
  const profile = profiles[detail < 3 ? 0 : detail < 5 ? 1 : 2], reach = detail < 3 ? 115 : detail < 5 ? 190 : 260;
  if (depth <= 0) return {positions, indices, uvs};
  for (const {points: p, rows, bounds} of tiles) {
    if (!withinReach(bounds, x, z, reach + 48)) continue;
    for (const side of [0, 1]) {
      let last = -1, firstRow = -1;
      // Close the exposed cross-sections at a gap without spanning the gap.
      const close = () => {
        if (last > firstRow) {
          // Pull each crest back along its own strip. The closing triangles
          // now slope up from the buried edge, even on a two-row island.
          for (const end of [firstRow,last]) {
            const step = (end === firstRow ? 1 : -1) * profile.length * 3;
            for (let j=1; j<profile.length-1; j++) {
              const at = (end+j)*3;
              for (let k=0; k<3; k++) {
                const delta = positions[at+k+step]! - positions[at+k]!;
                positions[at+k] = positions[at+k]! + delta * (last-firstRow === profile.length && end === last ? .5 : 1/3);
              }
            }
          }
          for (let j=1; j<profile.length-1; j++) {
            const a = side ? firstRow : last, b = side ? last : firstRow;
            indices.push(a,a+j+1,a+j, b,b+j,b+j+1);
          }
        }
        last = firstRow = -1;
      };
      for (let row = 0; row < rows; row++) {
        const i = (side * rows + row) * VERGE_COLUMNS * 3;
        const a = p[i]!, b = p[i+1]!, c = p[i+2]!, dx = p[i+3]! - a, dy = p[i+4]! - b, dz = p[i+5]! - c;
        const width = Math.hypot(dx, dz), distance = Math.hypot(a-x, c-z);
        if (!(width > .65 && width < 1.6 && Math.abs(dy) < .8 && distance < reach)) { close(); continue; }
        const start = positions.length / 3, drift = Math.sin(a*.57 + c*.39), rough = Math.sin(a*1.13 - c*.72);
        const rise = depth * Math.min(1, (reach-distance)/32) * (.74 + .12*drift + .07*rough) * Math.sqrt(width);
        for (const t of profile) {
          const crown = Math.max(0, 1 - Math.abs(t-.45) / (t < .45 ? .45 : .55));
          const lift = rise * Math.pow(crown, .58) * (1 + .15*rough*(t-.45));
          positions.push(a-x+dx*t, b+dy*t+lift-.045, c-z+dz*t);
          uvs.push(t, row*6);
        }
        if (last >= 0) {
          // Cross-section order reverses on the other side of the highway.
          const first = side ? last : start, next = side ? start : last;
          for (let j = 0; j < profile.length-1; j++) {
            const u = first+j, v = next+j;
            indices.push(u,u+1,v, v,u+1,v+1);
          }
        }
        if (last < 0) firstRow = start;
        last = start;
      }
      close();
    }
  }
  return {positions, indices, uvs};
}

/** One draw using the already prepared shoulder material. No bodies or road edits. */
export class Snowbanks {
  readonly mesh: Mesh;
  private depth = 0;
  private detail = -1;
  private dirty = true;
  constructor(parent: TransformNode) {
    this.mesh = new Mesh('ploughed-verges', parent.getScene());
    this.mesh.parent = parent;
    this.mesh.isPickable = this.mesh.useVertexColors = false;
    this.mesh.receiveShadows = true;
    this.mesh.setEnabled(false);
  }
  invalidate(): void { this.dirty = true; }
  update(tiles: Iterable<Strip>, x: number, z: number, cover: number, detail: number): void {
    const depth = Math.round(Math.sqrt(Math.max(0, cover-.1)/.9)*12)/12;
    const mesh = this.mesh;
    if (!depth) {
      if (this.depth) mesh.setEnabled(false);
      this.depth = 0;
      return;
    }
    if (!this.dirty && depth === this.depth && detail === this.detail && Math.hypot(x-mesh.position.x,z-mesh.position.z) < 24) return;
    this.depth = depth;
    this.detail = detail;
    this.dirty = false;
    const {positions, indices, uvs} = bankGeometry(tiles, x, z, depth, detail);
    mesh.position.set(x,0,z);
    mesh.setEnabled(indices.length > 0);
    if (!indices.length) return;
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    const data = new VertexData();
    Object.assign(data, {positions, indices, uvs, normals});
    data.applyToMesh(mesh);
  }
}
