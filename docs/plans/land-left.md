# Plan: what is left of trees, water, light and signs

## To check on a real graphics card

1. **Lake edges.** The owner saw a pale blue band with jagged teeth from above. The new depth runs smoothly from shallow to deep, and turquoise banks on Minimum and Low were fixed while joining (`src/render/land-corners.ts`). Seen here in software only: km 634.9, 870 and 938.7 on Low, km 870 on Medium, from behind the car, not from above. Look at km 634.9, 870.05 and 938.7 from the road and with the camera far out, on every level, WebGPU and WebGL 2. Let the land load first.
2. **Water by the bridges** at km 399.6 and 655.6, winter ice, Howe Sound from the start, and rain on water.
3. **Falling trees:** a fallen tree throws no shadow. Try several at once and watch for a hitch.
4. **Signs and posts** fall from 60 km/h, small ones from 30; gantries, concrete and bridges stand. Try a large sign with two posts from the side, and with a truck.

## Known leftovers

- A few trees stand in the water by the causeway at km 196.5.
- 22 banks beside side roads have a crest over 1.1 m, most from km 14 to 73; the highest is 6.3 m at km 47.995. Look before changing: some are the side road's own approach.
- At Minimum and Low, trees are pictures that turn to the camera. Known limit.
- Speckled snowy trees near km 640, 690 and 723 were noted on 25 December and not looked at since.

## Speed

At Minimum and Low, only pieces of ground that hold water run the water shader (`holdsWater` in `src/render/look/water.ts`). The first lake of a drive may compile it then: check that nothing stutters.

The figures are in `docs/plans/144-fps.md`. Measure before and after any change here.
