import type { Atlas, XY } from './types.ts';
import { forward } from './projection.ts';
export function project(m: Atlas) {
  const f = m.meta.frame;
  if (f?.kind !== 'globe')
    return m;
  const road = m.features.find(v => v.layer === 'roads' && v.id === m.meta.build?.[0]?.road);
  if (!road)
    throw Error('Select a road to centre the projection');
  const a = road.path[0], b = road.path.at(-1)!;
  const lon = f.lon ?? (a[0] + b[0]) / 2, lat = f.lat ?? (a[1] + b[1]) / 2;
  const origin = { lon, lat };
  const toXY = ([x, y]: XY) => {
    if (Math.abs(x) > 180 || Math.abs(y) > 90)
      throw Error('Globe vectors require longitude and latitude in degrees');
    return forward(x, y, origin);
  };
  for (const v of m.features) {
    v.path = v.path.map(toXY);
    v.holes = v.holes?.map(r => r.map(toXY));
  }
  for (const s of m.styles)
    if (s.ring)
      s.ring = s.ring.map(toXY);
  m.meta.frame = { ...f, ...origin, sunLatitude: f.sunLatitude ?? lat, kind: 'flat', unit: 'm' };
  m.notes.push({
    level: 'note', where: 'frame', what: 'Projected degree vectors', why: 'Height and cover grids must use metres in the same centred projection'
  });
  return m;
}
