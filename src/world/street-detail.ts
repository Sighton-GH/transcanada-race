import {walk} from './line-plan';
import {STREETS} from './land-classes';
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
      const lid=at(lane*.38,sign*8),grade=sampler.sampleHeight(lid.x,lid.z);
      if(grade!==undefined&&use.at(lid.x+anchor.x,lid.z+anchor.z)===LAND.street)
        out.drum(lid.x,grade,lid.z,.33,.031,steel,[67,65,62],0,12,-.025);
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

/** The mapped grass must have street on both sides before it can form a median. */
export function medianWidth(half:number,cover:(d:number)=>number){
  if(cover(half-1)!==LAND.street)return 0;
  for(let d=half+1;d<=half+10;d++){
    const k=cover(d);
    if(k===LAND.street)return d-half>=4?d-half:0;
    if(k!==LAND.grassland&&k!==LAND.lawn)return 0;
  }
  return 0;
}
export function plantedMedians(input:ThingsInput,out:ThingBuilder){
  const {use,bounds,anchor,sampler}=input;
  for(const cell of input.cells)cell.streets.forEach((line,i)=>{
    if(cell.data.streets[i][0]!==STREETS.major||line.x1<bounds.x0||line.x0>bounds.x1||line.z1<bounds.z0||line.z0>bounds.z1)return;
    for(const p of walk(line,4,2)){
      if(input.beyondVerge(p.x,p.z)<10||input.beyondVerge(p.x,p.z)>125)continue;
      // One canonical normal prevents a mirrored second row on the other road.
      const side=p.dz>0||p.dz===0&&p.dx<0?1:-1;
      const dx=side*p.dz,dz=-side*p.dx;
      const width=medianWidth(line.half,d=>use.at(p.x+d*dx,p.z+d*dz));
      if(!width)continue;
      const x=p.x+(line.half+width/2)*dx,z=p.z+(line.half+width/2)*dz;
      if(input.built(x,z)||!input.clearing(x,z,0,1))continue;
      const X=x-anchor.x,Z=z-anchor.z,hit=sampler.sample(X,Z);
      if(!hit||hit.normal.y<.998)continue;
      out.begin(X,Z,true);
      const angle=Math.atan2(p.dz,p.dx);
      out.box(X,hit.height,Z,3.94,width-1.3,.105,angle,[142,139,128],[91,110,63],0,0,0,.23);
      for(const edge of [-1,1])out.box(X+edge*dx*(width/2-.68),hit.height,Z+edge*dz*(width/2-.68),3.95,.17,.14,angle,[133,131,123],[160,157,145],0,0,0,.2);
    }
  });
}
