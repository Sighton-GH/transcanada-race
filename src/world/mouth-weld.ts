import type {TileSurface} from './interchanges';
/** Collapse only within a deck. UV seams keep distinct vertex ids. */
export function weldMouth(mesh:TileSurface){
 const p=mesh.positions,cells=new Map<string,number[]>(),index=mesh.indices;
 const key=(x:number,z:number)=>x+','+z;
 for(let i=0;i<p.length;i+=3){
   const x=Math.floor(p[i]/.05),z=Math.floor(p[i+2]/.05);
   let best=.05**2,match=-1;
   for(let a=x-1;a<=x+1;a++)for(let b=z-1;b<=z+1;b++){
     const list=cells.get(key(a,b));if(!list)continue;
     for(const j of list){
       const d=(p[i]-p[j])**2+(p[i+2]-p[j+2])**2;
       if(d<best&&Math.abs(p[i+1]-p[j+1])<.08){best=d;match=j;}
     }
   }
   if(match>=0){for(let c=0;c<3;c++)p[i+c]=p[match+c];}
   else{const k=key(x,z),list=cells.get(k);if(list)list.push(i);else cells.set(k,[i]);}
 }
 let count=0;
 const seen=new Set<string>();
 for(let i=0;i<index.length;i+=3){
   const a=index[i]*3,b=index[i+1]*3,c=index[i+2]*3;
   const twice=Math.abs((p[b]-p[a])*(p[c+2]-p[a+2])-(p[c]-p[a])*(p[b+2]-p[a+2]));
   if(twice<1e-7)continue;
   const face=[a,b,c].map(k=>p[k]+','+p[k+1]+','+p[k+2]).sort().join('/');
   if(seen.has(face))continue;
   seen.add(face);
   for(let k=0;k<3;k++)index[count++]=index[i+k];
 }
 return {...mesh,indices:index.slice(0,count)};
}
