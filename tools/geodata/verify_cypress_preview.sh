#!/usr/bin/env bash
# Build and test an isolated Cypress fixture without editing public/ or dist/.
set -euo pipefail
if [[ $# -lt 1 || $# -gt 2 ]]; then
  printf 'Usage: %s GENERATED_OUTPUT [--east|--bridge|--approach|--join|--opening|--opening-preview|--opening-handoff|--second-bridge|--second-bridge-east-cap|--calgary-exposed|--calgary-checkpoint|--calgary-handoff|--calgary-span|--hope-checkpoint|--hope-checkpoint-75|--hope-checkpoint-100|--hope-embankment|--hope-breaklines|--hope-bridge-road|--hope-bridge-west]\n' "$0" >&2
  exit 2
fi
kind=1
folder=fixture
mode=1
case ${2:-} in
  --east) kind=east; folder=fixture-east ;;
  --bridge) kind=bridge; folder=fixture-bridge ;;
  --approach) kind=approach; folder=fixture-bridge ;;
  --join) kind=join; folder=fixture-join ;;
  --opening) kind=opening; folder=fixture-opening ;;
  --opening-preview) kind=opening; folder=fixture-opening; mode=opening ;;
  --opening-handoff) kind=opening-handoff; folder=fixture-opening-handoff; mode=handoff ;;
  --second-bridge) kind=second-bridge; folder=fixture-second-bridge ;;
  --second-bridge-east-cap) kind=second-bridge-east-cap; folder=fixture-second-bridge-east-cap ;;
  --calgary-exposed) kind=calgary-exposed; folder=fixture-calgary-exposed ;;
  --calgary-checkpoint) kind=calgary-checkpoint; folder=fixture-calgary-exposed ;;
  --calgary-handoff) kind=calgary-handoff; folder=fixture-calgary-exposed; mode=handoff ;;
  --calgary-span) kind=calgary-span; folder=fixture-calgary-exposed; mode=handoff ;;
  --hope-checkpoint) kind=hope-checkpoint; folder=fixture-hope-checkpoint ;;
  --hope-checkpoint-75|--hope-checkpoint-100) kind=${2#--}; folder=fixture-calgary-exposed; mode=handoff ;;
  --hope-embankment) kind=hope-embankment; folder=fixture-hope-opening; mode=handoff ;;
  --hope-breaklines) kind=hope-breaklines; folder=fixture-hope-opening; mode=handoff ;;
  --hope-bridge-road) kind=hope-bridge-road; folder=fixture-hope-opening; mode=handoff ;;
  --hope-bridge-west) kind=hope-bridge-west; folder=fixture-hope-opening; mode=handoff ;;
  '') ;;
  *) printf 'Unknown Cypress fixture: %s\n' "$2" >&2; exit 2 ;;
esac
fixture=$(realpath -e -- "$1/$folder/world")
if [[ ! -f "$fixture/route-manifest.json" || ! -f "$fixture/stream-pilot/manifest.json" ]]; then
  printf 'Cypress output is missing its route or pilot manifest: %s\n' "$fixture" >&2
  exit 2
fi
pinned_pilot_manifest=''
case "$kind" in
  hope-checkpoint) pinned_pilot_manifest=40484611272ea4569b7351ccd7623a17bcd92de8b9d1875838a4154f6b1236cf ;;
  hope-checkpoint-75) pinned_pilot_manifest=ffa22a24ce1e9296d3d80525b9f523f6a7c9a7ae7763639afa2e11c36b879319 ;;
  hope-checkpoint-100) pinned_pilot_manifest=211732bb4f0cccd38eccfc1045eb4ec75c9b20fbc172eb9cfec4ec92cdd0c255 ;;
  hope-embankment) pinned_pilot_manifest=2745de6b9fe6419b46b520583a652497c1450ce623af02dd53b79ff5ee82967d ;;
  hope-breaklines) pinned_pilot_manifest=129f2ce80fdd92b5fb6fa857d21574882f52c9c4bc2048cc223fcd1e44245e1f ;;
  hope-bridge-road) pinned_pilot_manifest=bc42dc6926196356701dc709925ddec8026a0ebd79d342cff96514a106a775e2 ;;
  hope-bridge-west) pinned_pilot_manifest=9b4c7b7a79766f0e00dd0d33876441c73860987a4190558722c37dbc9df13459 ;;
