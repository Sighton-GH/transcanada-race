import type { SectionMeeting } from './section-meeting';
import type { Vec3 } from './geodesy';

interface Mesh { positions: Float32Array; indices: Uint32Array }
/** Beside the road the two sections' formations overlap instead, one just under the other. */
export const OVERLAP_M = 36;
/** Points along the shared edge, close enough that the second tile follows every bend of the first one's. */
const KNOT_M = 4;
/** How far past the line the other tile's ground is read, metres. */
const EDGE_M = .06;

/**
 * Ends a tile's ground on the line across the road at a join. `level` is the ground that already stands on the other
 * side: the edge is laid on it. Without one the edge stays where the ground is, for the tile that comes next.
 */
export function clipAtJoin(mesh: Mesh, anchor: Vec3, meeting: SectionMeeting, level?: (x: number, z: number) => number | undefined): Mesh {
  const p = mesh.positions, extra: number[] = [], faces: number[] = [], count = p.length / 3, records = new Map<number, ReturnType<SectionMeeting['line']>>(), cuts = new Map<number, number>();
  const at = (v: number, c: number) => v < count ? p[v * 3 + c]! : extra[(v - count) * 3 + c]!;
  const place = (v: number) => { let r = records.get(v); if (!r) records.set(v, r = meeting.line(at(v, 0) + anchor.x, at(v, 2) + anchor.z, at(v, 1) + anchor.y)); return r; };
  /** From a place to one `past` metres past the line, straight across it. */
  const to = (x: number, z: number, y: number, past: number) => { const here = meeting.line(x, z, y).past, dx = meeting.line(x + 1, z, y).past - here, dz = meeting.line(x, z + 1, y).past - here, far = (past - here) / (dx * dx + dz * dz || 1); return [x + dx * far, z + dz * far] as const; };
  const put = (x: number, y: number, z: number) => {
    let px = x + anchor.x, pz = z + anchor.z, py = y + anchor.y;
    // Read just past the line, where the other tile's ground is. Its height moves the line a little in turn.
    if (level) for (let turn = 0; turn < 2; turn++) { const h = level(...to(px, pz, py, EDGE_M)); if (h === undefined) break; py = h; [px, pz] = to(px, pz, py, 0); }
    extra.push(px - anchor.x, py - anchor.y, pz - anchor.z); return count + extra.length / 3 - 1;
  };
  const crossing = (a: number, b: number): number => {
    const key = Math.min(a, b) * count + Math.max(a, b), known = cuts.get(key); if (known !== undefined) return known;
    const t = place(a).past / (place(a).past - place(b).past), mix = (c: number) => at(a, c) + (at(b, c) - at(a, c)) * t, id = put(mix(0), mix(1), mix(2));
    cuts.set(key, id); return id;
  };
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const tri = [mesh.indices[i]!, mesh.indices[i + 1]!, mesh.indices[i + 2]!], q = tri.map(place);
    if (q.some(v => !v.near || Math.abs(v.aside) < OVERLAP_M) || q.every(v => v.past <= 0)) { faces.push(...tri); continue; }
    if (q.every(v => v.past >= 0)) continue;
    // One corner is alone on its side: turn the triangle so that it comes first.
    const alone = [0, 1, 2].find(k => (q[k]!.past > 0) !== (q[(k + 1) % 3]!.past > 0) && (q[k]!.past > 0) !== (q[(k + 2) % 3]!.past > 0))!, [a, b, c] = [tri[alone]!, tri[(alone + 1) % 3]!, tri[(alone + 2) % 3]!];
    const ab = crossing(a, b), ca = crossing(c, a), edge = [ab], steps = level ? Math.ceil(Math.hypot(at(ab, 0) - at(ca, 0), at(ab, 2) - at(ca, 2)) / KNOT_M) : 1;
    for (let k = 1; k < steps; k++) { const t = k / steps, mix = (n: number) => at(ab, n) + (at(ca, n) - at(ab, n)) * t; edge.push(put(mix(0), mix(1), mix(2))); }
    edge.push(ca);
    // The corner alone is ours: a fan from it. Else the other two are: a fan from one of them, and the rest.
    if (q[alone]!.past <= 0) for (let k = 1; k < edge.length; k++) faces.push(a, edge[k - 1]!, edge[k]!);
    else { for (let k = 1; k < edge.length; k++) faces.push(c, edge[k]!, edge[k - 1]!); faces.push(c, ab, b); }
  }
  const positions = new Float32Array(p.length + extra.length); positions.set(p); positions.set(extra, p.length);
  return { positions, indices: Uint32Array.from(faces) };
}
