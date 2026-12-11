"""Fit a local, explicitly estimated deck grade from one pinned LiDAR window."""

from itertools import groupby
import json
import re

import numpy as np

from audit_first_release import read_checked
from audit_lidar_returns import CGVD2013, read_returns
from compile_calgary_grade import MAX_GRADE
from package_refined_overlays import BASE, DATA, finite, require
from sample_lidar_road_window import FIELDS


HALF_WIDTH_M = 1.25
BIN_M = 4.0
MIN_RETURNS = 16
APPROACH_M = 24.0
BLEND_M = 16.0
MAX_LAYER_SPREAD_M = .5
MAX_DECK_DIFFERENCE_M = .5
MAX_CORRECTION_M = 3.0
HRDEM_OBSERVATIONS = "national-structure-observations-ottawa-v2.json.gz"
HRDEM_OBSERVATIONS_SHA256 = "95f2048f0715050a8129d923642209d6eb4f3387fe8ce2a0833ce770e30a360a"
HRDEM_REFERENCE_KIND = "nrcan-hrdem-1m-dsm-centreline"
HRDEM_LATERAL_OFFSETS_M = (-2, -1, 0, 1, 2)
HRDEM_APPROACH_OFFSETS_M = (-40, -20, -8, 8, 20, 40)
STRUCTURE_CONTACT_SCAN = "offline-structure-contacts"


def read_bridge_window(directory, digest, route_hash):
    manifest = read_checked(directory, 'manifest.json', digest)
    start, end = manifest['intervalMetres']
    width = manifest['halfWidthMetres']
    require(manifest['schemaVersion'] == 1 and manifest['kind'] == 'offline-lidar-road-window'
            and manifest['candidateContentSha256'] == route_hash and manifest['horizontalCRS'] == 'EPSG:3157'
            and manifest['heightDatum'] == CGVD2013 and manifest['fields'] == FIELDS and manifest['endExclusive'] is True
            and manifest['productionReady'] is manifest['roadSurfaceVerified'] is False
            and all(map(finite, (start, end, width))) and 0 <= start < end <= start + 2000
            and HALF_WIDTH_M <= width <= 25 and len(manifest['sources']) == 1, 'Invalid LiDAR bridge window')
    source, = manifest['sources']
    require(re.fullmatch(r'lidarbc-point-cloud:[0-9]{1,13}', source['sourceId']), 'Wrong LiDAR source identifier')
    rows = read_returns(directory, source, start, end, width)
    return (start, end), rows, {'windowManifestSha256': digest, 'returnArraySha256': source['sha256'],
                                'observationSourceId': source['sourceId']}


def read_hrdem_deck_observations(route_hash):
    observations = read_checked(DATA, HRDEM_OBSERVATIONS, HRDEM_OBSERVATIONS_SHA256, 4530072,
                                compressed=True, max_expanded_bytes=18 * 1024**2)
    canonical = json.loads(BASE.read_bytes())
    require(observations["schemaVersion"] == 1 and observations["kind"] == "national-structure-source-observations"
            and observations["productionReady"] is observations["roadSurfacesVerified"] is False
            and observations["acquisitionComplete"] is True and not observations["errors"]
            and observations["candidateContentSha256"] == canonical["candidateContentSha256"] == route_hash
            and observations["horizontalCRS"] == "EPSG:4617 NAD83(CSRS)"
            and observations["verticalDatum"] == CGVD2013
            and observations["sampleSpacingMaximumMetres"] == BIN_M
            and tuple(observations["lateralOffsetsMetres"]) == HRDEM_LATERAL_OFFSETS_M
            and tuple(observations["approachAnchorOffsetsMetres"]) == HRDEM_APPROACH_OFFSETS_M
            and observations["sampleFields"] == ["structureId", "canonicalChainageMetres", "lateralOffsetMetres",
                                                  "longitude", "latitude", "dtmCGVD2013Metres", "dsmCGVD2013Metres"],
            "Mismatched 1 m structure observations")
    return dict(observations, canonicalLengthMetres=canonical["canonicalLengthMetres"])


