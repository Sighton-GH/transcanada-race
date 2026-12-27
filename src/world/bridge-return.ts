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
