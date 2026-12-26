#!/bin/bash
# Everything a version must pass before it goes to main: scripts/release-check/run.sh <folder for the logs> [port]
# About 40 minutes on four CPUs. Every log ends in "exit 0" when it passed. Then look at the pictures too.
cd "$(dirname "$0")/../.." || exit 1
out=$(realpath -m "${1:?folder for the logs}"); port=${2:-4204}; mkdir -p "$out"; git rev-parse HEAD > "$out/commit"
step() { local name=$1; shift; "$@" > "$out/$name.log" 2>&1; local r=$?; echo "exit $r" >> "$out/$name.log"; echo "$name: exit $r"; return $r; }
step verify npm run verify || exit 1
step browser npx playwright test --project=chromium
node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port "$port" --strictPort --bypass-lock > "$out/preview.txt" 2>&1 & server=$!
trap 'kill $server' EXIT; sleep 4
# Old saves, a race, Freeplay, the cameras, a jump on the map, a freeze; then snow and the seasons; then the diagnostics file.
step play timeout 900 node scripts/release-check/check.mjs play "$port" "$out/play" scripts/release-check/saves
step snow timeout 1200 node scripts/release-check/check.mjs snow "$port" "$out/snow"
step diag timeout 500 node scripts/release-check/check.mjs diag "$port" "$out/diag"
grep -H "errors" "$out"/{play,snow,diag}.log
