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
/** The sheet of water as far as it is drawn: past the shore (codes over 64, a distance outside it) the picture leaves it out. */
export function drawnWater(sheet:IndexedSurface&{shore:ArrayLike<number>}):IndexedSurface{
 const p=Array.from(sheet.positions),f=sheet.indices,cuts=new Map<number,number>(),out:number[]=[],n=sheet.shore.length;
 const depth=(i:number)=>sheet.shore[i]!>64?64-sheet.shore[i]!:sheet.shore[i]!;
 const cut=(a:number,b:number)=>{
   const key=Math.min(a,b)*n+Math.max(a,b),known=cuts.get(key);if(known!==undefined)return known;
   const t=depth(a)/(depth(a)-depth(b)),id=p.length/3;
   for(let k=0;k<3;k++)p.push(p[3*a+k]!+t*(p[3*b+k]!-p[3*a+k]!));
   cuts.set(key,id);return id;
 };
 for(let i=0;i<f.length;i+=3){
   const ring:number[]=[];
   for(let j=0;j<3;j++){
     const a=f[i+j]!,b=f[i+(j+1)%3]!,x=depth(a),y=depth(b);
     if(x>=0)ring.push(a);
     if(x>0&&y<0||x<0&&y>0)ring.push(cut(a,b));
   }
   for(let j=2;j<ring.length;j++)out.push(ring[0]!,ring[j-1]!,ring[j]!);
 }
 return {positions:Float32Array.from(p),indices:Uint32Array.from(out)};
}
/** How deep the bed of a creek or a small river is cut, at most. */
const BED_M=3;
/** A sheet of water whose edge stands in the air: no ground reaches it on its outer side. */
export function hangingWater(ground:IndexedSurface,sheet:IndexedSurface,above=1){
 const {positions:p,indices:f}=sheet,n=p.length/3+1,edges=new Map<number,number>();
 for(let i=0;i<f.length;i+=3)for(let j=0;j<3;j++){
   const a=f[i+j],b=f[i+(j+1)%3],k=Math.min(a,b)*n+Math.max(a,b);
   edges.set(k,(edges.get(k)??0)+1);
 }
 const land=new SurfaceSampler([ground],24),water=new SurfaceSampler([sheet],24);
 let worst=above,count=0,at=-1;
 for(const [k,used] of edges){
   if(used>1)continue;
   const a=3*Math.floor(k/n),b=3*(k%n),dx=p[b]-p[a],dz=p[b+2]-p[a+2],d=Math.hypot(dx,dz);
   if(d<.3)continue;
   const x=(p[a]+p[b])/2,y=(p[a+1]+p[b+1])/2,z=(p[a+2]+p[b+2])/2;
   for(const side of [-1.2,1.2]){
     const X=x-dz/d*side,Z=z+dx/d*side;
     if(water.sampleHeight(X,Z)!==undefined)continue;
     const h=land.sampleHeight(X,Z);
     if(h===undefined||y-h<=above)continue;
     // Water that lies in its bed right up to a cliff's edge is a fall, not a sheet in the air.
     const under=land.sampleHeight(x+dz/d*side,z-dx/d*side);
     if(under===undefined||y-under<=above+BED_M)continue;
     count++;if(y-h>worst){worst=y-h;at=a;}
   }
 }
 return {worst,count,at};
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
 const sheet=drawnWater(g.inland),hang=hangingWater(g,sheet),w=sheet.positions;
 if(hang.count)local(w[hang.at],w[hang.at+2],'hanging water',hang.worst,hang.count+' edges with no bank');
 for(const other of others){
   const neighbour=other.ground?.inland;
   if(!neighbour||Math.abs(tile.interval[1]-other.interval[0])>.1)continue;
   const water=new SurfaceSampler([neighbour],16),p=g.inland.positions;
   const here=new SurfaceSampler([g],24),there=new SurfaceSampler([other.ground!],24);
   let worst=.025,at=-1,step=1,where=-1;
   const joined=tile.id.replace(/\d+$/,'')!==other.id.replace(/\d+$/,'');
   for(let k=0;k<p.length;k+=3){
     const y=water.sampleHeight(p[k]+o.x-other.anchor.x,p[k+2]+o.z-other.anchor.z);
     if(y===undefined)continue;
     const gap=Math.abs(y+other.anchor.y-o.y-p[k+1]);
     // Two pieces of land that miss each other are a fault of the land. The water on them can only follow.
     const a=here.sampleHeight(p[k],p[k+2]),b=there.sampleHeight(p[k]+o.x-other.anchor.x,p[k+2]+o.z-other.anchor.z);
     // Where two sections meet both draw some ground past the join, the one below the other. What lies under the other's ground is not seen.
     if(joined&&(b!==undefined&&p[k+1]+o.y<b+other.anchor.y||a!==undefined&&y+other.anchor.y<a+o.y))continue;
     const land=a===undefined||b===undefined?0:Math.abs(b+other.anchor.y-o.y-a);
     if(land>1&&gap<land+1){if(land>step){step=land;where=k;}continue;}
     if(gap>worst){at=k;worst=gap;}
   }
   if(where>=0)local(p[where],p[where+2],'ground seam under water',step,other.id);
   if(at>=0)local(p[at],p[at+2],'water level seam',worst,other.id);
 }
}
