import {expect,it} from 'vitest';
import {roadFences,type RoadFencePoint} from '../src/world/land-barriers';
import {ThingBuilder,type ThingsInput,type LandThingPart} from '../src/world/land-things';
import {LineBook} from '../src/world/land-wires';
import {LAND} from '../src/world/land-classes';
const planned:RoadFencePoint[]=Array.from({length:9},(_,index)=>({x:10,z:index*1.5,outX:1,outZ:0,game:true,first:index===0,index,id:'1:'+index,seam:true}));
function tile(book:LineBook,id:'a'|'b',blocked?:number,first?:number){
 const anchor={x:id==='a'?0:9,y:id==='a'?100:150,z:id==='a'?0:7};
 const ground=(_x:number,z:number)=>((id==='a'&&z<6.6)||(id==='b'&&z>6.6))?190+z*.2-anchor.y:undefined;
 const out=new ThingBuilder(),sheet=book.open(id,'same-route');
 roadFences({roadFence:planned.map((p,i)=>({...p,first:p.first||i===first})),use:{at:()=>LAND.wood},anchor,taken:(_x:number,z:number)=>z===blocked,lines:{book,sheet}} as unknown as ThingsInput,out,ground);
 return {id,anchor,parts:out.finish(),sheet};
}
function measurements(tiles:{anchor:{x:number;y:number;z:number};parts:LandThingPart[]}[]){
 const posts:number[]=[],bays=new Map<string,number>();
 for(const {anchor,parts} of tiles)for(const p of parts){
  for(const r of p.posts??[])posts.push(Math.round((p.positions[r.start+2]!+anchor.z)*1000)/1000);
  for(let i=0;i<p.positions.length;i+=12){
   const c=i/3*4;
   if(p.colours[c]!==132||p.colours[c+1]!==134||p.colours[c+2]!==134)continue;
   const a=p.positions[i+2]!+anchor.z,b=p.positions[i+8]!+anchor.z;
   if(Math.abs(a-b)<.1)continue;
   const key=[Math.round(a*1000)/1000,Math.round(b*1000)/1000].sort((x,y)=>x-y).join('|');
   bays.set(key,(bays.get(key)??0)+1);
   expect(p.positions[i+7]!-p.positions[i+1]!).toBeCloseTo((b-a)*.2,3);
  }
 }
 return {posts:posts.sort((a,b)=>a-b),bays:[...bays].sort()};
}
function expected(blocked?:number,first?:number){
 const posts=planned.filter(p=>p.z!==blocked).map(p=>p.z),bays=planned.slice(1).flatMap((p,k)=>p.z===blocked||planned[k]!.z===blocked||k+1===first?[]:[[planned[k]!.z+'|'+p.z,7] as const]).sort();
 return {posts,bays};
}
for(const reverse of [false,true])it('keeps every bay connected between exact grounded posts in '+(reverse?'reverse':'forward')+' tile order, including reload',()=>{
 const book=new LineBook(),ids=reverse?['b','a'] as const:['a','b'] as const;
 let a=tile(book,ids[0]),b=tile(book,ids[1]);
 expect(measurements([a,b])).toEqual(expected());
 book.close(a.id,a.sheet);a=tile(book,ids[0]);expect(measurements([a,b])).toEqual(expected());
 book.close(b.id,b.sheet);b=tile(book,ids[1]);expect(measurements([a,b])).toEqual(expected());
});
it('does not bridge a blocked fence post or an explicit break',()=>{
 const book=new LineBook(),a=tile(book,'a',6,7),b=tile(book,'b',6,7);
 expect(measurements([a,b])).toEqual(expected(6,7));
});
