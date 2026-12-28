import {pack7} from '../trials/pack-7';
import {riverProfile} from './river-bank';
import {trials} from "../trials/pack-3";
import {lowChannel,network,poolChannel} from "./channel";
import { COURSES } from './generated/water-courses';

interface Station {x:number;z:number;height:number;width:number}
type Visit = (kind:number, a:Station, b:Station)=>void;

/** Delta-coded section coordinates and ellipsoid heights. Direction is downstream. */
export function visitCourses(id:string, visit:Visit) {
  const data=atob(COURSES[id]??'');
  let i=0;
  function read(){
    let n=0, shift=0, byte;
    do {
      byte=data.charCodeAt(i++);
      n|=(byte&127)<<shift;
      shift+=7;
    } while(byte&128);
    return (n>>>1)^-(n&1);
  }
  while(i<data.length){
    const header=read();
    let x=0,z=0,h=0,width=0, previous:Station|undefined;
    for(let count=Math.floor(header/3);count>0;count--){
      x+=read();z+=read();h+=read();width+=read();
      const next={x:x/2,z:z/2,height:h/100,width};
      if(previous)visit(header%3,previous,next);
      previous=next;
    }
  }
}

interface Reach {lowA?:number;lowB?:number;kind:number;a:Station;dx:number;dz:number;dh:number;dw:number;length:number}
const key=(x:number,z:number)=>x*65536+z;
const cache=new Map<string,Map<number,Reach[]>>();
export function courseAt(id:string){
  let cells=cache.get(id);
  if(!cells){
    const index=new Map<number,Reach[]>();
    const fallback=new WeakMap<Station,number>();
    const segments:[number,Station,Station][]=[];
    visitCourses(id,(kind,a,b)=>segments.push([kind,a,b]));
    for(let i=0;i<segments.length;){
      let end=i+1;
      while(end<segments.length&&segments[end][1]===segments[end-1][2])end++;
      if(segments[i][0]&&trials.rivers!=="now"){
        const stations=[segments[i][1],...segments.slice(i,end).map(e=>e[2])];
        const levels=(trials.rivers==='d'?poolChannel:lowChannel)(stations.map(s=>s.height));
        stations.forEach((s,k)=>{if(trials.rivers==="c")fallback.set(s,levels[k]);else s.height=levels[k];});
      }
      if(pack7.bank!=="now"){
        const points=[segments[i][1],...segments.slice(i,end).map(e=>e[2])];
        const y=riverProfile(poolChannel(points.map(p=>p.height)),!segments[i][0]);
        points.forEach((p,k)=>p.height=y[k]);
      }
      i=end;
    }
    if(trials.rivers==="b"||trials.rivers==="d")network(segments.filter(([kind])=>kind!==0).map(([,a,b])=>[a,b]));
    segments.forEach(([kind,a,b])=>{
      const dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz);
      const reach={kind,lowA:fallback.get(a),lowB:fallback.get(b),a,dx,dz,length,dh:b.height-a.height,dw:b.width-a.width};
      const r=Math.min(2500,Math.max(trials.rivers==="now"?36:96,a.width*1.6,b.width*1.6));
      for(let i=Math.floor((Math.min(a.x,b.x)-r)/128);i<=Math.floor((Math.max(a.x,b.x)+r)/128);i++)
        for(let j=Math.floor((Math.min(a.z,b.z)-r)/128);j<=Math.floor((Math.max(a.z,b.z)+r)/128);j++){
          const k=key(i,j),bucket=index.get(k);
          if(bucket)bucket.push(reach);else index.set(k,[reach]);
        }
    });
    if(cache.size>=2)cache.delete(cache.keys().next().value!);
    cache.set(id,index);
    cells=index;
  }
  /** `bodies`: only rivers and lakes with an outline of their own, never the brook that joins one there. */
  return (x:number,z:number,ground?:number,bodies=false)=>{
    let best=Infinity, result;
    const bucket=cells.get(key(Math.floor(x/128),Math.floor(z/128)));
    if(bucket)for(const {kind,lowA,lowB,a,dx,dz,length,dh,dw} of bucket){
      if(bodies&&kind===2)continue;
      const u=x-a.x,v=z-a.z;
      const t=length?Math.max(0,Math.min(1,(u*dx+v*dz)/(length*length))):0;
      const width=Math.max(1,a.width+t*dw), d2=(u-dx*t)**2+(v-dz*t)**2;
      let height=a.height+dh*t;
      if(ground!==undefined&&lowA!==undefined&&lowB!==undefined&&(height>ground+5||height<ground-18))height=lowA+t*(lowB-lowA);
      // Tributaries, islands and parallel channels can share a search cell.
      // Penalise a different valley floor, never bend a profile to agree.
      const mismatch=ground===undefined?0:Math.max(0,Math.abs(height-ground)-5);
      const score=d2/(width+8)+(kind===2?1:0)+mismatch*mismatch*3;
      if(score>=best||d2>(width*1.8+(trials.rivers==="now"?32:90))**2)continue;
      best=score;
      const speed=kind&&length?Math.min(6,.38+Math.sqrt(Math.max(0,-dh/length)*Math.min(65,width))*6)/length:0;
      result={height,grade:length?Math.max(0,-dh/length):0,vx:dx*speed,vz:dz*speed,width,kind};
    }
    return result;
  };
}
