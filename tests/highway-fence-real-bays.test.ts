import {it,expect} from 'vitest';
import {drawnTiles} from './support/ground-tiles';
import {FACE} from '../src/world/land-things';
type Place={x:number;z:number};
type Post={x:number;y:number;z:number;ux:number;uy:number;uz:number;s:number;l:number;id:string};
const attach=(p:Post,q:Place,y:number)=>{const dx=q.x-p.x,dy=y-p.y,dz=q.z-p.z,h=dx*p.ux+dy*p.uy+dz*p.uz;return {height:h-.2,offset:Math.hypot(dx-h*p.ux,dy-h*p.uy,dz-h*p.uz)};};

it('keeps full game fence wire bays across real Banff terrain tile boundaries',async()=>{
 const seams=[885493.8868596253,929490.1453710007],{race,tiles}=await drawnTiles(seams.map(m=>[m-2,m+2]));
 const results=[];
 for(const s of seams){
  const adjacent=tiles.filter(t=>Math.abs(t.interval[0]-s)<.01||Math.abs(t.interval[1]-s)<.01);
  expect(adjacent).toHaveLength(2);
  const posts:Post[]=[],wire:{a:Place;b:Place;ay:number;by:number}[]=[];
  for(const t of adjacent)for(const p of t.ground?.things?.parts??[]){
   for(const a of p.posts??[]){
    const i=a.start/3*4;
    if(p.colours[i]!==128||p.colours[i+1]!==116||p.colours[i+2]!==98)continue;
    const x=p.positions[a.start]!+t.anchor.x,z=p.positions[a.start+2]!+t.anchor.z,y=p.positions[a.start+1]!+t.anchor.y;
    const dx=p.positions[a.start+6]!-p.positions[a.start]!,dy=p.positions[a.start+7]!-p.positions[a.start+1]!,dz=p.positions[a.start+8]!-p.positions[a.start+2]!,h=Math.hypot(dx,dy,dz);
    if(h<2.5||h>3.1)continue;
    const q=race.route.project(x,z,s,100);
    if(Math.abs(q.chainage-s)<10)posts.push({x,y,z,ux:dx/h,uy:dy/h,uz:dz/h,s:q.chainage,l:q.lateral,id:t.id});
   }
   for(let j=0;j+5<p.indices.length;j+=3){
    const v=p.indices[j]!,i=v*3,c=v*4;
    if(p.indices[j+1]!==v+1||p.indices[j+2]!==v+2||p.indices[j+3]!==v||p.indices[j+4]!==v+2||p.indices[j+5]!==v+3)continue;
    if(p.colours[c]!==132||p.colours[c+1]!==134||p.colours[c+2]!==134||p.colours[c+3]!==FACE.line)continue;
    const a={x:p.positions[i]!+t.anchor.x,z:p.positions[i+2]!+t.anchor.z},b={x:p.positions[i+6]!+t.anchor.x,z:p.positions[i+8]!+t.anchor.z};
    if(Math.hypot(a.x-b.x,a.z-b.z)>.1)wire.push({a,b,ay:p.positions[i+1]!+t.anchor.y,by:p.positions[i+7]!+t.anchor.y});
   }
  }
  const pairs=[];
  for(const side of [-1,1]){
   const list=posts.filter(p=>p.l*side>0).sort((a,b)=>a.s-b.s);
   for(let k=1;k<list.length;k++){
    const a=list[k-1]!,b=list[k]!,distance=Math.hypot(a.x-b.x,a.z-b.z);
    if(distance<.09)throw Error('duplicate post '+s+' '+side);
    if(distance>1.8||a.id===b.id)continue;
    const heights=wire.flatMap(w=>{
     const first=attach(a,w.a,w.ay),second=attach(b,w.b,w.by);
     if(first.offset<.09&&second.offset<.09)return[first.height];
     const revA=attach(a,w.b,w.by),revB=attach(b,w.a,w.ay);
     return revA.offset<.09&&revB.offset<.09?[revA.height]:[];
    }).sort((x,y)=>x-y);
    const count=heights.length;
    pairs.push({a,b,distance,count,heights});
   }
  }
  results.push({s,pairs});
 }
 const pairs=results.flatMap(r=>r.pairs);
 expect(pairs.length).toBeGreaterThanOrEqual(3);
 for(const pair of pairs){expect(pair.count,JSON.stringify(pair)).toBe(7);for(const [i,h] of [.12,.45,.8,1.2,1.65,2.05,2.4].entries())expect(pair.heights[i],JSON.stringify(pair)).toBeCloseTo(h,2);}
},240000);
