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
export function fitProfile(rows:readonly Row[], target:number[], fixed:boolean[], mode:string, bounds?:readonly {low:number;high:number}[]) {
  if(mode==='f'&&bounds){
    const ranges=gradeEnvelope(rows,fixed,bounds);
    if(!ranges)return null;
    bounds=ranges;
  }
  const n=rows.length, y=rows.map((r,i)=>fixed[i]||mode==="c"?r.y:target[i]);
  if(bounds)for(let i=0;i<n;i++){
    const {low,high}=bounds[i];
    if(low>high||fixed[i]&&(y[i]<low||y[i]>high))return null;
    y[i]=Math.max(low,Math.min(high,y[i]));
  }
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
    if(bounds)for(let i=0;i<n;i++){
      const {low,high}=bounds[i],value=Math.max(low,Math.min(high,y[i]));
      worst=Math.max(worst,Math.abs(y[i]-value));
      y[i]=value;
    }
    if(worst<1e-6)break;
  }
  if(!y.every(Number.isFinite))return null;
  return profileFaults(rows.map((r,i)=>({u:r.u,y:y[i]}))).length?null:y;
}

// Ballistic screening, not a suspension simulation. Integrate from a tangent
// at the entry and retain the last contact velocity at each release.
export function launch(rows:readonly Row[],speedKmh:number,reverse=false){
  const count=rows.length,order=(i:number)=>reverse?count-1-i:i;
  const row=(i:number)=>rows[order(i)],distance=(i:number)=>Math.abs(row(i).u-row(0).u);
  const step=.02,speed=speedKmh/3.6,dx=speed*step;
  let i=1,worst=0,station=0;
  if(count<2||!Number.isFinite(dx)||!(dx>0))return {worst,station};
  const length=distance(count-1),first=distance(1);
  if(!(first>0)||!Number.isFinite(length))return {worst,station};
  // The car enters already following the road's tangent. Starting with
  // zero vertical velocity falsely launches it on any ordinary descent.
  // Never integrate beyond the final row: there is no modeled road there.
  let y=row(0).y,ground=y,vy=(row(1).y-y)/first*speed;
  for(let travelled=0;travelled<length;){
    const x=Math.min(length,travelled+dx),dt=(x-travelled)/speed;
    if(!(dt>0))break;
    travelled=x;
    while(i<count-1&&distance(i)<x)i++;
    const share=Math.min(1,(x-distance(i-1))/Math.max(1e-6,distance(i)-distance(i-1)));
    const next=row(i-1).y+share*(row(i).y-row(i-1).y);
    y+=vy*dt-4.905*dt*dt;vy-=9.81*dt;
    if(y<=next){y=next;vy=(next-ground)/dt;}
    if(y-next>worst){worst=y-next;station=order(i);}
    ground=next;
  }
  return {worst,station};
}

// Propagate the grade envelope in both directions before rounding crests.
// A short locked approach can rule out a distant elevation before iteration.
export function gradeEnvelope(rows:readonly Row[],fixed:boolean[],limits:readonly {low:number;high:number}[]){
  const ranges=rows.map(({y},i)=>({
    low:Math.max(limits[i].low,fixed[i]?y:-Infinity),
    high:Math.min(limits[i].high,fixed[i]?y:Infinity),
  }));
  for(const step of [1,-1]){
    for(let i=step===1?1:rows.length-2;rows[i]&&rows[i-step];i+=step){
      const rise=.119*step*(rows[i].u-rows[i-step].u);
      if(!(rise>0))return null;
      const range=ranges[i],previous=ranges[i-step];
      range.low=Math.max(range.low,previous.low-rise);
      range.high=Math.min(range.high,previous.high+rise);
    }
  }
  return ranges.some(r=>r.low>r.high)?null:ranges;
}

