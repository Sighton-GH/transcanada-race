# Procedural and positional audio implementation

This is development evidence, not G32 acceptance. Native browser waveform capture, listening, long-session output review, realistic vehicle timbre and audiovisual synchronization remain mandatory. A mocked Web Audio graph cannot establish those properties.

## Implemented signal path

`src/audio/engine.ts` creates its `AudioContext` only through an explicit user action. Simulation and rendering updates cannot create or resume a context. The controller begins this gesture operation before asynchronous graphics warmup or save work; it does not feed driving sound while the campaign is still paused. The context and output gains are suspended/muted on drive pause, focus loss, photo entry, replay pause/seek/end, return to menu and disposal. Generation checks prevent a pending sound start from undoing a later pause. The controller presents `resuming` until the driving clock and controls are ready.

### Drive mix

The shared combustion spectrum sums cylinder arrivals over a 720° cycle. Firing rate is RPM × cylinder count / 120 Hz. The vehicle catalogue lacks header geometry and cylinder sequences, so the arrival offsets and bank weights in `timbre.ts` are estimates. The on-load and coast waves have separate low-frequency noise driving detune, with a moving body resonance and a firing-rate intake envelope. A held pedal at speed lets the motor recede. The electric path pairs a quiet motor order with broad drive noise under acceleration. Hybrids layer a little motor sound over combustion. Boost release requires preceding boost. Turbocharged eights and sixteens are the proxy for a sport exhaust. Single-speed drives suppress shifts.

Live slip combines power from the grounded tyres. Replay uses the existing aggregate value. Road texture follows speed, surfaces, weather and contact. The narrow band beyond the edge paint is an estimate. Two knocks at each bridge boundary are separated by wheelbase divided by crossing speed. Wind, rain and road are filtered inside the car. A shared filtered delay takes post-slider sends from driving buses. Portal spans, road width, gallery sides and mapped retaining walls control the reflection. Train distance comes from moving stock. River levels, named crossings and roadside profiles constrain the ambient beds. Calls represent likely woodland activity in daylight outside winter.

The music arrangement is unchanged. Its input gain is 0.13 before the player's slider. Settings and replay formats are unchanged.

Six category buses (player engine/tyres, nearby vehicles/aircraft, environment, fictional sirens, music, interface) feed master gain and a dynamics compressor that acts as a gentle safety limiter (threshold -6 dB, ratio 3, 20 ms attack). The earlier -15 dB, 4 ms setting sat on the mix peaks and audibly modulated engine and music against each other. Settings expose all seven volume controls, mute, optional music, reduced sudden effects and nearby-sound captions. Missing audio fields in older version-1 settings receive explicit defaults. Reduced effects lower tyre/boost/shift/siren/UI peaks, smooth transitions, soften rotor modulation and change output compression. They never alter pursuit detection, police count or vehicle physics.

`captureStream()` exposes a real post-compressor MediaStream after gesture unlock. In diagnostic mode the browser exposes this through `window.__tcr.audioStream()`. Creating that stream does not create or resume an audio context. Disposal stops its tracks as well as all synthesis sources and disconnects every tracked node.

## Actual nearby sources

`AudioSceneBuilder` reads only the physical coordinator's current body map and the world actor scene. A requested police count cannot create a siren; heat alone no longer generates a phantom siren or rotor. A police source is audible only when its real actor is present and its emergency presentation is active. A rotor source follows the actual aircraft pose, velocity and rotor speed. Nearby rival/civilian state supplies measured RPM, gear, speed and tyre slip; NPC load is an explicitly bounded acceleration/drag proxy because the saved state does not expose a measured engine torque load.

`spatialMix` uses stable global metre positions and the rendered camera's global position/heading. The listener velocity and recorded source velocity retain full chassis rotation, including grades and rollovers. The math produces:

- Distance attenuation with finite vehicle, siren and aircraft ranges and smooth end fades.
- Left/right stereo panning in the camera's heading frame.
- Relative radial-velocity Doppler, bounded to 0.8–1.25 to avoid extreme synthesized pitch excursions. These are audio limits, not physics limits.
- Cabin damping and low-pass filtering.
- Obstruction damping and low-pass filtering from actual Rapier ray queries. Listener and source chassis are excluded. A maximum of eight rays is issued per 120 active milliseconds, independent of the physics timestep.

The mixer uses up to eight reusable spatial slots. Minimum and Low select four and allocate only four on initial unlock. Changing upward can grow the pool. Continuous motion updates at about 30 Hz on a 60 Hz drive with audio-clock smoothing. Cuts and changes of source count bypass the interval. One warning within 260 m can keep a slot in dense traffic. Strongest-audible selection has deterministic tie-breaking, source-ID retention hysteresis and emergency/aircraft priority. A departing source fades before its slot can be reassigned. A replay cut immediately resets presentation voices. A fixed collection of oscillators, filters, noise sources, gains and panners is reused; repeated traffic identities do not allocate new audio nodes.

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
3. Check portal timing, gallery decay, inferred textures, river banks and habitat calls against the rendered route. Reflections use geometry estimates. Listen for repeated noise, cold starts and transitions between camera modes.
4. Integrate measured suspension transients and fuller material-dependent tyre/road textures, with their own replay event data. Gears have a dedicated transient. Collisions now have one too (round 4, `src/audio/impact.ts`): each player contact that the physics world reports as an impact plays a filtered noise burst whose loudness, brightness and length follow its velocity change and side, duller from the cockpit and quieter with reduced effects, with an optional `[Sound] Impact ...` caption. It is not recorded in replays and has not been listened to.
5. Refine original combustion/motor timbres against legitimate source references and listening review. Existing oscillator/noise synthesis is working original material, but its mere presence does not establish finished realistic sound.
6. Review source timing and captions in actual footage. Spatial live sources are bounded physical actors; support-vehicle animation and other world sound sources still require equivalent genuine state integration.
7. Audit the final browser waveform for peak level, loudness, finite output and music-off silence and attach actual playable audio evidence. The compressor and graph tests alone do not prove absence of clipping or acceptable loudness.

## Offline render evidence, 21 December 2026

The rework was rendered offline through a real Web Audio implementation (node-web-audio-api's `OfflineAudioContext`, not a browser) from a scripted 48 s drive of the default V8 turbo car: idle, a rev blip, a full-throttle launch through the gears, a 7th-gear cruise with a rival passing, a lift-off, a sliding corner, hard braking and a second pull with pursuit heat. Before (main bcf0c49): the engine was an unfiltered sawtooth with a constant octave, the turbo a pure 1.1 to 3.3 kHz sine, and the music three continuously gliding oscillators; spectrograms showed a flat whistle line through every boost and intermodulation between engine and music from the compressor. After: no whistle line, harmonics roll off above the exhaust tone, no non-finite samples, peak 0.28 at default settings (before 0.16) with the whole mix about 4 dB louder and engine and road about 6 dB louder at the same sliders. This is not listening acceptance or browser evidence; G32 still needs native browser capture and a listening review.
