"""Compare packaged route vertices to both independently identified BC Highway 1 lines."""
import gzip
import hashlib
import json

from pyproj import Transformer
from shapely.geometry import LineString, Point

from acquire_bc_highway_inventory import ROOT, check


def main():
    world = ROOT / "public/world"
    manifest = json.loads((world / "route-manifest.json").read_bytes())
    package = ROOT / "public" / manifest["route"]["url"].lstrip("/")
    raw = package.read_bytes()
    route_hash = hashlib.sha256(raw).hexdigest()
    check(route_hash == manifest["route"]["sha256"] and len(raw) == manifest["route"]["bytes"], "Changed route")
    data = ROOT / "assets/geodata"
    inventory = data / "bc-mot-horseshoe-inventory-2861b32abd46a157.json"
    metadata = json.loads(inventory.read_bytes())["records"]["road-features"]
    snapshot = gzip.decompress((data / metadata["file"]).read_bytes())
    check(hashlib.sha256(snapshot).hexdigest() == metadata["sourceSha256"], "Changed provincial source")
    records = json.loads(snapshot)["features"]
    lines, source_ids = {}, {}
    for route_code, compass in [("H1", "Eastbound"), ("H1R", "Westbound")]:
        record, = [r for r in records if r["attributes"]["HIGHWAY_NUMBER"] == route_code]
        check(record["attributes"]["RFI_HIGHWAY_DIRECTION"] == compass, "Changed carriageway identity")
        source_ids[compass] = record["attributes"]["ROAD_FEATURE_INVNTRY_ID"]
        path, = record["geometry"]["paths"]
        lines[compass] = LineString([p[:2] for p in path])
    # Drop the inventory M ordinate; this check concerns horizontal geometry only.
    project = Transformer.from_crs(4326, 3005, always_xy=True)
    vertices = json.loads(raw)["points"]
    points = [Point(*project.transform(v["lon"], v["lat"])) for v in vertices]
    east = [lines["Eastbound"].distance(p) for p in points]
    west = [lines["Westbound"].distance(p) for p in points]
    stations = [lines["Eastbound"].project(p) for p in points]
    worst = max(range(len(east)), key=east.__getitem__)
    print(json.dumps(dict(scope="Horizontal comparison of packaged vertices, not verification of lawful movements.",
                          routeSha256=route_hash, inventorySourceSha256=metadata["sourceSha256"],
                          distanceCRS="EPSG:3005 planar metres", sourceRecordIds=source_ids,
                          vertices=len(vertices), nearerEastbound=sum(e < w for e, w in zip(east, west)),
                          strictlyIncreasingEastboundSteps=sum(a < b for a, b in zip(stations, stations[1:])),
                          maximumEastboundOffsetM=east[worst], worstAtCanonicalChainageM=vertices[worst]["chainage"],
                          minimumWestMinusEastDistanceM=min(w - e for e, w in zip(east, west)),
                          permittedTurnsVerified=False, paintedMarkingsVerified=False,
                          collisionReady=False, canonicalGeometryChanged=False), indent=2))


if __name__ == "__main__":
    main()
