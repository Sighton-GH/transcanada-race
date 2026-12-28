import type {LinkRow} from './road-links';
/** Cubic Hermite centreline. Keep grade, tilt and shoulder width linear
 * between the same solved rows used by clearance and collision. */
export function halfStation(a:LinkRow,b:LinkRow):LinkRow{
 const span=Math.hypot(b.x-a.x,b.z-a.z);
 const row={...a};
 for(const k of ['u','s','x','z','left','right','laneLeft','laneRight','y','tilt'] as const)row[k]=(a[k]+b[k])*.5;
 const bend=Math.min(span/8,.85);
 row.x+=(b.nz-a.nz)*bend;
 row.z+=(a.nx-b.nx)*bend;
 const n=Math.hypot(a.nx+b.nx,a.nz+b.nz);
 if(n>.001){row.nx=(a.nx+b.nx)/n;row.nz=(a.nz+b.nz)/n;}
 return row;
}
export function refineMouth(rows:LinkRow[],budget:number){
 let inserted=0;
 for(let i=rows.length-1;i>0&&inserted<budget;i--){
   const a=rows[i-1],b=rows[i];
   if(a.bridge||b.bridge||a.beside!==b.beside||a.hideAll||b.hideAll||a.hideRight!==b.hideRight||a.hideLeft!==b.hideLeft)continue;
   if(b.u-a.u<2||a.nx*b.nx+a.nz*b.nz<.92)continue;
   if(Math.abs(a.nx*b.nz-a.nz*b.nx)<.028)continue;
   const m=halfStation(a,b);
   if(m.right-m.left<.25)continue;
   rows.splice(i,0,m);inserted++;
 }
 return inserted;
}
