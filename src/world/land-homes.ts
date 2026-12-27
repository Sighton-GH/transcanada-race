import type { Region } from './land-classes';
import type { Rgb, ThingBuilder, ThingsInput } from './land-things';

const wood: Rgb[] = [
  [129, 86, 60],
  [156, 112, 75],
  [100, 83, 65],
  [173, 143, 108],
];
const tin: Rgb[] = [
  [96, 49, 42],
  [66, 83, 77],
  [84, 90, 99],
  [77, 70, 64],
];
const coast: Rgb[] = [
  [193, 200, 192],
  [130, 151, 160],
  [224, 214, 198],
  [159, 163, 162],
];
const valley: Rgb[] = [
  [176, 63, 49],
  [213, 208, 184],
  [154, 55, 43],
  [123, 113, 95],
];
const pick = (colours: Rgb[], t: number) => colours[Math.floor(t * colours.length)]!;
export function homeStyle(region: Region, wall: number, roof: number) {
  switch (region) {
    case 'north-shore':
    case 'metro':
      return { wall: pick(coast, wall), pitch: 0.24 };
    case 'thompson-canyon':
    case 'dry-thompson':
      return { wall: pick(wood, wall), roof: pick(tin, roof), pitch: 0.16, barn: pick(wood, wall) };
    case 'canyon':
    case 'shuswap':
      return { wall: pick(wood, wall), pitch: 0.28, roof: pick(tin, roof) };
    case 'valley':
    case 'valley-east':
      return { pitch: 0.23, barn: pick(valley, wall) };
    default:
      return { wall: pick(wood, wall), roof: pick(tin, roof), pitch: 0.39 };
  }
}

/** Small additions confined to a clear, nearly level frontage. Match the
 * direction of the long wall; leave the mapped footprint and solids intact. */
export function frontage(input: ThingsInput, out: ThingBuilder) {
  const { anchor, sampler } = input;
  for (const b of input.buildings ?? []) {
    const q = b.shape,
      f = b.facing;
    if (
      !q ||
      !f ||
      q.fill < 0.86 ||
      q.halfLengthM < 4 ||
      (b.kind !== 'house' && b.kind !== 'barn' && b.kind !== 'motel' && b.kind !== 'garage')
    )
      continue;
    const { cx, cz, ux, uz } = q;
    const facing = ux * f.z - uz * f.x;
    if (Math.abs(facing) < 0.65 || input.beyondVerge(cx, cz) > 96) continue;
    const side = Math.sign(facing),
      angle = Math.atan2(uz, ux);
    const at = (a: number, d: number) => {
      const x = cx + ux * a - uz * (q.halfWidthM + d) * side,
        z = cz + uz * a + ux * (q.halfWidthM + d) * side;
      const y = sampler.sampleHeight(x - anchor.x, z - anchor.z);
      if (
        y === undefined ||
        input.use.waterWithin(x, z, 1.5) ||
        !input.clearing(x, z, 0, 1.5) ||
        (d > 2.5 && input.built(x, z))
      )
        return;
      return [x - anchor.x, y, z - anchor.z] as const;
    };
    const drive = b.kind === 'garage' || b.kind === 'barn',
      half = drive ? 1.8 : 3;
    const a = at(-half, 0.3),
      c = at(half, 0.3),
      d = at(half, 6),
      e = at(-half, 6),
      m = at(0, 3);
    if (!a || !c || !d || !e || !m || [a, c, d, e].some((p) => Math.abs(p[1] - m[1]) > 0.22)) continue;
    const [x, y, z] = m;
    out.begin(x, z, true);
    if (drive) {
      const lift = ([x, y, z]: readonly number[]) => [x!, y! + 0.035, z!] as const;
      const corners = [a, e, d, c].map(lift);
      out.face(side > 0 ? corners : corners.reverse(), [155, 150, 140]);
    } else {
      const roof = at(0, 1.35);
      if (!roof || b.topY - anchor.y - y < 3.4) continue;
      const rail: Rgb = [107, 78, 56];
      out.box(roof[0], y + 2.48, roof[2], 5.6, 2, 0.16, angle, rail, [67, 74, 73], 0, 0, 0.42, 0);
      for (const s of [-1, 1]) {
        const p = at(2.45 * s, 2.15);
        if (!p) continue;
        out.box(p[0], y, p[2], 0.16, 0.16, 2.48, angle, rail, rail, 0, 0, 0, 0.28);
        if (b.kind === 'house') {
          const end = at(2 * s, 5.8);
          if (!end) continue;
          for (const h of [0.48, 0.94]) out.box(end[0], y + h, end[2], 2, 0.1, 0.13, angle, rail, rail, 0, 0, 0, 0);
          for (const i of [1, 2.9])
            out.box(
              x + s * i * ux - 2.8 * side * uz,
              y,
              z + s * i * uz + 2.8 * side * ux,
              0.12,
              0.12,
              1.12,
              angle,
              rail,
              rail,
              0,
              0,
              0,
              0.25,
            );
        }
      }
    }
  }
}
