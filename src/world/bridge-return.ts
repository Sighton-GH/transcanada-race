export function brokenReturns(rows:readonly {bridge?:boolean;u:number}[],wall:readonly boolean[]){
  const gaps:number[]=[];
  for(let i=1;i<rows.length;i++){
    if(!!rows[i].bridge===!!rows[i-1].bridge)continue;
    const dir=rows[i].bridge?-1:1,start=rows[dir<0?i:i-1].u;
    for(let k=i;k>0&&k<rows.length;k+=dir){
      if(Math.abs((rows[k].u+rows[k-1].u)/2-start)>=12||rows[k].bridge&&rows[k-1].bridge)break;
      if(!wall[k])gaps.push(k);
    }
  }
  return gaps;
}
export function widenSpans(rows:{bridge?:boolean}[]){
  const spans=rows.map(r=>!!r.bridge);
  rows.forEach((r,i)=>{if(spans[i-1]||spans[i+1])r.bridge=true;});
}

// Move an exposed span outward through the last obstruction in the return.
// Use an immutable obstacle mask. The only change is bank becoming deck,
// so two approaching spans merge and the scan always terminates.
export function clearReturns(rows:{u:number;bridge:boolean;beside:boolean;hideAll:boolean}[],blocked:(i:number)=>boolean){
  const mask=new Map<number,boolean>();
  for(const step of [1,-1]){
    for(let i=step>0?0:rows.length-1;rows[i];i+=step){
      const edge=rows[i];
      if(!edge.bridge||rows[i+step]?.bridge)continue;
      let last=i;
      for(let j=i;rows[j]&&Math.abs(rows[j].u-edge.u)<=12;j+=step){
        if(j!==i&&(rows[j].bridge||rows[j].beside||rows[j].hideAll))break;
        if(!mask.has(j))mask.set(j,blocked(j));
        if(mask.get(j))last=j;
      }
      if(last===i&&!mask.get(i))continue;
      const after=rows[last+step];
      if(after&&!after.hideAll&&!after.beside)last+=step;
      for(let j=i+step;j!==last+step;j+=step)rows[j].bridge=true;
    }
  }
}

// Test the two half bays belonging to a station. Include their midpoints
// on both sides so a diagonal lower road between stations cannot slip through.
export function blockedBay(rows:readonly {u:number}[],i:number,probe:(j:number,t:number)=>boolean){
  if(probe(i,0))return true;
  for(const j of [i-1,i+1]){
    if(!rows[j])continue;
    const n=Math.max(1,Math.ceil(Math.abs(rows[i].u-rows[j].u)/2));
    for(let k=1;k<=n;k++)if(probe(j,k/(2*n)))return true;
  }
  return false;
}
