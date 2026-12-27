# Pack 1 • 295e8ffd • G02/G03 • code only
No measurements or runtime checks. Query ?try=garbage:a,upload:b etc. Defaults now unless noted. See src/trials/pack-1.ts and tests/pack-1*. Job 10 excluded. Jobs 2–9,11–12 not started until listed below.
1 partial — game.ts, renderer.ts. a scratch, b single packed pose, c HUD cadence. Check stalled timer and rAF stepping first. Physics and replay allocations remain, no end-to-end packed transport.
2 partial — world-streaming-pilot and tile-workshop/host. a deadlines, b worker collision transfers, c smaller staged colliders. Check worker memory, cancellation and boundary seams. Single GPU uploads and material compilation remain atomic.
3 partial — draw-candidates/static-groups. Existing Babylon WebGPU fast bundles retained. a spatial cells, b material, c frozen sphere cache for main pass only. Check origin jumps and visibility. No new pass recording in shadows or mirrors.
