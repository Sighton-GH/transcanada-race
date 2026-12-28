import type {LandUse} from './land-use';
import {LAND} from './land-classes';
type Point={x:number;z:number};
type Box={x0:number;x1:number;z0:number;z1:number};
type Edge={group:number;lo:number;hi:number;x:number;slope:number};
const at=(e:Edge,z:number)=>e.x+(z-e.lo)*e.slope;

/** Sweep all water features together. Each polygon toggles parity separately
 * so overlapping reaches fill once, and islands remain holes. */
export function mergedChannels(use:LandUse,box:Box,step:number,emit:(a:Point,b:Point,c:Point)=>void,
  distance?:(x:number,z:number)=>number){
  const edges:Edge[]=[];
  let group=0;
  function edge(x:number,z:number,X:number,Z:number){
    if(z===Z||Math.max(z,Z)<box.z0||Math.min(z,Z)>box.z1)return;
    edges.push({group,lo:Math.min(z,Z),hi:Math.max(z,Z),x:z<Z?x:X,slope:(X-x)/(Z-z)});
  }
  function ring(p:number[]){
    group++;
    for(let i=0,j=p.length-2;i<p.length;j=i,i+=2)edge(p[j],p[j+1],p[i],p[i+1]);
  }
  for(const cell of use.cells){
    for(const a of cell.areas){
      if(a.kind!==LAND.water||a.x1<box.x0||a.x0>box.x1||a.z1<box.z0||a.z0>box.z1)continue;
      group++;
      for(let i=0;i<a.edges.length;i+=4)edge(a.edges[i],a.edges[i+1],a.edges[i+2],a.edges[i+3]);
    }
    for(const {x,z,half:r} of cell.brooks)for(let i=0;i<x.length;i++){
      const X=x[i],Z=z[i];
      if(X+r>=box.x0&&X-r<=box.x1&&Z+r>=box.z0&&Z-r<=box.z1){
        const disk:number[]=[];
        for(let k=0;k<16;k++)disk.push(X+r*Math.cos(k*Math.PI/8),Z+r*Math.sin(k*Math.PI/8));
        ring(disk);
      }
      if(!i)continue;
      const a=x[i-1],b=z[i-1],d=Math.hypot(X-a,Z-b);
      if(!d||Math.max(a,X)+r<box.x0||Math.min(a,X)-r>box.x1)continue;
      const u=(Z-b)*r/d,v=(a-X)*r/d;
      ring([a+u,b+v,X+u,Z+v,X-u,Z-v,a-u,b-v]);
    }
  }
  if(!edges.length)return;
  edges.sort((a,b)=>a.lo-b.lo);
  const active:Edge[]=[],parity=new Uint8Array(group+1);
  let z=Math.max(box.z0,edges[0].lo),next=0;
  while(z<box.z1){
    while(next<edges.length&&edges[next].lo<=z+1e-8)active.push(edges[next++]);
    let count=0;
    for(const e of active)if(e.hi>z+1e-8)active[count++]=e;
    active.length=count;
    if(!count){if(next===edges.length)break;z=edges[next].lo;continue;}
    let end=Math.min(box.z1,edges[next]?.lo??Infinity,(Math.floor(z/step+1e-8)+1)*step);
    active.sort((a,b)=>at(a,z+1e-8)-at(b,z+1e-8));
    for(let i=0;i<count;i++){
      const e=active[i],f=active[i+1];end=Math.min(end,e.hi);
      if(f&&e.slope>f.slope){
        const cross=z+(at(f,z)-at(e,z))/(e.slope-f.slope);
        if(cross>z+1e-8)end=Math.min(end,cross);
      }
    }
    let open=0,left=active[0];
    for(const e of active){
      if(!open)left=e;
      parity[e.group]^=1;open+=parity[e.group]?1:-1;
      if(open)continue;
      const l=Math.max(box.x0,at(left,z)),L=Math.max(box.x0,at(left,end));
      const r=Math.min(box.x1,at(e,z)),R=Math.min(box.x1,at(e,end));
      if(l>=r&&L>=R)continue;
      const span=Math.max(r-l,R-L);
      const stride=distance&&distance((l+r)/2,z)>180+span/2?step*4:step;
      const n=Math.max(1,Math.ceil(span/stride));
      let a={x:l,z},b={x:L,z:end};
      for(let k=1;k<=n;k++){
        const c={x:l+Math.max(0,r-l)*k/n,z},d={x:L+Math.max(0,R-L)*k/n,z:end};
        emit(a,b,c);emit(c,b,d);a=c;b=d;
      }
    }
    if(open)parity.fill(0);
    z=Math.max(end,z+1e-8);
  }
}
