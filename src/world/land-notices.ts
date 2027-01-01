import {layout} from './generated/route-sites';
import { ownsRoutePoint, type Rgb, type ThingBuilder, type ThingsInput } from './land-things';
export const summitArches=[[-1.35,2.05,5.4,0],[1.95,1.18,3.45,.8]] as const;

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
const upper = [49.7819646, -121.4467922, 242] as const,
  lower = [49.7803618, -121.4505281, 125] as const,
  carrier = 0.09;
const stone: Rgb = [139, 136, 126],
  metal: Rgb = [64, 74, 69],
  cedar: Rgb = [122, 80, 56];
export function roadsideMemorials(input: ThingsInput, out: ThingBuilder) {
  const { route, anchor, sampler } = input;
  if (!route||!layout.legacyMemorials) return;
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
      radius = kind === 'washroom' ? 2.6 : kind === 'summit' ? 4.1 : 1.65;
    if (
      input.use.waterWithin(X, Z, radius) ||
      input.built(X, Z) ||
      input.beyondVerge(X, Z) < radius + 1 ||
      !input.clearing(X, Z, 0, radius)
    )
      continue;
    if (
      kind !== 'view' &&
      [0, 1, 2, 3].some((k) => {
        const footing = radius,
          dx = footing * Math.cos((k * Math.PI) / 2),
          dz = footing * Math.sin((k * Math.PI) / 2);
        return Math.abs((sampler.sampleHeight(x + dx, z + dz) ?? Infinity) - y) > 0.48 || input.built(X + dx, Z + dz);
      })
    )
      continue;
    if (!ownsRoutePoint(route,input.interval,X,Z)) continue;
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
    if (kind === 'view') {
      // The mapped viewpoint is on the steep outer edge of the pullout.
      // A timber platform reaches the bank. Each pier must find dry ground.
      const s = route.project(X, Z).chainage;
      const high = Math.max(0, route.sample(s).y - anchor.y - y);
      if (high > 14) continue;
      const feet = [];
      for (const u of [-2.1, 2.1])
        for (const v of [-1, 2, 5, 8, 10]) {
          const a = x + u * d.z + v * d.x,
            b = z - u * d.x + v * d.z;
          const foot = sampler.sampleHeight(a, b);
          if (
            foot === undefined ||
            foot > y + high + 0.45 ||
            input.built(a + anchor.x, b + anchor.z) ||
            input.use.waterWithin(a + anchor.x, b + anchor.z, 1) ||
            !input.clearing(a + anchor.x, b + anchor.z, 0, 1)
          )
            continue;
          feet.push({ u, v, base: foot - y });
        }
      if (feet.length !== 10) continue;
      box(0, 4.5, high - 0.26, 4.6, 11.8, 0.26, cedar);
      for (const { u, v, base } of feet) box(u, v, base - 0.5, 0.24, 0.24, high - base + 1.55, cedar);
      for (const side of [-1, 1]) {
        box(side * 2.1, 4.5, high + 0.98, 0.19, 11.4, 0.15, cedar);
        box(side * 1.44, 0, high, 0.19, 0.19, 2.6, cedar);
      }
      box(0, 0, high + 0.87, 3.1, 0.21, 1.57, metal);
      box(0, 0.13, high + 1, 2.86, 0.07, 1.28, [212, 198, 159]);
      for (const side of [-1, 1]) box(side * 0.69, 0.18, high + 1.5, 1.19, 0.04, 0.63, [78, 111, 101]);
      box(0, 0, high + 2.5, 3.7, 1, 0.16, cedar, 0.36);
    } else if (kind === 'washroom') {
      box(0, 0, 0, 3.8, 2.8, 2.55, cedar, 0.85);
      for (const s of [-1, 1]) {
        box(s * 0.92, 1.42, 0.02, 0.93, 0.08, 2.05, metal);
        box(s * 0.92, 1.45, 2.18, 1, 0.08, 0.21, [202, 219, 214]);
      }
    } else if (kind === 'summit') {
      // Two freestanding curved ribs. Local a runs across the road-facing elevation.
      for(const [centre,span,rise,depth] of summitArches){
        // Elliptical voussoirs with an actual underside and two full faces.
        // The tangent normal gives a uniform rib thickness around the crown.
        const corner=(k:number,outer:number,face:number)=>{
          const t=Math.PI*k/32,c=Math.cos(t),s=Math.sin(t),h=rise+.22;
          const length=Math.hypot(h*c,span*s);
          const a=centre+span*c+.39*outer*h*c/length,b=depth+.48*face;
          return [x+a*d.z+b*d.x,y-.22+h*s+.39*outer*span*s/length,z-a*d.x+b*d.z] as const;
        };
        for(let k=0;k<32;k++){
          const j=k+1;
          for(const face of [-1,1]){
            const panel=[corner(k,-1,face),corner(k,1,face),corner(j,1,face),corner(j,-1,face)];
            out.face(face===1?panel:panel.reverse(),stone);
            const edge=[corner(k,face,-1),corner(j,face,-1),corner(j,face,1),corner(k,face,1)];
            out.face(face===1?edge:edge.reverse(),face===1?stone:[105,103,98]);
          }
        }
        for(const sign of [-1,1])box(centre+sign*span,depth,0,.9,1.3,.38,stone);
      }
    } else if (kind === 'garden') {
      out.drum(x, y, z, 1.42, 0.44, stone, [70, 104, 55], 0, 12, -0.3);
      box(0, 0, 0.43, 0.72, 0.44, 1.08, stone);
    } else {
      for (const side of [-1, 1]) box(0.68 * side, 0, 0, 0.13, 0.13, 1.48, cedar);
      box(0, 0, 0.86, 1.82, 0.16, 0.8, metal);
      box(0, 0.09, 0.98, 1.6, 0.04, 0.54, [198, 184, 145]);
    }
  }
  // Hell's Gate. Both terminals must be on the same tile. Only the suspended
  // ropes and carrier cross the river. Never hang them across a road at grade.
  const a = place(...upper),
    b = place(...lower);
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
  // Upper terminal headframe. Keep its roof above the ropes and the
  // loading platform below the returning cabin.
  for (const side of [-3.7, 3.7]) {
    const post = along(0, side);
    out.box(post.x, a.y, post.z, 0.64, 0.62, 22, angle, metal, metal, 0, 0, 0, 1);
  }
  out.box(a.x, a.y + 15.8, a.z, 8, 8, 0.6, angle, metal, metal, 0, 0, 0, 0);
  out.box(a.x, a.y + 21.6, a.z, 9, 9, 0.65, angle, [159, 54, 39], [179, 60, 43], 0, 0, 1.4, 0);
  for (const s of [-1.7, 1.7]) {
    for (let i = 0; i < 20; i++) out.line(along(i / 20, s), along((i + 1) / 20, s), 0.061, metal, true);
    const p = along(s < 0 ? carrier : 1 - carrier, s);
    out.box(p.x, p.y - 3.8, p.z, 3.1, 2.2, 1.2, angle, [170, 48, 35], metal, 0, 0, 0, 0);
    out.box(p.x, p.y - 2.6, p.z, 3, 2.15, 1.2, angle, [63, 88, 95], metal, 0, 0, 0.12, 0);
    out.line(p, { ...p, y: p.y - 1.4 }, 0.11, metal);
  }
}

