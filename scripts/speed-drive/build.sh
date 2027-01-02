#!/bin/bash
# build.sh <out folder>: the game and its three workers, bundled to run in Node, and what makes a drive at a place
set -e; cd "$(dirname "$0")/../.."; out=${1:?out folder}; mkdir -p "$out"; out=$(cd "$out" && pwd)
VITE_TCR_ENABLE_WORLD_PILOT=handoff OUT="$out" node --input-type=module -e "
import {build} from 'vite';
await build({configFile:false,logLevel:'error',root:process.cwd(),build:{ssr:'src/app/game.ts',outDir:process.env.OUT+'/g',emptyOutDir:true,minify:false,target:'es2022',rollupOptions:{output:{entryFileNames:'game.mjs',codeSplitting:false}}},ssr:{noExternal:true}});
"
# Says which mesh is being drawn, for the log of shaders made in the middle of a drive.
sed 's#^\trender(subMesh, enableAlphaMode\(.*\)) {#\trender(subMesh, enableAlphaMode\1) { globalThis.__mesh = this;#' "$out/g/game.mjs" > "$out/game.mjs"
es() { node_modules/.bin/esbuild "$1" --bundle --format=esm --platform=node --target=es2022 --outfile="$2" --log-level=error --loader:.wasm=binary; }
es src/app/tile-workshop.worker.ts "$out/tile.mjs"; es src/app/land-painter.worker.ts "$out/land.mjs"; es src/app/satellite.worker.ts "$out/map.mjs"; es scripts/speed-drive/seed.ts "$out/seed.mjs"
