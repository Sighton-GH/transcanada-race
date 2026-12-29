import {districts} from '../world/styles/highway-1.ts'
import type {Region} from './land-classes';
export function longAxis(edges:Float64Array,fallback:number){
  let longest=0,angle=fallback;
  for(let k=0;k<edges.length;k+=4){
    const dx=edges[k+2]-edges[k],dz=edges[k+3]-edges[k+1],l=dx*dx+dz*dz;
    if(l>longest){longest=l;angle=Math.atan2(dz,dx);}
  }
  return angle;
}
export function rowInside(x:number,z:number,X:number,Z:number,inside:(x:number,z:number)=>unknown){
  const count=Math.ceil(Math.hypot(X-x,Z-z));
  for(let i=1;i<count;i++)if(!inside(x+(X-x)*i/count,z+(Z-z)*i/count))return false;
  return true;
}
export function pivot(x:number,z:number,x0:number,z0:number,x1:number,z1:number){
  const r=Math.min(x1-x0,z1-z0)*.46;
  if(r<42)return 0;
  const d=Math.hypot(x-(x0+x1)/2,z-(z0+z1)/2);
  return d>=r?0:(.66+.09*Math.cos(d*.39)+.15*Math.sin(d*.085))*Math.min(1,(r-d)/3);
}
export function forestGap(region:Region,x:number,z:number,height:number,slope:number,drain:number){
  if(height<380||!([districts.alpine,districts.interior,districts.passes,districts.basin,districts.lakes] as string[]).includes(region))return 0;
  if(slope>.43&&drain>.24)return 1;
  const parcel=Math.sin(x/167+Math.sin(z/78))+Math.cos(z/116+x/270);
  if(slope<.36&&parcel>1.16)return 2;
  if(slope<.52&&parcel< -1.55)return 3;
  return 0;
}
/** Intersect the row with every ring, including holes narrower than a land texel.
 * Scan the resulting spans for internal parcel boundaries and exclusion zones. */
export function cropSpans(x:number,z:number,X:number,Z:number,edges:Float64Array|undefined,
  allowed:(x:number,z:number)=>unknown){
  const dx=X-x,dz=Z-z,length=Math.hypot(dx,dz),cuts=[0,1],result:number[]=[];
  if(length<.1)return result;
  let inside=!edges?.length;
  if(edges)for(let i=0;i<edges.length;i+=4){
    const a=edges[i]-x,b=edges[i+1]-z,c=edges[i+2]-x,d=edges[i+3]-z;
    const u=a*dz-b*dx,v=c*dz-d*dx;
    if((u>0)===(v>0))continue;
    const t=((a*v-c*u)*dx+(b*v-d*u)*dz)/((v-u)*length*length);
    if(t<=0)inside=!inside;
    else if(t<1)cuts.push(t);
  }
  cuts.sort((a,b)=>a-b);
  for(let i=1;i<cuts.length;i++,inside=!inside){
    if(!inside)continue;
    const a=cuts[i-1],b=cuts[i],n=Math.ceil((b-a)*length*2);
    let start=-1;
    for(let j=0;j<=n;j++){
      const t=a+(b-a)*j/n,m=t+.5*(b-a)/n,next=t+(b-a)/n;
      if(j<n&&allowed(x+m*dx,z+m*dz)&&allowed(x+t*dx,z+t*dz)&&allowed(x+next*dx,z+next*dz)){if(start<0)start=t;}
      else if(start>=0){
        if((t-start)*length>.75)result.push(start+(start===0?0:.12/length),t-(t===1?0:.12/length));
        start=-1;
      }
    }
  }
  return result;
}
