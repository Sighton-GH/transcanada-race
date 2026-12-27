# Pack 2
Start at 295e8ffd. All switches default to now for compatibility. Use a fresh page with ?try=traffic:b,contact:a,damage:a etc. Clear switches for legacy playback. No runtime checks per brief. Pending jobs are not started.
1 partial • traffic a/b/c in ai/far-traffic. Profile 60 actors and compare joins. Memo bounded across steps. Coaster previously sampled at 5 Hz. Layout costs unmeasured.
2 partial • physics-world, vehicles/contact and damage. contact a/b/c, damage a/b. Check split impulses and shallow wall yaw. Rounded hull only, barrier joints remain. Damper applies to remaining closure on fixed objects. Friction adapts after first tick.
Type check 02 (at checkpoint)
src/app/physics-world.ts(810,15): error TS2322: Type 'Vector | null' is not assignable to type 'Vector'.
  Type 'null' is not assignable to type 'Vector'.
