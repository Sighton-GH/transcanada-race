# Recovered replay presentation and garage finish

Scope: D32, D43, G27 and G31 remain open. This checkpoint restores and improves source lost during automated workspace maintenance; it does not claim byte-identical recovery of unpublished files.

Replay frames now optionally record the complete cosmetic finish, component and wheel damage, service encounter state, acceleration, fuel/charge/nitro and temperatures, plus the recorded season. Playback constructs a detached vehicle from that recorded data and the original model definition. It no longer borrows paused live damage, service, resources or instrument RPM. Player and nearby recorded actor visuals use the same reconstruction. Recorded elapsed time drives the visual campaign. Existing v1 recordings without the new optional fields use deterministic stock defaults; they remain readable.

Imported presentation fields are validated for types, bounded values, allowed service phases and agreement with legacy paint/body-damage fields. Only explicitly supported presentation fields are copied into the reconstructed vehicle; unexpected fields cannot override the validated pose or model. Continuous resources and same-phase service time interpolate; finish, damage and phase changes remain recorded discrete state. The bounded 1,800-frame / 8 MiB rolling format is unchanged.

The garage now exposes paint metallic, wheel colour and contrast stripe in addition to body colour. Values persist through the actual save codec and are consumed by the original vehicle renderers. The garage title now says “Choose your car.”

Fresh focused verification passed 78 tests across replay, controller/UI, campaign and spatial scene suites. The subsequent combined `npm run verify` passed 378 tests across 39 files, type checking, lint, production build, static budget and register integrity. Exact source hashes/build and raw output are in `evidence/recovery-combined-*`. DOM/mock-render tests do not establish rendered appearance or audible quality.

Remaining G31 work includes a versioned compressed replay transfer format, working import UI, bounded decompression and compatibility errors, complete camera/HUD/photo capture verification, and actual browser visual/motion/lifecycle evidence. None is waived by this checkpoint. Full-game, national route and release gates remain open.
