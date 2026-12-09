"""Compare the same exposed Calgary road strips against pinned 30 m and 1 m ground."""

import argparse
from pathlib import Path

from audit_calgary_approach_ground import audit_approach, audit_strips, read_road_window_strips, road_verge
from audit_first_release import read_checked
from audit_hrdem_bridge_ground import read_ground_crop
from compile_calgary_road_window import FLAGS
from package_refined_overlays import encode, require
from sample_copc_road_window import require_offline
from vertical import GEOID_SHA256


def compare(build, window_dir, window_sha, crop_dir, crop_sha, geoid):
    build, window_dir, crop_dir, geoid = map(require_offline, (build, window_dir, crop_dir, geoid))
    mrdem = audit_approach(build, window_dir, window_sha)
    window = read_checked(window_dir, "manifest.json", window_sha)
    origin, axis, road, seam_gap = read_road_window_strips(window_dir, window)
    vertices, faces, pixels = read_ground_crop(crop_dir, crop_sha, origin, geoid)
    require(len(vertices) <= 65536, "Use a targeted 1 m crop with at most 65,536 pixels")
    hrdem = audit_strips(vertices, faces, axis, road, road_verge(road), window["sourceSections"])
    return {
        **FLAGS, "kind": "offline-calgary-ground-resolution-comparison", "roadWindowManifestSha256": window_sha,
        "intervalMetres": [axis[0], axis[-1]], "roadSeamGapMetres": seam_gap,
        "groundCropManifestSha256": crop_sha, "groundPixelArraySha256": pixels, "geoidSha256": GEOID_SHA256,
        "mrdem30m": mrdem, "hrdem1m": hrdem, "structuralSupportVerified": False,
        "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0,
        "limitations": "Both results use the same estimated road and verge. The ground models differ in acquisition "
                       "and processing as well as spacing. Cuts are simulated; neither result verifies pavement or support.",
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("calgary-build", "window", "crop", "geoid"):
        parser.add_argument(f"--{name}", type=Path, required=True)
    parser.add_argument("--window-sha256", required=True)
    parser.add_argument("--crop-sha256", required=True)
    args = parser.parse_args()
    print(encode(compare(args.calgary_build, args.window, args.window_sha256, args.crop, args.crop_sha256,
                         args.geoid)).decode(), end="")
