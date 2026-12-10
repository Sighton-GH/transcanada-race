"""Compile offline Ottawa-v2 worklists and an opt-in Horseshoe Bay mesh pilot."""

import argparse
import bisect
import gzip
import io
import json
import math
from pathlib import Path
import subprocess
import tempfile

from build_town_incidence import build as build_source_incidence
from package_refined_overlays import ROOT, encode, require, sha
from road_height_evidence import height_blockers_for_tile, road_height_blockers
from road_inventory_evidence import inventory_for_tile, read_cypress_inventory
from structure_crossings import collect_structures, crossing_blockers


PUBLIC = ROOT / "public"
DATA = ROOT / "assets/geodata"
NATIONAL = DATA / "national-packages-ottawa-v2/manifest.json"
NATIONAL_ROUTE = DATA / "national-route-candidate-ottawa-v2.json.gz"
TOWN_INVENTORY = DATA / "national-town-inventory.json"
BC_BOUNDARIES = DATA / "bc-municipal-boundaries-provenance.json"
WEST_VANCOUVER = "bc-municipality-121"
WEST_VANCOUVER_BINDINGS = DATA / "town-junctions-bc-municipality-121-b5a41cde448af1c5.json.gz"
WEST_VANCOUVER_BOUNDARY_SHA256 = "03958647d2bd6a9e0601c1b7f767bf41f7c5cffa6a7e137ac60babe53d58dea9"
OPENING_REPORT = DATA / "horseshoe-build-report.json"
OPENING_HEIGHTS = DATA / "horseshoe-hrdem-samples.json"
OPENING_HEIGHT_EVIDENCE = DATA / "cypress-bowl-lidar-2025.json"
PILOT_SEAM_M = 32
MAXIMUM_PILOT_MANIFEST_BYTES = 64 * 1024
FIELDS = ["longitude", "latitude", "canonicalChainageMetres", "groundCGVD2013Metres",
          "groundWGS84EllipsoidalMetres", "roadSurfaceWGS84EllipsoidalMetres"]
EARTH_RADIUS_M = 6_371_008.8


def checked_tile(desc):
    raw = (ROOT / desc["path"]).read_bytes()
    require(len(raw) == desc["bytes"] and sha(raw) == desc["sha256"], f"Bad source tile: {desc['id']}")
    content = gzip.decompress(raw)
    require(len(content) == desc["contentBytes"] and sha(content) == desc["contentSha256"],
            f"Bad source tile content: {desc['id']}")
    data = json.loads(content)
    require(data["id"] == desc["id"] and data["startChainage"] == desc["startChainage"]
            and data["endChainage"] == desc["endChainage"] and data["sampleFields"] == FIELDS
            and len(data["samples"]) == desc["sampleCount"]
            and len(data["sourceSections"]) == desc["sourceSectionCount"], f"Bad source tile identity: {desc['id']}")
    return data


def pilot_source_refs(national, start, end):
    refs = [ref for ref in national["tiles"] if ref["startChainage"] < end and start < ref["endChainage"]]
    require(refs and refs[0]["startChainage"] <= start < end <= refs[-1]["endChainage"],
            "The source tiles do not cover the pilot interval")
    require(all(west["endChainage"] == east["startChainage"] for west, east in zip(refs, refs[1:])),
            "The pilot source tiles are not contiguous")
    return refs


def pilot_source_span(national, start, end):
    refs = pilot_source_refs(national, start, end)
    samples, sections = [], []
    for ref in refs:
        tile = checked_tile(ref)
        if samples:
            require(samples[-1] == tile["samples"][0], "The pilot source tiles disagree at their boundary")
        samples.extend(tile["samples"][1:] if samples else tile["samples"])
        sections.extend(tile["sourceSections"])
    return refs, {"samples": samples, "sourceSections": sections}


def pilot_source_span_entries(refs):
    if len(refs) == 1:
        return None
    return [dict(id=ref["id"], startChainageMetres=ref["startChainage"], endChainageMetres=ref["endChainage"],
                 contentSha256=ref["contentSha256"]) for ref in refs]


def matches_pilot_source(pilot, national, start, end):
    refs = pilot_source_refs(national, start, end)
    if pilot.get("candidateContentSha256") != national["candidateContentSha256"]:
        return False
    expected = pilot_source_span_entries(refs)
    if expected is None:
        return "pilotOttawaSourceTiles" not in pilot and pilot.get("pilotOttawaSourceTileSha256") == refs[0]["contentSha256"]
    # Older Hope bridge manifests use the descriptor's field names.
    bridge_entries = [{key: ref[key] for key in ("id", "startChainage", "endChainage", "contentSha256")} for ref in refs]
    return ("pilotOttawaSourceTileSha256" not in pilot
            and pilot.get("pilotOttawaSourceTiles") in (expected, bridge_entries))


