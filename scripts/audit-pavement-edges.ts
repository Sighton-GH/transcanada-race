import type {IndexedSurface} from '../src/world/surface-sampler';
type Point={x:number;y:number;z:number};
type Edge={a:Point;b:Point;unitX:number;unitZ:number;length:number;side:number;count:number};
type Part={mesh:IndexedSurface;offset:Point};
const id=(p:Point)=>Math.round(p.x*1000)+','+Math.round(p.y*1000)+','+Math.round(p.z*1000);

/** Cancel shared boundaries across UV charts. Compare only parallel edges
 * enclosing opposite sides and overlapping along at least 10 cm. */
export function pavementGaps(parts:Part[]){
 const edges=new Map<string,Edge>();
 for(const {mesh,offset} of parts){
   const p=mesh.positions,f=mesh.indices;
   const point=(i:number)=>({x:p[i*3]+offset.x,y:p[i*3+1]+offset.y,z:p[i*3+2]+offset.z});
   for(let i=0;i<f.length;i+=3){
     const tri=[point(f[i]),point(f[i+1]),point(f[i+2])];
     for(let k=0;k<3;k++){
       const a=tri[k],b=tri[(k+1)%3],c=tri[(k+2)%3];
       const dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz);
       if(length<.1)continue;
       const first=id(a),last=id(b),key=first<last?first+'/'+last:last+'/'+first;
       const previous=edges.get(key);
       if(previous){previous.count++;continue;}
       edges.set(key,{a,b,length,unitX:dx/length,unitZ:dz/length,side:Math.sign(dx*(c.z-a.z)-dz*(c.x-a.x)),count:1});
     }
   }
 }
 const cells=new Map<string,Edge[]>();
 let count=0,worst=0,x=0,z=0;
 for(const e of edges.values()){
   if(e.count!==1||!e.side)continue;
   const seen=new Set<Edge>();
   for(let i=Math.floor((Math.min(e.a.x,e.b.x)-.05)/8);i<=Math.floor((Math.max(e.a.x,e.b.x)+.05)/8);i++)
    for(let j=Math.floor((Math.min(e.a.z,e.b.z)-.05)/8);j<=Math.floor((Math.max(e.a.z,e.b.z)+.05)/8);j++){
     const key=i+'/'+j,list=cells.get(key)??[];
     for(const q of list){
       if(seen.has(q))continue;
       seen.add(q);
       const dot=e.unitX*q.unitX+e.unitZ*q.unitZ;
       if(dot*e.side*q.side>-.99995)continue;
       const start=(q.a.x-e.a.x)*e.unitX+(q.a.z-e.a.z)*e.unitZ,end=start+q.length*dot;
       const low=Math.max(0,Math.min(start,end)),high=Math.min(e.length,Math.max(start,end));
       if(high-low<.1)continue;
       const t=(low+high)/2,u=(t-start)/dot;
       const X=e.a.x+t*e.unitX,Z=e.a.z+t*e.unitZ;
       const gap=Math.hypot(X-q.a.x-u*q.unitX,Z-q.a.z-u*q.unitZ);
       const dy=Math.abs(e.a.y+(e.b.y-e.a.y)*t/e.length-q.a.y-(q.b.y-q.a.y)*u/q.length);
       if(gap>.05||dy>.33||gap<.001&&dy<.01)continue;
       count++;
       if(Math.max(gap,dy)>worst){worst=Math.max(gap,dy);x=X;z=Z;}
     }
     list.push(e);cells.set(key,list);
   }
 }
 return {count,worst,x,z};
}
