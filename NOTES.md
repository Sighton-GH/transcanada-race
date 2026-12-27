# Pack 2
Start at 295e8ffd. All switches default to now for compatibility. Use a fresh page with ?try=traffic:b,contact:a,damage:a etc. Clear switches for legacy playback. No runtime checks per brief. Pending jobs are not started.
1 partial • traffic a/b/c in ai/far-traffic. Profile 60 actors and compare joins. Memo bounded across steps. Coaster previously sampled at 5 Hz. Layout costs unmeasured.
2 partial • physics-world, vehicles/contact and damage. contact a/b/c, damage a/b. Check split impulses and shallow wall yaw. Rounded hull only, barrier joints remain. Damper applies to remaining closure on fixed objects. Friction adapts after first tick.
3 partial • fixed 02 nullability. shape a/b, cinema a. vehicles/types, physics-world, damage-shape, car, actor-visual and road-vehicles cache keys, crash-sequence. Verify mesh refresh and save round trip. Existing scuffs, glazing, wheels and bumpers reused. Detached parts, leaks and full garage coverage outstanding.
4 partial • 03 key fixed. props a/b/c in scene-body. Check masks, height, pitch and reload. Layout object identity required. Free roll cannot be drawn by existing yaw/tip renderer. Hinges approximate, tree colliders unchanged.
Type check 04 (at checkpoint)
src/app/scene-body.ts(136,52): error TS2531: Object is possibly 'null'.