esac
if [[ -n "$pinned_pilot_manifest" ]]; then
  sha256sum --check --status <<< "$pinned_pilot_manifest  $fixture/stream-pilot/manifest.json" || {
    printf '%s fixture does not match its measured streaming manifest.\n' "$kind" >&2
    exit 2
  }
fi
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.."
mkdir -p artifacts/temp
run=$(mktemp -d "$PWD/artifacts/temp/cypress-browser.XXXXXXXX")
printf 'Cypress build and evidence: %s\n' "$run"
export VITE_TCR_ENABLE_WORLD_PILOT="$mode" TCR_CYPRESS_FIXTURE="$kind"
export TCR_BROWSER_DIST="$run/dist"
export TCR_PREVIEW_PORT=${TCR_PREVIEW_PORT:-4343}
export PLAYWRIGHT_JSON_OUTPUT_FILE="$run/browser-report.json"
if [[ "$TCR_PREVIEW_PORT" == 4173 ]]; then
  printf 'Use a dedicated port instead of the reusable default preview on 4173.\n' >&2
  exit 2
fi
git rev-parse HEAD > "$run/source-sha.txt"
git status --porcelain > "$run/source-status.txt"
npm run build 2>&1 | tee "$run/build.log"
if [[ "$mode" == opening ]]; then
  node scripts/stage-cypress-opening.mjs "$fixture" "$TCR_BROWSER_DIST"
else
  cp -- "$fixture/route-manifest.json" "$fixture"/route-[0-9a-f]*.json "$fixture"/terrain-[0-9a-f]*.json "$TCR_BROWSER_DIST/world/"
  mkdir "$TCR_BROWSER_DIST/world/stream-pilot"
  cp -- "$fixture/stream-pilot/manifest.json" "$fixture"/stream-pilot/tile-*.bin "$TCR_BROWSER_DIST/world/stream-pilot/"
fi
node scripts/build-manifest.mjs 2>&1 | tee -a "$run/build.log"
npm run audit:budget 2>&1 | tee "$run/budget.log"
if [[ "${TCR_CYPRESS_BUILD_ONLY:-0}" == 1 ]]; then
  printf 'Preview command: TCR_BROWSER_DIST=%q npm run preview\n' "$TCR_BROWSER_DIST"
  exit 0
fi
if [[ "$mode" == handoff || "$kind" == hope-checkpoint ]]; then
  spec=tests/browser/calgary-live-handoff.spec.ts
  if [[ "$kind" == calgary-span || "$kind" == hope-checkpoint* ]]; then
    spec=tests/browser/calgary-checkpoint.spec.ts
  elif [[ "$kind" == hope-embankment || "$kind" == hope-breaklines || "$kind" == hope-bridge-west ]]; then
    spec=tests/browser/hope-embankment.spec.ts
  fi
  flock -E 75 -w "${TCR_BROWSER_LOCK_WAIT_S:-120}" /tmp/blastline-browser.lock \
    node node_modules/@playwright/test/cli.js test --reporter=list,json --project=chromium \
    --output="$run/browser" "$spec" 2>&1 | tee "$run/browser.log"
  exit 0
fi
flock -E 75 -w "${TCR_BROWSER_LOCK_WAIT_S:-120}" /tmp/blastline-browser.lock \
  node node_modules/@playwright/test/cli.js test --reporter=list,json --project=chromium \
  --output="$run/browser" --grep 'reconstructed Cypress seam|missing adjacent source tile|Horseshoe Bay opening|Calgary exposed pilot|Calgary checkpoint' \
  tests/browser/cypress-reconstruction.spec.ts tests/browser/cypress-opening-boundaries.spec.ts \
  tests/browser/cypress-opening-continuous.spec.ts tests/browser/cypress-opening-preview.spec.ts tests/browser/calgary-exposed.spec.ts tests/browser/calgary-checkpoint.spec.ts \
  tests/browser/world-streaming-pilot.spec.ts 2>&1 | tee "$run/browser.log"
