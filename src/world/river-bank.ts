export function riverProfile(heights:number[],lake:boolean){
 const mean=heights.reduce((a,b)=>a+b,0)/Math.max(1,heights.length);
 if(lake)return heights.map(()=>mean);
 // Smooth jumps without moving either surveyed endpoint.
 const y=heights.slice();
 for(let pass=0;pass<4;pass++){
   const prev=y.slice();
   for(let i=1;i<y.length-1;i++)y[i]=(prev[i-1]+2*prev[i]+prev[i+1])/4;
 }
 for(let i=1;i<y.length;i++)y[i]=Math.min(y[i-1],y[i]);
 return y;
}
export function bankCut(hit:(x:number,z:number)=>boolean,x:number,z:number,dx:number,dz:number){
 if(hit(x,z)===hit(x+dx,z+dz))return 0;
 const first=hit(x,z);
 let lo=0,hi=1;
 for(let i=0;i<10;i++){
   const t=(lo+hi)/2;
   if(hit(x+t*dx,z+t*dz)===first)lo=t;else hi=t;
 }
 return Math.max(.08,Math.min(.92,(lo+hi)/2));
}
