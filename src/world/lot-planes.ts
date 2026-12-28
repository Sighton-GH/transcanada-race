/** Edge grades alone miss a steep gradient perpendicular to a skinny face.
 * Project the three heights along the gradient of the current plane slope.
 * Reserved pavement has zero mobility. */
export function lotPlanes(p:Float32Array,f:Uint32Array,state:Uint8Array,adjust:boolean){
 const constraints:number[]=[];
 for(let i=0;i<f.length;i+=3){
   const a=f[i],b=f[i+1],c=f[i+2];
   if(!state[a]||!state[b]||!state[c])continue;
   const x=p[3*b]-p[3*a],z=p[3*b+2]-p[3*a+2],u=p[3*c]-p[3*a],v=p[3*c+2]-p[3*a+2],det=x*v-z*u;
   if(Math.abs(det)<1e-5)continue;
   constraints.push(a,b,c,v/det,-u/det,-z/det,x/det);
 }
 let grade=0,x=0,z=0;
 const project=(write:boolean,reverse:boolean)=>{
   let change=0;
   for(let j=0;j<constraints.length;j+=7){
     const i=reverse?constraints.length-j-7:j;
     const a=constraints[i],b=constraints[i+1],c=constraints[i+2];
     const h=p[a*3+1],r=p[b*3+1]-h,s=p[c*3+1]-h;
     const bx=constraints[i+3],bz=constraints[i+4],cx=constraints[i+5],cz=constraints[i+6];
     const gx=r*bx+s*cx,gz=r*bz+s*cz,g=Math.hypot(gx,gz);
     if(!write){
       if(g>grade){grade=g;x=p[3*a];z=p[3*a+2];}
       continue;
     }
     if(g<=.042)continue;
     const B=(gx*bx+gz*bz)/g,C=(gx*cx+gz*cz)/g;
     const da=state[a]===2?-B-C:0,db=state[b]===2?B:0,dc=state[c]===2?C:0;
     const n=da*da+db*db+dc*dc;
     if(n<1e-12)continue;
     const step=Math.min((g-.042)/n,.15/Math.sqrt(n));
     p[3*a+1]-=step*da;p[3*b+1]-=step*db;p[3*c+1]-=step*dc;
     change=Math.max(change,step*Math.sqrt(n));
   }
   return change;
 };
 if(adjust)for(let k=0;k<48;k++)if(project(true,!!(k&1))<.0001)break;
 project(false,false);
 return {grade,x,z};
}
