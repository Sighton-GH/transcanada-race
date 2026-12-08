"""Bind offline height observations to the source worklist, never to a mesh."""

from package_refined_overlays import finite, require


def road_height_blockers(evidence, digest, candidate_digest, sections, opening, opening_digest, contacts):
    require(evidence.get("kind") == "offline-road-height-observations"
            and evidence.get("schemaVersion") == 1 and evidence.get("candidateContentSha256") == candidate_digest
            and evidence.get("heightDatum") == "CGVD2013 orthometric metres"
            and evidence.get("roadSurfaceVerified") is False and evidence.get("productionReady") is False,
            "Invalid road height evidence or canonical route identity")
    source_id = evidence["source"]["id"]
    require(isinstance(source_id, str) and bool(source_id), "Missing height observation source ID")
    rows = evidence["observations"]
    require(isinstance(rows, list) and bool(rows), "Missing road height observations")

    owners = {}
    for section in sections:
        owners.setdefault(section["sourceId"], []).append((section["startChainage"], section["endChainage"]))
    seen = set()
    blockers = []
    for observed in rows:
        kind, road = observed["kind"], observed["sourceId"]
        lo, station, hi = (observed[k] for k in ("startChainage", "chainageMetres", "endChainage"))
        require(all(finite(n) for n in (lo, station, hi)) and lo <= station <= hi
                and any(a <= lo <= hi <= b for a, b in owners.get(road, ())),
                "Height observation does not match a canonical source span")
        key = (kind, road, station)
        require(key not in seen, "Duplicate road height observation")
        seen.add(key)
        blocker = dict(sourceId=road, startChainage=lo, endChainage=hi, chainageMetres=station,
                       observationSourceId=source_id, observationContentSha256=digest)
        if kind == "excerpt-seam-profile-disagreement":
            prev, sample = observed["previousSourceId"], observed["sample"]
            require(lo == station == hi and any(b == station for _, b in owners.get(prev, ()))
                    and any(a == station for a, _ in owners[road])
                    and observed["excerptRouteSha256"] == opening_digest
                    and abs(opening["chainage"] - station) <= .01
                    and opening["height"] == observed["excerptReconstructionMetres"],
                    "Height observation does not match the packaged excerpt seam")
            median = sample["groundClassMedianMetres"]
            require(finite(median) and type(sample["groundClassCount"]) is int and sample["groundClassCount"] > 0
                    and median != opening["height"], "Invalid excerpt seam observation")
            blocker.update(code="excerpt-road-profile-reconciliation-required", previousSourceId=prev,
                           observedMinusReconstructionMetres=median - opening["height"])
        elif kind == "covered-centreline-return-gap":
            sample = observed["sample"]
            bridge, structure_id = observed["structureSourceId"], observed["structureId"]
            matched = [c for c in contacts if c["sourceId"] == road and c["structureSourceId"] == bridge
                       and c["structureId"] == structure_id and c["structureType"] == "Bridge"
                       and abs(c["chainageMetres"] - station) <= .01]
            require(len(matched) == 1 and lo < station < hi, "Height observation does not match a unique source crossing")
            before, after, low, high = (sample[key] for key in ("beforeGroundClassMaximumMetres",
                                         "afterGroundClassMaximumMetres", "otherClassMinimumMetres",
                                         "otherClassMaximumMetres"))
            require(type(sample["groundClassCount"]) is int and sample["groundClassCount"] == 0
                    and type(sample["otherClassCount"]) is int and sample["otherClassCount"] > 0
                    and finite(sample["halfWidthMetres"]) and sample["halfWidthMetres"] > 0
                    and all(finite(n) for n in (before, after, low, high)) and max(before, after) < low <= high,
                    "Invalid covered-road observation gap")
            blocker.update(code="covered-road-lower-surface-unobserved", structureSourceId=bridge,
                           structureId=structure_id, observedBandHalfWidthMetres=sample["halfWidthMetres"])
        else:
            raise ValueError(f"Unsupported road height observation kind: {kind}")
        blockers.append(blocker)
    return sorted(blockers, key=lambda row: (row["chainageMetres"], row["code"], row["sourceId"]))


def height_blockers_for_tile(blockers, start, end):
    # Count a measurement that touches a tile boundary on both tiles.
    return [blocker for blocker in blockers if start <= blocker["endChainage"] and blocker["startChainage"] <= end]
