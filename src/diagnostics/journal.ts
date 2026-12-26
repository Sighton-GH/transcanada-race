export const fields = ['at','gap','metres','mps','lateral','simulation','update','audio','draw','hud','gpu','mainPass','calls','triangles','meshes','heapMB','input','shaders','worldSeconds','traffic','heat','hz','sampleCost','roadWidth','laneFromRight'];
export const stride = fields.length;
export const causes = ['unattributed','simulation','update','audio','draw','hud','shader'];
export function summarize(data: Float64Array) {
  const gaps:number[] = [], stalls:number[][] = [];
  let total=0;
  for(let i=0;i<data.length;i+=stride){
    const gap=data[i+1];
    if(!gap)continue;
    gaps.push(gap);
    total+=gap;
    if(gap<=20)continue;
    // A late callback follows the previous submission. Only label substantial CPU work.
    const p=i-stride;
    let cause=0, biggest=gap*.35;
    if(p>=0){
      for(let k=1;k<=5;k++)if(data[p+4+k]>biggest){cause=k;biggest=data[p+4+k];}
      if(data[p+17])cause=6;
    }
    stalls.push([data[i],Math.round(data[i+2]),gap,cause]);
  }
  gaps.sort((a,b)=>a-b);
  const percentile=(p:number)=>gaps[Math.ceil(gaps.length*p)-1]??0;
  return {at:data[0],metres:data[2],count:gaps.length,total,p99:percentile(.99),p999:percentile(.999),heap:data[data.length-stride+15],stalls};
}
