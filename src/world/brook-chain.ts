type Stream={x:Float64Array;z:Float64Array;half:number};
type Node={x:number;z:number;links:Map<Node,number>};
/** Split the overlapping margins of neighbouring cell records at each cut.
 * Walk each undirected segment once. Never guess a turn at a confluence. */
export function brookChains(lines:readonly Stream[]){
 const vertices=new Map<string,Node>(),ends=new Set<Node>(),segments:[Node,Node,number][]=[];
 function point(x:number,z:number){
   const key=Math.round(x*100)+','+Math.round(z*100);
   let v=vertices.get(key);
   if(!v)vertices.set(key,v={x,z,links:new Map()});
   return v;
 }
 for(const line of lines){
   if(line.half>=10||line.x.length<2)continue;
   let a=point(line.x[0],line.z[0]);ends.add(a);
   for(let i=1;i<line.x.length;i++){
     const b=point(line.x[i],line.z[i]);
     if(a!==b)segments.push([a,b,line.half]);
     a=b;
   }
   ends.add(a);
 }
 const sorted=[...ends].sort((a,b)=>a.x-b.x);
 for(const [a,b,w] of segments){
   const dx=b.x-a.x,dz=b.z-a.z,L=dx*dx+dz*dz;
   const cuts=[{v:b,t:1}];
   let lo=0,hi=sorted.length;
   while(lo<hi){const m=(lo+hi)>>1;if(sorted[m].x<Math.min(a.x,b.x)-.04)lo=m+1;else hi=m;}
   for(let i=lo;i<sorted.length&&sorted[i].x<=Math.max(a.x,b.x)+.04;i++){
     const v=sorted[i],t=((v.x-a.x)*dx+(v.z-a.z)*dz)/L;
     if(t>0&&t<1&&Math.hypot(v.x-a.x-t*dx,v.z-a.z-t*dz)<.04)cuts.push({v,t});
   }
   let u=a;
   for(const {v} of cuts.sort((p,q)=>p.t-q.t)){
     const h=Math.max(w,u.links.get(v)??0);
     u.links.set(v,h);v.links.set(u,h);u=v;
   }
 }
 const result:Stream[]=[],stops=new Set([...vertices.values()].filter(v=>v.links.size!==2));
 for(const start of [...stops,...vertices.values()])while(start.links.size){
   let p=start,half=0;
   const x=[p.x],z=[p.z];
   do{
     const [q,w]=p.links.entries().next().value!;
     half=Math.max(half,w);p.links.delete(q);q.links.delete(p);
     x.push(q.x);z.push(q.z);p=q;
   }while(!stops.has(p)&&p.links.size);
   result.push({x:Float64Array.from(x),z:Float64Array.from(z),half});
 }
 return result;
}
