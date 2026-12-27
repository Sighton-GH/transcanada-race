import type { Rgb, ThingBuilder, ThingsInput } from './land-things';

/** © OpenStreetMap contributors, ODbL 1.0. OSM map API nodes and way 30689315.
 * Positions are surveyed map points. Heights for frame projection, architectural
 * details, viewing boards and cable sag are estimates. No collision bodies. */
const sites = [
  [1589406125, 51.290023, -117.5155146, 1313, 'summit'],
  [11932046691, 51.2898898, -117.5154147, 1313, 'plaque'],
  [11932050182, 51.2895971, -117.515453, 1313, 'garden'],
  [1727257825, 51.4313229, -116.4038311, 1450, 'view'],
  [7610580962, 49.7779467, -121.4425597, 260, 'plaque'],
  [7610645199, 49.707582, -121.4121737, 180, 'plaque'],
  [4339116625, 51.1380501, -117.8562114, 680, 'washroom'],
  [6191849762, 51.179739, -117.764058, 875, 'washroom'],
  [12074331536, 51.4312408, -116.4042482, 1450, 'washroom'],
] as const;
const stone: Rgb = [139, 136, 126],
  metal: Rgb = [64, 74, 69],
  cedar: Rgb = [122, 80, 56];
export function roadsideMemorials(input: ThingsInput, out: ThingBuilder) {
  const { route, anchor, sampler } = input;
  if (!route) return;
  const place = (lat: number, lon: number, height: number) => {
    const p = route.frame.toLocal({ lat, lon, height });
    const x = p.x - anchor.x,
      z = p.z - anchor.z;
    if (Math.abs(x) > 2600 || Math.abs(z) > 2600) return;
    const y = sampler.sampleHeight(x, z);
    return y === undefined ? undefined : { x, y, z };
  };
  for (const [, lat, lon, h, kind] of sites) {
    const at = place(lat, lon, h);
    if (!at) continue;
    const { x, y, z } = at,
      X = x + anchor.x,
      Z = z + anchor.z,
      radius = kind === 'washroom' ? 2.6 : kind === 'summit' ? 2.3 : 1.65;
    if (
      input.use.waterWithin(X, Z, radius) ||
      input.built(X, Z) ||
      input.beyondVerge(X, Z) < radius + 1 ||
      !input.clearing(X, Z, 0, radius)
    )
      continue;
    if (
      [0, 1, 2, 3].some((k) => {
        // The lookout board spans 1.82 m. Test its actual footing on the
        // steep bank while keeping the larger setback from roads and water.
        const footing = kind === 'view' ? 1 : radius,
          dx = footing * Math.cos((k * Math.PI) / 2),
          dz = footing * Math.sin((k * Math.PI) / 2);
        return Math.abs((sampler.sampleHeight(x + dx, z + dz) ?? Infinity) - y) > 0.48 || input.built(X + dx, Z + dz);
      })
    )
      continue;
    const d = input.toRoad(X, Z),
      angle = Math.atan2(-d.x, d.z);
    out.begin(x, z, kind !== 'summit');
    const box = (a: number, b: number, up: number, l: number, w: number, t: number, rgb: Rgb, gable = 0) =>
      out.box(
        x + a * d.z + b * d.x,
        y + up,
        z - a * d.x + b * d.z,
        l,
        w,
        t,
        angle,
        rgb,
        metal,
        0,
        0,
        gable,
        up === 0 ? 0.5 : 0,
      );
    if (kind === 'washroom') {
      box(0, 0, 0, 3.8, 2.8, 2.55, cedar, 0.85);
      for (const s of [-1, 1]) {
        box(s * 0.92, 1.42, 0.02, 0.93, 0.08, 2.05, metal);
        box(s * 0.92, 1.45, 2.18, 1, 0.08, 0.21, [202, 219, 214]);
      }
    } else if (kind === 'summit') {
      box(0, 0, 0, 4, 1.7, 0.4, stone);
      for (let j = -2; j <= 2; j++) box(j * 0.72, 0, 0.4, 0.7, 1.02, 3.1 - Math.abs(j) * 0.64, stone);
      box(0, 0.535, 1.12, 1.45, 0.09, 1.15, [74, 71, 51]);
      for (let i = 0; i < 5; i++) box(0, 0.59, 1.31 + i * 0.17, 1 - i * 0.06, 0.02, 0.035, [188, 158, 91]);
    } else if (kind === 'garden') {
      out.drum(x, y, z, 1.42, 0.44, stone, [70, 104, 55], 0, 12, -0.3);
      box(0, 0, 0.43, 0.72, 0.44, 1.08, stone);
    } else {
      for (const side of [-1, 1]) box(0.68 * side, 0, 0, 0.13, 0.13, 1.48, cedar);
      box(0, 0, 0.86, 1.82, 0.16, 0.8, metal);
      box(0, 0.09, 0.98, 1.6, 0.04, 0.54, [198, 184, 145]);
      if (kind === 'view') for (const s of [-1, 1]) box(0.47 * s, 0.13, 1.23, 0.47, 0.03, 0.28, [78, 111, 101]);
    }
  }
  // Hell's Gate. Both terminals must be on the same tile. Only the suspended
  // ropes and carrier cross the river. Never hang them across a road at grade.
  const a = place(49.7819646, -121.4467922, 242),
    b = place(49.7803618, -121.4505281, 125);
  if (!a || !b) return;
  const angle = Math.atan2(b.z - a.z, b.x - a.x);
  const along = (t: number, s: number) => ({
    x: a.x + (b.x - a.x) * t - s * Math.sin(angle),
    z: a.z + (b.z - a.z) * t + s * Math.cos(angle),
    // The raised upper terminal lets the carriers clear the lip of the
    // gorge before descending. Modelled heights are 21 m and 10 m.
    y: a.y + (b.y - a.y) * t + 21 - 11 * t - 12 * t * (1 - t),
  });
  for (const offset of [-2.8, 0, 2.8]) {
    for (let i = 0; i <= 100; i++) {
      const p = along(i / 100, offset);
      if (input.lowWire(p.x + anchor.x, p.y - 4, p.z + anchor.z) || (sampler.sampleHeight(p.x, p.z) ?? Infinity) > p.y - 5)
        return;
    }
  }
  out.begin(a.x, a.z, false);
  for (const s of [-1.7, 1.7]) {
    for (let i = 0; i < 20; i++) out.line(along(i / 20, s), along((i + 1) / 20, s), 0.061, metal, true);
    const p = along(s < 0 ? 0.28 : 0.72, s);
    out.box(p.x, p.y - 3.8, p.z, 3.1, 2.2, 1.2, angle, [170, 48, 35], metal, 0, 0, 0, 0);
    out.box(p.x, p.y - 2.6, p.z, 3, 2.15, 1.2, angle, [63, 88, 95], metal, 0, 0, 0.12, 0);
    out.line(p, { ...p, y: p.y - 1.4 }, 0.11, metal);
  }
}
