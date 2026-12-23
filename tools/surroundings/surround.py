def surroundings(files, route, out_file, say=print):
    """Picks what stands beside the highway out of OpenStreetMap extracts and packs it into one file."""
    import json, lzma, math, os, time
    import numpy as np, osmium
    from scipy.spatial import cKDTree
    KX, KY = 111320.0 * math.cos(math.radians(50.3)), 111200.0
    pts = []
    for (a, b), (c, d) in zip(route, route[1:]):
        x, y, u, v = a * KY, b * KX, c * KY, d * KX; n = max(1, int(math.hypot(u - x, v - y) / 40))
        pts += [(x + (u - x) * k / n, y + (v - y) * k / n) for k in range(n)]
    pts.append((route[-1][0] * KY, route[-1][1] * KX)); tree = cKDTree(np.array(pts))
    # Coarse 2 km squares near the route throw out most of the province before any exact distance is worked out.
    CELL, WIDE = 2000.0, set()
    for x, y in pts[::25]:
        i, j = int(x // CELL), int(y // CELL)
        WIDE.update((i + p, j + q) for p in range(-5, 6) for q in range(-5, 6))
    def near(geom, reach):
        p = [(a * KY, b * KX) for a, b in geom]
        q = [p[0]]
        for a, b in zip(p, p[1:]):
            n = min(200, max(1, int(math.hypot(b[0] - a[0], b[1] - a[1]) / max(60, reach / 4))))
            q += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(1, n + 1)]
        q = [g for g in q if (int(g[0] // CELL), int(g[1] // CELL)) in WIDE]
        return bool(q) and float(tree.query(np.array(q), distance_upper_bound=reach)[0].min()) < reach
    def thin(geom, tol):
        """Leaves out points that lie within `tol` metres of the line between their neighbours."""
        if len(geom) < 4 or tol <= 0: return geom
        p = [(a * KY, b * KX) for a, b in geom]; keep, stack = {0, len(p) - 1}, []
        # A closed outline is split at its farthest point, so that it keeps its shape.
        if p[0] == p[-1]:
            m = max(range(len(p)), key=lambda i: math.hypot(p[i][0] - p[0][0], p[i][1] - p[0][1])); keep.add(m); stack += [(0, m), (m, len(p) - 1)]
        else: stack.append((0, len(p) - 1))
        while stack:
            i, j = stack.pop()
            if j - i < 2: continue
            ax, ay = p[i]; dx, dy = p[j][0] - ax, p[j][1] - ay; size = math.hypot(dx, dy); best, at = -1.0, i
            for k in range(i + 1, j):
                d = abs((p[k][0] - ax) * dy - (p[k][1] - ay) * dx) / size if size > 0 else math.hypot(p[k][0] - ax, p[k][1] - ay)
                if d > best: best, at = d, k
            if best > tol: keep.add(at); stack += [(i, at), (at, j)]
        return [geom[i] for i in sorted(keep)]
    def packed(geom):
        """Whole millionths of a degree, each point as the step from the one before: [lat, lon, dlat, dlon, ...]."""
        r, a, b = [], 0, 0
        for la, lo in geom:
            x, y = round(la * 1e6), round(lo * 1e6); r += [x - a, y - b]; a, b = x, y
        return r
    USE = {'farmland', 'farmyard', 'orchard', 'vineyard', 'plant_nursery', 'greenhouse_horticulture', 'animal_keeping', 'meadow', 'allotments', 'forest', 'logging', 'grass', 'village_green', 'recreation_ground', 'cemetery',
           'quarry', 'landfill', 'reservoir', 'basin', 'aquaculture', 'residential', 'industrial', 'commercial', 'retail', 'railway', 'depot', 'port', 'military', 'construction', 'brownfield', 'greenfield', 'religious', 'education', 'institutional', 'winter_sports'}
    NATURE = {'wood', 'water', 'wetland', 'scrub', 'heath', 'grassland', 'fell', 'tundra', 'sand', 'beach', 'shingle', 'mud', 'bare_rock', 'scree', 'rock', 'glacier'}
    PLAY = {'park', 'golf_course', 'pitch', 'marina', 'garden', 'stadium', 'track'}
    BIG = {'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link'}
    SMALL = {'residential', 'unclassified', 'living_street', 'road', 'service', 'track'}
    FARM = {'barn', 'farm', 'farm_auxiliary', 'greenhouse', 'silo', 'stable', 'cowshed', 'sty', 'poultry_house', 'storage_tank'}
    MADE = {'silo', 'storage_tank', 'water_tower', 'chimney', 'mast', 'tower', 'communications_tower', 'lighthouse', 'wildlife_crossing', 'pier', 'crane', 'cooling_tower', 'bunker_silo', 'gantry', 'embankment', 'dyke', 'works', 'wastewater_plant'}
    TAGS = {'highway', 'railway', 'waterway', 'landuse', 'natural', 'leisure', 'building', 'man_made', 'power', 'aeroway', 'amenity', 'tourism', 'shop', 'place', 'name', 'ref', 'service', 'surface', 'tracktype', 'lanes', 'oneway', 'width', 'bridge', 'tunnel', 'layer', 'covered', 'access', 'junction',
            'height', 'min_height', 'building:levels', 'roof:shape', 'roof:height', 'roof:colour', 'roof:material', 'building:colour', 'building:material', 'crop', 'produce', 'trees', 'leaf_type', 'leaf_cycle', 'wetland', 'water', 'intermittent', 'usage', 'gauge', 'electrified', 'passenger_lines', 'operator', 'station',
            'voltage', 'cables', 'line', 'design', 'content', 'sport', 'religion', 'barrier', 'cutting', 'maxspeed', 'lit', 'sidewalk', 'crossing:barrier', 'crossing:light', 'type', 'ele', 'population', 'species', 'genus', 'golf'}
    def kind(t, node):
        """The group a thing belongs to, how far from the highway it still counts, and how much its outline may be simplified, in metres."""
        h, r, w, m, n = t.get('highway'), t.get('railway'), t.get('waterway'), t.get('man_made'), t.get('natural')
        if node:
            if n == 'tree': return 'points', 250, 0
            if h == 'street_lamp': return 'points', 250, 0
            if t.get('power') in ('tower', 'portal'): return 'points', 2000, 0
            if r in ('level_crossing', 'station', 'halt', 'signal'): return 'points', 3000, 0
            if m in MADE: return 'points', 4000, 0
            if t.get('amenity') in ('fuel', 'place_of_worship', 'school', 'restaurant', 'fast_food', 'hospital') or t.get('tourism') in ('hotel', 'motel', 'camp_site', 'attraction', 'viewpoint') or t.get('shop') in ('farm', 'supermarket', 'mall', 'car'): return 'points', 1000, 0
            if w == 'waterfall': return 'points', 5000, 0
            return None
        if 'building' in t and t['building'] != 'no': return 'buildings', 3500 if t['building'] in FARM else 1500, .3
        if r in ('rail', 'light_rail', 'narrow_gauge', 'subway', 'platform', 'turntable'): return 'rail', 5000, .5
        if h in BIG: return 'streets', 5000, .7
        if h in SMALL:
            if t.get('service') in ('driveway', 'parking_aisle', 'drive-through', 'emergency_access'): return 'streets', 400, .7
            return 'streets', 1000 if h == 'track' or h == 'service' else 2500, .7
        if m in MADE: return 'points', 4000, .5
        if t.get('aeroway') in ('runway', 'taxiway', 'aerodrome', 'apron', 'hangar', 'terminal'): return 'land', 4000, 1
        if t.get('power') in ('line', 'substation'): return 'power', 3000, .5
        if n in ('tree_row', 'cliff', 'ridge'): return 'land', 1500, 1
        if n in NATURE or t.get('landuse') in USE or t.get('leisure') in PLAY or w == 'riverbank': return 'land', 6000, 2
        if t.get('amenity') == 'parking': return 'land', 1200, 1
        if w in ('river', 'canal'): return 'water', 8000, 1.5
        if w in ('stream', 'ditch', 'drain'): return 'water', 1500, 1
        return None
    KEYS = osmium.filter.KeyFilter('highway', 'railway', 'waterway', 'landuse', 'natural', 'leisure', 'building', 'man_made', 'power', 'aeroway', 'amenity', 'tourism', 'shop')
    groups = {k: {} for k in ('land', 'water', 'rail', 'streets', 'buildings', 'power', 'points')}
    slim = lambda t: {k: v for k, v in t.items() if k in TAGS}
    closed = lambda g: len(g) > 3 and g[0] == g[-1]
    for number, path in enumerate(files, 1):
        t0 = time.time(); say(f'map {number} of {len(files)}: looking for joined shapes')
        rels, need = {}, set()
        for r in osmium.FileProcessor(path, osmium.osm.RELATION).with_filter(osmium.filter.KeyFilter('natural', 'landuse', 'leisure', 'building', 'waterway', 'aeroway')):
            t = dict(r.tags)
            if t.get('type') != 'multipolygon' or not kind(t, False): continue
            m = [(x.ref, 'i' if x.role == 'inner' else 'o') for x in r.members if x.type == 'w']; rels[r.id] = (t, m); need.update(ref for ref, _ in m)
        say(f'map {number} of {len(files)}: reading farms, forests, rivers, railways, streets and buildings (this is the long part)')
        parts, seen = {}, 0; places = osmium.index.create_map('flex_mem')
        def line(o):
            g = []
            for n in o.nodes:
                try: spot = places.get(n.ref)
                except KeyError: continue
                if spot.valid(): g.append((spot.lat, spot.lon))
            return g
        for o in osmium.FileProcessor(path, osmium.osm.NODE | osmium.osm.WAY).with_locations(places).with_filter(KEYS):
            seen += 1
            if seen % 500000 == 0: say(f'  {seen:,} things looked at, {(time.time() - t0) / 60:.1f} min')
            node = o.is_node(); t = dict(o.tags); k = kind(t, node); wanted = not node and o.id in need
            if not k and not wanted: continue
            if node: g = [(o.location.lat, o.location.lon)]
            else: g = [(n.location.lat, n.location.lon) for n in o.nodes if n.location.valid()]
            if not g: continue
            if wanted: parts[o.id] = g
            if k and near(g, k[1]): groups[k[0]][('n' if node else 'w', o.id)] = [('n' if node else 'w') + str(o.id), slim(t), [packed(thin(g, k[2]))]]
        missing = need - set(parts)
        if missing:
            say(f'map {number} of {len(files)}: fetching the outlines of joined shapes')
            for o in osmium.FileProcessor(path, osmium.osm.WAY).with_filter(osmium.filter.IdFilter(missing)):
                g = line(o)
                if g: parts[o.id] = g
        for i, (t, m) in rels.items():
            shapes = [(role, parts[ref]) for ref, role in m if ref in parts]; name, reach, tol = kind(t, False)
            if not any(near(g, reach) for _, g in shapes): continue
            e = [f'r{i}', slim(t), [packed(thin(g, tol)) for _, g in shapes], ''.join(role for role, _ in shapes)]
            lost = sum(ref not in parts for ref, _ in m)
            if lost: e.append(lost)
            # A shape on the border is in both maps; the copy with more of its outline stays.
            old = groups[name].get(('r', i))
            if not old or len(old[3]) < len(e[3]): groups[name][('r', i)] = e
        say(f'map {number} of {len(files)}: done in {(time.time() - t0) / 60:.1f} min; so far ' + ', '.join(f'{len(v):,} {k}' for k, v in groups.items()))
    say('packing')
    head = {'schema': 'tcr-surroundings/1', 'made': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'copyright': 'OpenStreetMap contributors, ODbL 1.0', 'source': [os.path.basename(f) for f in files],
            'item': '[id with n, w or r in front, tags, outlines, and for joined shapes one letter per outline (o outer, i inner) and the number of missing outlines]', 'outline': 'millionths of a degree: lat, lon, then steps from the point before',
            'groups': {k: list(v.values()) for k, v in groups.items()}}
    data = json.dumps(head, separators=(',', ':'), ensure_ascii=False).encode('utf-8')
    with open(out_file + '.part', 'wb') as f: f.write(lzma.compress(data, preset=6))
    os.replace(out_file + '.part', out_file)
    say(f'Done: {out_file}, {os.path.getsize(out_file) / 1e6:.1f} MB. Send this one file back.')
    return {k: len(v) for k, v in groups.items()}