def bridge_identity(bridge):
    require(bridge, "LiDAR fit requires exactly one exposed mapped bridge")
    structure_id = bridge[0].get("structureId")
    source_ids = [source_id for source_id, _ in groupby(s.get("sourceId") for s in bridge)]
    require(all(isinstance(key, str) and key not in ("", "None", "Unknown") for key in (structure_id, *source_ids))
            and len(source_ids) == len(set(source_ids))
            and all(s["structure"] == "Bridge" and s.get("structureId") == structure_id
                    and all(map(finite, (s["startChainage"], s["endChainage"])))
                    and s["startChainage"] < s["endChainage"] for s in bridge)
            and all(a["endChainage"] == b["startChainage"] for a, b in zip(bridge, bridge[1:])),
            "LiDAR fit requires one ordered, contiguous mapped bridge with a shared structure ID and distinct source spans")
    return source_ids, structure_id, [bridge[0]["startChainage"], bridge[-1]["endChainage"]]


def bridge_source_binding(source_ids):
    # Retain the original wire format for existing single-source packages.
    return {"bridgeSourceId": source_ids[0]} if len(source_ids) == 1 else {"bridgeSourceIds": source_ids}


def hrdem_request_owners(observations):
    # The archived row key is the generated group ID, not the NRN ID. NRN
    # can reuse an ID in disjoint intervals; the group and source IDs cannot repeat.
    rows = observations["observations"]
    length = observations["canonicalLengthMetres"]
    require(finite(length) and length > 0, "Invalid canonical length for 1 m observations")
    groups, owners = set(), {}
    cursor, previous_end = 0, 0
    for record in observations["structures"]:
        group_id, source_ids = record["id"], record["sourceIds"]
        lo, hi = record["startChainage"], record["endChainage"]
        first, stop = record["requestStart"], record["requestEnd"]
        require(isinstance(group_id, str) and group_id and group_id not in groups
                and isinstance(record["structureId"], str) and record["structureId"] not in ("", "None", "Unknown")
                and isinstance(source_ids, list) and source_ids
                and all(isinstance(s, str) and s and s not in owners for s in source_ids)
                and len(source_ids) == len(set(source_ids)), "Duplicate or missing 1 m structure ownership")
        require(type(first) is int and type(stop) is int and first == cursor and first < stop <= len(rows)
                and finite(lo) and finite(hi) and previous_end <= lo < hi <= length,
                "Overlapping, gapped or invalid 1 m observation slices")
        approaches = {max(0, min(length, (lo if offset < 0 else hi) + offset))
                      for offset in HRDEM_APPROACH_OFFSETS_M}
        previous_key = (-1, 0)
        for row in rows[first:stop]:
            require(len(row) == 7 and row[0] == group_id and finite(row[1]) and finite(row[2])
                    and (lo <= row[1] <= hi or row[1] in approaches)
                    and row[2] in HRDEM_LATERAL_OFFSETS_M and previous_key < (row[1], row[2]),
                    "Invalid or unordered 1 m structure observation addresses")
            previous_key = (row[1], row[2])
        groups.add(group_id)
        owners.update((source_id, record) for source_id in source_ids)
        cursor, previous_end = stop, hi
    require(cursor == len(rows), "Unowned 1 m observation rows")
    return owners


def archived_bridge_record(observations, source_ids, structure_id, deck):
    record = hrdem_request_owners(observations).get(source_ids[0])
    require(record and record["sourceIds"] == source_ids and record["structure"] == "Bridge"
            and record["structureId"] == structure_id
            and [record["startChainage"], record["endChainage"]] == deck,
            "1 m reference does not match the mapped deck and ordered source IDs")
    return record


def hrdem_deck_reference(observations, bridge, interval, lidar_window_sha256):
    source_ids, structure_id, deck = bridge_identity(bridge)
    deck_start, deck_end = deck
    require(isinstance(lidar_window_sha256, str) and re.fullmatch(r"[0-9a-f]{64}", lidar_window_sha256)
            and interval[0] <= deck_start < deck_end <= interval[1],
            "1 m deck comparison needs an identified LiDAR window covering the deck")
    record = archived_bridge_record(observations, source_ids, structure_id, deck)
    selected = observations["observations"][record["requestStart"]:record["requestEnd"]]
    centre = [(row[1], row[6]) for row in selected if row[2] == 0 and deck_start <= row[1] <= deck_end]
    require(len(centre) >= 2 and centre[0][0] == deck_start and centre[-1][0] == deck_end
            and all(finite(height) for _, height in centre)
            and all(0 < b[0] - a[0] <= BIN_M + 1e-8 for a, b in zip(centre, centre[1:])),
            "1 m deck reference has missing or unordered centre observations")
    return np.array(centre), dict(kind=HRDEM_REFERENCE_KIND, archiveSha256=HRDEM_OBSERVATIONS_SHA256,
                                  observationGroupId=record["id"], structureId=structure_id, **bridge_source_binding(source_ids),
                                  mappedBridgeMetres=deck, lidarWindowManifestSha256=lidar_window_sha256,
                                  lidarObservationIntervalMetres=list(interval), centreObservations=len(centre))


