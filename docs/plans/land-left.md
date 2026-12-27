# Plan: what is left of trees, water, light and signs

## To check on a real graphics card

1. **Lake edges.** The owner saw a pale blue band with jagged teeth from above. The new depth runs smoothly from shallow to deep, and turquoise banks on Minimum and Low were fixed while joining (`src/render/land-corners.ts`). Seen here in software only: km 634.9, 870 and 938.7 on Low, km 870 on Medium, from behind the car, not from above. Look at km 634.9, 870.05 and 938.7 from the road and with the camera far out, on every level, WebGPU and WebGL 2. Let the land load first.
2. **Water:** winter ice, Howe Sound from the start, and rain on water.
3. **Falling trees:** a fallen tree throws a shadow once it lies still. Try several at once and watch for a hitch.
4. **Signs and posts** fall from 60 km/h, small ones from 30; gantries, concrete and bridges stand. Try a large sign with two posts from the side, and with a truck.

## Known leftovers

- No tree stands in water: every tree, bush and crop row of the whole route was compared with the map on 27 December. Corn that stood in the river at about a dozen places is gone (`tests/land-rivers.test.ts`).
- A small brown shoal lies under the bridge at km 655.6, where a bank of earth ran into the river before the highway's new line.
- 22 banks beside side roads have a crest over 1.1 m, most from km 14 to 73; the highest is 6.3 m at km 47.995. The one east of there, at km 447.472, is an overpass's own approach and stays. Look at the others once the line west of km 170 is in.
- The heaps of earth at km 943.87 are gone with the new line.
- At Minimum and Low, trees are pictures that turn to the camera. Known limit.
- Snowy trees are no longer speckled (`tests/snowy-boughs.test.ts`).

## Speed

At Minimum and Low, only pieces of ground that hold water run the water shader (`holdsWater` in `src/render/look/water.ts`). The first lake of a drive may compile it then: check that nothing stutters.

The figures are in `docs/plans/144-fps.md`. Measure before and after any change here.
