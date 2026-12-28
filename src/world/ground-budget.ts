/** Additional ground triangles per 100 m of highway on Minimum, Low, Medium, High, Ultra and Extreme. */
export const GROUND_BUDGET:readonly number[]=[0,460,920,1600,2400,3200];
/** A tile whose ground already has this many triangles, as among the ramps of Vancouver, gets no more for its banks. */
export const MOST_GROUND=56_000;
/** Counts what each hundred metres of highway may still spend. */
export function segmentBudget(from:number,to:number,rate:number){
  const start=Math.floor(from/100),n=Math.max(1,Math.ceil(to/100)-start);
  const remaining=Int32Array.from({length:n},(_,i)=>{
    const left=(start+i)*100;
    return Math.floor(rate*(Math.min(to,left+100)-Math.max(from,left))/100);
  });
  return (s:number,cost:number)=>{
    const j=Math.max(0,Math.min(n-1,Math.floor(s/100)-start));
    if(cost>remaining[j])return false;
    remaining[j]-=cost;
    return true;
  };
}

/** Roots over bare banks take an eighth of it. */
export function allocation(rate:number){
  const roots=Math.floor(rate/8);
  return {roots,terrain:rate-roots};
}
