/** Same sentinel check as the drawn WebGL stand-in: NaN is never legal;
 * infinity is also illegal in a matrix, but a light may have endless range.
 * Large non-matrix uploads are overwhelmingly finite; use the typed array's
 * native SameValueZero scan for NaN, and only find the first index on failure. */
export function firstBadFloat(what: string, data: Float32Array): number {
  const matrix=what.startsWith('uniformMatrix');
  if (!matrix&&data.length>=256&&!data.includes(NaN)) return -1;
  for(let i=0;i<data.length;i++)if(Number.isNaN(data[i])||matrix&&!Number.isFinite(data[i]))return i;
  return -1;
}
