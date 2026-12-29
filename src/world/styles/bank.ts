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
  const a=banks[l],b=banks[l+1],x=a[column]??0;
  if(!b||b[0]<=a[0])return x;
  return x+((b[column]??0)-x)*Math.max(0,Math.min(1,(s-a[0])/(b[0]-a[0])));
}
export function bankFactor(s:number){return Math.sqrt(1+bankAt(s)/.8)}
