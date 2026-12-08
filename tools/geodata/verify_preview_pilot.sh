#!/usr/bin/env bash
# Build and run one opt-in Chromium pilot without adding assets to public/ or dist/.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.."
mkdir -p artifacts/temp
run=$(mktemp -d "$PWD/artifacts/temp/world-pilot.XXXXXXXX")
printf 'Pilot build and evidence: %s\n' "$run"
export VITE_TCR_ENABLE_WORLD_PILOT=1
export TCR_BROWSER_DIST="$run/dist"
export TCR_PREVIEW_PORT=${TCR_PREVIEW_PORT:-4207}
export PLAYWRIGHT_JSON_OUTPUT_FILE="$run/browser-report.json"
if [[ "$TCR_PREVIEW_PORT" == 4173 ]]; then
  printf 'Use a dedicated pilot port instead of the reusable default preview on 4173.\n' >&2
  exit 1
fi
git rev-parse HEAD > "$run/source-sha.txt"
git status --porcelain > "$run/source-status.txt"
git diff --binary HEAD -- > "$run/source.patch"

"${TCR_GEODATA_PYTHON:-python3}" tools/geodata/compile_world.py --pilot-only \
  --output "$run/compiled" --cache "$PWD/artifacts/temp/world-compiler-cache" \
  2>&1 | tee "$run/compiler.log"
npm run build 2>&1 | tee "$run/build.log"
mkdir "$TCR_BROWSER_DIST/world/stream-pilot"
cp "$run/compiled/pilot/manifest.json" "$run/compiled/pilot/"tile-*.bin "$TCR_BROWSER_DIST/world/stream-pilot/"
node scripts/build-manifest.mjs 2>&1 | tee -a "$run/build.log"
npm run test:browser -- --project=chromium --output="$run/browser" tests/browser/world-streaming-pilot.spec.ts \
  2>&1 | tee "$run/browser.log"
