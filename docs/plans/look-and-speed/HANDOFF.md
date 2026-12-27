# Highway 1 continuation

This is a partial development checkpoint. No push or pull request. Start with performance.md, the original PROMPT-look-and-speed.md, and the repository's AGENTS.md. The previous tip 94992390b411a20aebb6b5f18a022a1f9147e85c and all its ancestors are preserved. The baseline logs from the previous environment show 2672 passes, 85 skips and two failures in drawn-game.test.ts. The two hosts have different processors. Do not merge their timing samples.

## Restore from the root of the extracted archive

The lab scripts expect /workspace as that root. In a clean environment with Node 24, git, Python, Pillow, g++, Mesa EGL and GLES, use the following. If a clone exists, use a new branch and preserve its changes.

```sh
cd /workspace
sha256sum -c SHA256SUMS
git clone --no-checkout -b codex/land-joined https://github.com/Sighton-GH/transcanada-race.git game
source lab/env
cd game
git switch --detach b2a1ef380cdc5409caa2627f36a6d0d49b92be03
git bundle verify ../look-and-speed.bundle
git fetch ../look-and-speed.bundle HEAD
git switch -c resume-look-speed FETCH_HEAD
git merge-base --is-ancestor 94992390b411a20aebb6b5f18a022a1f9147e85c HEAD
git diff --check b2a1ef3..HEAD
npm ci
npm install --no-save --package-lock=false webgpu@0.6.2
git worktree add --detach ../base b2a1ef3
git worktree add --detach ../speed e31cde1
ln -s ../game/node_modules ../base/node_modules
ln -s ../game/node_modules ../speed/node_modules
bash ../lab/build.sh base ../base
bash ../lab/build.sh speed ../speed
bash ../lab/build.sh full
node --test scripts/speed-drive/*.test.mjs
```

The build directories contain only revision and checksum metadata in the archive. Rebuild before measuring. The current scripts/speed-drive/drive.mjs in game handles each version. Never use the archived lab/probe/check.mjs for acceptance. It still has the six-column assumption. The two files under lab/trace ending in .wgsl show the 32-bit shader define difference. The work in lab/results/gains and lead-* files predates this session.

## Continue

* Reproduce the passing final guard using `SIZE=2560x1440 node scripts/speed-drive/drive.mjs ../lab/versions/full km=60 s=60 cam=5 check=1 'list=camera|pipeline|shader' work=20` from game. The original 30-second attempt did not reach 360 km/h on this CPU. Do not reduce the threshold.
* Run `python batch.py` from lab with nothing else running. Each successful drive writes an .ok file. The script resumes at the first missing result and skips existing .ok files. Keep the same machine and revisions for a valid comparison. On a different machine move the old results into a separate archive and repeat all cells. From /workspace run `python lab/report.py` to regenerate tables. Retain the verification notes separately before regenerating.
* From lab, run `(cd rig && npm ci && g++ -shared -fPIC -I node_modules/node-api-headers/include ffi.cc -ldl -o ffi.node)`. Then `bash capture.sh base before @meta/bay.json` and `bash capture.sh full after @meta/bay.json` for each site in meta/sites.json. Use the same sizes. The rig waits for trees, land and textures and fails on outstanding work. Run `python gallery.py` from lab. For fresh noon views use @meta/select.json. Earlier baseline noon PNGs are included in pictures/select. The HTML is standalone.
* Keep verification isolated. From game run `npm run verify`, and if tests fail run build and audits separately. Install the matching Playwright Chromium shell with `npx playwright install chromium --only-shell` and run `npx playwright test --project=chromium` against a built dist. Investigate stalls and timeouts before claiming a pass. No test limits were changed.
* Further work includes dedicated staging measurements, reducing long tasks, reviewing motion and camera transitions, broader regional and weather art passes, physical WebGPU and WebGL2 checks, VRAM and target hardware. Keep speed and appearance commits separate. No changes to road geometry, simulation, collisions or gameplay. Do not push.

## Current results

Verified the incremental bundle with a fresh clone containing only the baseline and its ancestors. See lab/logs/bundle-new.log. The measured full candidate is 94524020ab5757552ce566efe2349602346e6fe2. The code in this checkpoint is under evaluation.

* Both grass and mirror issues passed together at 39748b9. The 60 s drive reached 399 km/h. The unmodified speed threshold matters.
* npm run verify on 9452402 passed type checking and lint, then failed at Vitest with 2627 passes, 85 failures, 85 existing skips, one unhandled error. There are 44 test-timeout messages. Also investigate gameplay assertions, missing DOM elements and the map-edge-game error. The full suite took 4721 s. Do not assume all failures are pre-existing. The earlier baseline host was much faster. Scene-look passed all 29 tests when rerun by itself. All four speed-drive Node tests passed. Production build, deployment budget and requirements audits passed independently. Requirements remain pre-release with 448 open criteria.
* No physical RTX testing. Only software WebGL2 images and Dawn null timings were available. The original hardware, visual and performance targets are still open.
## Validation of the visual build

At 9452402 the 60-second Extreme km 60 camera guard passed with 12 camera changes, 282 checked frames, 120 fast frames and no shader or pipeline creation. See lab/results/final.log. The gallery covers all 12 locations at High, summer noon. The first three timed runs show fewer calls and mesh checks vs baseline, but the worst frame with visuals took 889.3 ms. No smoothness claim is justified.

Type checking and lint passed. The full verification run failed with 2,627 tests passing, 85 failing, 85 existing skips and one unhandled error. There were 44 timeout messages and separate gameplay and DOM failures. The scene-look suite passed all 29 cases when rerun separately. All four Node drive tests passed. The production build and both audits passed separately, with 448 requirements still open. Chromium was interrupted at the owner’s checkpoint request. No browser pass is claimed. This is a development checkpoint.
