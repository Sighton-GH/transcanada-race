#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
mkdir -p artifacts/temp
node_modules/.bin/esbuild scripts/water/check-route.ts --platform=node --format=esm --bundle --outfile=artifacts/temp/check-water.mjs --loader:.wasm=binary
node artifacts/temp/check-water.mjs
