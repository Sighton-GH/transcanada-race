"""Attach refined Ottawa-v2 height proposals to offline tiles, never to collision.

Rows are aligned to an immutable base tile by both its content hash and chainage.
The base tile's geometry, verified-height column, source sections, flags and
checkpoint chainage do not change. No projection, rescaling or network access.
"""
import bisect
import gzip
import hashlib
import io
import json
import math
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "assets/geodata"
BASE = DATA / "national-packages-ottawa-v2/manifest.json"
REFINED = DATA / "national-road-profile-candidates-ottawa-v2-refined-v1.json.gz"
OUT = DATA / "national-overlays-ottawa-v2-refined-v1"
FIELDS = ["WGS84Longitude", "WGS84Latitude", "canonicalChainageMetres",
          "candidateCGVD2013Metres", "candidateWGS84EllipsoidalMetres"]


def sha(data):
    return hashlib.sha256(data).hexdigest()


def encode(value):
    return (json.dumps(value, separators=(",", ":"), ensure_ascii=False, allow_nan=False) + "\n").encode()


def finite(value):
    return type(value) in (int, float) and math.isfinite(value)


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def candidate_only(record, *flags):
    require(all(record.get(key) is False for key in flags), "Unexpected promotion or missing candidate flag")


def profile_index(refined, base):
    candidate_only(refined, "productionReady", "roadSurfaceVerified", "fullRouteComplete")
    require(refined["candidateVersion"] == "ottawa-v2" and refined["kind"] == "unverified-road-profile-candidates"
            and refined["candidateProfileRevision"] == "native-repair-v1" and refined["sampleFields"] == FIELDS
            and refined["candidateContentSha256"] == base["candidateContentSha256"]
            and refined["groundObservationContentSha256"] == base["elevationContentSha256"]
            and refined["priorProfileContentSha256"] == base["roadProfileCandidateSource"]["contentSha256"]
            and refined["canonicalLengthMetres"] == base["canonicalLengthMetres"], "Incompatible profile revision")
    profiles, starts, knots, ids, previous = refined["profiles"], [], [], set(), 0
    for profile in profiles:
        candidate_only(profile, "roadSurfaceVerified", "productionReady")
        lo, hi = profile["startChainage"], profile["endChainage"]
        require(finite(lo) and finite(hi) and lo == previous and hi > lo, "Profile gap or overlap")
        require(profile["id"] not in ids, "Duplicate profile reference")
        ids.add(profile["id"])
        rows = profile["samples"]
        require(isinstance(rows, list) and profile["numericCandidateAvailable"] is bool(rows),
                "Profile availability disagrees with observations")
        axis = []
        if rows:
            require(len(rows) >= 2, "Insufficient profile samples")
            for row in rows:
                require(len(row) == 5 and all(finite(v) for v in row), "Invalid profile observation")
                require(not axis or axis[-1] < row[2], "Non-monotone profile")
                axis.append(row[2])
            require(axis[0] == lo and axis[-1] == hi, "Cannot extrapolate an unobserved profile endpoint")
        starts.append(lo)
        knots.append(axis)
        previous = hi
    require(starts and previous == base["canonicalLengthMetres"], "Missing profile coverage")
    transitions = refined["transitionAudits"]
    require(len(transitions) == len(profiles) - 1, "Missing transition audit")
    for index, t in enumerate(transitions, 1):
        require((t["from"], t["to"], t["chainageMetres"]) ==
                (profiles[index - 1]["id"], profiles[index]["id"], starts[index]), "Unbound transition audit")
    return starts, knots


def proposal(chainage, profiles, starts, knots):
    # At a shared boundary select the downstream profile. At the national
    # endpoint select the last profile; never interpolate across a transition.
    index = bisect.bisect_right(starts, chainage) - 1
    require(index >= 0 and chainage <= profiles[index]["endChainage"], "Station outside profile coverage")
    axis = knots[index]
    if not axis:
        return [chainage, index, None, None]
    j = bisect.bisect_left(axis, chainage)
    rows = profiles[index]["samples"]
    if j < len(axis) and axis[j] == chainage:
        return [chainage, index, *rows[j][3:5]]
    require(0 < j < len(axis), "Cannot extrapolate road profile")
    f = (chainage - axis[j - 1]) / (axis[j] - axis[j - 1])
    return [chainage, index, *(rows[j - 1][k] + f * (rows[j][k] - rows[j - 1][k]) for k in (3, 4))]


def publish(path, data):
    if path.exists():
        require(path.read_bytes() == data, f"Existing immutable artifact differs: {path.name}")
        return
    with path.open("xb") as output:
        output.write(data)


