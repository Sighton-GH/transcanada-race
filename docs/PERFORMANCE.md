# Measured performance and hardware evidence

No release acceptance claimed.

## Compare WebGL 2 startup

Use Node 24, the Chromium version pinned by Playwright and a built game
directory that contains `build-manifest.json`. For hardware testing,
use an active local X11 display with a supported GPU. For the streamed
fixture, use the `dist` directory produced by the
[Cypress verifier](../tools/geodata/README.md#build-and-drive-the-isolated-second-bridge).
The verifier prints the artifact path even if its browser drive fails.
Keep this one build for both startup modes.

From the repository root, set `TCR_BROWSER_DIST` to the build directory
(absolute path if it is outside the checkout). The example uses the
default build. For the streamed fixture, replace `dist` with the
fixture's `dist` path and replace `unset TCR_STARTUP_PILOT` with
`export TCR_STARTUP_PILOT=1`. Choose a free local port and, for
hardware testing, an active display:

```bash
export TCR_BROWSER_DIST=dist
export TCR_PREVIEW_PORT=4371 DISPLAY=:0 TCR_CHROMIUM_GPU=1
unset TCR_STARTUP_PILOT
mkdir -p artifacts/temp
STARTUP_RUN=$(mktemp -d artifacts/temp/shader-startup.XXXXXXXX)
printf 'Startup proof: %s\n' "$STARTUP_RUN"
node scripts/check-deploy-budget.mjs && \
  flock -E 75 -w 180 /tmp/blastline-browser.lock bash -c '
    failed=0
    for mode in native synchronous; do
      status=0
      TCR_STARTUP_SHADER_PROBE="$mode" PLAYWRIGHT_JSON_OUTPUT_FILE="$1/$mode.json" \
        node node_modules/@playwright/test/cli.js test --project=chromium \
        --output="$1/$mode" tests/browser/startup-shader-probe.spec.ts || status=$?
      printf "%s exit: %s\n" "$mode" "$status"
      if ((status != 0)); then failed=1; fi
    done
    exit "$failed"
  ' bash "$STARTUP_RUN"
```

The existing lock file is shared with the driving verifier. Do not run
the two at the same time. For software rendering, unset
`TCR_CHROMIUM_GPU` before running the pair.

Read the `startup-shader-probe` attachment in each JSON report. It
records the artifact hash, renderer, shader extension and startup
marks whether the test passes or times out. A pass requires the menu,
the real WebGL fence and zero driving steps. In `synchronous` mode the
probe hides only `KHR_parallel_shader_compile`; Babylon uses its
normal fallback. No default game or browser settings are modified
outside the test context. If neither run advertises the extension,
the pair is not a comparison between different shader paths.

The [second-bridge comparison](../evidence/recovery-20261207/cypress-shader-startup-pair.json)
reproduced one GTX 745 timeout before scene readiness. The same build
passed the second native launch and both launches with the extension
hidden. Record launch order and retain every outcome when comparing
an intermittent failure. The probe does not control system shader
caches and is not a driving or frame-pacing test.

### Road-placement metadata (January 2027 audit)
The road compiler now records full-precision crossing stations and gore-sign placements together with the verified route-package hash and the road/bridge-end fitting profile. A matching loaded route can read these arrays without eagerly fitting every road group in the section. Unverified packages, synthetic fixtures, and different diagnostic trial settings still calculate the actual geometry. The regression compares every cached crossing and gore location to the full runtime plans for all 936 groups and verifies that the metadata read calls no route samples. The isolated skew-overpass test previously exceeded its unchanged 20 s deadline (24.16 s); the independent performance prototype passed at 6.36 s and the composed path-and-performance candidate passed at 9.90 s with other audit work running. This is a test/startup planning improvement, not a GPU frame-rate benchmark.

The same source-profile gate now permits a conservative horizontal pavement-bound prefilter for each group. A terrain query outside all candidate envelopes skips road fitting completely; a query that may intersect uses the unchanged precise index. Bounds allow 30 m for path landing corrections and fall back to eager planning for terminal/ferry cases and any unsupported package/profile. On an actual Hope-route query 250 m from the highway at 3 km, the first cache-free reject avoided 5,467 route samples (about 1 ms versus 1.60 s on the audit runner, not a steady-state frame-rate claim). Tests compared 189,482 fitted edge positions and 2,256 actual-point queries covering all 936 groups against eager planning; every checked result matched exactly.

### Nearest vegetation budget (January 2027 audit)
The low-quality tree budget needs the nearest N distances, not a complete ranking of every resident tree. Use bounded three-way rank selection (with native sort fallback for small/pathological partitions) and preserve original source order for tied distances and instance identity. This leaves tree locations, transforms, collision trunks, refresh threshold and visual budget unchanged. The existing and new tests compare exact membership with full numeric sorting, including tied, clustered, ordered and reverse-ordered 16,000-tree populations. The opt-in CPU benchmark (`TCR_BENCH_VEGETATION=1 npx vitest run tests/vegetation-selection-benchmark.test.ts --silent=false`) checks actual streamed populations and compares the former reusable-array numeric sort with the new selection. In one cloud run, 400 repeated refreshes of the 150-tree budget over 265, 364 and 304 actual placed trees took 37.3→24.6 ms, 35.9→7.5 ms and 364.5→192.9 ms respectively (shared cloud load, noisy absolute timing). This measures selection only, not hardware FPS or overall frame time.
