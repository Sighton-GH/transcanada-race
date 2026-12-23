# Run and verify the actual game

## Current status

This is a pre-release implementation of the v3.0 specification. The production world currently contains **7,913.866 metres** of source-backed road near Horseshoe Bay. It deliberately stops at the verified package boundary. The full national route, towns, finished art, cinematic ending and mandatory visual/hardware acceptance remain open. The national source-processing work is separate from the production manifest; a connected diagnostic centreline is not a finished playable world.

## Local setup

Use Node.js 24 or later and npm. From this repository:

```sh
npm ci
npm run verify
npm run preview
```

Open `http://127.0.0.1:4173/` in a desktop browser with WebGL 2 or WebGPU. `npm run dev` starts the source development server. All runtime assets are served locally; the game does not need an external account or paid API. Enable `?diagnostics` to expose read-only state and timing snapshots for tests. This does not unlock vehicles, warp position or alter simulation.

## Controls and menus

The garage exposes all ten original cars, paint, bounded tuning and tyres before the drive. Start options select campaign/free drive, season, Christmas scenery, weather and fictional pursuit difficulty. Keyboard bindings can be changed in Controls.

| Default | Action |
|---|---|
| W / S or up / down | Accelerate / brake |
| A / D or left / right | Steer |
| Shift | Regenerating fictional nitro |
| T | Performance mode |
| C | Cruise control |
| L | Speed limiter |
| + / − | Target speed adjustment |
| E / Q | Gear up / down |
| F | Request/cancel fictional mobile support |
| V | Chase / cockpit camera (in watch mode: driver's seat / orbit view, which starts again behind the car) |
| O | Autopilot watch mode: the car drives itself at full pace while you orbit, pan and zoom the camera |
| P | Photo mode |
| Escape | Pause / resume |

A race starts on the grid: all 16 cars line up, the player at the back, and the HUD shows "Get ready", then 3, 2, 1 and GO with a tone on each. Until GO the accelerator, nitro and reverse do nothing and the brakes stay on; steering still turns the wheels. The race clock starts at GO. Pausing, opening a menu or photo mode, or losing focus before GO starts the count again from 3. Loading a save made on the grid shows the whole countdown again; a save made after GO resumes at once. In autopilot watch mode the autopilot waits for GO too. Free drive has no countdown.

Gamepad input uses the left stick, triggers and A where the browser exposes a compatible standard mapping. Physical gamepad/wheel verification remains pending. Browser focus loss pauses authoritative simulation. Photo and replay modes pause the race. In autopilot watch mode (O, or the HUD Autopilot button) the route follower drives the car as fast as it can with nitro, lane changes and passes, and pulls in at a fuel or charging stop when what is left would not reach the next one; drag to orbit, right-drag or two fingers to pan, scroll or pinch to zoom, and press O again to take back control. Manual saves and recovery checkpoints are distinct; exports include both in an integrity-checked envelope. The settings store is independent of the saved journey.

## Verification

`npm run verify` checks TypeScript, lint, unit/integration tests, the production build, deployment budgets and structural completeness of the acceptance register. It is not release certification. `npm run release:check` deliberately fails while any mandatory requirement, gate or actionable defect remains unresolved.

```sh
npx playwright install --with-deps chromium
npx playwright test --project=chromium
```

The browser suite drives the **production preview** and records actual screenshots and errors. Chromium software-rendering results are explicitly distinct from GPU quality/performance validation. Firefox and WebKit projects are defined and require their corresponding Playwright browser installation. The separate `tests/storage-browser.mjs` exercises real browser IndexedDB and browser-process restart; configure `TCR_CHROME_PATH` when using a locally installed Chrome binary.

The GitHub workflow uses only a standard Ubuntu runner for this public repository, read-only repository permissions, pinned official checkout/setup actions, no deployment, no cache and no artifact upload. A bounded copy of reports/screenshots is emitted into workflow logs for retrieval. GitHub documents standard public-repository runners as free: <https://docs.github.com/en/billing/concepts/product-billing/github-actions>. Paid/larger runners must not be substituted.

## Source ownership and evidence

`src/world` handles geographic coordinates and verified packages; `src/vehicles` defines physical simulation; `src/app/physics-world.ts` applies forces in Rapier; `src/race` and `src/ai` maintain campaign state; `src/storage` validates atomic persistence; `src/render`, `src/audio` and `src/ui` provide presentation. Geographic inputs and generation tools live in `assets/geodata` and `tools/geodata`. Lane counts, the median and the other-direction carriageway come from `tools/corridor/*.json` through `npm run corridor:build`; [CORRIDOR-TOOLS.md](CORRIDOR-TOOLS.md) also covers the OpenStreetMap lane importer, centreline rounding and the software snapshot tool for machines without WebGL. Consult `DATA-PROVENANCE.md`, `WORLD-COVERAGE.md`, `VEHICLE-CALIBRATION.md` and `CAMPAIGN.md` for source quality, tests and unresolved work.

Never promote a diagnostic route candidate into `public/world/route-manifest.json` until geometry, direction, elevation, structures, full town networks, collision and package coverage have been independently verified. Never mark a complete release gate PASS based only on a subset of automated tests.
