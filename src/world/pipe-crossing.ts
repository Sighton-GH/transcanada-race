import {brookChains} from './brook-chain';
import type {ThingsInput,ThingBuilder} from './land-things';
import {walk} from './line-plan';
type P={x:number;z:number};
export function mouth(a:P,b:P,away:(x:number,z:number)=>number){
  let lo=a,hi=b;
  for(let i=0;i<14;i++){
    const mid={x:(lo.x+hi.x)/2,z:(lo.z+hi.z)/2};
    if(away(mid.x,mid.z)<8)lo=mid;else hi=mid;
  }
  return hi;
}
export function coverLevel(y:number,road:number,d:number){
  const t=Math.min(1,Math.max(0,(d-6)/6));
  return y-Math.max(0,y-road+1.55)*(1-t*t*(3-2*t));
}
/** One barrel per complete crossing. Keep the centreline bends and cap both rims. */
export function pipes(input:ThingsInput,out:ThingBuilder,ground:(x:number,z:number)=>number|undefined){
  const {anchor,route,interval}=input;
  if(!route||!interval)return;
  const done=new Set<string>();
  for(const line of brookChains(input.cells.flatMap(c=>c.brooks))){
    if(line.half>=10)continue;
    let prev:P|undefined,run:P[]=[];
    for(const p of [...walk(line,1.5,0),{x:line.x.at(-1)!,z:line.z.at(-1)!}]){
      const last=prev;prev=p;
      if(!last)continue;
      const a=input.beyondVerge(last.x,last.z),b=input.beyondVerge(p.x,p.z);
      if(b<8){
        if(a>=8)run=[mouth(p,last,input.beyondVerge)];
        if(run.length)run.push(p);
        continue;
      }
      if(!run.length)continue;
      const path=run;run=[];
      path.push(mouth(last,p,input.beyondVerge));
      const start=path[0],end=path.at(-1)!,mid=path[path.length>>1];
      const projected=route.project(mid.x,mid.z,(interval[0]+interval[1])/2,(interval[1]-interval[0])/2+150);
      if(projected.chainage<interval[0]||projected.chainage>=interval[1]||projected.sample.structure==='bridge'||input.beyondVerge(mid.x,mid.z)>0)continue;
      const key=Math.round(mid.x/3)+','+Math.round(mid.z/3);
      if(done.has(key)||input.built(start.x,start.z)||input.built(end.x,end.z))continue;
      const distance=[0];
      for(let i=1;i<path.length;i++)distance.push(distance[i-1]+Math.hypot(path[i].x-path[i-1].x,path[i].z-path[i-1].z));
      const length=distance.at(-1)!;
      if(length<.1)continue;
      // Continue the measured invert gradient to a mouth across the tile boundary.
      const readings=path.map(p=>ground(p.x,p.z));
      const first=readings.findIndex(y=>y!==undefined),lastReading=readings.length-1-readings.slice().reverse().findIndex(y=>y!==undefined);
      if(first<0)continue;
      const slope=Math.max(-.12,Math.min(.12,(readings[lastReading]!-readings[first]!)/Math.max(.01,distance[lastReading]-distance[first])));
      const h=readings[first]!-slope*distance[first],H=readings[lastReading]!+slope*(length-distance[lastReading]);
      done.add(key);
      const r=Math.min(1.15,Math.max(.38,line.half*.64)),count=Math.ceil(line.half/r);
      for(let lane=0;lane<count;lane++){
        out.begin(mid.x-anchor.x,mid.z-anchor.z,true);
        const at=(i:number,k:number,scale:number)=>{
          const m=path[i],u=path[Math.max(0,i-1)],v=path[Math.min(path.length-1,i+1)];
          const angle=k*Math.PI/8,L=Math.hypot(v.x-u.x,v.z-u.z)||1;
          const offset=(lane-(count-1)/2)*2.1*r+Math.cos(angle)*scale*r;
          const bed=h+(H-h)*distance[i]/length,y=Math.min(bed+.6*r,projected.sample.y-anchor.y-r-.32);
          return [m.x-anchor.x-(v.z-u.z)*offset/L,y+Math.sin(angle)*scale*r,m.z-anchor.z+(v.x-u.x)*offset/L] as const;
        };
        for(let i=0;i<path.length;i++)for(let k=0;k<16;k++){
          const j=k+1;
          if(!i||i===path.length-1)out.face([at(i,k,1),at(i,j,1),at(i,j,.81),at(i,k,.81)],[156,153,141]);
          if(!i)continue;
          out.face([at(i-1,k,1),at(i,k,1),at(i,j,1),at(i-1,j,1)],[109,109,102]);
          out.face([at(i-1,j,.81),at(i,j,.81),at(i,k,.81),at(i-1,k,.81)],[54,57,57]);
        }
      }
    }
  }
}
