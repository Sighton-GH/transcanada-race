"""Fit a local, explicitly estimated deck grade from one pinned LiDAR window."""

import re

import numpy as np

from audit_first_release import read_checked
from audit_lidar_returns import CGVD2013, read_returns
from compile_calgary_grade import MAX_GRADE
from package_refined_overlays import DATA, finite, require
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
    require(observations["schemaVersion"] == 1 and observations["kind"] == "national-structure-source-observations"
            and observations["productionReady"] is observations["roadSurfacesVerified"] is False
            and observations["acquisitionComplete"] is True and not observations["errors"]
            and observations["candidateContentSha256"] == route_hash
            and observations["horizontalCRS"] == "EPSG:4617 NAD83(CSRS)"
            and observations["verticalDatum"] == CGVD2013
            and observations["sampleSpacingMaximumMetres"] == BIN_M
            and observations["sampleFields"] == ["structureId", "canonicalChainageMetres", "lateralOffsetMetres",
                                                  "longitude", "latitude", "dtmCGVD2013Metres", "dsmCGVD2013Metres"],
            "Mismatched 1 m structure observations")
    return observations


def hrdem_deck_reference(observations, bridge):
    deck_start, deck_end = bridge[0]["startChainage"], bridge[-1]["endChainage"]
    matches = [row for row in observations["structures"] if row["sourceIds"] == [bridge[0]["sourceId"]]]
    require(len(matches) == 1, "Missing or ambiguous 1 m observations for the mapped bridge")
    record, = matches
    rows = observations["observations"]
    first, last = record["requestStart"], record["requestEnd"]
    require(record["structure"] == "Bridge" and record["structureId"] == bridge[0]["structureId"]
            and all(section["structureId"] == record["structureId"] for section in bridge)
            and (record["startChainage"], record["endChainage"]) == (deck_start, deck_end)
            and type(first) is int and type(last) is int and 0 <= first < last <= len(rows),
            "1 m reference does not match the mapped deck interval")
    selected = rows[first:last]
    # Requests reference the generated group ID, not the NRN structure ID.
    require(all(len(row) == 7 and row[0] == record["id"] and finite(row[1]) and finite(row[2]) for row in selected),
            "Invalid 1 m deck observation addresses")
    centre = [(row[1], row[6]) for row in selected if row[2] == 0 and deck_start <= row[1] <= deck_end]
    require(len(centre) >= 2 and centre[0][0] == deck_start and centre[-1][0] == deck_end
            and all(finite(height) for _, height in centre)
            and all(0 < b[0] - a[0] <= BIN_M + 1e-8 for a, b in zip(centre, centre[1:])),
            "1 m deck reference has missing or unordered centre observations")
    return np.array(centre), dict(kind="nrcan-hrdem-1m-dsm-centreline", archiveSha256=HRDEM_OBSERVATIONS_SHA256,
                                  observationGroupId=record["id"], centreObservations=len(centre))


def fit_bridge_profile(rows, sections, interval, returns, *, hrdem_observations=None):
    start, end = interval
    members = [s for s in sections if s['startChainage'] < end and start < s['endChainage']]
    bridge = [s for s in members if s['structure'] == 'Bridge']
    require(bridge and all(s['structure'] in ('None', 'Bridge') for s in members)
            and len({s['sourceId'] for s in bridge}) == 1
            and all(a['endChainage'] == b['startChainage'] for a, b in zip(bridge, bridge[1:])),
            'LiDAR fit requires exactly one exposed mapped bridge')
    deck_start, deck_end = bridge[0]['startChainage'], bridge[-1]['endChainage']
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
        samples, reference = hrdem_deck_reference(hrdem_observations, bridge)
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
    require(np.max(np.abs(np.diff([r[4] for r in result]) / np.diff(axis))) <= MAX_GRADE + 1e-8,
            'LiDAR correction exceeds the grade sanity bound')
    report = dict(bridgeSourceId=bridge[0]['sourceId'], mappedBridgeMetres=[deck_start, deck_end],
                  observationIntervalMetres=[start, end], revisedSpanMetres=[float(first), float(last)],
                  fittedKnots=corrections, returnAnchors=anchors, roadSurfaceVerified=False,
                  method='Single-return centre-band medians; class 1 on the mapped deck and classes 1 or 2 on the exposed approaches. Blend to unchanged end knots and retain each original geoid offset. Not a surveyed pavement surface.')
    if reference:
        report["independentDeckReference"] = dict(
            **reference, comparisonLimitMetres=MAX_DECK_DIFFERENCE_M,
            maximumDifferenceMetres=max(abs(a["medianCGVD2013Metres"] - a["referenceDSMHeightCGVD2013Metres"])
                                        for a in anchors if a["classesSelected"] == [1]))
    return result, report
