// Integrate common horizontal spans exactly between vertex and crossing
// heights. Within each band the ordering is fixed and span length is linear.
export function outline(ring){
  const x=ring.map(p=>p.x),z=ring.map(p=>p.z);
  return {ring,l:Math.min(...x),r:Math.max(...x),b:Math.min(...z),t:Math.max(...z)};
}
function edges({ring}){
  const out=[];
  for(let i=0;i<ring.length;i++){
    let a=ring[i],b=ring[(i+1)%ring.length];
    if(a.z>b.z)[a,b]=[b,a];
    if(a.z!==b.z)out.push({a,b,s:(b.x-a.x)/(b.z-a.z)});
  }
  return out;
}
const at=(e,z)=>e.a.x+e.s*(z-e.a.z);
function spans(E,z){
  return E.filter(e=>e.a.z<z&&e.b.z>z).map(e=>at(e,z)).sort((a,b)=>a-b);
}
export function overlap(a,b){
  if(a.r<=b.l||a.l>=b.r||a.t<=b.b||a.b>=b.t)return 0;
  const A=edges(a),B=edges(b),cuts=new Set([...a.ring,...b.ring].map(p=>p.z));
  for(const e of A)for(const f of B){
    const l=Math.max(e.a.z,f.a.z),h=Math.min(e.b.z,f.b.z);
    if(l>=h||e.s===f.s)continue;
    const z=l+(at(f,l)-at(e,l))/(e.s-f.s);
    if(z>l&&z<h)cuts.add(z);
  }
  const sorted=[...cuts].sort((a,b)=>a-b);
  let common=0,left=0,right=0;
  for(let k=1;k<sorted.length;k++){
    const dz=sorted[k]-sorted[k-1],z=sorted[k-1]+dz/2;
    const x=spans(A,z),y=spans(B,z);
    for(let i=1;i<x.length;i+=2)left+=dz*(x[i]-x[i-1]);
    for(let i=1;i<y.length;i+=2)right+=dz*(y[i]-y[i-1]);
    for(let i=1,j=1;i<x.length&&j<y.length;){
      common+=dz*Math.max(0,Math.min(x[i],y[j])-Math.max(x[i-1],y[j-1]));
      if(x[i]<y[j])i+=2;else j+=2;
    }
  }
  return common/Math.min(left,right)||0;
}
export const duplicates=(a,b)=>overlap(a,b)>.5;

/** Query by footprint space, even on a hairpin where chainages are unrelated. */
export class Footprints{
  cells=new Map();
  constructor(step=64){this.step=step;}
  add(shape,limit=.5){
    const buckets=[];
    for(let i=Math.floor(shape.l/this.step);i<=shape.r/this.step;i++)
      for(let j=Math.floor(shape.b/this.step);j<=shape.t/this.step;j++){
        const key=i+','+j;
        let list=this.cells.get(key);
        if(!list)this.cells.set(key,list=[]);
        if(list.some(other=>overlap(other,shape)>limit))return false;
        buckets.push(list);
      }
    for(const list of buckets)list.push(shape);
    return true;
  }
}
