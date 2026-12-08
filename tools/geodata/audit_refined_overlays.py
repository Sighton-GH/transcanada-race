"""Independently walk every offline overlay against the original refined observations."""
import gzip
import hashlib
import json
import math
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
BASE = "assets/geodata/national-packages-ottawa-v2/manifest.json"
PROFILES = "assets/geodata/national-road-profile-candidates-ottawa-v2-refined-v1.json.gz"
OVERLAYS = "assets/geodata/national-overlays-ottawa-v2-refined-v1/manifest.json"


def check(condition, message):
    if not condition:
        raise ValueError(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def unpack(desc, directory):
    path = (ROOT / desc["path"]).resolve()
    check(path.parent == directory, "Package escapes expected directory")
    packed = path.read_bytes()
    check(len(packed) == desc["bytes"] and digest(packed) == desc["sha256"], "Compressed integrity")
    raw = gzip.decompress(packed)
    check(len(raw) == desc["contentBytes"] and digest(raw) == desc["contentSha256"], "Expanded integrity")
    return json.loads(raw)


def run():
    manifest = json.loads((ROOT / OVERLAYS).read_bytes())
    base_bytes = (ROOT / BASE).read_bytes()
    base = json.loads(base_bytes)
    packed_profiles = (ROOT / PROFILES).read_bytes()
    raw_profiles = gzip.decompress(packed_profiles)
    source = json.loads(raw_profiles)
    check((manifest["baseManifest"], manifest["profileSource"]) == (BASE, PROFILES), "Unexpected source version")
    check(digest(base_bytes) == manifest["baseManifestSha256"]
          and digest(raw_profiles) == manifest["profileSourceContentSha256"]
          and digest(packed_profiles) == manifest["profileSourceSha256"], "Manifest inputs not bound")
    check(manifest["kind"] == "offline-road-profile-candidate-overlay-manifest"
          and manifest["candidateContentSha256"] == source["candidateContentSha256"] == base["candidateContentSha256"]
          and manifest["canonicalLengthMetres"] == base["canonicalLengthMetres"] == source["canonicalLengthMetres"],
          "Geographic version mismatch")
    for key in ["publicRuntimeManifest", "fullRouteComplete", "productionReady", "roadSurfaceVerified", "collisionReady"]:
        check(manifest[key] is False, "Unexpected publication: " + key)
    profiles = source["profiles"]
    check(manifest["tileCount"] == len(manifest["tiles"]) == len(base["tiles"]) == 234, "Incomplete national coverage")
    count = unsupported = joins = prior_profile = knot = 0
    previous = None
    worst = 0
    # Walk chronologically with a moving profile and observation cursor. This
    # path does not call the builder or use its binary-search/interpolation code.
    for desc, original in zip(manifest["tiles"], base["tiles"]):
        tile = unpack(original, (ROOT / BASE).parent)
        overlay = unpack(desc, (ROOT / OVERLAYS).parent)
        check(overlay["tileId"] == desc["tileId"] == original["id"] == tile["id"], "Tile identity mismatch")
        check(overlay["baseTileContentSha256"] == desc["baseTileContentSha256"] == original["contentSha256"]
              and overlay["profileSourceContentSha256"] == manifest["profileSourceContentSha256"], "Unbound tile")
        check(overlay["kind"] == "offline-road-profile-candidate-overlay" and all(
            overlay[k] is False for k in ["roadSurfaceVerified", "productionReady", "collisionReady"]), "Promotion")
        check(overlay["sampleFields"] == ["canonicalChainageMetres", "refinedProfileIndex",
              "candidateCGVD2013Metres", "candidateWGS84EllipsoidalMetres"], "Unknown units or layout")
        rows = overlay["samples"]
        check(len(rows) == desc["sampleCount"] == len(tile["samples"]), "Lost base geometry")
        if previous is not None:
            check(previous == rows[0], "Unequal candidate seam")
            joins += 1
        previous = rows[-1]
        missing = 0
        for base_row, row in zip(tile["samples"], rows):
            s, idx, orthometric, ellipsoidal = row
            check(s == base_row[2] and base_row[5] is None, "Changed canonical chainage or verified height")
            while prior_profile + 1 < len(profiles) and profiles[prior_profile + 1]["startChainage"] <= s:
                prior_profile += 1
                knot = 0
            profile = profiles[prior_profile]
            check(type(idx) is int and idx == prior_profile and profile["startChainage"] <= s <= profile["endChainage"],
                  "Wrong adjacent source profile")
            if not profile["numericCandidateAvailable"]:
                check(orthometric is None and ellipsoidal is None, "Filled missing road height")
                missing += 1
                continue
            observations = profile["samples"]
            while knot + 1 < len(observations) - 1 and observations[knot + 1][2] < s:
                knot += 1
            left, right = observations[knot:knot + 2]
            check(left[2] <= s <= right[2] and right[2] > left[2], "Extrapolated observation")
            for k, actual in ((3, orthometric), (4, ellipsoidal)):
                expected = (left[k] * (right[2] - s) + right[k] * (s - left[2])) / (right[2] - left[2])
                check(actual is not None and math.isfinite(actual) and abs(actual - expected) < 1e-8,
                      "Height not supported by refined observations")
                worst = max(worst, abs(actual - expected))
        check(missing == desc["unresolvedProposalCount"], "Missing height count mismatch")
        count += len(rows)
        unsupported += missing
    check(count == 521166 and joins == 233 and previous[0] == manifest["canonicalLengthMetres"], "Missing route tail")
    return {"scope": "Offline candidate proposals only; no verified road heights, collision or playable coverage added.",
            "manifestSha256": digest((ROOT / OVERLAYS).read_bytes()), "packages": len(manifest["tiles"]),
            "samplesIncludingSeams": count, "unchangedSeams": joins, "missingProposals": unsupported,
            "maximumInterpolationDifferenceMetres": worst, "verifiedRoadSamples": 0, "productionReady": False}


if __name__ == "__main__":
    print(json.dumps(run(), indent=2))
