import {pavementGaps} from './audit-pavement-edges';
import {SurfaceSampler,type IndexedSurface} from '../src/world/surface-sampler';
import type {DrawnTile} from '../tests/support/ground-tiles';
import {overAsphalt} from '../src/world/cover-clearance';
type Fault=(x:number,z:number,name:string,value:number,cause:string)=>void;
export function clearance(p:ArrayLike<number>,i:number,j:number,k:number){
 const a=p[3*j]-p[3*i],b=p[3*j+2]-p[3*i+2],c=p[3*k]-p[3*i],d=p[3*k+2]-p[3*i+2];
 return Math.abs(a*d-b*c)/(Math.max(Math.hypot(a,b),Math.hypot(c,d),Math.hypot(a-c,b-d))||1);
}
/** Report the worst face and a count rather than one entry per split. */
export function pavement(mesh:IndexedSurface,issue:Fault){
 const {positions:p,indices:f}=mesh;
 let minimum=Infinity,bad=0,where=0;
 const ids=new Int32Array(p.length/3),vertices=new Map<string,number>(),edges=new Map<number,number>();
 const key=(i:number)=>{
   if(ids[i])return ids[i];
   const k=Math.round(p[3*i]*1000)+'/'+Math.round(p[3*i+1]*1000)+'/'+Math.round(p[3*i+2]*1000);
   const id=vertices.get(k)??vertices.size+1;
   vertices.set(k,id);return ids[i]=id;
 };
 const stride=ids.length+1;
 for(let i=0;i<f.length;i+=3){
   const h=clearance(p,f[i],f[i+1],f[i+2]);
   if(h<.05-1e-5){bad++;if(h<minimum){where=f[i];minimum=h;}}
   for(let j=0;j<3;j++){
     const a=key(f[i+j]),b=key(f[i+(j+1)%3]),k=Math.min(a,b)*stride+Math.max(a,b);
     edges.set(k,(edges.get(k)??0)+1);
   }
 }
 if(bad)issue(p[3*where],p[3*where+2],'narrow pavement',minimum,bad+' triangles below 5 cm');
 let extra=0,at=0;
 for(const [k,n] of edges)if(n>2){extra++;at=Math.floor(k/stride);}
 if(extra){const i=ids.indexOf(at);issue(p[i*3],p[i*3+2],'overlapping pavement',extra,'more than two faces on one edge');}
}
export function inspectSurfaces(tile:DrawnTile,others:DrawnTile[],fault:Fault){
 const {ground:g,anchor:o}=tile;
 if(!g)return;
 const local:Fault=(x,z,k,size,cause)=>fault(x+o.x,z+o.z,k,size,cause);
 const roads=tile.surfaces.filter(s=>s.kind==='road'||s.kind==='shoulder');
 for(const road of roads)pavement(road,local);
 const pieces=roads.map(mesh=>({mesh,offset:{x:0,y:0,z:0}}));
 for(const next of others){
   if(Math.abs(tile.interval[1]-next.interval[0])>.1)continue;
   const offset={x:next.anchor.x-o.x,y:next.anchor.y-o.y,z:next.anchor.z-o.z};
   for(const mesh of next.surfaces)if(mesh.kind==='road'||mesh.kind==='shoulder')pieces.push({mesh,offset});
 }
 const gaps=pavementGaps(pieces);
 if(gaps.count)local(gaps.x,gaps.z,'pavement boundary mismatch',gaps.worst,gaps.count+' pairs of exposed edges');
 if(roads.length){
   const asphalt=new SurfaceSampler(roads,12);
   for(const part of g.cards??[])for(let i=0;i<part.indices.length;i+=6){
     const j=part.indices[i];
     if(overAsphalt(part,j,asphalt)){
       local(part.positions[3*j],part.positions[3*j+2],'vegetation on pavement',Math.abs(part.shape[4*j]),part.key);break;
     }
   }
 }
 if(!g.inland)return;
 for(const other of others){
   const neighbour=other.ground?.inland;
   if(!neighbour||Math.abs(tile.interval[1]-other.interval[0])>.1)continue;
   const water=new SurfaceSampler([neighbour],16),p=g.inland.positions;
   let worst=.025,at=-1;
   for(let k=0;k<p.length;k+=3){
     const y=water.sampleHeight(p[k]+o.x-other.anchor.x,p[k+2]+o.z-other.anchor.z);
     if(y===undefined)continue;
     const gap=Math.abs(y+other.anchor.y-o.y-p[k+1]);
     if(gap>worst){at=k;worst=gap;}
   }
   if(at>=0)local(p[at],p[at+2],'water level seam',worst,other.id);
 }
}