def atomic_write(path, raw):
    if path.is_file() and path.read_bytes() == raw:
        return
    with tempfile.NamedTemporaryFile(dir=path.parent, prefix=".compile-", delete=False) as f:
        temp = Path(f.name)
        f.write(raw)
    try:
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)


def pack(raw):
    stream = io.BytesIO()
    with gzip.GzipFile(filename="", mode="wb", compresslevel=6, mtime=0, fileobj=stream) as zipped:
        zipped.write(raw)
    return stream.getvalue()


def cached(cache, inputs, build):
    key = sha(encode(inputs))
    pointer = cache / f"{key}.ref"
    if pointer.exists():
        digest = pointer.read_text()
        if len(digest) == 64 and all(c in "0123456789abcdef" for c in digest):
            artifact = cache / f"{digest}.blob"
            if artifact.is_file():
                raw = artifact.read_bytes()
                if sha(raw) == digest:
                    return raw, True
    raw = build()
    digest = sha(raw)
    atomic_write(cache / f"{digest}.blob", raw)
    atomic_write(pointer, digest.encode())
    return raw, False


def lane_rows(sections):
    return [
        {"sourceId": s["sourceId"], "startChainage": s["startChainage"], "endChainage": s["endChainage"],
         "laneCount": s.get("sourceLaneCount"), "direction": s.get("direction") or "Unknown",
         "permitStatus": "unverified"} for s in sections
    ]


def horizontal_gap_metres(a, b):
    phi, psi = math.radians(a[1]), math.radians(b[1])
    dy, dx = psi - phi, math.radians(b[0] - a[0])
    chord = math.sin(dy / 2)**2 + math.cos(phi) * math.cos(psi) * math.sin(dx / 2)**2
    return 2 * EARTH_RADIUS_M * math.asin(math.sqrt(min(1, max(0, chord))))


def source_span(code, section, start=None, end=None):
    return {"code": code, "sourceId": section["sourceId"],
            "startChainage": section["startChainage"] if start is None else start,
            "endChainage": section["endChainage"] if end is None else end}


def seam_status(left, right):
    a, b = left["samples"][-1], right["samples"][0]
    gap = horizontal_gap_metres(a, b)
    issues = []
    if abs(a[2] - b[2]) > .0001 or math.hypot(gap, a[4] - b[4]) > .02:
        issues.append(source_span("ground-seam-mismatch", left["sourceSections"][-1], a[2], b[2]))
    if a[5] is None or b[5] is None:
        issues.append(source_span("unverified-road-seam", left["sourceSections"][-1], a[2], b[2]))
    elif math.hypot(gap, a[5] - b[5]) > .02:
        issues.append(source_span("road-seam-mismatch", left["sourceSections"][-1], a[2], b[2]))
    for entry in issues:
        entry.update(nextSourceId=right["sourceSections"][0]["sourceId"],
                     chainageMetres=a[2], horizontalGapMetres=gap)
    return issues


def build_worklist(tile, left, right, crossings=(), height_blockers=(), inventory=None):
    chainages = [row[2] for row in tile["samples"]]
    missing = [row[5] is None for row in tile["samples"]]
    issues = []
    for sec in tile["sourceSections"]:
        lo, hi = sec["startChainage"], sec["endChainage"]
        first = bisect.bisect_right(chainages, lo) - 1
        last = bisect.bisect_left(chainages, hi)
        if any(missing[first:last + 1]):
            structure = sec.get("structure") not in (None, "None", "Unknown", "Road")
            entry = source_span("missing-deck-or-covered-road-height" if structure else "missing-road-height", sec)
            entry.update(structureId=sec.get("structureId"), structureType=sec.get("structure"))
            issues.append(entry)
        # Direction metadata does not prove legal movements through junctions.
        issues.append(source_span("permitted-turns-unverified", sec))
    issues.extend(seam_status(left, tile) if left else [])
    issues.extend(seam_status(tile, right) if right else [])
    issues.extend(crossings)
    issues.extend(height_blockers)
    work = {
        "schemaVersion": 1, "kind": "offline-world-tile-worklist",
        "id": tile["id"], "startChainage": tile["startChainage"], "endChainage": tile["endChainage"],
        "laneEvidence": lane_rows(tile["sourceSections"]), "blockers": issues,
        "meshStatus": "blocked-no-certified-road-and-2d-terrain",
        "collisionReady": False, "productionReady": False,
    }
    if inventory is not None:
        work["roadInventoryEvidence"] = inventory
    return work


def source_window(neighbor, end):
    if neighbor is None:
        return None
    # Only this shared endpoint can affect the neighbor's output.
    i = -1 if end else 0
    return [neighbor["samples"][i], neighbor["sourceSections"][i]["sourceId"]]


