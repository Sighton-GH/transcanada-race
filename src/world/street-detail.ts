import type {ThingsInput,ThingBuilder,Rgb} from './land-things';
import {LAND} from './land-classes';
const white:Rgb=[220,218,197],steel:Rgb=[79,84,85],red:Rgb=[181,42,31];
export function curbHeight(distance:number){return .015+.115*Math.min(1,Math.max(0,(distance-1)/1.6));}
export function crossDistance(walks:Float32Array,indices:number[],x:number,z:number){
  let d=Infinity;
  for(const i of indices){
    const j=i*6,a=x-walks[j],b=z-walks[j+2],u=walks[j+3]-walks[j],v=walks[j+5]-walks[j+2];
    const t=Math.max(0,Math.min(1,(a*u+b*v)/(u*u+v*v||1)));
    d=Math.min(d,Math.hypot(a-t*u,b-t*v));
  }
  return d;
}
export function pedestrianDetails(input:ThingsInput,out:ThingBuilder,walks:Float32Array,indices:number[]){
  const {anchor,sampler,use}=input;
  for(const i of indices){
    const j=i*6,x=(walks[j]+walks[j+3])/2,z=(walks[j+2]+walks[j+5])/2;
    const u=walks[j+3]-walks[j],v=walks[j+5]-walks[j+2],length=Math.hypot(u,v);
    if(length<4)continue;
    const dx=u/length,dz=v/length,half=length/2;
    const at=(a:number,b:number)=>({x:x+a*dx-b*dz,z:z+a*dz+b*dx});
    out.begin(x,z,true);
    const mark=(a:number,b:number,l:number,w:number,rgb:Rgb=white)=>{
      const corners:[number,number,number][]=[];
      for(const [s,t] of [[l,w],[l,-w],[-l,-w],[-l,w]]){
        const p=at(a+s,b+t),y=sampler.sampleHeight(p.x,p.z);
        if(y===undefined)return;
        corners.push([p.x,y+.029,p.z]);
      }
      out.face(corners,rgb);
    };
    for(let a=-half+1;a<half;a+=.85){
      const p=at(a,0);
      if(use.at(p.x+anchor.x,p.z+anchor.z)===LAND.street)mark(a,0,.23,1.35);
    }
    for(const sign of [-1,1]){
      const lane=sign*Math.max(1,(half-5)/2);
      mark(lane,sign*2.6,Math.abs(lane),.17);
      mark(lane,sign*6,.09,1.1);
      for(let k=0;k<5;k++)mark(lane,sign*(4.65+.13*k),.09+k*.095,.07);
      mark(lane*.38,sign*8,.33,.33,[67,65,62]);
      mark(lane*1.4,sign*9,.42,1.23,[86,85,81]);
      const p=at(sign*(half-2),sign*2.4),X=p.x+anchor.x,Z=p.z+anchor.z;
      const y=sampler.sampleHeight(p.x,p.z);
      if(y===undefined||!input.clearing(X,Z,0,1)||input.built(X,Z)||use.at(X,Z)===LAND.street)continue;
      const angle=Math.atan2(dz,dx),signal=half>=8;
      out.begin(p.x,p.z,true,true);
      const record=out.post(undefined,true);
      out.solid(p.x,y,p.z,0,.11,signal?3.7:2.7);
      out.line({...p,y:y-.24},{...p,y:y+2.7},.068,steel);
      const box=(h:number,l:number,w:number,t:number,c:Rgb,offset=0)=>{
        out.box(p.x-sign*dz*offset,y+h,p.z+sign*dx*offset,l,w,t,angle,c,c,0,0,0,0);
      };
      if(signal){
        box(2.5,.43,.32,1.2,steel);
        for(let n=0;n<3;n++)box(3.38-n*.36,.24,.04,.22,n===0?red:[39,43,39],.18);
      }else{
        box(2,.68,.07,.68,red);
        box(2.3,.5,.02,.081,white,.045);
      }
      record();
    }
  }
}
/** Fill drive aprons only when a short unobstructed path actually reaches a street. */
export function aprons(input:ThingsInput,out:ThingBuilder){
  for(const b of input.buildings??[]){
    const f=b.facing;if(!f)continue;
    let best=-Infinity,x=0,z=0;
    for(let i=0;i<b.ring.length;i++){
      const p=b.ring[i],q=b.ring[(i+1)%b.ring.length],a=(p.x+q.x)/2,c=(p.z+q.z)/2;
      if(a*f.x+c*f.z>best){best=a*f.x+c*f.z;x=a;z=c;}
    }
    const rows:[number,number,number][][]=[];
    for(let k=0;k<=24;k++){
      const X=x+f.x*k,Z=z+f.z*k;
      if(input.use.waterWithin(X,Z,1)||input.beyondVerge(X,Z)<2)break;
      const row:[number,number,number][]=[];
      for(const d of [-1.45,1.45]){
        const a=X-f.z*d-input.anchor.x,c=Z+f.x*d-input.anchor.z,h=input.sampler.sampleHeight(a,c);
        if(h!==undefined)row.push([a,h+.033,c]);
      }
      if(row.length<2||k&&Math.abs(row[0][1]-rows[k-1][0][1])>.22)break;
      rows.push(row);
      if(input.use.at(X,Z)===LAND.street){
        out.begin(row[0][0],row[0][2],true);
        for(let n=1;n<rows.length;n++)out.face([rows[n-1][0],rows[n-1][1],rows[n][1],rows[n][0]],[126,123,116]);
        break;
      }
    }
  }
}
