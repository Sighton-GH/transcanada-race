/**
 * Where the wires beside the road end, found in the lines that the tiles really draw. Every end of a wire has to lie on a
 * pole or a pylon (also on one that the tile beside it draws), on another wire, or on the ground.
 */
import type { Vec3 } from '../../src/world/geodesy';
import { FACE, type LandThingPart } from '../../src/world/land-things';
import { SurfaceSampler } from '../../src/world/surface-sampler';
import type { DrawnTile } from './ground-tiles';

type P = readonly [number, number, number];
export interface WireEnd { readonly x: number; readonly y: number; readonly z: number; readonly tile: string; readonly large: boolean; /** Metres above the ground, where the tile has any there. */ readonly over: number | undefined }
export interface WireAudit { /** Spans of one wire, from end to end. */ wires: number; poles: number; loose: WireEnd[] }
/** Colours of land-wires.ts: what conducts, and what carries it. */
const WIRES = new Set(['58,60,64', '44,44,46']), CARRIES = new Set(['102,91,78', '138,142,146']);
/** An end this near to what carries it, or to the next wire, is held. */
const HELD_M = .5, CELL_M = 4;

export class WireAuditor {
  private readonly held = new Map<string, (readonly [P, P])[]>();
  private readonly ends: { at: P; end: WireEnd }[] = [];
  private wires = 0; private poles = 0;
  add(tile: DrawnTile): void {
    const { anchor, ground } = tile; if (!ground?.things) return;
    const terrain = new SurfaceSampler([ground], 48); this.look(tile.id, ground.things.parts, anchor, (x, z) => { const y = terrain.sampleHeight(x - anchor.x, z - anchor.z); return y === undefined ? undefined : y + anchor.y; });
  }
  look(tile: string, parts: readonly LandThingPart[], a: Readonly<Vec3>, height: (x: number, z: number) => number | undefined): void {
    for (const part of parts) {
      const { positions: p, colours: c, coords, indices } = part, open = new Map<string, { at: P; far: P }>();
      for (let t = 0; t + 5 < indices.length; t += 3) {
        const v = indices[t]!; if (c[v * 4 + 3] !== FACE.line || coords[v * 4] !== -1 || indices[t + 1] !== v + 1 || indices[t + 2] !== v + 2) continue;
        const colour = `${c[v * 4]},${c[v * 4 + 1]},${c[v * 4 + 2]}`, from: P = [p[v * 3]! + a.x, p[v * 3 + 1]! + a.y, p[v * 3 + 2]! + a.z], to: P = [p[v * 3 + 6]! + a.x, p[v * 3 + 7]! + a.y, p[v * 3 + 8]! + a.z];
        if (WIRES.has(colour)) for (const [at, far] of [[from, to], [to, from]] as const) {
          // Lines that go on from one another share a corner; what stays single is an end.
          const key = at.map(m => Math.round(m * 50)).join(); if (!open.delete(key)) open.set(key, { at, far });
        } else if (CARRIES.has(colour)) {
          if (Math.abs(to[1] - from[1]) > 7 && colour === '102,91,78') this.poles++;
          const n = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) / CELL_M)), seen = new Set<string>();
          for (let k = 0; k <= n; k++) { const key = from.map((m, i) => Math.floor((m + (to[i]! - m) * k / n) / CELL_M)).join(); if (seen.has(key)) continue; seen.add(key); const list = this.held.get(key); if (list) list.push([from, to]); else this.held.set(key, [[from, to]]); }
        }
      }
      this.wires += open.size / 2;
      for (const { at } of open.values()) { const g = height(at[0], at[2]); this.ends.push({ at, end: { x: at[0], y: at[1], z: at[2], tile, large: /^[ly]/.test(part.key), over: g === undefined ? undefined : at[1] - g } }); }
    }
  }
  finish(): WireAudit {
    const near = new Map<string, P[]>(), key = (p: P, d: readonly number[] = [0, 0, 0]) => p.map((m, i) => Math.floor(m / CELL_M) + d[i]!).join();
    for (const { at } of this.ends) { const k = key(at), list = near.get(k); if (list) list.push(at); else near.set(k, [at]); }
    const round: number[][] = []; for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) for (const c of [-1, 0, 1]) round.push([a, b, c]);
    const loose = this.ends.filter(({ at, end }) => {
      if (end.over !== undefined && end.over < HELD_M) return false;
      return !round.some(d => { const k = key(at, d); return this.held.get(k)?.some(([p, q]) => distance(at, p, q) < HELD_M) || near.get(k)?.some(other => other !== at && Math.hypot(other[0] - at[0], other[1] - at[1], other[2] - at[2]) < HELD_M); });
    }).map(e => e.end);
    return { wires: this.wires, poles: this.poles, loose };
  }
}
function distance(at: P, p: P, q: P): number {
  const d = q.map((m, i) => m - p[i]!), n = d.reduce((s, m) => s + m * m, 0) || 1, t = Math.min(1, Math.max(0, d.reduce((s, m, i) => s + m * (at[i]! - p[i]!), 0) / n));
  return Math.hypot(...at.map((m, i) => m - p[i]! - d[i]! * t));
}
