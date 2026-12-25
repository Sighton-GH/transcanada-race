def roadside(files, route, out_file, say=print):
    """Picks the poles, wires, fences and walls beside the highway out of OpenStreetMap extracts, into one file."""
    import json, lzma, math, os, time
    import numpy as np, osmium
    from scipy.spatial import cKDTree
    KX, KY = 111320.0 * math.cos(math.radians(50.3)), 111200.0
    pts = []
    for (a, b), (c, d) in zip(route, route[1:]):
        x, y, u, v = a * KY, b * KX, c * KY, d * KX; n = max(1, int(math.hypot(u - x, v - y) / 40))
        pts += [(x + (u - x) * k / n, y + (v - y) * k / n) for k in range(n)]
    pts.append((route[-1][0] * KY, route[-1][1] * KX)); tree = cKDTree(np.array(pts))
    def near(geom, reach):
        """True where any part of the line lies within `reach` metres of the highway."""
        p = [(a * KY, b * KX) for a, b in geom]; q = [p[0]]
        for a, b in zip(p, p[1:]):
            n = min(200, max(1, int(math.hypot(b[0] - a[0], b[1] - a[1]) / max(40, reach / 4))))
            q += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(1, n + 1)]
        return float(tree.query(np.array(q), distance_upper_bound=reach)[0].min()) < reach
    def packed(geom):
        """Whole millionths of a degree, each point as the step from the one before: [lat, lon, dlat, dlon, ...]."""
        r, a, b = [], 0, 0
        for la, lo in geom:
            x, y = round(la * 1e6), round(lo * 1e6); r += [x - a, y - b]; a, b = x, y
        return r
    TAGS = {'power', 'voltage', 'cables', 'wires', 'circuits', 'location', 'line', 'design', 'material', 'height', 'structure', 'transformer', 'man_made', 'utility', 'communication', 'telecom', 'telecom:medium', 'barrier', 'wall', 'fence_type', 'highway', 'lamp_mount', 'support', 'lit', 'operator', 'layer', 'tunnel', 'bridge'}
    # Wires that run underground or through a building are not seen.
    hidden = lambda t: t.get('location') in ('underground', 'underwater', 'indoor') or t.get('tunnel', 'no') != 'no' or t.get('telecom:medium') == 'underground'
    def kind(t, node):
        p, m, b = t.get('power'), t.get('man_made'), t.get('barrier')
        if node:
            if p in ('pole', 'tower', 'portal', 'terminal', 'transformer') or m in ('utility_pole', 'telephone_pole', 'communications_pole', 'pole') or t.get('telecom') == 'pole': return 'poles', 1500
            if t.get('highway') == 'street_lamp': return 'lamps', 400
            return None
        if p in ('line', 'minor_line') and not hidden(t): return 'wires', 2500
        if (t.get('communication') == 'line' or t.get('telecom') == 'line' or m == 'telephone_line' or t.get('utility') == 'telecom') and not hidden(t): return 'wires', 1500
        if b in ('fence', 'wall', 'retaining_wall', 'hedge', 'guard_rail', 'jersey_barrier', 'noise_barrier', 'cable_barrier', 'city_wall'): return 'barriers', 250
        return None
    KEYS = osmium.filter.KeyFilter('power', 'man_made', 'communication', 'telecom', 'utility', 'barrier', 'highway')
    groups = {k: {} for k in ('poles', 'wires', 'barriers', 'lamps')}
    for number, path in enumerate(files, 1):
        t0, seen = time.time(), 0; say(f'map {number} of {len(files)}: looking for poles, wires, fences and walls (this is the long part)')
        for o in osmium.FileProcessor(path, osmium.osm.NODE | osmium.osm.WAY).with_locations('flex_mem').with_filter(KEYS):
            seen += 1
            if seen % 500000 == 0: say(f'  {seen:,} things looked at, {(time.time() - t0) / 60:.1f} min')
            node = o.is_node(); t = {x.k: x.v for x in o.tags}; k = kind(t, node)
            if not k: continue
            g = [(o.location.lat, o.location.lon)] if node else [(n.location.lat, n.location.lon) for n in o.nodes if n.location.valid()]
            if not g or not near(g, k[1]): continue
            name = ('n' if node else 'w') + str(o.id); item = [name, {a: b for a, b in t.items() if a in TAGS}, packed(g)]
            # Which of a line's points carry a pole: the pole's own number is kept beside each point.
            if k[0] == 'wires': item.append([n.ref for n in o.nodes if n.location.valid()])
            groups[k[0]][name] = item
        say(f'map {number} of {len(files)}: done in {(time.time() - t0) / 60:.1f} min; so far ' + ', '.join(f'{len(v):,} {k}' for k, v in groups.items()))
    poles = groups['poles']
    for item in groups['wires'].values(): item[3] = ''.join('1' if f'n{ref}' in poles else '0' for ref in item[3])
    head = {'schema': 'tcr-roadside/1', 'made': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'copyright': 'OpenStreetMap contributors, ODbL 1.0', 'source': [os.path.basename(f) for f in files],
            'item': '[id with n or w in front, tags, outline, and for wires one digit per point: 1 where a mapped pole or tower stands]', 'outline': 'millionths of a degree: lat, lon, then steps from the point before',
            'groups': {k: list(v.values()) for k, v in groups.items()}}
    with open(out_file + '.part', 'wb') as f: f.write(lzma.compress(json.dumps(head, separators=(',', ':'), ensure_ascii=False).encode('utf-8'), preset=6))
    os.replace(out_file + '.part', out_file)
    say(f'Done: {out_file}, {os.path.getsize(out_file) / 1e6:.2f} MB. Send this one file back.')
    return {k: len(v) for k, v in groups.items()}
