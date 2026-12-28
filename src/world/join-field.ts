import {joinGrids} from './generated/join-grids';
import {sectionJoinBend} from './race-world';
import {joinOffset,JOIN_BLEND_M} from './route-sections';
import type {WorldRoute} from './route';
type Section={route:WorldRoute;offsetM:number;startM:number;grading?:{ground?:(x:number,z:number)=>number|undefined}};
export function blendHeight(a:number|undefined,b:number|undefined,d:number){
  if(a==null||!Number.isFinite(a))return b;
  if(b==null||!Number.isFinite(b))return a;
  const t=Math.max(0,Math.min(1,.5+d/512));
  return a+(b-a)*t*t*(3-2*t);
}
// Always work in the upstream frame, including vertical datum conversion.
export function joinField(a:Section,b:Section,own:Section,mode:string){
  const origin=a.route.sample(b.startM-a.offsetM), toB=a.route.frame.transformTo(b.route.frame), back=b.route.frame.transformTo(a.route.frame);
  const ux=Math.sin(origin.heading),uz=Math.cos(origin.heading);
  const read=(d:number,l:number)=>{
    const x=origin.x+ux*d+uz*l,z=origin.z+uz*d-ux*l;
    const p=toB.point({x,z,y:origin.y}), h=b.grading?.ground?.(p.x,p.z);
    return blendHeight(a.grading?.ground?.(x,z),h==null?undefined:back.point({...p,y:h}).y,d);
  };
  const key=[a.route.id,b.route.id,b.startM,a.offsetM,b.offsetM].join('/');
  const encoded=mode==='a'?joinGrids[key]:undefined;
  const bytes=encoded?atob(encoded):'';
  const grid=bytes.length===33*513*2?Float32Array.from({length:33*513},(_,i)=>{
    const v=(bytes.charCodeAt(i*2)|(bytes.charCodeAt(i*2+1)<<8))<<16>>16;
    return v===-32768?NaN:v/10;
  }):mode==='a'?Float32Array.from({length:33*513},(_,i)=>read((i%33-16)*16,(Math.floor(i/33)-256)*16)??NaN):undefined;
  const bend=sectionJoinBend(a.route,b.startM-a.offsetM,b.route,b.startM-b.offsetM);
  const offset=(x:number,z:number)=>{
    if(own===a)return;
    const hit=b.route.project(x,z,JOIN_BLEND_M/2,JOIN_BLEND_M+1500);
    if(hit.chainage<JOIN_BLEND_M)return joinOffset(bend,{x,z},hit.chainage,hit.lateral,hit.sample.heading);
  };
  const common=(x:number,z:number,y:number)=>{
    if(own===a)return {x,z,y};
    const shift=offset(x,z);
    return back.point(shift?{x:x+shift.x,y:y+shift.y,z:z+shift.z}:{x,y,z});
  };
  const project=(x:number,z:number,y:number)=>{
    const p=common(x,z,y);
    return {d:((p.x-origin.x)*ux+(p.z-origin.z)*uz)*(own===a?-1:1),l:(p.x-origin.x)*uz-(p.z-origin.z)*ux};
  };
  const edge=(l:number,fallback:number)=>{
    const left=Math.floor(l/8)*8,t=(l-left)/8,h=read(0,left),k=read(0,left+8);
    const y=h==null||k==null?fallback:h+(k-h)*t;
    const p={x:origin.x+uz*l,z:origin.z-ux*l,y};
    if(own===a)return p;
    const target=toB.point(p);
    let q=target;
    for(let i=0;i<5;i++){
      const shift=offset(q.x,q.z);
      if(!shift)return target;
      q={x:target.x-shift.x,y:target.y-shift.y,z:target.z-shift.z};
    }
    return q;
  };
  const sample=(x:number,z:number,y:number)=>{
    const p=common(x,z,y);
    const d=(p.x-origin.x)*ux+(p.z-origin.z)*uz,l=(p.x-origin.x)*uz-(p.z-origin.z)*ux;
    if(Math.abs(d)>=256||Math.abs(l)>=4096)return y;
    let h:number|undefined;
    if(grid){
      const u=d/16+16,v=l/16+256,i=Math.floor(v)*33+Math.floor(u);
      const row=(k:number)=>grid[k]+(grid[k+1]-grid[k])*(u%1);
      h=row(i)+(row(i+33)-row(i))*(v%1);
    }else h=read(d,l);
    if(h==null||!Number.isFinite(h)||Math.abs(h-p.y)>65)return y;
    const w=Math.min(1,(256-Math.abs(d))/192);
    const q=p.y+(h-p.y)*w*w*(3-2*w);
    return own===a?q:toB.point({...p,y:q}).y-(offset(x,z)?.y??0);
  };
  return Object.assign(sample,{key,read,project,edge,common});
}
export type JoinField=ReturnType<typeof joinField>;
