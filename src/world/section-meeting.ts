/**
 * Where two map sections meet, each tile is made from its own section's survey, and the two can differ by tens of
 * metres beside the road. Both tiles ask the same two questions here, so that they agree whichever is made first:
 * which side of the join a place lies on, and how high the land stands there.
 */
import { sectionJoinBend } from './race-world';
import { JOIN_BLEND_M, joinOffset } from './route-sections';
import type { WorldRoute } from './route';
import { courseAt } from './water-course';

interface Section { route: WorldRoute; offsetM: number; startM: number; grading?: { ground?: (x: number, z: number) => number | undefined } }
export interface SectionMeeting {
  /** As far as this along the road the line across it parts the two. */
  readonly sharedM: number;
  /** Metres past the join along the joined road, seen from the section that asks; negative on its own side. */
  past(x: number, z: number): number;
  /**
   * The same measured from the straight line across the road at the join, and how far beside the road. `near` where that
   * line parts the two sections: up to SHARED_M along the road, past that every place is the nearest road's. The two
   * frames lean against each other, so the height counts.
   */
  line(x: number, z: number, height?: number): { past: number; aside: number; near: boolean };
  /** What the section's survey needs added to stand at the height both share. */
  shift(x: number, z: number): number;
  /** A level of water, metres above the sea, eased towards the middle of what the two sections say where they meet; at the ground they share where one of them says nothing. */
  level(x: number, z: number, height: number | undefined, ground: number, river: boolean): number | undefined;
}
/** One survey goes over into the other across this far to either side of the join. */
const BLEND_M = 256;
/** As far as this along the road from a join the two tiles there share the land by the line across it, and the survey eases back to the section's own. Never longer than either tile, so the next one needs no part in it. */
const SHARED_M = 900, FADE = .55;

const smooth = (t: number) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };

/** `own` is the section that asks: `a` ends at the join and `b` starts there. `tilesM` are the lengths of the tiles at the join. */
export function sectionMeeting(a: Section, b: Section, own: Section, tilesM: readonly number[] = []): SectionMeeting {
  const sharedM = Math.min(SHARED_M, ...tilesM), fadeM = sharedM * FADE;
  const mine = own === a, at = b.startM, end = a.route.sample(at - a.offsetM), ux = Math.sin(end.heading), uz = Math.cos(end.heading), y = own.route.sample(at - own.offsetM).y;
  // On the inside hillside of the Cache Creek bend the nearest highway point
  // can be over a kilometre before the join, even on the shared transverse
  // boundary itself. The native 30 m crop covers this bounded far hillside in
  // both frames; give it one shared boundary instead of two independently
  // owned sheets. Leave the near-road formation and other sections unchanged.
  const cacheCreek = a.route.id === 'hwy1-hope-cache-creek-dev-v1' && b.route.id === 'hwy1-cache-creek-kamloops-dev-v1';
  const aToB = a.route.frame.transformTo(b.route.frame), bToA = b.route.frame.transformTo(a.route.frame), bend = sectionJoinBend(a.route, at - a.offsetM, b.route, at - b.offsetM), localAt = at - b.offsetM;
  /** How far the start of the second section is moved onto the end of the first, at a place in its own frame. */
  const moved = (x: number, z: number) => { const p = b.route.project(x, z, localAt + JOIN_BLEND_M / 2, JOIN_BLEND_M + 1500), into = p.chainage - localAt; return into < JOIN_BLEND_M ? joinOffset(bend, { x, z }, into, p.lateral, p.sample.heading) : undefined; };
  /** The same place in both frames, and how far the second section is moved there. */
  const both = (x: number, z: number) => {
    let inA: { x: number; z: number }, inB: { x: number; z: number }, drop: { x: number; y: number; z: number } | undefined;
    if (mine) {
      inA = { x, z }; const target = aToB.point({ x, y, z }); inB = target;
      for (let i = 0; i < 4; i++) { drop = moved(inB.x, inB.z); inB = { x: target.x - (drop?.x ?? 0), z: target.z - (drop?.z ?? 0) }; }
    } else { inB = { x, z }; drop = moved(x, z); inA = bToA.point({ x: x + (drop?.x ?? 0), y, z: z + (drop?.z ?? 0) }); }
    return { inA, inB, drop };
  };
  let beside: ReturnType<typeof courseAt> | undefined;
  const known = new Map<string, number>();
  const chainage = (x: number, z: number) => { const key = `${x.toFixed(2)},${z.toFixed(2)}`; let c = known.get(key); if (c === undefined) known.set(key, c = measured(x, z)); return c; };
  /** Along whichever of the two roads is nearer, each counted only on its own side of the join. The background worker knows no joined road. */
  const measured = (x: number, z: number) => {
    const { inA, inB } = both(x, z), endA = at - a.offsetM, start = b.route.sample(localAt);
    const ahead = (inA.x-end.x)*ux + (inA.z-end.z)*uz, aside=(inA.x-end.x)*uz-(inA.z-end.z)*ux;
    if(cacheCreek && aside>500 && aside<875 && Math.abs(ahead)<sharedM) return ahead;
    const back = a.route.project(inA.x, inA.z, endA, 3000), on = b.route.project(inB.x, inB.z, localAt, 3000);
    const before = back.chainage <= endA ? back.distance : Math.hypot(inA.x - end.x, inA.z - end.z), after = on.chainage >= localAt ? on.distance : Math.hypot(inB.x - start.x, inB.z - start.z);
    return before <= after ? Math.min(0, back.chainage - endA) : Math.max(0, on.chainage - localAt);
  };
  const inFirst = (x: number, z: number, height: number) => { if (mine) return { x, z }; const d = moved(x, z); return bToA.point({ x: x + (d?.x ?? 0), y: height + (d?.y ?? 0), z: z + (d?.z ?? 0) }); };
  return {
    sharedM,
    line(x, z, height = y) {
      const p = inFirst(x, z, height), ahead = (p.x - end.x) * ux + (p.z - end.z) * uz, past = mine ? ahead : -ahead;
      return { past, aside: (p.x - end.x) * uz - (p.z - end.z) * ux, near: Math.abs(chainage(x, z)) < sharedM };
    },
    past: (x, z) => chainage(x, z) * (mine ? 1 : -1),
    shift(x, z) {
      const share = smooth((sharedM - Math.abs(chainage(x, z))) / fadeM); if (share <= 0) return 0;
      const { inA, inB, drop } = both(x, z), from = a.grading?.ground?.(inA.x, inA.z), land = b.grading?.ground?.(inB.x, inB.z); if (from === undefined || land === undefined) return 0;
      const to = bToA.point({ x: inB.x + (drop?.x ?? 0), y: land + (drop?.y ?? 0), z: inB.z + (drop?.z ?? 0) }).y;
      const t = smooth(.5 + ((inA.x - end.x) * ux + (inA.z - end.z) * uz) / (2 * BLEND_M));
      return (mine ? (to - from) * t : (from - to) * (1 - t)) * share;
    },
    level(x, z, height, ground, river) {
      const share = smooth(1 - Math.abs(this.line(x, z).past) / BLEND_M) * smooth((sharedM - Math.abs(chainage(x, z))) / fadeM); if (share <= 0) return height;
      const { inA, inB } = both(x, z), at = mine ? inB : inA; beside ??= courseAt(mine ? b.route.id : a.route.id);
      const other = beside(at.x, at.z, river ? undefined : ground, river)?.height, shared = height === undefined || other === undefined || river && Math.abs(other - ground) > 40 ? ground : (height + other) / 2;
      return (height ?? ground) + (shared - (height ?? ground)) * share;
    },
  };
}