// Keep generated trees out of a narrow view from the approach and the
// shoulder. Real structures and the ground continue to occlude the view.
export function landmarkViews(route: NonNullable<ThingsInput['route']>, bounds: ThingsInput['bounds']) {
  const rays: ((x: number, z: number) => boolean)[] = [];
  if(!layout.legacyMemorials)return undefined;
  for (const [lat, lon, height, offsets] of [
    [...upper],
    // View toward the near carrier on the mapped cable.
    [
      upper[0] + (lower[0] - upper[0]) * carrier,
      upper[1] + (lower[1] - upper[1]) * carrier,
      upper[2] + (lower[2] - upper[2]) * carrier,
      [-55, 45],
    ],
    [51.4313229, -116.4038311, 1450],
    [51.290023, -117.5155146, 1313],
    [49.341107, -121.5971536, 34.2],
  ] as const) {
    const p = route.frame.toLocal({ lat, lon, height });
    if (p.x < bounds.x0 || p.x > bounds.x1 || p.z < bounds.z0 || p.z > bounds.z1) continue;
    const s = route.project(p.x, p.z).chainage;
    for (const offset of offsets ?? [-30, 0, 24]) {
      const eye = route.sample(Math.max(0, Math.min(s + offset, route.length)));
      const dx = eye.x - p.x,
        dz = eye.z - p.z,
        d2 = dx * dx + dz * dz;
      if (d2 > 120 ** 2 || d2 < 1) continue;
      rays.push((x, z) => {
        const t = Math.min(1, Math.max(0, ((x - p.x) * dx + (z - p.z) * dz) / d2));
        return (x - p.x - t * dx) ** 2 + (z - p.z - t * dz) ** 2 < 36;
      });
    }
  }
  return rays.length ? (x: number, z: number) => rays.some((hit) => hit(x, z)) : undefined;
}
