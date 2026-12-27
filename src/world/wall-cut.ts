import type {Vec3} from './geodesy';
/** A hole in a wall: half its width and height, and how deep it goes. `open` once the wall gave way, not only dented. */
export interface Opening extends Vec3 {nx:number;nz:number;width:number;height:number;depth:number;open?:boolean}
type Corner=number[];
function clip(poly:Corner[],axis:number,sign:number,limit:number){
 const out:Corner[]=[];
 if(!poly.length)return out;
 let a=poly[poly.length-1],d=a[axis]*sign-limit;
 for(const b of poly){
  const e=b[axis]*sign-limit;
  if((d>0)!==(e>0))out.push(a.map((v,i)=>v+(b[i]-v)*d/(d-e)));
  if(e<=0)out.push(b);
  a=b;d=e;
 }
 return out;
}
// Four successive cuts keep the outside fragments disjoint. The vertex
// payload can include texture, normal, tint and material attributes.
export function cutWall(p:ArrayLike<number>,indices:ArrayLike<number>,origin:Readonly<Vec3>,hole:Opening,channels:ArrayLike<number>[]=[],keep?: (index:number)=>boolean){
 const x=hole.x-origin.x,y=hole.y-origin.y,z=hole.z-origin.z;
 const {nx,nz,width,height,depth}=hole;
 const faces:number[]=[],added:number[][]=[];
 const read=(i:number)=>{
  const a=p[i*3]-x,b=p[i*3+1]-y,c=p[i*3+2]-z;
  const v=[a*nz-c*nx,b,a*nx+c*nz];
  for(const channel of channels)for(let k=0;k<4;k++)v.push(channel[4*i+k]);
  return v;
 };
 function emit(poly:Corner[],indent:number){
  if(poly.length<3)return;
  const base=p.length/3+added.length;
  for(const v of poly){
   const d=v[2]-indent;
   added.push([x+nz*v[0]+nx*d,y+v[1],z-nx*v[0]+nz*d,...v.slice(3)]);
  }
  for(let i=1;i+1<poly.length;i++)faces.push(base,base+i,base+i+1);
 }
 let changed=false;
 for(let j=0;j<indices.length;j+=3){
  const a=indices[j],b=indices[j+1],c=indices[j+2];
  if(keep?.(a)||keep?.(b)||keep?.(c)||Math.abs((p[3*a]-x)*nx+(p[3*a+2]-z)*nz)>.32){faces.push(a,b,c);continue;}
  let poly=[read(a),read(b),read(c)];
  if(poly.some(v=>Math.abs(v[2])>.32)||poly.every(v=>v[0]>width)||poly.every(v=>v[0]<-width)||poly.every(v=>v[1]>height)||poly.every(v=>v[1]<-height)){
   faces.push(a,b,c);continue;
  }
  const fragments:Corner[][]=[];
  for(const [axis,sign,limit] of [[0,1,width],[0,-1,width],[1,1,height],[1,-1,height]]){
   fragments.push(clip(poly,axis,-sign,-limit));poly=clip(poly,axis,sign,limit);
  }
  if(poly.length<3){faces.push(a,b,c);continue;}
  changed=true;
  for(const fragment of fragments)emit(fragment,0);
  // What is seen is what cars meet: a recess with a back, so nothing drives through a building.
  const inset=depth;
  if(inset>0){
   emit(poly,inset);
   for(let i=0;i<poly.length;i++){
    const u=poly[i],v=poly[(i+1)%poly.length];
    if(!((Math.abs(Math.abs(u[0])-width)<.001&&Math.abs(u[0]-v[0])<.001)||(Math.abs(Math.abs(u[1])-height)<.001&&Math.abs(u[1]-v[1])<.001)))continue;
    const back=(w:Corner)=>{const q=w.slice();q[2]-=inset;return q};
    emit([u,v,back(v),back(u)],0);
   }
  }
 }
 if(!changed)return;
 const points=new Float32Array(p.length+added.length*3);points.set(p);
 const extra=channels.map(ch=>{const out=new Float32Array(ch.length+added.length*4);out.set(ch);return out});
 for(let i=0;i<added.length;i++){
  const v=added[i];
  for(let k=0;k<3;k++)points[p.length+i*3+k]=v[k];
  for(let c=0;c<channels.length;c++)for(let k=0;k<4;k++)extra[c][channels[c].length+4*i+k]=v[3+c*4+k];
 }
 return {points,faces:Uint32Array.from(faces),extra};
}

/** A struck box becomes a shell in collider coordinates. Keep its roof
 * and all unstruck faces. The pooled cuboid is restored when released. */
export function shell(x:number,y:number,z:number){
 return {
  points:Float32Array.from([-x,-y,-z,x,-y,-z,x,-y,z,-x,-y,z,-x,y,-z,x,y,-z,x,y,z,-x,y,z]),
  faces:Uint32Array.from([0,4,5,0,5,1,1,5,6,1,6,2,2,6,7,2,7,3,3,7,4,3,4,0,4,7,6,4,6,5])
 };
}
