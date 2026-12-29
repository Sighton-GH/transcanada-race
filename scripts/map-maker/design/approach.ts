import type { Station, Design } from '../types.ts';
import { clamp } from '../geometry.ts';
import { sight } from './rules.ts';
// Anticipate a restriction in both directions. A driver needs to slow down before entering a turn.
export function anticipate(a: Station[]) {
  for (const dir of [1, -1]) {
    for (let k = 1; k < a.length; k++) {
      const i = dir === 1 ? k : a.length - 1 - k, p = a[i - dir], q = a[i];
      const safe = 3.6 * Math.sqrt((p.speedKmh / 3.6) ** 2 + 2 * 1.8 * Math.abs(q.s - p.s));
      q.speedKmh = Math.min(q.speedKmh, safe);
    }
  }
  for (const q of a)
    q.speedKmh = Math.max(5, 5 * Math.floor(q.speedKmh / 5));
}
export function climbing(d: Design) {
  const a = d.stations;
  let first = 0, sign = 0;
  for (let i = 1; i <= a.length; i++) {
    const grade = i === a.length ? 0 : (a[i].z - a[i - 1].z) / (a[i].s - a[i - 1].s);
    const direction = Math.abs(grade) < .045 ? 0 : Math.sign(grade);
    if (direction === sign)
      continue;
    const end = i - 1, length = a[end].s - a[first].s;
    if (sign > 0 && length >= 700) {
      for (let j = first; j <= end; j++) {
        const q = a[j], taper = Math.max(100, sight(q.speedKmh));
        const scale = clamp(Math.min(q.s - a[first].s, a[end].s - q.s) / taper);
        q.widthM += 3.5 * scale;
        if (scale > .95)
          q.lanes++;
      }
    }
    else if (sign < 0 && length >= 1200) {
      d.notes.push({
        level: 'note', where: 'km ' + (a[end].s / 1000).toFixed(2), what: 'Runaway lane candidate', why: 'Long descent. Check escape space'
      });
    }
    first = end;
    sign = direction;
  }
}
