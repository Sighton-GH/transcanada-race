# Plan: checks beyond the ones on every push

1 to 4 were written on 27 December. The two workflows start to run once they are on `main`; until their first run on GitHub they are unproven.

1. **The whole route, end to end, by itself:** `tests/whole-route.test.ts`, autodrive in the whole game with traffic and roadside scenes. A few kilometres on every push, all of it every Sunday (`.github/workflows/weekly.yml`), with other traffic and scenes each week.
2. **Medium and above in a real browser:** the weekly run starts and drives each of the four (`tests/browser/levels.spec.ts`). It still draws in software: a real graphics card stays a check by hand.
3. **Firefox and Safari's engine:** the weekly run does the menus, the map, driving and saving in both. Never run yet: expect the first run to show something.
4. **The live site against main:** `node scripts/live-check.mjs`, daily (`.github/workflows/live.yml`).
5. **GitHub's check is long:** 30 to 42 minutes, with a limit of 80. Splitting `npm run verify` and the browser tests into two jobs would halve the wait.
6. **By hand, before a big update:** two minutes of a race with camera changes, a tunnel and a bridge at night in rain, a wreck and the return, the fuel truck, closing the tab and Continue journey, a phone, and a minute with headphones.
7. **Glitches that a player sees:** `tests/visual-glitches.test.ts` and `tests/camera-room.test.ts` look at a few places on every push and at the whole route every Sunday. They work on shapes: things in the air, broken road ends, a camera inside a wall, a changed view. A meant change of the world changes the stored views: look at the place, then `TCR_VIEWS=write npx vitest run tests/visual-glitches.test.ts`. Colours, light and flicker need pictures from a real browser, compared on one machine: not made yet.
