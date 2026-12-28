import type {JoinField} from './join-field';
import type {Vec3} from './geodesy';
interface Mesh {positions:Float32Array;indices:Uint32Array}
/** Keep the half-plane on this side. Both packages use 8 m knots and
 * piecewise linear heights in the same frame, independent of load order. */
export function clipSurvey(mesh:Mesh,anchor:Vec3,field:JoinField):Mesh{
 const p=Array.from(mesh.positions),faces:number[]=[],cache=new Map<number,number>();
 const records=new Map<number,{l:number;d:number}>();
 const point=(v:number)=>({x:p[3*v]+anchor.x,y:p[3*v+1]+anchor.y,z:p[3*v+2]+anchor.z});
 const coord=(v:number)=>{
   const known=records.get(v);if(known)return known;
   const q=point(v),r=field.project(q.x,q.z,q.y);
   records.set(v,r);return r;
 };
 function knot(l:number,y:number){
   const key=Math.round(l*1000),old=cache.get(key);if(old!==undefined)return old;
   const q=field.edge(key/1000,y),id=p.length/3;
   p.push(q.x-anchor.x,q.y-anchor.y,q.z-anchor.z);
   records.set(id,{l:key/1000,d:0});cache.set(key,id);
   return id;
 }
 function crossing(a:number,b:number){
   const u=coord(a),v=coord(b),t=u.d/(u.d-v.d);
   const A=point(a),B=point(b);
   const y=field.common(A.x+(B.x-A.x)*t,A.z+(B.z-A.z)*t,A.y+(B.y-A.y)*t).y;
   return knot(u.l+(v.l-u.l)*t,y);
 }
 for(let i=0;i<mesh.indices.length;i+=3){
   const tri=[mesh.indices[i],mesh.indices[i+1],mesh.indices[i+2]];
   const q=tri.map(coord);
   if(q.every(v=>v.d>=0)||q.some(v=>Math.abs(v.l)>820||Math.abs(v.l)<36||v.d< -240)){
     faces.push(...tri);continue;
   }
   if(q.every(v=>v.d<0))continue;
   const poly:number[]=[];
   for(let k=0;k<3;k++){
     const a=tri[k],b=tri[(k+1)%3],inside=q[k].d>=0;
     if(inside)poly.push(a);
     if(inside!==(q[(k+1)%3].d>=0))poly.push(crossing(a,b));
   }
   // Start at the most interior vertex so the fan preserves all edge knots.
   let root=0;
   for(let k=1;k<poly.length;k++)if(coord(poly[k]).d>coord(poly[root]).d)root=k;
   poly.push(...poly.splice(0,root));
   for(let k=2;k<poly.length;k++){
     const a=coord(poly[k-1]),b=coord(poly[k]);
     let last=poly[k-1];
     if(a.d===0&&b.d===0){
       const sign=Math.sign(b.l-a.l);
       for(let u=(Math.floor(a.l*sign/8)+1)*8;u<b.l*sign-.001;u+=8){
         const id=knot(u*sign,field.common(...xyz(point(last))).y);
         if(id!==last)faces.push(poly[0],last,id);
         last=id;
       }
     }
     if(last!==poly[k])faces.push(poly[0],last,poly[k]);
   }
   if(p.length-mesh.positions.length>6000)return mesh;
 }
 return {positions:Float32Array.from(p),indices:Uint32Array.from(faces)};
}
const xyz=(p:Vec3):[number,number,number]=>[p.x,p.z,p.y];
