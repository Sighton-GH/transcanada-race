// Additional triangles per 100 m. Minimum, Low, Medium, High, Ultra, Extreme.
export const budget={a:[320,600,1250,2200,3400,4600],b:[480,900,1800,3200,4800,6400],c:[240,460,920,1600,2400,3200]};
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

export function allocation(rate:number){
  const roots=Math.floor(rate/8);
  return {roots,terrain:rate-roots};
}
