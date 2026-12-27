type Row = {u:number;y:number};
export function profileFaults(rows:readonly Row[]) {
  const faults:{i:number;kind:string;size:number}[]=[];
  let last=0;
  for(let i=1;i<rows.length;i++){
    const d=rows[i].u-rows[i-1].u, g=(rows[i].y-rows[i-1].y)/d;
    if(!Number.isFinite(g)||d<=0||Math.abs(g)>.1201) faults.push({i,kind:'grade',size:g});
    if(i>1){
      const change=10*(g-last)/(rows[i].u-rows[i-2].u);
      if(Math.abs(change)>.0202) faults.push({i:i-1,kind:'grade change per 5m',size:change});
    }
    last=g;
  }
  return faults;
}

// Project each violated linear inequality onto its boundary. Fixed stations
// have zero mobility, so clearance and junction anchors never drift.
export function fitProfile(rows:readonly Row[], target:number[], fixed:boolean[], mode:string) {
  const n=rows.length, y=rows.map((r,i)=>fixed[i]||mode==="c"?r.y:target[i]);
  const constraints:{ids:number[];weights:number[];limit:number;norm:number}[]=[];
  function add(ids:number[],weights:number[],limit:number){
    const norm=ids.reduce((s,k,j)=>s+(fixed[k]?0:weights[j]**2),0);
    if(norm) constraints.push({ids,weights,limit,norm});
  }
  for(let i=1;i<n;i++){
    const d=rows[i].u-rows[i-1].u;
    if(d<=0)return null;
    add([i-1,i],[-1,1],.119*d);
    if(i>1){
      const h=rows[i-1].u-rows[i-2].u;
      add([i-2,i-1,i],[1/h,-1/h-1/d,1/d],.00195*(h+d));
    }
  }
  for(let pass=0;pass<400;pass++){
    let worst=0;
    for(let j=0;j<constraints.length;j++){
      const {ids,weights,limit,norm}=constraints[pass%2?constraints.length-1-j:j];
      let v=0;
      for(let k=0;k<ids.length;k++)v+=weights[k]*y[ids[k]];
      const gap=v-Math.max(-limit,Math.min(limit,v));
      worst=Math.max(worst,Math.abs(gap));
      if(gap)for(let k=0;k<ids.length;k++)if(!fixed[ids[k]])y[ids[k]]-=gap*weights[k]/norm;
    }
    if(worst<1e-6)break;
  }
  return profileFaults(rows.map((r,i)=>({u:r.u,y:y[i]}))).length?null:y;
}