def tile_crossings(crossings, chainages, start, end):
    # A contact exactly at the shared endpoint blocks both adjacent tiles.
    return crossings[bisect.bisect_left(chainages, start):bisect.bisect_right(chainages, end)]


def compile_national(manifest, folder, cache, compiler_hash, crossings, crossing_inputs,
                     height_blockers, height_evidence, inventory_source, inventory_stations):
    descriptors = manifest["tiles"]
    crossing_stations = [entry["chainageMetres"] for entry in crossings]
    left = None
    current = checked_tile(descriptors[0])
    results, cache_hits = [], 0
    for i, desc in enumerate(descriptors):
        right = checked_tile(descriptors[i + 1]) if i + 1 < len(descriptors) else None
        contacts = tile_crossings(crossings, crossing_stations, desc["startChainage"], desc["endChainage"])
        observed = height_blockers_for_tile(height_blockers, desc["startChainage"], desc["endChainage"])
        inventory = inventory_for_tile(inventory_stations, desc["startChainage"], desc["endChainage"])
        inputs = [compiler_hash, desc["contentSha256"],
                  source_window(left, True), source_window(right, False), contacts, observed]
        if inventory is not None:
            inputs.append(inventory)
        issue_bytes, hit = cached(cache, inputs,
                                  lambda: encode(build_worklist(current, left, right, contacts, observed, inventory)))
        cache_hits += hit
        digest = sha(issue_bytes)
        path = f"work-{digest}.json"
        atomic_write(folder / path, issue_bytes)
        results.append({"source": desc, "worklist": path, "worklistSha256": digest})
        left, current = current, right
    result = {
        "schemaVersion": 1, "kind": "offline-world-build-manifest",
        "candidateVersion": "ottawa-v2", "candidateContentSha256": manifest["candidateContentSha256"],
        "canonicalLengthMetres": manifest["canonicalLengthMetres"], "tiles": results,
        "checkpoints": manifest["checkpoints"], "checkpointSpacingMetres": manifest["checkpointSpacingMetres"],
        "structureCrossings": {
            "sourceCRS": "EPSG:4617", "observedContactCount": len(crossings), "municipalSources": crossing_inputs,
            "method": "Point contacts with separate NRN bridge/tunnel lines; source-chord chainage estimate. "
                      "Not a verified vertical order, road height, permitted turn or complete structure inventory.",
        },
        "roadHeightObservations": [height_evidence],
        "roadInventoryObservations": [inventory_source],
        "generatedMeshMetres": 0, "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0,
        "productionReady": False,
    }
    atomic_write(folder / "manifest.json", encode(result))
    return len(results), cache_hits


def read_town_boundaries():
    provenance = json.loads(BC_BOUNDARIES.read_bytes())
    raw = (ROOT / provenance["sourcePath"]).read_bytes()
    require(len(raw) == provenance["sourceBytes"] and sha(raw) == provenance["sourceSha256"],
            "Changed BC municipal boundary archive")
    content = gzip.decompress(raw)
    require(sha(content) == provenance["sourceContentSha256"], "Changed BC municipal boundary content")
    boundaries = json.loads(content)
    require(boundaries["crs"]["properties"]["name"] == "urn:ogc:def:crs:EPSG::4617"
            and provenance["exportCRS"] == "EPSG:4617"
            and len(boundaries["features"]) == provenance["featureCount"], "Invalid BC municipal boundary snapshot")
    by_id = {f["properties"]["LGL_ADMIN_AREA_ID"]: f for f in boundaries["features"]}
    require(len(by_id) == provenance["featureCount"], "Duplicate municipal boundary ID")
    return provenance, by_id


def read_town_binding():
    raw = WEST_VANCOUVER_BINDINGS.read_bytes()
    digest = sha(raw)
    require(digest == "b5a41cde448af1c5825c06e833f9650614c403c11ba193a7b9af398d137c9c88",
            "Changed West Vancouver official junction binding")
    binding = json.loads(gzip.decompress(raw))
    incidence_raw = (ROOT / binding["incidencePath"]).read_bytes()
    require(sha(incidence_raw) == binding["incidenceSha256"], "Invalid jurisdiction incidence binding")
    return binding, json.loads(gzip.decompress(incidence_raw)), digest


def junction_evidence(nodes, roads, source, binding, incidence):
    require(binding["kind"] == "offline-nrn-junction-bindings" and binding["sourceCRS"] == "EPSG:4617"
            and binding["townId"] == incidence["townId"] == source["id"]
            and incidence["municipalSourceSha256"] == source["sourceSha256"]
            and incidence["boundarySourceId"] == source["sourceBoundaryId"],
            "Official junctions do not match this municipal snapshot")
    # A positional binding must match the full ordered incidence, not just the node count.
    require(nodes == incidence["nodes"], "Official junctions no longer match ordered road endpoints")
    require([row["node"] for row in binding["nodeBindings"]] == list(range(len(nodes))),
            "Invalid positional junction binding")
    road_ids = {road["sourceId"] for road in roads}
    require(all(record["sourceRoads"] and set(record["sourceRoads"]) <= road_ids
                for record in binding["blockedPassages"]), "Blocked passage references missing source roads")
    return {"sourceCRS": binding["sourceCRS"], "license": binding["license"],
            "nodeBindings": binding["nodeBindings"], "blockedPassages": binding["blockedPassages"]}


