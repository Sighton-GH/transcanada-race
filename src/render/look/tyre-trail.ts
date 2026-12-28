// Last twelve short sections of swept axle. Store endpoints in double
// precision until the origin is subtracted, then reuse vacant lamp cells.
export class TyreTrail {
 private sections=new Float64Array(12*6)
 private x=NaN
 private z=NaN
 private time=NaN
 private cursor=0
 private count=0
 record(x:number,z:number,t:number,track:number,rain:number,contact:boolean){
  const span=Math.hypot(x-this.x,z-this.z),dt=t-this.time
  if(!contact||!Number.isFinite(span)||span>12||dt<0||dt>1){
   this.count=this.cursor=0
   this.x=contact?x:NaN;this.z=z
  }else if(span>=1.5){
   const i=this.cursor*6,q=this.sections
   q[i]=this.x;q[i+1]=this.z;q[i+2]=x;q[i+3]=z;q[i+4]=track*.5;q[i+5]=1
   this.x=x;this.z=z;this.cursor=(this.cursor+1)%12;this.count=Math.min(12,this.count+1)
  }
  this.time=t
  const refill=Math.exp(-Math.max(0,dt)*(.052+rain*1.8))
  for(let i=0;i<this.count;i++)this.sections[i*6+5]*=refill
 }
 pack(out:Float32Array,offset:number,ox:number,oz:number){
  for(let j=0;j<12;j++){
   const i=j*6,k=offset+j*8,q=this.sections
   if(j>=this.count){out.fill(0,k,k+8);continue}
   const dx=q[i+2]-q[i],dz=q[i+3]-q[i+1],length=Math.hypot(dx,dz)
   out[k]=q[i]-ox;out[k+1]=q[i+1]-oz;out[k+2]=dx/length;out[k+3]=dz/length
   out[k+4]=length;out[k+5]=q[i+4];out[k+6]=q[i+5];out[k+7]=0
  }
 }
}
