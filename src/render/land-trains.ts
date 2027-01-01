/**
 * Draws the trains (src/world/rolling-stock.ts) on the tracks of the tiles that are loaded. Every kind
 * of car is one mesh, drawn once for all its copies; where a tile's track ends, or runs into a tunnel,
 * the train does too. Only cars within sight are placed.
 */
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { RailPiece } from '../world/land-rails';
import type { Vec3 } from '../world/geodesy';
import { RAIL_LINES } from '../world/generated/land-cells';
import { buildStock, parkedCars, STOCK, STOCK_LENGTH_M, trainOf, trainsBetween, type Stock } from '../world/rolling-stock';
import type { LandThingsMaterial } from './land-things';

interface Track { readonly points: Float64Array; readonly along: Float32Array; readonly low: number; readonly high: number; readonly minX:number; readonly maxX:number; readonly minZ:number; readonly maxZ:number }
interface Spot { x: number; y: number; z: number }
const MOST = 160;

export class LandTrains {
  private readonly lines = new Map<number, Track[]>();
  private readonly parked = new Map<Track, { car: Stock; atM: number }[]>();
  private readonly meshes: Mesh[];
  private readonly matrices: Float32Array[];
  private readonly counts = new Uint16Array(STOCK.length);
  private reachM = 1800;
  /** Cars drawn in the last frame. */
  drawn = 0;
  nearestMovingM = Infinity;
  constructor(material: LandThingsMaterial, root: TransformNode) {
    this.matrices = STOCK.map(() => new Float32Array(MOST * 16));
    this.meshes = STOCK.map((kind, k) => {
      const mesh = material.mesh(`train-${kind}`, buildStock(kind)); mesh.parent = root; mesh.alwaysSelectAsActiveMesh = true; mesh.setEnabled(false);
      mesh.thinInstanceSetBuffer('matrix', this.matrices[k]!, 16, false); mesh.thinInstanceCount = 0; return mesh;
    });
  }
  setDistance(reachM: number): void { this.reachM = reachM; }
  /** The tracks of a tile that has been put into the world; returns what takes them out again. */
  add(pieces: readonly RailPiece[], anchor: Readonly<Vec3>): () => void {
    const own: [number, Track][] = [];
    for (const piece of pieces) {
      const points = Float64Array.from(piece.points, (v, k) => v + (k % 3 === 0 ? anchor.x : k % 3 === 1 ? anchor.y : anchor.z)), n = piece.along.length, rising = piece.along[n - 1]! >= piece.along[0]!;
      let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
      for(let k=0;k<points.length;k+=3){const x=points[k]!,z=points[k+2]!;minX=Math.min(minX,x);maxX=Math.max(maxX,x);minZ=Math.min(minZ,z);maxZ=Math.max(maxZ,z);}
      const track: Track = { points,minX,maxX,minZ,maxZ, along: piece.along, low: rising ? piece.along[0]! : piece.along[n - 1]!, high: rising ? piece.along[n - 1]! : piece.along[0]! };
      if (piece.main) { if (piece.line < 0) continue; const list = this.lines.get(piece.line); if (list) list.push(track); else this.lines.set(piece.line, [track]); own.push([piece.line, track]); }
      else { const cars = parkedCars(Math.round(points[0]! / 40) * 31 + Math.round(points[2]! / 40), track.high - track.low); if (cars.length) { this.parked.set(track, cars); own.push([-1, track]); } }
    }
    return () => { for (const [line, track] of own) { if (line < 0) { this.parked.delete(track); continue; } const list = this.lines.get(line); if (list) { list.splice(list.indexOf(track), 1); if (!list.length) this.lines.delete(line); } } };
  }
  /** Places every car within reach of `eye` as it stands at `timeS`. */
  update(timeS: number, eye: { readonly x: number; readonly z: number }): void {
    let closest2 = Infinity; this.nearestMovingM = Infinity;
    if (!this.reachM) { if (this.drawn) { this.drawn = 0; for (const mesh of this.meshes) mesh.setEnabled(false); } return; }
    this.counts.fill(0); this.drawn = 0;
    // Coordinates near the eye: a matrix holds only seven digits.
    const ox = Math.round(eye.x / 256) * 256, oz = Math.round(eye.z / 256) * 256, reach2 = this.reachM ** 2;
    // If no loaded track can contain a visible centre, skip the schedule/parked-car scan outright.
    const inReach=(track:Track)=>{const x=Math.max(0,track.minX-eye.x,eye.x-track.maxX),z=Math.max(0,track.minZ-eye.z,eye.z-track.maxZ);return x*x+z*z<=reach2;};
    const put = (car: Stock, tracks: readonly Track[], atM: number, way: 1 | -1) => {
      const middle = spotOf(tracks, atM); if (!middle || (middle.x - eye.x) ** 2 + (middle.z - eye.z) ** 2 > reach2) return;
      const reach = STOCK_LENGTH_M[car] * .36, front = spotOf(tracks, atM + way * reach) ?? null, back = spotOf(tracks, atM - way * reach) ?? null; if (!front && !back) return;
      const a = front ?? middle, b = back ?? middle, dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z, n = Math.hypot(dx, dy, dz); if (n < .5) return;
      closest2 = Math.min(closest2, (middle.x-eye.x)**2+(middle.z-eye.z)**2);
      const kind = STOCK.indexOf(car), i = this.counts[kind]!; if (i >= MOST) return; this.counts[kind] = i + 1; this.drawn++;
      const m = this.matrices[kind]!, o = i * 16, fx = dx / n, fy = dy / n, fz = dz / n, flat = Math.hypot(fx, fz) || 1, sx = -fz / flat, sz = fx / flat;
      // Rows of the matrix: forward, up, to the side, place.
      m[o] = fx; m[o + 1] = fy; m[o + 2] = fz; m[o + 3] = 0; m[o + 4] = -fx * fy / flat; m[o + 5] = flat; m[o + 6] = -fz * fy / flat; m[o + 7] = 0; m[o + 8] = sx; m[o + 9] = 0; m[o + 10] = sz; m[o + 11] = 0;
      // Both trucks define the rigid car's centre on a curve. If just one
      // truck is outside a streamed track piece, keep the centre at its own
      // chainage instead of sliding toward the other truck.
      const x=front&&back?(a.x+b.x)/2:middle.x,y=front&&back?(a.y+b.y)/2:middle.y,z=front&&back?(a.z+b.z)/2:middle.z;
      m[o + 12] = x - ox; m[o + 13] = y; m[o + 14] = z - oz; m[o + 15] = 1;
    };
    for (const [line, tracks] of this.lines) {
      const length = RAIL_LINES[line]; if (!length || !tracks.some(inReach)) continue; let low = Infinity, high = -Infinity; for (const track of tracks) { low = Math.min(low, track.low); high = Math.max(high, track.high); }
      for (const { n, frontM, way } of trainsBetween(line, length, timeS, low, high)) { const { cars, behind } = trainOf(line, n); cars.forEach((car, k) => { const at = frontM - way * behind[k]!; if (at > low && at < high) put(car, tracks, at, way); }); }
    }
    this.nearestMovingM = Math.sqrt(closest2);
    for (const [track, cars] of this.parked) { if(!inReach(track))continue;const one = [track]; for (const { car, atM } of cars) put(car, one, track.low + atM, 1); }
    this.meshes.forEach((mesh, k) => {
      const count = this.counts[k]!; if (!count) { if (mesh.isEnabled(false)) mesh.setEnabled(false); return; }
      mesh.position.set(ox, 0, oz); mesh.setEnabled(true); mesh.thinInstanceCount = count; mesh.thinInstanceBufferUpdated('matrix');
    });
  }
  dispose(): void { for (const mesh of this.meshes) mesh.dispose(false, false); this.lines.clear(); this.parked.clear(); }
}

/** Where the rails are at a distance along a line, from whichever loaded track holds it. */
function spotOf(tracks: readonly Track[], atM: number): Spot | null {
  for (const { points, along, low, high } of tracks) {
    if (atM < low || atM > high) continue;
    const rising = along[along.length - 1]! >= along[0]!; let a = 0, b = along.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if ((along[m]! <= atM) === rising) a = m; else b = m; }
    const t = (atM - along[a]!) / ((along[b]! - along[a]!) || 1), p = a * 3, q = b * 3;
    return { x: points[p]! + (points[q]! - points[p]!) * t, y: points[p + 1]! + (points[q + 1]! - points[p + 1]!) * t, z: points[p + 2]! + (points[q + 2]! - points[p + 2]!) * t };
  }
  return null;
}