def require_bound_hrdem_deck(fit, bridge, *, route_hash=None):
    source_ids, structure_id, deck = bridge_identity(bridge)
    binding = bridge_source_binding(source_ids)
    ref = fit.get("independentDeckReference", {})
    scan = fit.get("structureContactScan", {})
    interval = fit.get("observationIntervalMetres")
    require(fit.get("roadSurfaceVerified") is False
            and all({key: obj[key] for key in ("bridgeSourceId", "bridgeSourceIds") if key in obj} == binding
                    for obj in (fit, ref))
            and fit.get("bridgeStructureId") == structure_id and fit.get("mappedBridgeMetres") == deck
            and isinstance(interval, list) and len(interval) == 2 and all(map(finite, interval))
            and interval[0] <= deck[0] < deck[1] <= interval[1]
            and scan.get("status") == STRUCTURE_CONTACT_SCAN
            and scan.get("pointContactsInWindow") == scan.get("overlapSpansInWindow") == 0
            and isinstance(scan.get("sha256"), str) and re.fullmatch(r"[0-9a-f]{64}", scan["sha256"])
            and ref.get("kind") == HRDEM_REFERENCE_KIND and ref.get("archiveSha256") == HRDEM_OBSERVATIONS_SHA256
            and ref.get("structureId") == structure_id
            and ref.get("mappedBridgeMetres") == deck
            and ref.get("lidarWindowManifestSha256") == fit.get("windowManifestSha256")
            and ref.get("lidarObservationIntervalMetres") == interval
            and isinstance(ref.get("lidarWindowManifestSha256"), str)
            and re.fullmatch(r"[0-9a-f]{64}", ref["lidarWindowManifestSha256"])
            and all(finite(ref.get(k)) and 0 <= ref[k] <= MAX_DECK_DIFFERENCE_M
                    for k in ("maximumDifferenceMetres", "maximumFittedProfileDifferenceMetres")),
            "Expected an independent 1 m deck reference bound to this mapped bridge and LiDAR window")
    if len(source_ids) > 1:
        record = archived_bridge_record(read_hrdem_deck_observations(route_hash), source_ids, structure_id, deck)
        require(ref.get("observationGroupId") == record["id"], "1 m reference does not match the archived bridge group")


