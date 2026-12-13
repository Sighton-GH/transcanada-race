# Procedural and positional audio implementation

This is development evidence, not G32 acceptance. Native browser waveform capture, listening, long-session output review, realistic vehicle timbre and audiovisual synchronization remain mandatory. A mocked Web Audio graph cannot establish those properties.

## Implemented signal path

`src/audio/engine.ts` creates its `AudioContext` only through an explicit user action. Simulation and rendering updates cannot create or resume a context. The controller begins this gesture operation before asynchronous graphics warmup or save work; it does not feed driving sound while the campaign is still paused. The context and output gains are suspended/muted on drive pause, focus loss, photo entry, replay pause/seek/end, return to menu and disposal. Generation checks prevent a pending sound start from undoing a later pause. The controller presents `resuming` until the driving clock and controls are ready.

Original player synthesis follows RPM, input load, gear, propulsion, turbo spool, tyre slip, speed, rain, nitro and cabin state. Dedicated short noise envelopes provide shifts without changing the wind/road channel. The original optional musical pattern uses authored MIDI roots `[48, 44, 51, 46]` and intervals `[0, 7, 12, 15, 7, 19, 12, 7]`, separate bass/pad/arpeggio voices, and speed/pursuit-responsive tempo and mix. This is generated music, not a licensed recording. Music can be disabled independently.

Six category buses (player engine/tyres, nearby vehicles/aircraft, environment, fictional sirens, music, interface) feed master gain and a dynamics compressor. Settings expose all seven volume controls, mute, optional music, reduced sudden effects and nearby-sound captions. Missing audio fields in older version-1 settings receive explicit defaults. Reduced effects lower tyre/boost/shift/siren/UI peaks, smooth transitions, soften rotor modulation and change output compression. They never alter pursuit detection, police count or vehicle physics.

`captureStream()` exposes a real post-compressor MediaStream after gesture unlock. In diagnostic mode the browser exposes this through `window.__tcr.audioStream()`. Creating that stream does not create or resume an audio context. Disposal stops its tracks as well as all synthesis sources and disconnects every tracked node.

## Actual nearby sources

`AudioSceneBuilder` reads only the physical coordinator's current body map and the world actor scene. A requested police count cannot create a siren; heat alone no longer generates a phantom siren or rotor. A police source is audible only when its real actor is present and its emergency presentation is active. A rotor source follows the actual aircraft pose, velocity and rotor speed. Nearby rival/civilian state supplies measured RPM, gear, speed and tyre slip; NPC load is an explicitly bounded acceleration/drag proxy because the saved state does not expose a measured engine torque load.

`spatialMix` uses stable global metre positions and the rendered camera's global position/heading. The listener velocity and recorded source velocity retain full chassis rotation, including grades and rollovers. The math produces:

- Distance attenuation with finite vehicle, siren and aircraft ranges and smooth end fades.
- Left/right stereo panning in the camera's heading frame.
- Relative radial-velocity Doppler, bounded to 0.8–1.25 to avoid extreme synthesized pitch excursions. These are audio limits, not physics limits.
- Cabin damping and low-pass filtering.
- Obstruction damping and low-pass filtering from actual Rapier ray queries. Listener and source chassis are excluded. A maximum of eight rays is issued per 120 active milliseconds, independent of the physics timestep.

The mixer owns eight reusable spatial slots. Strongest-audible selection has deterministic tie-breaking, source-ID retention hysteresis and emergency/aircraft priority. A departing source fades before its slot can be reassigned. A replay cut immediately resets presentation voices. A fixed collection of oscillators, filters, noise sources, gains and panners is reused; repeated traffic identities do not allocate new audio nodes.

A source's rolling-noise playback rate is reset whenever a slot becomes a helicopter, preventing the preceding car's Doppler from contaminating rotor noise. A scene cut clears previous-gear state so a camera/replay discontinuity does not cause a false shift transient. Partial graph-construction failure now stops and disconnects even nodes created inside a mixer whose constructor did not finish.

