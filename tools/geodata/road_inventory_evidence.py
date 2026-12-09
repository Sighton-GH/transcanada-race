"""Bind captured inventory observations to a tile without changing road readiness."""

import bisect
import json

from audit_first_release import read_checked
from package_refined_overlays import ROOT, finite, require, sha


CYPRESS_INVENTORY_ID = "bc-mot-cypress"
DATA = ROOT / "assets/geodata"
CYPRESS_INVENTORY_MANIFEST = DATA / "bc-mot-cypress-inventory-audit.json"


def read_cypress_inventory(candidate_digest, sections):
    manifest = json.loads(CYPRESS_INVENTORY_MANIFEST.read_bytes())
    ref = manifest["report"]
    name, digest = ref["path"], ref["sha256"]
    require(manifest["schemaVersion"] == 1 and manifest["id"] == CYPRESS_INVENTORY_ID
            and isinstance(digest, str) and name == f"cypress-inventory-{digest[:16]}.json"
            and type(ref["bytes"]) is int, "Invalid Cypress inventory report address")
    report = read_checked(DATA, name, digest, ref["bytes"])
    for field, name in (
        ("inventoryManifestSha256", "bc-mot-horseshoe-inventory-2861b32abd46a157.json"),
        ("surfaceManifestSha256", "bc-mot-cypress-surface-source.json"),
    ):
        require(report.get(field) == sha((DATA / name).read_bytes()), f"Inventory audit used a different source: {name}")
    stations = bind_inventory(report, candidate_digest, sections)
    source = {"id": CYPRESS_INVENTORY_ID, "path": (DATA / ref["path"]).relative_to(ROOT).as_posix(),
              "sha256": digest, "stationCount": len(stations)}
    return source, stations


def bind_inventory(report, candidate_digest, sections):
    require(bool(sections) and report.get("schemaVersion") == 1 and report.get("kind") == "offline-bc-road-event-audit"
            and report.get("sourceCRS") == "EPSG:3005"
            and report.get("candidateContentSha256") == candidate_digest
            and all(report.get(flag) is False for flag in ("productionReady", "collisionReady", "roadSurfaceVerified")),
            "Wrong canonical road or unexpected inventory promotion")
    low, high = report["intervalMetres"]
    stations = report["stations"]
    require(finite(low) and finite(high) and 0 <= low < high and isinstance(stations, list) and len(stations) >= 2,
            "Invalid inventory observation window")
    ends = [section["endChainage"] for section in sections]
    previous = None
    for row in stations:
        chainage = row["chainageMetres"]
        require(finite(chainage) and low <= chainage <= high and (previous is None or previous < chainage),
                "Invalid or unordered inventory station")
        i = min(bisect.bisect_right(ends, chainage), len(ends) - 1)
        source = sections[i]
        require(source["startChainage"] <= chainage <= source["endChainage"] and source["province"] == "bc"
                and row["sourceId"] == source["sourceId"], "Inventory station does not match its canonical road")
        previous = chainage
    require(stations[0]["chainageMetres"] == low and previous == high, "Inventory window endpoints are missing")
    return stations


def inventory_for_tile(stations, start, end):
    # Evidence at an exact shared edge is visible in either tile's worklist.
    selected = [row for row in stations if start <= row["chainageMetres"] <= end]
    if not selected:
        return None
    return {"status": "sampled-inventory-only", "auditId": CYPRESS_INVENTORY_ID, "stations": selected}
