# Portable replay files and controller isolation

Development increment for D43.01–D43.08 and G31.01–G31.11. No release criterion is certified by this document.

## Race and Freeplay

Replay files record scenes independently of the current drive. An old recording opens in playback and leaving it returns to the same paused mode. Importing a recording never grants Freeplay controls to a Race. The format is unchanged. New frames capture the season and precipitation as drawn, including changes in Pause. A Freeplay jump starts a fresh recording at the destination. Export the current replay before jumping if you want to keep it.

## Implemented behavior

The pause menu and replay panel now accept a local replay file. Export saves the recording currently selected for playback, including an imported recording, independently of the live rolling recorder. Imports validate the dataset and route hash, schema, frame ordering, scene bounds, supported car identities and route progress before replacing the rendered scene. Recorded cosmetics, damage, resources, service state, weather, season and time remain detached from the paused drive. A different imported player car temporarily replaces the visual model; leaving replay restores the live car.

The `.tcrreplay` container has a48-byte big-endian header: `TCRR`, container version1, gzip codec1, expanded and compressed byte lengths, then the SHA-256 of the expanded JSON. JSON replay schema remains version1. The browser's standard compression streams perform gzip locally. Legacy JSON exports remain readable; a browser without compression can still export JSON. Unknown versions/codecs, damaged compressed data, dishonest lengths, excessive expansion, invalid UTF-8, integrity failures and another world dataset are rejected explicitly. Inflation stops at the declared length, bounded by the existing8MiB replay limit; file size is checked before reading/copying and before constructing a scene.

File reading and audio pause are asynchronous. Lifecycle generations cancel stale entry if the player resumes or a graphics interruption occurs. Cancellation does not announce a successful import. No imported recording is written into the live save or its recovery checkpoint. The compact replay panel keeps the camera, timeline, playback, export, import and capture controls together; actual viewport checks are part of the production browser scenario.

## Evidence and limits

`tests/replay-file.test.ts` exercises real compression/decompression, integrity and bounded expansion, not a mocked codec. `tests/runtime-ui.test.ts` uses a DOM fixture with renderer/audio stubs to exercise actual controller and file-control paths. Its first expanded run passed51/52 checks and exposed a false success toast after audio-pause cancellation; the correction passes the full74-test replay/controller/presentation scope. These tests do not establish browser rendering or audio quality.

The actual Chromium run at `878523f94c87eed18d0bdf285aab762683a155d9` exported an864×540 PNG with2781 distinct sampled colors and preserved the complete authoritative snapshot across photo/replay. The lead independently decoded all12 retained artifact payloads and verified their byte counts and SHA-256 digests. That run predates compressed replay transfer and the compact panel. Its third browser case still failed at safe-save because the test driver accelerated too hard into the first bend and left the road; the complete failure is retained. The revised test uses real speed-limiter keys for a40km/h departure, steers using read-only production geometry, brakes to rest, and retains the original movement/time/save/reload assertions with additional stable-stop checks.

Compressed export/import, viewport visibility, all camera modes, replay storage recovery, complete scene reconstruction and full national-world behavior still require production-candidate evidence. A working nonblank PNG does not certify photographic or artistic quality. Rendering speed and the national world remain release blockers.

The subsequent actual Chromium run at `2f320d420bc54082a3c97550dc8313642983c01e` stopped safely with the40km/h limiter, showed all replay controls inside the viewport and exported a52-frame compressed recording. Independent Python decompression and SHA-256 verification recovered128,020 JSON bytes from a21,712-byte file. Import completed and displayed its success toast; the test then failed because its broad status-role locator also matched the timeline output. That locator is now scoped to the toast. Complete save/reload and release acceptance are still pending.

The next exact source, `7264482ddae647bf45b125981513420e7f1e301a`, passed all 3 actual Chromium cases and all 434 unit tests. The full free-drive smoke case now completes safe stopping, photo capture, replay scrubbing, visible controls, actual compressed export/import, snapshot isolation, manual save, browser reload and continued driving. Its 52-frame file contains 186,209 expanded bytes in 32,585 compressed-container bytes; its exported PNG decodes to 864×540 with 1,950 sampled colors. The earlier failure and evidence remain intact. This establishes the exercised short development-section workflow only, not complete campaign replay, every camera, finished visuals, performance or national-world acceptance. See `evidence/ci-7264482/` for the exact retained run.
