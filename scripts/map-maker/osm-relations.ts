import type { Props, XY } from './types.ts';
import { inside } from './geometry.ts';
export type Restriction = {
  via: string;
  from: string;
  to: string;
  only: boolean;
};
export function relations(list: Props[], nodes: Map<string, XY>, layers: Record<string, Props[]>, unknown: string[], ref: string) {
  const ways = new Map(list.filter(e => e.type === 'way').map(e => [String(e.id), e]));
  const named = new Set<string>(), consumed = new Set<string>(), turns: Restriction[] = [];
  for (const r of list.filter(e => e.type === 'relation')) {
    const tags = r.tags ?? {}, members: Props[] = r.members ?? [], id = 'relation' + r.id;
    if (tags.type === 'route' && tags.route === 'road' && tags.ref === ref) {
      for (const v of members)
        if (v.type === 'way')
          named.add(String(v.ref));
      continue;
    }
    if (tags.type === 'restriction') {
      const get = (role: string, type: string) => members.find(m => m.role === role && m.type === type)?.ref;
      const via = get('via', 'node'), from = get('from', 'way'), to = get('to', 'way');
      if (via && from && to && tags.restriction)
        turns.push({ via: String(via), from: String(from), to: String(to), only: tags.restriction.startsWith('only_') });
      else
        unknown.push(id + ' unsupported restriction, expected one via node');
      continue;
    }
    const layer = tags.building ? 'buildings' : tags.natural === 'water' || tags.water ? 'water' : tags.landuse ? 'land-use' : tags.place ? 'places' : tags.natural ? 'cover' : null;
    if (tags.type !== 'multipolygon' || !layer) {
      unknown.push(id + ' ' + (tags.type ?? 'untyped'));
      continue;
    }
    const rings: {
      path: XY[];
      inner: boolean;
      refs: string[];
    }[] = [];
    for (const inner of [false, true]) {
      const parts = members.filter(m => m.type === 'way' && (m.role === 'inner') === inner).map(m => ({ ref: String(m.ref), points: (ways.get(String(m.ref))?.nodes ?? []).map(String) as string[] }));
      while (parts.length) {
        const first = parts.pop()!, chain = first.points.slice(), refs = [first.ref];
        while (chain.length > 1 && chain[0] !== chain.at(-1)) {
          const i = parts.findIndex(v => v.points[0] === chain.at(-1) || v.points.at(-1) === chain.at(-1));
          if (i < 0)
            break;
          const part = parts.splice(i, 1)[0];
          refs.push(part.ref);
          if (part.points[0] !== chain.at(-1))
            part.points.reverse();
          for (let j = 1; j < part.points.length; j++)
            chain.push(part.points[j]);
        }
        if (chain.length < 4 || chain[0] !== chain.at(-1) || chain.some(k => !nodes.has(k))) {
          unknown.push(id + ' unclosed members ' + refs.join(','));
          continue;
        }
        rings.push({ path: chain.map(k => nodes.get(k)!), inner, refs });
      }
    }
    const outer = rings.filter(v => !v.inner);
    for (const h of rings.filter(v => v.inner))
      if (!outer.some(o => inside(h.path[0], o.path)))
        unknown.push(id + ' orphan inner ring ' + h.refs);
    for (const [i, o] of outer.entries()) {
      const holes = rings.filter(v => v.inner && inside(v.path[0], o.path));
      for (const ring of [o, ...holes])
        for (const key of ring.refs)
          consumed.add(key);
      (layers[layer] ??= []).push({
        type: 'Feature', geometry: { type: 'Polygon', coordinates: [o.path, ...holes.map(h => h.path)] }, properties: {
          ...tags, id: id + '-' + i, kind: tags.water ?? tags.place ?? 'lake', use: tags.landuse ?? tags.building, cover: tags.natural === 'wood' ? 'broadleaf-forest' : tags.natural
        }
      });
    }
  }
  return { named, consumed, turns };
}