def compile_town_inputs(manifest, route, folder, cache, compiler_hash):
    from shapely.geometry import shape
    from shapely.prepared import prep

    inventory = json.loads(TOWN_INVENTORY.read_bytes())
    provenance, boundaries = read_town_boundaries()
    binding, incidence, binding_digest = read_town_binding()
    towns, cache_hits = [], 0
    structures = {}
    for entry in inventory["officialBoundaryExtractions"]:
        boundary = boundaries.get(entry["sourceBoundaryId"])
        require(entry["fullSourcePolygonExtraction"] and entry["boundarySource"] == provenance["sourcePath"]
                and boundary is not None and boundary["properties"]["ADMIN_AREA_NAME"] == entry["officialName"],
                f"Municipal road collection has no matching official polygon: {entry['id']}")
        boundary_geometry = boundary["geometry"]
        boundary_hash = sha(encode(boundary_geometry))
        source = (ROOT / entry["sourcePath"]).read_bytes()
        require(len(source) == entry["sourceBytes"] and sha(source) == entry["sourceSha256"],
                f"Invalid whole-town source: {entry['id']}")
        raw = gzip.decompress(source)
        collection = json.loads(raw)
        require(sha(raw) == entry["sourceContentSha256"] and len(collection["features"]) == entry["roadCount"]
                and collection["crs"]["properties"]["name"] == provenance["exportCRS"],
                f"Invalid municipal extraction or CRS: {entry['id']}")
        collect_structures(collection, entry["id"], structures)
        is_bound = entry["id"] == WEST_VANCOUVER

        def build_town():
            polygon = shape(boundary_geometry)
            require(polygon.geom_type in ("Polygon", "MultiPolygon") and polygon.is_valid and not polygon.is_empty,
                    f"Invalid municipal polygon: {entry['id']}")
            prepared = prep(polygon)
            require(all(prepared.intersects(shape(road["geometry"])) for road in collection["features"]),
                    f"Road collection includes a nonintersecting road: {entry['id']}")
            nodes, roads = build_source_incidence(collection["features"], route)
            official = (junction_evidence(nodes, roads, entry, binding, incidence)
                        if is_bound else None)
            return pack(encode({
                "schemaVersion": 1, "kind": "offline-town-topology", "boundaryId": entry["id"],
                "sourceCRS": provenance["exportCRS"], "boundaryGeometry": boundary_geometry,
                "roadCollection": collection, "sourceRoads": roads, "nodes": nodes,
                "officialJunctionEvidence": official, "junctionsVerified": False,
                "publicAccessVerified": False, "collisionReady": False, "productionReady": False,
            }))

        # Only overlapping route sections and the adopted polygon affect this graph.
        # Source changes for other towns must not invalidate its local topology.
        source_ids = {feature["properties"]["sourceId"] for feature in collection["features"]}
        matches = [[i, section["sourceId"], section["reversed"], section["startChainage"], section["endChainage"],
                    [row[:3] for row in route["points"][section["startVertex"]:section["endVertex"] + 1]]]
                   for i, section in enumerate(route["sourceSections"]) if section["sourceId"] in source_ids]
        if is_bound:
            require(boundary_hash == WEST_VANCOUVER_BOUNDARY_SHA256,
                    "West Vancouver official junctions must be rebound after its polygon changes")
        packed, hit = cached(cache, [compiler_hash, "municipal-topology", entry["id"],
                                     entry["sourceSha256"], boundary_hash, sha(encode(matches)),
                                     binding_digest if is_bound else None], build_town)
        digest = sha(packed)
        name = f"topology-{digest}.json.gz"
        atomic_write(folder / name, packed)
        towns.append({"boundaryId": entry["id"], "officialName": entry["officialName"],
                      "roadCount": entry["roadCount"], "path": name, "sha256": digest, "bytes": len(packed),
                      "boundarySourceId": entry["sourceBoundaryId"], "boundaryGeometrySha256": boundary_hash,
                      "sourceSha256": entry["sourceSha256"], "canonicalSourceSectionMatches": len(matches),
                      "officialJunctionBindingSha256": binding_digest if is_bound else None,
                      "licenceAttribution": entry["attribution"], "source": entry["sourcePath"],
                      "junctionsVerified": False, "publicAccessVerified": False, "continuouslyPlayable": False})
        cache_hits += int(hit)
    atomic_write(folder / "manifest.json", encode({"schemaVersion": 2, "towns": towns,
                "candidateContentSha256": manifest["candidateContentSha256"],
                "boundarySource": provenance["sourcePath"], "boundarySourceSha256": provenance["sourceSha256"],
                "boundarySourceLicense": provenance["license"],
                "pendingBoundaries": [t["id"] for t in inventory["townCandidates"] if not t.get("boundaryIds")],
                "productionReady": False, "policy": "Whole official-polygon source roads; access and collisions not verified"}))
    inputs = [{"boundaryId": town["boundaryId"], "sourceSha256": town["sourceSha256"]} for town in towns]
    return len(towns), cache_hits, crossing_blockers(route, structures), inputs


