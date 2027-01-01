import { expect, it } from 'vitest';
import { raceHud, racePlaces, raceFinish } from '../src/race/legs';
import { INTERVAL_CHECKPOINT_M } from '../src/race/checkpoints';

/**
 * The HUD's next target is the one thing a driver reads at speed: "NEXT · KM 910 3.4 KM" has to agree with the
 * checkpoint the campaign will actually award next, or the countdown lies. This walks the whole stage and compares
 * what the HUD says with the nearest of the next 10 km interval, the next named place and the finish.
 */
it('the HUD names the next checkpoint and how far it really is, all along the stage', () => {
  const finish = raceFinish().chainageM, places = racePlaces(), problems: string[] = [];
  for (let m = 0; m < finish; m += 250) {
    const nextInterval = (Math.floor(m / INTERVAL_CHECKPOINT_M) + 1) * INTERVAL_CHECKPOINT_M;
    const nextPlace = places.find(place => place.startM > m)?.startM ?? finish;
    const truth = Math.min(nextInterval < finish ? nextInterval : Infinity, nextPlace, finish);
    const hud = raceHud(m, false, undefined, nextInterval), shown = Number(hud.next!.km), expected = (truth - m) / 1000;
    if (Math.abs(shown - expected) > 0.06) problems.push(`km ${(m / 1000).toFixed(2)}: the HUD says ${shown} km to ${hud.next!.name}, the next checkpoint is ${expected.toFixed(2)} km`);
  }
  expect(problems).toEqual([]);
  // And the last stretch is the finish, not a checkpoint that does not exist.
  expect(raceHud(finish - 100, false, undefined, undefined).checkpoint).toContain('FINISH');
}, 120_000);
