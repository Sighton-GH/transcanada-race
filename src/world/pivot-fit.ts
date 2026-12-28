/** Every nozzle's swept path must stay in the same parcel. */
export function pivotRadius(x:number,z:number,wanted:number,allowed:(x:number,z:number)=>boolean){
 if(!allowed(x,z))return 0;
 const max=Math.min(wanted,360);
 for(let d=3;d<max+3;d+=3){
   const r=Math.min(d,max),n=Math.ceil(2*Math.PI*r/3);
   for(let i=0;i<n;i++){
     const t=i*2*Math.PI/n;
     if(!allowed(x+r*Math.cos(t),z+r*Math.sin(t)))return Math.max(0,r-4);
   }
 }
 return max;
}
