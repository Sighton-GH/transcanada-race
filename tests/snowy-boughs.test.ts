import { expect, it } from 'vitest';
import { NEAR_FRAGMENT } from '../src/render/look/forest-shaders';

/**
 * G15/D37: snow on the boughs of near trees. It used to go from bare to white within a quarter of its range over fine
 * noise, which drew hard black and white specks (km 640, 690 and 723). Its edge is soft now, and where a pixel covers
 * much of a bough it takes the snow's average.
 */
const step = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
it('lies on near boughs without hard specks', () => {
  const lies = /trLies=smoothstep\(([\d.]+)-trTone\.w\*([\d.]+),([\d.]+)-trTone\.w\*\2,trPile/.exec(NEAR_FRAGMENT)!, noise = /\+([\d.]+)\*slNoise\(trUv\*vec2\(([\d.]+),([\d.]+)\)/.exec(NEAR_FRAGMENT.slice(NEAR_FRAGMENT.indexOf('trPile=')))!, mean = /mix\(trLies,[^,]+smoothstep\([^)]*\),clamp\(([\d.]+)\+trLevel\*([\d.]+),0\.,([\d.]+)\)\)/.exec(NEAR_FRAGMENT)!;
  const from = +lies[1]!, to = +lies[3]!, share = +lies[2]!, soft = (pile: number, level: number) => { const own = step(from - share, to - share, pile), part = Math.min(+mean[3]!, +mean[1]! + level * +mean[2]!); return own + (.9 - own) * part; };
  // The fine noise alone moves the snow less from some way off than from close up.
  let most = 0, far = 0; for (let pile = 0; pile < 1.2; pile += .01) { most = Math.max(most, soft(pile + +noise[1]!, 0) - soft(pile, 0)); far = Math.max(far, soft(pile + +noise[1]!, 2) - soft(pile, 2)); }
  expect(most).toBeLessThan(.62); expect(far).toBeLessThan(.4); expect(+noise[2]!).toBeLessThan(80);
  expect(soft(1.1, 0)).toBeGreaterThan(.85); expect(soft(0, 0)).toBeLessThan(.3);
});
