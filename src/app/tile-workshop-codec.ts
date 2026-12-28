import type {RenderPartition} from '../render/mesh-geometry';

interface Packed {xyz:Uint16Array;oct:Int8Array;origin:number[];step:number[]}
type Part=RenderPartition&{packed7?:Packed};
const sign=(v:number)=>v<0?-1:1;
export function compressPart(part:Part){
 const {positions:p,normals:n}=part;
 if(p.length<96||p.length!==n.length)return;
 const origin=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
 for(let i=0;i<p.length;i++){
   const k=i%3;origin[k]=Math.min(origin[k],p[i]);max[k]=Math.max(max[k],p[i]);
 }
 const step=max.map((v,k)=>(v-origin[k])/65535);
 if(step.some((v,i)=>!Number.isFinite(v)||v>(i===1?.004:.012)))return;
 const xyz=new Uint16Array(p.length),oct=new Int8Array(p.length/3*2);
 for(let i=0,j=0;i<p.length;i+=3,j+=2){
   for(let k=0;k<3;k++)xyz[i+k]=Math.round((p[i+k]-origin[k])/(step[k]||1));
   const length=Math.abs(n[i])+Math.abs(n[i+1])+Math.abs(n[i+2]);
   if(!(length>0))return;
   const x=n[i]/length,y=n[i+1]/length;
   oct[j]=Math.round(127*(n[i+2]<0?sign(x)*(1-Math.abs(y)):x));
   oct[j+1]=Math.round(127*(n[i+2]<0?sign(y)*(1-Math.abs(x)):y));
 }
 part.packed7={origin,step,xyz,oct};part.positions=[];part.normals=[];
}
export function expandPart(part:Part){
 if(!part.packed7)return;
 const {origin,step,xyz,oct}=part.packed7,p=new Float32Array(xyz.length),n=new Float32Array(xyz.length);
 for(let i=0,j=0;i<p.length;i+=3,j+=2){
   for(let k=0;k<3;k++)p[i+k]=origin[k]+step[k]*xyz[i+k];
   const u=oct[j]/127,v=oct[j+1]/127,z=1-Math.abs(u)-Math.abs(v);
   const x=z<0?sign(u)*(1-Math.abs(v)):u,y=z<0?sign(v)*(1-Math.abs(u)):v;
   const f=1/Math.sqrt(x*x+y*y+z*z);
   n[i]=x*f;n[i+1]=y*f;n[i+2]=z*f;
 }
 part.positions=p;part.normals=n;delete part.packed7;
}
export function visitParts(data:{surface?:readonly Part[];cover?:Readonly<Record<string,readonly Part[]>>},visit:(p:Part)=>void){
 for(const p of data.surface??[])visit(p);
 for(const list of Object.values(data.cover??{}))for(const p of list)visit(p);
}
