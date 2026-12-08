"""Bounded offline inspection of exported actual car meshes. No browser claim."""
import argparse
import concurrent.futures
import json
import subprocess
import time
from pathlib import Path


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", type=Path, default=Path("/tmp/tcr-car-art"))
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--views", nargs="+", choices=["front", "rear", "side", "cockpit", "wheel"], default=["front"])
    parser.add_argument("--samples", type=int, default=24)
    parser.add_argument("--format", choices=["PNG", "JPEG"], default="PNG")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    renderer = Path(__file__).with_name("render_vehicle_inspection.py")

    def render(task):
        source, view = task
        log = args.output / f"{source.stem}-{view}.log"
        started = time.monotonic()
        with log.open("w") as output:
            result = subprocess.run(["blender", "-b", "-t", "2", "--python", str(renderer), "--",
                                     "--input", str(source), "--output", str(args.output),
                                     "--view", view, "--samples", str(args.samples), "--format", args.format], stdout=output, stderr=subprocess.STDOUT)
        return {"model": source.stem, "view": view, "seconds": round(time.monotonic() - started, 3),
                "exitCode": result.returncode, "log": str(log)}

    tasks = [(source, view) for source in sorted(args.input.glob("*.json")) for view in args.views]
    records = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        for result in pool.map(render, tasks):
            records.append(result)
            print(json.dumps(result), flush=True)
    (args.output / "offline-render-run.json").write_text(json.dumps({
        "scope": "Offline mesh inspection only. Not GPU/browser gameplay or visual acceptance.",
        "renderer": "Blender Cycles CPU, at most two processes with two threads each",
        "samples": args.samples, "format": args.format, "results": records}, indent=2) + "\n")
    if any(record["exitCode"] for record in records):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
