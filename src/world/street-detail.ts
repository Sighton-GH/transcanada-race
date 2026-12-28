import {pack7} from '../trials/pack-7';
import {civicSite} from './civic-fittings';
import {walk} from './line-plan';
import {STREETS} from './land-classes';
import type {ThingsInput,ThingBuilder,Rgb} from './land-things';
import {linkPlans} from './road-links';
import {LAND_STEP_M,landHash} from './land-map';
import {LAND,THINGS} from './land-classes';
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
    const mapped=pack7.civic!=='now'&&input.cells.some(cell=>cell.data.things.some(([kind,u,v])=>
      kind===THINGS.crossing&&Math.hypot(x+anchor.x-cell.x-u*LAND_STEP_M,z+anchor.z-cell.z-v*LAND_STEP_M)<6));
    if(!mapped)for(let a=-half+1;a<half;a+=.85){
      const p=at(a,0);
      if(use.at(p.x+anchor.x,p.z+anchor.z)===LAND.street)mark(a,0,.23,1.35);
    }
    for(const sign of [-1,1]){
      const lane=sign*Math.max(1,(half-5)/2);
      mark(lane,sign*2.6,Math.abs(lane),.17);
      mark(lane,sign*6,.09,1.1);
      for(let k=0;k<5;k++)mark(lane,sign*(4.65+.13*k),.09+k*.095,.07);
      if(half>=8){
        for(let k=0;k<7;k++)mark(lane+sign*k*.14,sign*(6.3-k*.08),.095,.11);
        for(let k=0;k<5;k++)mark(lane+sign*(1.22-.1*k),sign*5.82,.07,.065+.08*k);
      }
      const lid=at(lane*.38,sign*8),grade=sampler.sampleHeight(lid.x,lid.z);
      if(grade!==undefined&&use.at(lid.x+anchor.x,lid.z+anchor.z)===LAND.street)
        out.drum(lid.x,grade,lid.z,.33,.031,steel,[67,65,62],0,12,-.025);
      mark(lane*1.4,sign*9,.42,1.23,[86,85,81]);
      const p=at(sign*(half-2),sign*2.4),X=p.x+anchor.x,Z=p.z+anchor.z;
      const y=sampler.sampleHeight(p.x,p.z);
      if(y===undefined||!input.clearing(X,Z,0,1)||input.built(X,Z)||use.at(X,Z)===LAND.street)continue;
      if(!nearControl(input,X,Z))control(out,p.x,y,p.z,sign*dx,sign*dz,half>=8);

    }
  }
}
/** A hydrant every 130 m or so, and on main streets a bin or a bus stop now and then: where the map gives none near by. */
export function sidewalkFurniture(input:ThingsInput,out:ThingBuilder,at:readonly [number,number,number],step:number,angle:number,main:boolean,walks:Float32Array,crossings:number[]){
  const bus=main&&step%99===17,bin=main&&step%25===9,hydrant=step%33===3;
  if(!bus&&!bin&&!hydrant)return;
  const [x,y,z]=at;
  if(mappedAmenity(input,x+input.anchor.x,z+input.anchor.z,40)||crossDistance(walks,crossings,x,z)<4)return;
  const h=bus?2.6:bin?1:.74,tint:Rgb=bus?[33,83,128]:bin?[58,81,72]:[192,62,31];
  out.begin(x,z,true,true);
  const finish=out.post(undefined,true);
  out.solid(x,y,z,0,bin?.31:.16,h);
  if(bus){
    out.line({x,y:y-.3,z},{x,y:y+h,z},.035,steel);
    out.box(x,y+h-.6,z,.46,.05,.56,angle,tint,tint,0,0,0,0);
  }else if(bin)out.drum(x,y,z,.3,h,tint,steel,0,10,-.2);
  else{
    out.drum(x,y,z,.13,h-.12,tint,tint,.12,8,-.2);
    out.box(x,y+.36,z,.42,.12,.13,angle,tint,tint,0,0,0,0);
  }
  finish();
}
/** A house's way to its street: from the middle of its front wall, `length` metres along (dx, dz). */
export interface Driveway {x:number;z:number;dx:number;dz:number;length:number}
const DRIVE_HALF_M=1.45,DRIVE_MOST_M=24,HOMES:ReadonlySet<string>=new Set(['house','townhouse','mobile','garage']);
/** The houses whose front looks onto a street near by, with nothing in between. */
export function driveways(input:Pick<ThingsInput,'use'|'beyondVerge'|'buildings'>):Driveway[]{
  const {use}=input,out:Driveway[]=[];
  for(const b of input.buildings??[]){
    const f=b.facing;
    if(!f||!HOMES.has(b.kind??'house'))continue;
    if(b.frontage){const d=b.frontage;if(input.beyondVerge(d.x+d.dx*d.length,d.z+d.dz*d.length)>=2)out.push(d);continue;}
    let best=-Infinity,x=0,z=0;
    for(let i=0;i<b.ring.length;i++){
      const p=b.ring[i]!,q=b.ring[(i+1)%b.ring.length]!,a=(p.x+q.x)/2,c=(p.z+q.z)/2;
      if(a*f.x+c*f.z>best){best=a*f.x+c*f.z;x=a;z=c;}
    }
    for(let k=1;k<=DRIVE_MOST_M;k++){
      const X=x+f.x*k,Z=z+f.z*k;
      if(use.waterWithin(X,Z,1)||input.beyondVerge(X,Z)<2)break;
      if(use.at(X,Z)===LAND.street){if(k>2)out.push({x,z,dx:f.x,dz:f.z,length:k});break;}
    }
  }
  return out;
}
/** Whether a point lies on one of them, for whatever grows. */
export function onDriveway(drives:readonly Driveway[]):(x:number,z:number)=>boolean{
  const cells=new Set<number>(),key=(x:number,z:number)=>Math.floor(x)*4194304+Math.floor(z);
  for(const d of drives)for(let k=-.5;k<=d.length;k+=.5)for(let q=-DRIVE_HALF_M-.5;q<=DRIVE_HALF_M+.5;q+=.5)cells.add(key(d.x+d.dx*k-d.dz*q,d.z+d.dz*k+d.dx*q));
  return (x,z)=>cells.has(key(x,z));
}
/** Lays them, concrete or asphalt, where the ground runs evenly from the door to the street. */
export function aprons(input:ThingsInput,out:ThingBuilder){
  for(const d of driveways(input)){
    const rows:[number,number,number][][]=[];
    const n=Math.ceil(d.length/2);
    for(let i=0;i<=n;i++){
      const k=d.length*i/n,row:[number,number,number][]=[];
      for(const side of [-DRIVE_HALF_M,DRIVE_HALF_M]){
        const a=d.x+d.dx*k-d.dz*side-input.anchor.x,c=d.z+d.dz*k+d.dx*side-input.anchor.z,h=input.sampler.sampleHeight(a,c);
        if(h!==undefined)row.push([a,h+.033,c]);
      }
      if(row.length<2||i&&Math.abs(row[0]![1]-rows[i-1]![0]![1])>.4)break;
      rows.push(row);
    }
    if(rows.length<=n)continue;
    out.begin(rows[0]![0]![0],rows[0]![0]![2],true);
    const colour:Rgb=landHash(Math.round(d.x),Math.round(d.z),71)<.55?[126,123,116]:[70,70,71];
    for(let n=1;n<rows.length;n++)out.face([rows[n-1]![0]!,rows[n-1]![1]!,rows[n]![1]!,rows[n]![0]!],colour);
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

export function signalCycle(period:number){return Number.isFinite(period)&&period>=30&&period<=240?period:60;}
export function signalOffset(nx:number,nz:number){return Math.abs(nx)>Math.abs(nz)?0:.5;}
export function intersectionPhase(nx:number,nz:number,secondary:boolean){
  const main=signalOffset(nx,nz);
  return secondary?.5-main:main;
}
export function signalWindow(cycle:number,secondary:boolean,green=0,yellow=3){
  const amber=Math.min(5,Math.max(2,yellow)),lost=amber+2;
  const total=cycle-2*lost;
  const first=green>0?Math.min(total-5,Math.max(5,green)):total/2;
  return {start:secondary?first+lost:0,green:secondary?total-first:first,amber};
}
function control(out:ThingBuilder,x:number,y:number,z:number,nx:number,nz:number,signal:boolean,period=60,offset=0,group=signalOffset(nx,nz),green=0,yellow=3){
  out.begin(x,z,true,true);
  const finish=out.post(undefined,true),angle=Math.atan2(nz,nx);
  out.solid(x,y,z,0,.11,signal?3.7:2.7);
  out.line({x,y:y-.3,z},{x,y:y+2.6,z},.065,steel);
  if(signal){
    out.box(x,y+2.45,z,.43,.32,1.22,angle,steel,steel,0,0,0,0);
    const colours:Rgb[]=[red,[254,176,28],[32,214,106]];
    for(let k=0;k<3;k++){
      const cycle=signalCycle(period),window=signalWindow(cycle,group!==0,green,yellow);
      const phase=(offset-window.start)/cycle;
      const lens=(i:number)=>{
        const a=i*Math.PI/6,d=.126*Math.cos(a);
        return [x-nz*.172+d*nx,y+3.43-k*.36+.126*Math.sin(a),z+nx*.172+d*nz] as const;
      };
      for(let i=1;i<11;i++)out.face([lens(0),lens(i),lens(i+1)],colours[k],10+k,Array(3).fill([window.green,window.amber]),phase,cycle);
      out.box(x-nz*.25,y+3.56-k*.36,z+nx*.25,.29,.23,.024,angle,steel,steel,0,0,0,0);
    }
  }else{
    const pt=(a:number,h:number,d:number)=>[x+nx*a-nz*d,y+2.32+h,z+nz*a+nx*d] as const;
    for(const r of [.39,.36]){
      const d=r===.39?.08:.087;
      const edge=(i:number)=>pt(r*Math.cos((i+.5)*Math.PI/4),r*Math.sin((i+.5)*Math.PI/4),d);
      for(let i=0;i<8;i++)out.face([pt(0,0,d),edge(i),edge(i+1)],r===.39?white:red);
    }
    for(const [i,mask] of ['111100111001111','111010010010010','111101101101111','111101111100100'].entries()){
      for(let k=0;k<15;k++)if(mask[k]==='1'){
        const a=(i*4+k%3-7)*.034,h=(2-Math.floor(k/3))*.039;
        out.face([pt(a,h,.093),pt(a+.034,h,.093),pt(a+.034,h+.039,.093),pt(a,h+.039,.093)],white);
      }
    }
  }
  finish();
}
function nearControl(input:ThingsInput,x:number,z:number){
  return input.cells.some(c=>c.data.things.some(([k,u,v])=>(k===THINGS.signal||k===THINGS.stop)&&Math.hypot(x-c.x-u*LAND_STEP_M,z-c.z-v*LAND_STEP_M)<14));
}
export function streetAxis(input:ThingsInput,x:number,z:number,other?:{nx:number;nz:number}){
  let best=22,axis;
  for(const c of input.cells)for(const l of c.streets){
    if(x<l.x0-best||x>l.x1+best||z<l.z0-best||z>l.z1+best)continue;
    for(let i=1;i<l.x.length;i++){
      const a=l.x[i-1],b=l.z[i-1],dx=l.x[i]-a,dz=l.z[i]-b,h=Math.hypot(dx,dz);
      if(!h||other&&Math.abs(dz*other.nx-dx*other.nz)>.72*h)continue;
      const t=Math.min(1,Math.max(0,((x-a)*dx+(z-b)*dz)/(h*h))),X=a+dx*t,Z=b+dz*t,d=Math.hypot(X-x,Z-z);
      if(d<best){best=d;axis={x:X,z:Z,nx:dz/h,nz:-dx/h,half:l.half};}
    }
  }
  return axis;
}
export function mappedFurniture(input:ThingsInput,out:ThingBuilder){
  let remaining=pack7.civic==='c'?24:32;
  const painted=new Set<string>();
  const {anchor,bounds:b,interval,route}=input;
  const occupied:{x:number;z:number}[]=[];
  function place(X:number,Z:number,nx:number,nz:number,k:number,period=60,offset=0,group=signalOffset(nx,nz),green=0,yellow=3){
    for(const along of [0,1,-1,2,-2])for(const away of [0,.65,1.35]){
      const px=X-nz*along+nx*away,pz=Z+nx*along+nz*away;
      if(occupied.some(q=>Math.hypot(q.x-px,q.z-pz)<.85))continue;
      if(at(px,pz,nx,nz,k,period,offset,group,green,yellow)){occupied.push({x:px,z:pz});return;}
    }
  }
  function at(X:number,Z:number,nx:number,nz:number,k:number,period:number,offset:number,group:number,green:number,yellow:number){
    const x=X-anchor.x,z=Z-anchor.z,y=input.sampler.sampleHeight(x,z);
    if(y===undefined||input.built(X,Z)||!input.clearing(X,Z,0,.7)||input.use.at(X,Z)===LAND.street)return;
    if(k>=THINGS.stop){control(out,x,y,z,nx,nz,k===THINGS.signal,period,offset,group,green,yellow);return true;}
    out.begin(x,z,true,true);
    const finish=out.post(undefined,true),bus=k===THINGS.bus,bin=k===THINGS.bin,h=bus?2.6:bin?1:.84;
    out.solid(x,y,z,0,bin?.31:.14,h);
    out.drum(x,y,z,bus?.06:bin?.3:.14,h,bin?[48,74,60]:bus?steel:red,steel,0,10,-.28);
    out.box(x,y+h-.18,z,bus?.48:.56,bus?.08:bin?.59:.16,bus?.58:.13,Math.atan2(nz,nx),bus?[33,86,155]:steel,white,0,0,0,0);
    finish();return true;
  }
  for(const c of input.cells)for(const [k,u,v,period,offset,green,yellow] of c.data.things){
    if(k<THINGS.hydrant||k===THINGS.crossing&&pack7.civic==="now")continue;
    const x=c.x+u*LAND_STEP_M,z=c.z+v*LAND_STEP_M;
    if(x<b.x0||x>=b.x1||z<b.z0||z>=b.z1)continue;
    const a=streetAxis(input,x,z);
    if(k===THINGS.crossing){
      const key=a?Math.round(a.x/2)+','+Math.round(a.z/2):'';
      if(a&&remaining>0&&!painted.has(key)&&Math.hypot(a.x-x,a.z-z)<a.half+2){
        painted.add(key);
        out.begin(x-anchor.x,z-anchor.z,true);
        for(let i=-2;i<=2;i++){
          const corners:[number,number,number][]=[];
          for(const [u,v] of [[-1,-1],[-1,1],[1,1],[1,-1]]){
            const X=a.x+(i*.7+u*.17)*a.nx-v*1.45*a.nz-anchor.x,Z=a.z+(i*.7+u*.17)*a.nz+v*1.45*a.nx-anchor.z;
            const Y=input.sampler.sampleHeight(X,Z);if(Y!==undefined)corners.push([X,Y+.035,Z]);
          }
          if(corners.length===4)out.face(corners,white);
        }remaining--;
      }continue;
    }
    if(k>=THINGS.bench){
      if(remaining>0&&pack7.civic!=="now"&&(k<=THINGS.play||pack7.civic!=="a")){
        const spread=pack7.civic==='c'&&k>THINGS.bench;
        for(let j=0;j<(spread?17:1);j++){
          const radius=j===0?0:j<9?6:12;
          const X=x+Math.cos(j*Math.PI/4)*radius,Z=z+Math.sin(j*Math.PI/4)*radius;
          if(X<b.x0||X>=b.x1||Z<b.z0||Z>=b.z1||input.past?.(X,Z))continue;
          if(occupied.some(q=>Math.hypot(q.x-X,q.z-Z)<4))continue;
          if(civicSite(input,out,k,X,Z,a?.nx??1,a?.nz??0)){occupied.push({x:X,z:Z});remaining--;break;}
        }
      }
      continue;
    }
    if(!a){
      if(k<THINGS.stop)place(x,z,1,0,k);
      continue;
    }
    if(k<THINGS.stop&&input.use.at(x,z)!==LAND.street){
      const side=(x-a.x)*a.nx+(z-a.z)*a.nz<0?-1:1;
      const before=occupied.length;
      place(x,z,a.nx*side,a.nz*side,k);
      if(occupied.length>before)continue;
    }
    const cross=k===THINGS.signal?streetAxis(input,x,z,a):undefined;
    const intersection=cross&&Math.hypot(cross.x-x,cross.z-z)<cross.half+1;
    for(const axis of intersection?[a,cross!]:[a]){
      const d=(x-axis.x)*axis.nx+(z-axis.z)*axis.nz;
      const setback=intersection?(axis===a?cross!.half:a.half)+1.6:0;
      for(const side of (k===THINGS.signal&&(intersection||Math.abs(d)<1)?[1,-1]:[d<0?-1:1])){
        const off=side*Math.max(Math.abs(d),axis.half+1.1);
        place(axis.x+axis.nx*off-axis.nz*side*setback,axis.z+axis.nz*off+axis.nx*side*setback,
          axis.nx*side,axis.nz*side,k,period,offset,green?Number(axis!==a)*.5:intersectionPhase(a.nx,a.nz,axis!==a),green,yellow);
      }
    }
  }
  if(route&&interval)for(const group of linkPlans(route,...interval))for(const link of group.links){
    if(!link.leaves||link.joins)continue;
    const end=link.rows.at(-1),r=link.rows.at(-2);
    if(!r||!end||r.bridge||r.beside||r.s<interval[0]||r.s>=interval[1]||nearControl(input,r.x,r.z))continue;
    if(streetAxis(input,end.x,end.z))place(r.x+r.nx*(r.right+1),r.z+r.nz*(r.right+1),r.nx,r.nz,THINGS.stop);
  }
}

export function mappedAmenity(input:ThingsInput,x:number,z:number,r:number){
  return input.cells.some(c=>c.data.things.some(([k,u,v])=>k>=THINGS.hydrant&&k<=THINGS.bus&&
    Math.hypot(c.x+u*LAND_STEP_M-x,c.z+v*LAND_STEP_M-z)<r));
}