def main():
    base_bytes, refined_bytes = BASE.read_bytes(), REFINED.read_bytes()
    base = json.loads(base_bytes)
    candidate_only(base, "fullRouteComplete", "productionReady", "publicRuntimeManifest")
    raw = gzip.decompress(refined_bytes)
    sha_refined = sha(raw)
    refined = json.loads(raw)
    starts, knots = profile_index(refined, base)
    profiles = refined["profiles"]
    OUT.mkdir(exist_ok=True)
    descriptors, previous_row = [], None
    for d in base["tiles"]:
        candidate_only(d, "productionReady", "collisionReady")
        path = (ROOT / d["path"]).resolve()
        require(path.parent == BASE.parent, "Base tile outside expected source directory")
        compressed = path.read_bytes()
        require(len(compressed) == d["bytes"] and sha(compressed) == d["sha256"], "Base tile checksum mismatch")
        content = gzip.decompress(compressed)
        require(len(content) == d["contentBytes"] and sha(content) == d["contentSha256"], "Base tile content mismatch")
        tile = json.loads(content)
        candidate_only(tile, "fullRouteComplete", "productionReady", "collisionReady", "roadSurfaceReady")
        require(tile["candidateContentSha256"] == base["candidateContentSha256"] and tile["id"] == d["id"]
                and tile["sampleFields"][2] == "canonicalChainageMetres"
                and tile["sampleFields"][5] == "roadSurfaceWGS84EllipsoidalMetres", "Wrong base tile or column layout")
        rows = tile["samples"]
        require(len(rows) == d["sampleCount"] and all(len(row) == 6 and row[5] is None for row in rows),
                "Base verified road column is not uniformly unresolved")
        require(rows[0][2] == d["startChainage"] and rows[-1][2] == d["endChainage"]
                and all(a[2] < b[2] for a, b in zip(rows, rows[1:])), "Base station order mismatch")
        sampled = [proposal(row[2], profiles, starts, knots) for row in rows]
        require(previous_row is None or previous_row == sampled[0], "Refined overlay seam mismatch")
        previous_row = sampled[-1]
        payload = {"schemaVersion": 1, "kind": "offline-road-profile-candidate-overlay", "tileId": d["id"],
                   "baseTileContentSha256": d["contentSha256"], "profileSourceContentSha256": sha_refined,
                   "productionReady": False, "roadSurfaceVerified": False, "collisionReady": False,
                   "sampleFields": ["canonicalChainageMetres", "refinedProfileIndex", *FIELDS[3:]], "samples": sampled}
        payload_bytes = encode(payload)
        buffer = io.BytesIO()
        with gzip.GzipFile(filename="", mode="wb", fileobj=buffer, mtime=0, compresslevel=9) as output:
            output.write(payload_bytes)
        packed = buffer.getvalue()
        digest = sha(packed)
        target = OUT / f"{d['id']}-{digest[:20]}.json.gz"
        publish(target, packed)
        descriptors.append({"tileId": d["id"], "path": str(target.relative_to(ROOT)), "sha256": digest,
                            "bytes": len(packed), "contentSha256": sha(payload_bytes), "contentBytes": len(payload_bytes),
                            "baseTileContentSha256": d["contentSha256"], "sampleCount": len(rows),
                            "unresolvedProposalCount": sum(row[2] is None for row in sampled)})
    require(len(descriptors) == base["tileCount"] and previous_row[0] == base["canonicalLengthMetres"],
            "Incomplete tile set")
    manifest = {"schemaVersion": 1, "kind": "offline-road-profile-candidate-overlay-manifest",
                "baseManifest": str(BASE.relative_to(ROOT)), "baseManifestSha256": sha(base_bytes),
                "profileSource": str(REFINED.relative_to(ROOT)), "profileSourceSha256": sha(refined_bytes),
                "profileSourceContentSha256": sha_refined, "candidateContentSha256": base["candidateContentSha256"],
                "canonicalLengthMetres": base["canonicalLengthMetres"], "tileCount": len(descriptors),
                "fullRouteComplete": False, "productionReady": False, "publicRuntimeManifest": False,
                "roadSurfaceVerified": False, "collisionReady": False, "tiles": descriptors,
                "policy": "These are numeric proposals only. Read profile blockingReasons and transitionAudits "
                          "from the hash-bound refined source. Neither interpolation nor coincident seams verify a road."}
    publish(OUT / "manifest.json", encode(manifest))
    print(f"{len(descriptors)} offline overlays, {sum(d['sampleCount'] for d in descriptors)} rows, "
          f"{sum(d['unresolvedProposalCount'] for d in descriptors)} without numeric proposals; 0 promoted.")


if __name__ == "__main__":
    main()