type Bound={low:number;high:number};
/** The heights with the least bending between fixed stations, held to `target` with `weight` per station and to `bounds` by an active set. */
export function bendProfile(rows:readonly Row[],target:readonly number[],fixed:readonly boolean[],bounds:readonly Bound[],stiff:number):number[]{
  const n=rows.length,held:number[]=rows.map((_,i)=>fixed[i]?1e9:0),aim=rows.map((r,i)=>fixed[i]?r.y:target[i]!);
  let y=aim.slice();
  for(let pass=0;pass<12;pass++){
    // Normal equations of a five-wide band: a[i][k] couples station i with i-k.
    const a=rows.map(()=>[0,0,0]),b=new Array<number>(n).fill(0);
    for(let i=0;i<n;i++){const near=(rows[Math.min(n-1,i+1)]!.u-rows[Math.max(0,i-1)]!.u)/2,w=held[i]||near;a[i]![0]!+=w;b[i]!+=w*aim[i]!;}
    for(let i=1;i<n-1;i++){
      const h=Math.max(.5,rows[i]!.u-rows[i-1]!.u),d=Math.max(.5,rows[i+1]!.u-rows[i]!.u),span=(h+d)/2,c=[1/h/span,-(1/h+1/d)/span,1/d/span],w=stiff*span;
      for(let j=0;j<3;j++)for(let k=0;k<=j;k++)a[i-1+j]![j-k]!+=w*c[j]!*c[k]!;
    }
    // Banded Cholesky.
    const l=rows.map(()=>[0,0,0]),z=new Array<number>(n).fill(0);
    for(let i=0;i<n;i++){
      const p=l[i-1],q=l[i-2],r=l[i]!;
      if(q)r[2]=a[i]![2]!/q[0]!;
      if(p)r[1]=(a[i]![1]!-r[2]!*p[1]!)/p[0]!;
      r[0]=Math.sqrt(Math.max(1e-9,a[i]![0]!-r[1]!**2-r[2]!**2));
      z[i]=(b[i]!-(p?r[1]!*z[i-1]!:0)-(q?r[2]!*z[i-2]!:0))/r[0]!;
    }
    for(let i=n-1;i>=0;i--)z[i]=(z[i]!-(i+1<n?l[i+1]![1]!*z[i+1]!:0)-(i+2<n?l[i+2]![2]!*z[i+2]!:0))/l[i]![0]!;
    y=z;let added=false;
    for(let i=0;i<n;i++)if(!held[i]){const {low,high}=bounds[i]!;if(y[i]!<low-.01){held[i]=1e6;aim[i]=low;added=true;}else if(y[i]!>high+.01){held[i]=1e6;aim[i]=high;added=true;}}
    if(!added)break;
  }
  return y.map((v,i)=>fixed[i]?rows[i]!.y:Math.max(bounds[i]!.low,Math.min(bounds[i]!.high,v)));
}

/** How badly a car takes a profile: leaving the ground at speed first, then grade past the limit, then the crests and sags, and a little for earth moved. */
export function rideCost(rows:readonly Row[],ground:readonly number[],speedKmh=100):number{
  let steep=0,bend=0,earth=0;
  for(let i=1;i<rows.length;i++){
    const d=rows[i]!.u-rows[i-1]!.u;if(d<.5)continue;
    const g=(rows[i]!.y-rows[i-1]!.y)/d;steep=Math.max(steep,Math.abs(g)-.12);earth+=Math.abs(rows[i]!.y-ground[i]!)*d;
    const h=i>1?rows[i-1]!.u-rows[i-2]!.u:0;if(h>=.5)bend=Math.max(bend,Math.abs(g-(rows[i-1]!.y-rows[i-2]!.y)/h)/((h+d)/2)*5-.02);
  }
  return 300*Math.max(0,steep-.07)+10*Math.max(launch(rows,speedKmh).worst,launch(rows,speedKmh,true).worst)+30*Math.max(0,steep)+20*Math.max(0,bend)+.05*earth/Math.max(1,rows.at(-1)!.u);
}