def verified_public(desc):
    path = PUBLIC / desc["url"].lstrip("/")
    raw = path.read_bytes()
    require(len(raw) == desc["bytes"] and sha(raw) == desc["sha256"], f"Invalid source snapshot: {path.name}")
    return path, json.loads(raw)


def interpolation(s, axis, values, interpolate):
    i = bisect.bisect_right(axis, s) - 1
    require(0 <= i < len(axis) and s <= axis[-1], "Elevation or route coverage ends before the pilot")
    if s == axis[i]:
        return values[i]
    fraction = (s - axis[i]) / (axis[i + 1] - axis[i])
    return interpolate(values[i], values[i + 1], fraction)


def mix(a, b, fraction):
    return a + (b - a) * fraction


def pilot_samples(route, national_tile, seam_m=PILOT_SEAM_M, chainage_offset=0, *, ellipsoidal_road=False, additional_seams=()):
    points = route["points"]
    stations = sorted({p["chainage"] for p in points} | {seam_m, *additional_seams})
    axis = [p["chainage"] for p in points]
    ground = national_tile["samples"]
    ground_axis = [p[2] for p in ground]
    ground_positions = [p[:2] for p in ground]
    elevations = [(p[3], p[4] - p[3]) for p in ground]

    def lerp_route(a, b, fraction):
        return {k: mix(a[k], b[k], fraction) for k in ("lon", "lat", "height")}

    def lerp_row(a, b, fraction):
        return tuple(mix(x, y, fraction) for x, y in zip(a, b, strict=True))

    rows = []
    for s in stations:
        p = interpolation(s, axis, points, lerp_route)
        # Bind the preview to the national alignment before inheriting its metadata.
        canonical = s + chainage_offset
        xy = interpolation(canonical, ground_axis, ground_positions, lerp_row)
        require(horizontal_gap_metres((p["lon"], p["lat"]), xy) <= .02,
                f"Preview route differs from Ottawa-v2 at {s:.3f} m; rebind source intervals")
        terrain_ortho, geoid_offset = interpolation(canonical, ground_axis, elevations, lerp_row)
        # Offset converts the datum, not the road surface; use the preview's profile.
        road_height = p["height"] if ellipsoidal_road else p["height"] + geoid_offset
        rows.append([p["lon"], p["lat"], s, terrain_ortho, terrain_ortho + geoid_offset, road_height])
    return rows


def pilot_sections(tile, start, end, chainage_offset=0):
    spans = []
    for section in tile["sourceSections"]:
        a, b = max(section["startChainage"] - chainage_offset, start), min(section["endChainage"] - chainage_offset, end)
        if b > a:
            spans.append(dict(section, startChainage=a, endChainage=b))
    return spans


def compile_pilot(manifest, source_desc, source, folder, cache, compiler_hash):
    world = json.loads((PUBLIC / "world/route-manifest.json").read_bytes())
    route_file, route = verified_public(world["route"])
    terrain_file, terrain = verified_public(world["terrain"])
    report = json.loads(OPENING_REPORT.read_bytes())
    require(report["routeSha256"] == world["route"]["sha256"] and report["terrainSha256"] == world["terrain"]["sha256"]
            and report["hrdemSamplesSha256"] == sha(OPENING_HEIGHTS.read_bytes()),
            "Preview meshes no longer match their recorded elevation sources")
    require(route["origin"] == terrain["origin"] and not route["fullRouteComplete"], "Invalid pilot frames")
    require(all(p["height"] is not None and math.isfinite(p["height"]) for p in route["points"]),
            "Missing independent excerpt road heights")
    return write_pilot_artifacts(manifest, source_desc, source, folder, cache, compiler_hash,
                                 world, route, route_file, terrain_file, report["hrdemSamplesSha256"])


