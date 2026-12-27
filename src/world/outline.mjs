// Sample the intersection in the smaller bounding window, relative to each
// footprint's occupied samples. Reject disjoint boxes before point tests.
export function outline(ring){
  const x=ring.map(p=>p.x),z=ring.map(p=>p.z);
  return {ring,l:Math.min(...x),r:Math.max(...x),b:Math.min(...z),t:Math.max(...z)};
}
function inside(q,x,z){
  let hit=false;
  for(let i=0,j=q.length-1;i<q.length;j=i++){
    const a=q[i],b=q[j];
    if((a.z>z)!==(b.z>z)&&x<a.x+(z-a.z)*(b.x-a.x)/(b.z-a.z))hit=!hit;
  }
  return hit;
}
export function duplicates(a,b){
  if(a.r<=b.l||a.l>=b.r||a.t<=b.b||a.b>=b.t)return false;
  if((a.r-a.l)*(a.t-a.b)>(b.r-b.l)*(b.t-b.b))[a,b]=[b,a];
  let common=0,total=0;
  for(let i=0;i<16;i++)for(let j=0;j<16;j++){
    const x=a.l+(a.r-a.l)*(i+.5)/16,z=a.b+(a.t-a.b)*(j+.5)/16;
    if(inside(a.ring,x,z)){total++;if(inside(b.ring,x,z))common++;}
  }
  return common*2>total;
}