def fit_bridge_profile(rows, sections, interval, returns, *, hrdem_observations=None, lidar_window_sha256=None):
    start, end = interval
    members = [s for s in sections if s['startChainage'] < end and start < s['endChainage']]
    bridge = [s for s in members if s['structure'] == 'Bridge']
    require(all(s['structure'] in ('None', 'Bridge') for s in members),
            'LiDAR fit requires exactly one exposed mapped bridge')
    source_ids, structure_id, (deck_start, deck_end) = bridge_identity(bridge)
    require(hrdem_observations is not None or len(source_ids) == 1,
            'LiDAR fit requires a pinned 1 m deck reference for multiple source IDs')
    require(start + APPROACH_M <= deck_start < deck_end <= end - APPROACH_M,
            'LiDAR fit needs observations on both bridge approaches')
    axis = np.array([r[2] for r in rows])
    base = np.array([r[4] for r in rows])
    require(axis[0] <= start < end <= axis[-1], 'LiDAR fit exceeds the baseline profile')
    deck_knots = [row for row in rows if deck_start <= row[2] < deck_end]
    require(len(deck_knots) >= 2 and all(row[6] == 'source-guided-deck-estimate' for row in deck_knots),
            'Mapped bridge lacks an independent baseline deck profile')
    reference_axis, reference_height = axis, base
    reference = {}
    if hrdem_observations is not None:
        require(not any(row[6] == "approach-interpolation-estimate" for row in rows if start <= row[2] <= end),
                "1 m deck reference cannot fill a masked approach")
        samples, reference = hrdem_deck_reference(hrdem_observations, bridge, interval, lidar_window_sha256)
        reference_axis, reference_height = samples.T
    centre = returns[(abs(returns[:, 1]) <= HALF_WIDTH_M) & (returns[:, 4] == 1) & (returns[:, 5] == 1)]
    along = centre[:, 0]
    anchors = []
    for i in range(int((end - start) // BIN_M)):
        lo = start + i * BIN_M
        station = lo + BIN_M / 2
        keep = (lo <= along) & (along < lo + BIN_M)
        classes = [1] if deck_start <= station < deck_end else [1, 2]
        if classes == [1]:
            keep &= (deck_start <= along) & (along < deck_end)
        elif station < deck_start:
            keep &= along < deck_start
        else:
            keep &= deck_end <= along
        z = centre[keep & np.isin(centre[:, 3], classes), 2]
        require(len(z) >= MIN_RETURNS, f'Insufficient bridge/approach returns at {station:g} m')
        low, height, high = map(float, np.quantile(z, [.1, .5, .9]))
        require(high - low <= MAX_LAYER_SPREAD_M, f'Ambiguous LiDAR height layer at {station:g} m')
        anchor = dict(chainageMetres=station, returnCount=len(z), classesSelected=classes,
                      medianCGVD2013Metres=height, p10CGVD2013Metres=low, p90CGVD2013Metres=high)
        if classes == [1]:
            expected = float(np.interp(station, reference_axis, reference_height))
            require(abs(height - expected) <= MAX_DECK_DIFFERENCE_M,
                    f'LiDAR deck differs from the independent deck candidate at {station:g} m')
            if reference:
                anchor["referenceDSMHeightCGVD2013Metres"] = expected
        anchors.append(anchor)
    require(any(a['classesSelected'] == [1] for a in anchors), 'No LiDAR observations inside the mapped bridge')
    stations = [a['chainageMetres'] for a in anchors]
    heights = [a['medianCGVD2013Metres'] for a in anchors]
    fitted = np.flatnonzero((stations[0] <= axis) & (axis <= stations[-1]))
    require(len(fitted) >= 4 and axis[fitted[0]] < deck_start < deck_end < axis[fitted[-1]],
            'Expected original grade knots before and after the bridge')
    first, last = axis[fitted[0]], axis[fitted[-1]]
    require(first + BLEND_M <= deck_start and deck_end <= last - BLEND_M,
            'LiDAR bridge blend must end outside the deck')
    result = list(rows)
    corrections = []
    for i in fitted[1:-1]:
        station = axis[i]
        weight = min(1.0, (station - first) / BLEND_M, (last - station) / BLEND_M)
        correction = float((np.interp(station, stations, heights) - base[i]) * weight**2 * (3 - 2 * weight))
        require(abs(correction) <= MAX_CORRECTION_M, f'LiDAR fit requires review at {station:g} m')
        row = rows[i]
        if correction:
            result[i] = [*row[:4], row[4] + correction, row[5] + correction, 'lidar-return-guided-estimate']
            corrections.append(dict(chainageMetres=float(station), baselineCGVD2013Metres=row[4],
                                    reconstructedCGVD2013Metres=result[i][4]))
    reconstructed = [r[4] for r in result]
    require(np.max(np.abs(np.diff(reconstructed) / np.diff(axis))) <= MAX_GRADE + 1e-8,
            'LiDAR correction exceeds the grade sanity bound')
    report = dict(**bridge_source_binding(source_ids), bridgeStructureId=structure_id, mappedBridgeMetres=[deck_start, deck_end],
                  observationIntervalMetres=[start, end], revisedSpanMetres=[float(first), float(last)],
                  fittedKnots=corrections, returnAnchors=anchors, roadSurfaceVerified=False,
                  method='Single-return centre-band medians; class 1 on the mapped deck and classes 1 or 2 on the exposed approaches. Blend to unchanged end knots and retain each original geoid offset. Not a surveyed pavement surface.')
    if reference:
        # The difference of two linear profiles can only attain a new
        # extremum at a knot of either profile.
        knots = np.union1d(reference_axis, axis[(deck_start <= axis) & (axis <= deck_end)])
        differences = np.abs(np.interp(knots, axis, reconstructed) - np.interp(knots, reference_axis, reference_height))
        worst = int(np.argmax(differences))
        require(differences[worst] <= MAX_DECK_DIFFERENCE_M,
                f"LiDAR fitted deck profile differs from the independent 1 m reference at {knots[worst]:g} m")
        report["independentDeckReference"] = dict(
            **reference, comparisonLimitMetres=MAX_DECK_DIFFERENCE_M,
            fittedProfileComparisonStations=len(knots), maximumFittedProfileDifferenceMetres=float(differences[worst]),
            maximumDifferenceMetres=max(abs(a["medianCGVD2013Metres"] - a["referenceDSMHeightCGVD2013Metres"])
                                        for a in anchors if a["classesSelected"] == [1]))
    return result, report