def write_pilot_artifacts(manifest, source_desc, source, folder, cache, compiler_hash,
                          world, route, route_file, terrain_file, road_observation_sha256, *,
                          seam_m=PILOT_SEAM_M, chainage_offset=0, estimates=None,
                          height_datum="HRDEM road reconstruction with estimated geoid conversion; not a survey",
                          mesh_arrays=None, ellipsoidal_road=False, additional_seams=(), source_span=None):
    length = route["points"][-1]["chainage"]
    require(length == world["totalLength"] and world["route"]["startChainage"] == 0, "Invalid pilot route span")
    seams = (seam_m, *additional_seams)
    require(0 < seams[0] and seams[-1] < length and all(a < b for a, b in zip(seams, seams[1:])),
            "Pilot seams must be strictly ordered inside the route")
    require(not additional_seams or mesh_arrays is not None, "Additional pilot seams require pre-split meshes")
    hit = False
    if mesh_arrays is None:
        inputs = [compiler_hash, world["route"]["sha256"], world["terrain"]["sha256"], seam_m]
        geometry, hit = cached(cache, inputs, lambda: subprocess.check_output(
            ["node", str(Path(__file__).with_name("compile_preview_mesh.mjs")), str(route_file), str(terrain_file),
             str(seam_m)], cwd=ROOT))
        mesh_arrays = json.loads(geometry)
    rows = pilot_samples(route, source, seam_m, chainage_offset, ellipsoidal_road=ellipsoidal_road,
                         additional_seams=additional_seams)
    row_indices = {p[2]: i for i, p in enumerate(rows)}
    edges = [0, *(row_indices[s] for s in seams), len(rows) - 1]
    sample_groups = (rows[a:b + 1] for a, b in zip(edges, edges[1:]))
    common = dict(schemaVersion=1, pilotMeshSchema=2, fullRouteComplete=False, productionReady=False,
                  candidateContentSha256=manifest["candidateContentSha256"], maximumGeometrySpacingMetres=12)
    descriptors = []
    for i, (samples, mesh_tile) in enumerate(zip(sample_groups, mesh_arrays, strict=True)):
        start, end = samples[0][2], samples[-1][2]
        sections = pilot_sections(source, start, end, chainage_offset)
        origin, meshes = mesh_tile["origin"], mesh_tile["surfaces"]
        road, shoulder = meshes[0]["positions"], meshes[2]["positions"]
        tile_id = f"horseshoe-pilot-{i:02d}"
        raw = encode(dict(common, kind="development-national-world-tile", id=tile_id,
                          collisionReady=False, roadSurfaceReady=False, startChainage=start, endChainage=end,
                          coordinateReferenceSystem="EPSG:4979 sample references; each mesh uses its own east/up/north frame",
                          heightDatum=height_datum,
                          sampleFields=FIELDS, samples=samples, sourceSections=sections, blockers=[],
                          pilotMeshOrigin=origin, pilotSurfaces=meshes,
                          pilotRoadEdges={"start": road[:6], "end": road[-6:]},
                          pilotShoulderEdges={"start": shoulder[:6], "end": shoulder[-6:]},
                          laneEvidence=lane_rows(sections), measuredSourceIds=route["sourceIds"],
                          estimates=estimates if estimates is not None else
                          ["Estimated road widths and reconstructed height profile",
                           "Legacy preview mesh uses consistent excerpt datum approximation"]))
        zipped = pack(raw)
        digest = sha(zipped)
        # This gzip stream is the asset, not the HTTP transfer encoding.
        path = f"tile-{digest}.bin"
        atomic_write(folder / path, zipped)
        descriptors.append(dict(id=tile_id, startChainage=start, endChainage=end, sampleCount=len(samples),
                                sourceSectionCount=len(sections), productionReady=False, collisionReady=False,
                                path=f"world/stream-pilot/{path}", sha256=digest, bytes=len(zipped),
                                contentSha256=sha(raw), contentBytes=len(raw), encoding="gzip"))
    source_binding = (dict(pilotOttawaSourceTileSha256=source_desc["contentSha256"])
                      if source_span is None else dict(pilotOttawaSourceTiles=source_span))
    pilot_manifest = dict(common, kind="development-national-world-manifest", publicRuntimeManifest=False,
                          canonicalLengthMetres=length, pilotRouteSha256=world["route"]["sha256"],
                          pilotTerrainSha256=world["terrain"]["sha256"], tileCount=len(descriptors), **source_binding,
                          pilotRoadObservationsSha256=road_observation_sha256,
                          totalPackageBytes=sum(d["bytes"] for d in descriptors), tiles=descriptors,
                          generatedMeshMetres=length, collisionVerifiedMetres=0, continuouslyPlayableMetres=0,
                          attribution=world["attribution"], knownLimitations=world["knownLimitations"])
    if chainage_offset:
        pilot_manifest["nationalChainageOffsetMetres"] = chainage_offset
    manifest_bytes = encode(pilot_manifest)
    require(len(manifest_bytes) <= MAXIMUM_PILOT_MANIFEST_BYTES, "Streaming pilot manifest exceeds its byte bound")
    atomic_write(folder / "manifest.json", manifest_bytes)
    return length, len(descriptors), hit


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True, help="Offline output directory; cannot be inside public/")
    parser.add_argument("--cache", type=Path, required=True, help="Shared content-addressed cache outside public/")
    parser.add_argument("--pilot-only", action="store_true", help="Skip Ottawa-v2 worklists and full town inputs")
    parser.add_argument("--alberta-nrn", type=Path, help="Add Calgary source inputs from the pinned English NRN AB 17 GeoPackage")
    parser.add_argument("--bc-nrn", type=Path, help="Scan BC and Alberta structure crossings along the Calgary trip")
    parser.add_argument("--cypress-window", type=Path, help="Add offline Cypress road research from the pinned projected LiDAR window")
    parser.add_argument("--terrain-plan", action="store_true", help="List native MRDEM blocks for first-release scenery")
    parser.add_argument("--terrain-block-cache", type=Path, help="Build offline scenery meshes from the acquired MRDEM block cache")
    parser.add_argument("--geoid", type=Path, help="Local pinned CGG2013a GeoTIFF for the Cypress ribbon or terrain meshes")
    parser.add_argument("--calgary-estimated-grade", action="store_true", help="Also compile the offline Calgary grade candidate")
    args = parser.parse_args()
    terrain_requested = args.terrain_plan or args.terrain_block_cache is not None
    if args.pilot_only and (args.alberta_nrn or args.cypress_window):
        parser.error("--alberta-nrn and --cypress-window need the Ottawa-v2 inputs; omit --pilot-only")
    if args.bc_nrn and not args.alberta_nrn:
        parser.error("--bc-nrn requires --alberta-nrn")
    if terrain_requested and (args.pilot_only or not args.alberta_nrn):
        parser.error("First-release terrain needs --alberta-nrn; omit --pilot-only")
    if args.calgary_estimated_grade and not (args.bc_nrn and args.terrain_block_cache):
        parser.error("--calgary-estimated-grade requires the provincial scan and native terrain inputs")
    if bool(args.cypress_window or args.terrain_block_cache) != bool(args.geoid):
        parser.error("--geoid is required with --cypress-window or --terrain-block-cache")
    folder, cache = args.output.resolve(), args.cache.resolve()
    for path in (folder, cache):
        require(path != PUBLIC and PUBLIC not in path.parents, "Do not publish offline artifacts into public/")
        require((path != ROOT and ROOT not in path.parents) or ROOT / "artifacts/temp" in path.parents,
                "Use an external directory or a directory inside artifacts/temp/")
        path.mkdir(parents=True, exist_ok=True)
    require(folder != cache and folder not in cache.parents and cache not in folder.parents,
            "Output and cache must be separate directories")
    compiler_hash = sha(b"".join(path.read_bytes() for path in [
        Path(__file__), Path(__file__).with_name("compile_preview_mesh.mjs"),
        Path(__file__).with_name("package_refined_overlays.py"), Path(__file__).with_name("build_town_incidence.py"),
        Path(__file__).with_name("structure_crossings.py"),
        Path(__file__).with_name("road_height_evidence.py"),
        Path(__file__).with_name("road_inventory_evidence.py"),
        Path(__file__).with_name("requirements.txt"), ROOT / "package-lock.json",
        *(ROOT / "src/world" / name for name in ("route.ts", "geodesy.ts", "road-surface.ts", "ground-surface.ts",
                                                "terrain.ts", "terrain-surface.ts", "surface-sampler.ts", "bounded-bytes.ts")),
    ]))
    manifest = json.loads(NATIONAL.read_bytes())
    require(manifest["candidateVersion"] == "ottawa-v2" and not manifest["productionReady"]
            and not manifest["fullRouteComplete"] and not manifest["publicRuntimeManifest"], "Wrong source manifest")
    print("Ottawa-v2 remains a source candidate; no artifacts are published.")
    if not args.pilot_only:
        route_raw = gzip.decompress(NATIONAL_ROUTE.read_bytes())
        require(sha(route_raw) == manifest["candidateContentSha256"], "Wrong national route for town incidence")
        route = json.loads(route_raw)
        towns = folder / "towns"
        towns.mkdir(exist_ok=True)
        count, hits, crossings, crossing_inputs = compile_town_inputs(manifest, route, towns, cache, compiler_hash)
        print(f"Municipal topology: {count} whole official-polygon road collections, {hits} cache hits.")

        evidence_raw = OPENING_HEIGHT_EVIDENCE.read_bytes()
        evidence_digest = sha(evidence_raw)
        evidence = json.loads(evidence_raw)
        opening = json.loads((PUBLIC / "world/route-manifest.json").read_bytes())["route"]
        _, excerpt = verified_public(opening)
        height_blockers = road_height_blockers(evidence, evidence_digest, manifest["candidateContentSha256"],
                                               route["sourceSections"], excerpt["points"][-1], opening["sha256"], crossings)
        height_evidence = {"sourceId": evidence["source"]["id"], "path": OPENING_HEIGHT_EVIDENCE.relative_to(ROOT).as_posix(),
                           "contentSha256": evidence_digest, "blockerCount": len(height_blockers)}
        inventory_source, inventory_stations = read_cypress_inventory(manifest["candidateContentSha256"],
                                                                      route["sourceSections"])
        national = folder / "national"
        national.mkdir(exist_ok=True)
        count, hits = compile_national(manifest, national, cache, compiler_hash, crossings, crossing_inputs,
                                       height_blockers, height_evidence, inventory_source, inventory_stations)
        print(f"National worklists: {count} tiles, {hits} cache hits, {len(crossings)} unverified structure contacts "
              f"from the municipal sources, {len(height_blockers)} observation-backed height blockers, "
              "0 m generated or verified for driving.")
        if args.cypress_window:
            from cypress_road_research import compile_research

            geodata = Path(__file__).parent
            research_hash = sha(b"".join(
                [compiler_hash.encode(), *((geodata / name).read_bytes() for name in (
                    "cypress_road_research.py", "sample_lidar_road_window.py", "route_inputs.py", "vertical.py"))]
            ))
            result, hit = compile_research(route, manifest["candidateContentSha256"], args.cypress_window, args.geoid,
                                           folder / "cypress-research", cache, research_hash,
                                           cached=cached, atomic_write=atomic_write, pack=pack)
            print(f"Cypress research: {result['generatedMeshMetres']:.3f} m fitted road ribbon, "
                  f"cache {'hit' if hit else 'miss'}; 0 m verified or playable.")
        if args.alberta_nrn:
            from compile_calgary import compile_calgary

            release = folder / "first-release"
            release.mkdir(exist_ok=True)
            result, hit = compile_calgary(
                manifest, json.loads((national / "manifest.json").read_bytes()), release, cache, args.alberta_nrn,
                sha(encode([compiler_hash, *(sha(Path(__file__).with_name(name).read_bytes()) for name in (
                    "compile_calgary.py", "bind_town_junctions.py", "route_inputs.py",
                ))])),
                cached=cached, atomic_write=atomic_write, pack=pack, bc_database=args.bc_nrn,
            )
            print(f"Calgary source: {result['approach']['sourceSections']} approach sections, "
                  f"{result['town']['roadCount']} city roads, {len(result['checkpoints'])} scheduled checkpoints, "
                  f"cache {'hit' if hit else 'miss'}; no new drivable meshes.")
            if args.bc_nrn:
                crossings = result["structureCrossings"]
                print(f"Calgary structure scan: {crossings['pointContacts']} point contacts and "
                      f"{crossings['overlapSpans']} overlapping spans; no heights verified.")
            if terrain_requested:
                from compile_terrain import compile_terrain

                here = Path(__file__).parent
                inputs = [here / name for name in ("compile_terrain.py", "route_inputs.py", "requirements.txt")]
                if args.terrain_block_cache is not None:
                    inputs += [here / name for name in ("acquire_terrain_blocks.py", "compile_terrain_mesh.mjs",
                                                        "vertical.py", "build_horseshoe.py")]
                    inputs += [ROOT / "package-lock.json"]
                    inputs += [ROOT / "src/world" / name for name in ("terrain.ts", "terrain-surface.ts", "route.ts",
                                                                      "bounded-bytes.ts", "geodesy.ts")]
                planned, built, hits = compile_terrain(
                    route, result, release, cache, sha(encode([sha(path.read_bytes()) for path in inputs])),
                    args.terrain_block_cache, args.geoid, cached=cached, atomic_write=atomic_write, pack=pack,
                )
                print(f"Calgary trip terrain: {planned} native ground patches planned, {built} meshed, "
                      f"{hits} cache hits; no road, collision or playable metres added.")
            if args.calgary_estimated_grade:
                from compile_calgary_grade import release_profile

                grade = release_profile(folder, release / "estimated-grade", cache, args.terrain_block_cache, args.geoid)
                print(f"Calgary grade candidate: {grade['tiles']} tiles, {grade['cacheHits']} cache hits, "
                      f"{grade['estimatedProfileMetres']:.3f} m of estimated profile; no road meshes or collision.")
    pilot = folder / "pilot"
    pilot.mkdir(exist_ok=True)
    first_tile = manifest["tiles"][0]
    length, count, hit = compile_pilot(manifest, first_tile, checked_tile(first_tile), pilot, cache, compiler_hash)
    print(f"Pilot: {count} tiles, {length:.3f} m generated, mesh cache {'hit' if hit else 'miss'}.")
    print("Collision verification and continuously playable distance require the browser gate.")


if __name__ == "__main__":
    main()