## Replay separation

The optional version-1 replay extensions record world velocity, RPM, load, gear, slip, turbo, nitro and pursuit heat alongside each sampled scene. Sound numbers are finite, bounded and validated on import; invalid/null extensions are rejected. Interpolation blends continuous values while retaining discrete gear/nitro transitions. Older v1 scenes remain supported with an explicitly estimated sound fallback; those files cannot recover measurements that were never recorded.

Replay sound reads the detached sampled frame. It does not read current rival/traffic resources, current player RPM, live pursuit intensity or live aircraft state. Replay obstruction queries use static geometry and exclude frozen live dynamic bodies. This prevents a body from the paused campaign from acoustically blocking a recorded vehicle at another point in time. The procedural musical waveform is synthesized during playback rather than stored as captured audio.

Replay play requires the same gesture unlock as driving. Seek, playback end and focus loss stop playback sound. Returning to the drive restores live scene sources without changing campaign progress, resources or clocks. Captions use actual audible nearby scene sources and remain available when the user mutes sound.

## Executed verification and limits

The targeted first successful increment ran 42 tests across `audio-spatial`, `audio-engine`, `audio-scene` and `runtime-ui`. `audio-scene` uses actual Rapier with explicitly synthetic geometry; the engine graph test is a scheduling/lifetime double, and UI integration uses happy-dom. Neither is browser-output evidence.

Coverage includes Doppler approach/recession/co-motion, world-origin invariance, panning, distance/cabin/obstruction damping, source-budget hysteresis, corrupt telemetry rejection, exact detached replay fields, static-only replay obstruction, an eight-ray query budget, graph reuse across 300 actor changes, all volume categories, mute/music-off, pending-unlock cancellation, interrupted contexts, partial allocation failure, idempotent cleanup and capture track stopping. Controller regressions cover gesture timing, warmup silence, replay seek/focus, pending replay start cancellation, actual recorded sound values and persisted independent settings.

The broader regression command and raw result are recorded in `evidence/audio-campaign-regressions.json`. `evidence/audio-source-snapshot.json` identifies the implementation files by hash and states the limits of this evidence. These must be rerun on the exact release candidate; no gate status is changed by this document.

## Concrete remaining G32 work

1. Capture actual native-browser output for every vehicle class, acceleration/braking/gear/turbo/nitro, weather, cabin/exterior changes, near/far actor transitions and pursuit/aircraft encounters. Listen for clipping, harsh tones, clicks, inaccurate cues, incorrect panning, loop artifacts and stuck sound; repair against that evidence.
2. Execute Chromium, Firefox and WebKit gesture, mute, independent volume, save reload, focus loss, device interruption, replay, cleanup and extended-session cases in real browsers. Run hardware/software performance measurements with the actual audio graph and renderer together.
3. The current player road/tunnel treatment remains a filtered procedural mix; it is not a full measured acoustic/reverberation model. Implement appropriate tunnel reflections and geographically supported bridge/forest/urban ambience. Do not infer a town or structure from a random location.
4. Integrate measured suspension transients and fuller material-dependent tyre/road textures, with their own replay event data. Gears have a dedicated transient. Collisions now have one too (round 4, `src/audio/impact.ts`): each player contact that the physics world reports as an impact plays a filtered noise burst whose loudness, brightness and length follow its velocity change and side, duller from the cockpit and quieter with reduced effects, with an optional `[Sound] Impact ...` caption. It is not recorded in replays and has not been listened to.
5. Refine original combustion/motor timbres against legitimate source references and listening review. Existing oscillator/noise synthesis is working original material, but its mere presence does not establish finished realistic sound.
6. Review source timing and captions in actual footage. Spatial live sources are bounded physical actors; support-vehicle animation and other world sound sources still require equivalent genuine state integration.
7. Audit the final browser waveform for peak level, loudness, finite output and music-off silence and attach actual playable audio evidence. The compressor and graph tests alone do not prove absence of clipping or acceptable loudness.
