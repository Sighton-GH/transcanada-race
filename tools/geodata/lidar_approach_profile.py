"""Reconstruct an exposed road profile from a pinned window of ground returns."""

import numpy as np

from compile_calgary_grade import MAX_GRADE
from lidar_bridge_profile import BIN_M, HALF_WIDTH_M, MAX_CORRECTION_M, MAX_LAYER_SPREAD_M, MIN_RETURNS
from package_refined_overlays import require


APPROACH_BLEND_M = 64.0
BASELINE_METHODS = {"ground-guided-estimate", "ground-and-profile-estimate"}


def fit_exposed_approach_profile(rows, sections, interval, returns):
    start, end = interval
    require(0 <= start < end <= start + 2000 and (end - start) % BIN_M == 0,
            "Exposed approach window must contain whole 4 m bins")
    members = [s for s in sections if s["startChainage"] < end and start < s["endChainage"]]
    require(members and members[0]["startChainage"] <= start and end <= members[-1]["endChainage"]
            and all(s["structure"] == "None" for s in members)
            and all(a["endChainage"] == b["startChainage"] for a, b in zip(members, members[1:])),
            "Exposed approach fit requires continuous mapped road without structures")
    axis = np.array([r[2] for r in rows])
    base = np.array([r[4] for r in rows])
    require(axis[0] <= start < end <= axis[-1] and np.all(np.diff(axis) > 0)
            and all(row[6] in BASELINE_METHODS for row in rows if start <= row[2] <= end),
            "Exposed approach needs an unmasked baseline profile")
    centre = returns[(np.abs(returns[:, 1]) <= HALF_WIDTH_M) & (returns[:, 3] == 2)
                     & (returns[:, 4] == 1) & (returns[:, 5] == 1)]
    edges = np.arange(int((end - start) / BIN_M) + 1) * BIN_M + start
    order = np.argsort(centre[:, 0], kind="stable")
    bins = np.searchsorted(centre[:, 0], edges, sorter=order)
    anchors = []
    for edge, a, b in zip(edges[:-1], bins[:-1], bins[1:], strict=True):
        station = float(edge + BIN_M / 2)
        z = centre[order[a:b], 2]
        require(len(z) >= MIN_RETURNS, f"Insufficient exposed ground returns at {station:g} m")
        low, median, high = map(float, np.quantile(z, [.1, .5, .9]))
        require(high - low <= MAX_LAYER_SPREAD_M, f"Ambiguous exposed ground layer at {station:g} m")
        anchors.append(dict(chainageMetres=station, returnCount=len(z), medianCGVD2013Metres=median,
                            p10CGVD2013Metres=low, p90CGVD2013Metres=high))
    stations = [a["chainageMetres"] for a in anchors]
    fitted = np.flatnonzero((stations[0] <= axis) & (axis <= stations[-1]))
    require(len(fitted) >= 4 and axis[fitted[-1]] - axis[fitted[0]] >= 2 * APPROACH_BLEND_M,
            "Exposed approach fit needs original knots for both end blends")
    first, last = axis[fitted[[0, -1]]]
    heights = [a["medianCGVD2013Metres"] for a in anchors]
    result, corrections = list(rows), []
    for i in fitted[1:-1]:
        s = axis[i]
        observed = np.interp(s, stations, heights)
        delta = observed - base[i]
        require(abs(delta) <= MAX_CORRECTION_M, f"Exposed ground estimate differs from baseline at {s:g} m")
        t = min(1., (s - first) / APPROACH_BLEND_M, (last - s) / APPROACH_BLEND_M)
        correction = float(delta * t*t * (3 - 2*t))
        if correction:
            row = rows[i]
            result[i] = [*row[:4], row[4] + correction, row[5] + correction, "lidar-ground-guided-estimate"]
            corrections.append(dict(chainageMetres=float(s), baselineCGVD2013Metres=row[4],
                                    reconstructedCGVD2013Metres=result[i][4]))
    require(np.max(np.abs(np.diff([r[4] for r in result]) / np.diff(axis))) <= MAX_GRADE + 1e-8,
            "Exposed ground correction exceeds the grade sanity bound")
    return result, dict(observationIntervalMetres=[start, end], revisedSpanMetres=[float(first), float(last)],
                        blendLengthMetres=APPROACH_BLEND_M, fittedKnots=corrections, returnAnchors=anchors,
                        roadSurfaceVerified=False,
                        method="Class 2 single-return centre-band medians, not classified pavement. Blend to unchanged "
                               "end knots and retain each original geoid offset. No grade changes beneath structures.")
