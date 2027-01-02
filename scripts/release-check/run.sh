#!/bin/bash
# Everything a version must pass before it goes to main: scripts/release-check/run.sh <folder for the logs> [port]
# About 40 minutes on four CPUs. Every log ends in "exit 0" when it passed. Then look at the pictures too.
cd "$(dirname "$0")/../.." || exit 1
out=$(realpath -m "${1:?folder for the logs}") || exit 1; port=${2:-4204}
TCR_RELEASE_EXPECTED_SHA=$(git rev-parse HEAD) || exit 1
clean=$(git status --porcelain) || exit 1
if [ -n "$clean" ]; then echo "Release checks require a clean, committed candidate." >&2; exit 1; fi
export TCR_RELEASE_EXPECTED_SHA
mkdir -p "$out" || exit 1
printf '%s\n' "$TCR_RELEASE_EXPECTED_SHA" > "$out/commit" || exit 1
step() { local name=$1; shift; "$@" > "$out/$name.log" 2>&1; local r=$?; echo "exit $r" >> "$out/$name.log"; echo "$name: exit $r"; return $r; }
step verify npm run verify || exit 1
failed=0
step browser npx playwright test --project=chromium || failed=1
node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port "$port" --strictPort --bypass-lock > "$out/preview.txt" 2>&1 & server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT; sleep 4
if ! kill -0 "$server" 2>/dev/null; then echo "Preview failed to start; see $out/preview.txt" >&2; exit 1; fi
# Keep all available evidence even if an earlier browser check failed.
step play timeout 900 node scripts/release-check/check.mjs play "$port" "$out/play" scripts/release-check/saves || failed=1
step snow timeout 1200 node scripts/release-check/check.mjs snow "$port" "$out/snow" || failed=1
step diag timeout 500 node scripts/release-check/check.mjs diag "$port" "$out/diag" || failed=1
grep -H "errors" "$out"/{play,snow,diag}.log || true
endSha=$(git rev-parse HEAD) || failed=1
endStatus=$(git status --porcelain) || failed=1
if [ "$endSha" != "$TCR_RELEASE_EXPECTED_SHA" ] || [ -n "$endStatus" ]; then echo "Candidate changed during verification." >&2; failed=1; fi
exit "$failed"
