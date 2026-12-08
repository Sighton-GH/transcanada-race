# Implementation decisions

Binding decisions are `docs/prompt-pack/18-DECISIONS.md` and `24-OWNER-FINAL-DECISIONS.md`; no owner requirement is reduced.

The owner renamed the game Blastline (D20) and set Calgary Airport as the
first-release endpoint (D02, D11, D41). Player-facing references use
Blastline. Save identifiers and the canonical Ottawa-v2 route to PEI
remain in place. The first release follows the highway to Calgary and ends
at a fictional airfield and aircraft, not a simulation of actual airport
operations. All other owner decisions and acceptance gates remain in effect.

- Start from exact main baseline 9035e0a74a4df889b7c7cb55e21af67fff559926.
- Use TypeScript, Vite, Babylon.js and Rapier, with static browser runtime and local assets.
- Keep code ownership isolated during parallel implementation; integration owns shared interfaces and repository commits.
- All development datasets and unfinished assets must be labeled. Missing full route or final art blocks release.
- Source data acquisition and reference specifications must carry license/provenance. No Google-derived geometry or imagery.
- No external deployment, paid services, billing activation, or R2 subscription.
