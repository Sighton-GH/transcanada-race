import { banks } from './active';
export function bankAt(s: number, column=1) {
  if (!banks.length)
    return 0;
  let l = 0, h = banks.length;
  while (l + 1 < h) {
    const j = (l + h) >> 1;
    if (banks[j][0] <= s)
      l = j;
    else
      h = j;
  }
  return banks[l][column] ?? 0;
}
export function bankFactor(s:number){return Math.sqrt(1+bankAt(s)/.8)}
