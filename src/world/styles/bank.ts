import { banks } from './active';
export function bankFactor(s: number) {
  if (!banks.length)
    return 1;
  let l = 0, h = banks.length;
  while (l + 1 < h) {
    const j = (l + h) >> 1;
    if (banks[j][0] <= s)
      l = j;
    else
      h = j;
  }
  return Math.sqrt(1 + banks[l][1] / .8);
}
