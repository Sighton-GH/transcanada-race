# Implementation decisions

Use the latest owner instructions where they supersede `docs/prompt-pack/18-DECISIONS.md` and `24-OWNER-FINAL-DECISIONS.md`.

The owner confirmed on December 9, 2026 that the first public build
targets a continuous trip from Horseshoe Bay to Hope, British Columbia.
Use the source-backed Highway 1 alignment at real scale. The planning
finish is on Water Avenue in Hope. Verify the in-game approach and safe
finish on the packaged route. The Calgary route and fictional aircraft
finale remain later milestones, along with the canonical Ottawa-v2 route
to PEI. Existing development save identifiers are preserved.

For the first release, prioritize the highway and roads needed to reach
the finish. Use roadside scenery for nearby towns and retain the offline
town road data; full town exploration is not a first-release priority.
Keep the town-specific criteria in D28 and G24 tracked for the later
campaign. The 25 km checkpoint, recovery and reload checks in G24
still apply to the first release.

For the first release, the owner approved a geographically faithful
reconstruction rather than a centimetre-accurate copy. Preserve the
Horseshoe Bay-to-Hope corridor, metre-scale travel and 25 km checkpoints.
Use documented estimates for grades, lane widths, ramps and structures
where higher-resolution evidence is unavailable. For a covered road, use
approach or portal anchors to estimate its grade rather than treating the
roof or ground raster as the road. Preserve the distinction between
observed, reconstructed and independently measured values. A reconstruction
can qualify for the game after geometry, collision and driving checks; it
does not become a surveyed road. Existing default saves and the later PEI
route remain separate from experimental builds.

- Start from exact main baseline 9035e0a74a4df889b7c7cb55e21af67fff559926.
- Use TypeScript, Vite, Babylon.js and Rapier, with static browser runtime and local assets.
- Keep code ownership isolated during parallel implementation; integration owns shared interfaces and repository commits.
- All development datasets and unfinished assets must be labeled. Missing full route or final art blocks release.
- Source data acquisition and reference specifications must carry license/provenance. No Google-derived geometry or imagery.
- No external deployment, paid services, billing activation, or R2 subscription.
