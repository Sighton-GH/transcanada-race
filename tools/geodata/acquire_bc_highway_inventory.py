"""Fetch whole provincial highway records intersecting the opening highway excerpt.

This is a second source for lane count, divided carriageways and inventory
direction. It does not identify legal turns, town boundaries or a drivable lane.
"""
import argparse
import datetime
import gzip
import hashlib
import io
import json
import math
from pathlib import Path
import urllib.parse
import urllib.request


ROOT = Path(__file__).resolve().parents[2]
BASE = "https://delivery.maps.gov.bc.ca/arcgis/rest/services/mpcm/bcgwpub/MapServer"
CATALOG = "https://catalogue.data.gov.bc.ca/api/3/action/package_show"
LICENCE = "Open Government Licence - British Columbia"
SOURCES = {
    "highway-profile": (132, "0e8b9888-c49c-43c3-9a3e-e7c7ea4fac21", "HIGHWAY_PROFILE_ID"),
    "road-features": (429, "e37cc64b-41a6-491f-be3b-9983bd5948f7", "ROAD_FEATURE_INVNTRY_ID"),
}
BOX = "-123.277,49.345,-123.199,49.374"


def check(condition, message):
    if not condition:
        raise ValueError(message)


def read(url, query, limit=12 * 1024**2):
    url += "?" + urllib.parse.urlencode(query)
    with urllib.request.urlopen(url, timeout=45) as response:
        raw = response.read(limit + 1)
    check(0 < len(raw) <= limit, "Empty or oversized source response")
    data = json.loads(raw)
    check("error" not in data, f"ArcGIS error: {data.get('error')}")
    return raw, data, url


def validate(data, ids, stable_key):
    check(bool(ids) and all(type(i) is int for i in ids) and len(ids) == len(set(ids)),
          "Invalid source object inventory")
    check(not data.get("exceededTransferLimit"), "Server truncated features")
    check(data["geometryType"] == "esriGeometryPolyline" and
          data["spatialReference"].get("latestWkid", data["spatialReference"]["wkid"]) == 3005,
          "Expected source polylines in BC Albers metres")
    features = data["features"]
    check(sorted(f["attributes"]["OBJECTID"] for f in features) == sorted(ids),
          "Incomplete or changed feature selection")
    stable_ids = [f["attributes"][stable_key] for f in features]
    check(all(type(i) is int for i in stable_ids) and len(set(stable_ids)) == len(features),
          "Invalid provincial record identities")
    for feature in features:
        paths = feature["geometry"]["paths"]
        check(paths and all(len(line) >= 2 and all(len(p) >= 2 and all(
              type(v) in (float, int) and math.isfinite(v) for v in p[:2]) for p in line) for line in paths),
              "Invalid source line geometry")


def store(output, name, raw):
    digest = hashlib.sha256(raw).hexdigest()
    buf = io.BytesIO()
    with gzip.GzipFile(fileobj=buf, filename="", mode="wb", mtime=0) as stream:
        stream.write(raw)
    packed = buf.getvalue()
    path = output / f"bc-mot-horseshoe-{name}-{digest[:16]}.json.gz"
    if path.exists():
        check(path.read_bytes() == packed, "Source filename collision")
    else:
        with path.open("xb") as f:
            f.write(packed)
    return {"file": path.name, "sourceBytes": len(raw), "sourceSha256": digest,
            "gzipBytes": len(packed), "gzipSha256": hashlib.sha256(packed).hexdigest()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "assets/geodata")
    output = parser.parse_args().output
    check(output.is_dir(), "Output directory must exist")
    records = {}
    for label, (layer, catalog_id, key) in SOURCES.items():
        _, catalog, url = read(CATALOG, {"id": catalog_id})
        record = catalog["result"]
        check(catalog["success"] and record["id"] == catalog_id and record["license_title"] == LICENCE,
              "Dataset identity or licence changed; review before acquisition")
        endpoint = f"{BASE}/{layer}/query"
        _, id_list, id_url = read(endpoint, dict(f="json", where="1=1", geometryType="esriGeometryEnvelope",
                                  geometry=BOX, inSR=4326, spatialRel="esriSpatialRelIntersects", returnIdsOnly="true"))
        ids = id_list["objectIds"]
        check(id_list["objectIdFieldName"] == "OBJECTID" and 0 < len(ids) <= 1000, "Unexpected selection")
        raw, features, features_url = read(endpoint, dict(f="json", objectIds=",".join(map(str, sorted(ids))),
                                           outFields="*", returnGeometry="true", returnM="true", returnZ="false",
                                           orderByFields="OBJECTID", outSR=3005))
        validate(features, ids, key)
        records[label] = dict(**store(output, label, raw), catalogue=url, licence=record["license_title"],
                              licenceURL=record["license_url"], catalogueModified=record["metadata_modified"],
                              idQuery=id_url, featureQuery=features_url, recordKey=key, count=len(ids))
    meta = dict(schemaVersion=1, acquiredUTC=datetime.datetime.now(datetime.timezone.utc).isoformat(),
                attribution="Contains information licensed under the Open Government Licence - British Columbia.",
                selection="Whole features intersecting the opening excerpt envelope; not a municipal boundary.",
                boundsEPSG4326=BOX, spatialReference="EPSG:3005", records=records,
                limitations="Inventory direction is not a legal travel restriction. Nearby parallel roads, ramps, "
                            "and grade-separated crossings need independent identification. No deck heights.",
                productionReady=False, canonicalRouteChanged=False)
    raw = (json.dumps(meta, indent=2) + "\n").encode()
    target = output / f"bc-mot-horseshoe-inventory-{hashlib.sha256(raw).hexdigest()[:16]}.json"
    with target.open("xb") as f:
        f.write(raw)
    print(target.name, {key: value["count"] for key, value in records.items()})


if __name__ == "__main__":
    main()
