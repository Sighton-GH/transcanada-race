import type {SurfaceData} from './car-surfaces';
import {visualIndices} from './mesh-geometry';

/** A cross-section of a hull: half width and heights from the ground, and how round its upper and lower corners are, metres. */
export interface Section{z:number;half:number;low:number;top:number;round?:number;under?:number;/** Half width at the top, where the sides lean in. */roof?:number;/** A crease here: the skin does not run smoothly over it. */edge?:boolean;}
export interface HullArch{z:number;/** Height of its middle and its radius, metres. */y:number;r:number;}
/**
 * The skin of a box-like body with rounded corners, drawn through its cross-sections from back to front: cabs, coaches, trailers and
 * the helicopter. The sides are cut round over the wheels. Metres, heights less `cog`.
 */
export function hullSurface(sections:readonly Section[],cog:number,o:{corner?:number;arches?:readonly HullArch[];steps?:number;ends?:boolean}={}):SurfaceData&{normals:number[]}{
 const corner=o.corner??3,arches=o.arches??[],steps=o.steps??8;
 const at=(z:number):Section=>{for(let i=1;i<sections.length;i++){const a=sections[i-1]!,b=sections[i]!;if(z<=b.z&&b.z>a.z){const t=Math.max(0,(z-a.z)/(b.z-a.z)),mix=(p:number,q:number)=>p+(q-p)*t;return{z,half:mix(a.half,b.half),low:mix(a.low,b.low),top:mix(a.top,b.top),round:mix(a.round??.05,b.round??.05),under:mix(a.under??.02,b.under??.02),roof:mix(a.roof??a.half,b.roof??b.half)};}}return sections.at(-1)!;};
 const rows:{s:Section;edge:boolean}[]=sections.map(s=>({s,edge:!!s.edge}));
 for(const {z,r,y} of arches)for(let i=0;i<=steps;i++){const a=i/steps*Math.PI,place=z-Math.cos(a)*r,s=at(place),low=Math.max(s.low,y+Math.sin(a)*r);rows.push({s:{...s,z:place,low,under:.004},edge:false});if(i===0||i===steps)rows.push({s:{...s,z:place+(i===0?-1e-4:1e-4)},edge:false});}
 rows.sort((a,b)=>a.s.z-b.s.z);
 const inside=(z:number)=>arches.some(a=>Math.abs(z-a.z)<a.r-1e-5),kept=rows.filter(({s})=>!(inside(s.z)&&!arches.some(a=>Math.abs(s.low-Math.max(at(s.z).low,a.y+Math.sqrt(Math.max(0,a.r**2-(s.z-a.z)**2))))<1e-6&&Math.abs(s.z-a.z)<a.r)));
 // Half a section, from the middle of the roof down to the middle of the floor.
 const ring=(s:Section)=>{const half=s.half,roof=s.roof??half,r=Math.min(s.round??.05,roof*.98,(s.top-s.low)*.49),u=Math.min(s.under??.02,half*.98,(s.top-s.low)*.49),out:[number,number,number,number][]=[[0,s.top,0,1]];
  for(let i=0;i<=corner;i++){const a=i/corner*Math.PI/2;out.push([roof-r+Math.sin(a)*r,s.top-r+Math.cos(a)*r,Math.sin(a),Math.cos(a)]);}
  const lean=(half-roof)/Math.max(.05,s.top-r-s.low-u);out[corner+1]![3]=lean;
  out.push([half,s.low+u,1,lean]);for(let i=1;i<=Math.min(2,corner);i++){const a=i/Math.min(2,corner)*Math.PI/2;out.push([half-u+Math.cos(a)*u,s.low+u-Math.sin(a)*u,Math.cos(a),-Math.sin(a)]);}
  // The floor meets the side at an edge.
  out.push([half-u,s.low,0,-1],[0,s.low,0,-1]);return out;};
 const positions:number[]=[],normals:number[]=[],uvs:number[]=[],indices:number[]=[],rings=kept.map(({s})=>ring(s)),n=rings[0]!.length,stride=n*2;
 const strips:{row:number;start:number}[]=[];
 // How far the skin moves out along z, for normals: each crease starts a new strip.
 const slope=(i:number,j:number,from:number,to:number)=>{const a=Math.max(from,i-1),b=Math.min(to,i+1),p=rings[a]![j]!,q=rings[b]![j]!,dz=kept[b]!.s.z-kept[a]!.s.z;if(dz<2e-3)return 0;const [,,nx,ny]=rings[i]![j]!;return-((q[0]-p[0])*nx+(q[1]-p[1])*ny)/dz;};
 let from=0;
 for(let k=1;k<kept.length;k++){
  if(!kept[k]!.edge&&k<kept.length-1)continue;const to=k,start=positions.length/3;
  for(let i=from;i<=to;i++){const z=kept[i]!.s.z;for(const side of [-1,1])for(let j=0;j<n;j++){const [x,y,nx,ny]=rings[i]![j]!,nz=Math.max(-3,Math.min(3,slope(i,j,from,to))),l=Math.hypot(nx,ny,nz)||1;positions.push(side*x,y-cog,z);normals.push(side*nx/l,ny/l,nz/l);uvs.push(.5,.5);}}
  for(let i=0;i<to-from;i++){if(kept[from+i+1]!.s.z-kept[from+i]!.s.z<1e-6)continue;for(const right of [0,1])for(let j=0;j<n-1;j++){const a=start+i*stride+right*n+j,b=a+1,c=a+stride,d=c+1;face(a,b,c,right===1);face(b,d,c,right===1);}}
  strips.push({row:from,start});from=to;
 }
 function face(a:number,b:number,c:number,right:boolean){const p=(i:number,k:number)=>positions[i*3+k]!,u=[p(b,0)-p(a,0),p(b,1)-p(a,1),p(b,2)-p(a,2)],v=[p(c,0)-p(a,0),p(c,1)-p(a,1),p(c,2)-p(a,2)],size=Math.hypot(u[1]!*v[2]!-u[2]!*v[1]!,u[2]!*v[0]!-u[0]!*v[2]!,u[0]!*v[1]!-u[1]!*v[0]!);if(size<1e-8)return;if(right)indices.push(a,c,b);else indices.push(a,b,c);}
 if(o.ends!==false)for(const [row,sign] of [[0,-1],[kept.length-1,1]] as const){
  const start=positions.length/3,pts=rings[row]!,z=kept[row]!.s.z;for(const side of [-1,1])for(const [x,y] of pts){positions.push(side*x,y-cog,z);normals.push(0,0,sign);uvs.push(.5,sign>0?1:0);}
  // Strips between the two halves, level by level.
  for(let j=0;j<n-1;j++){const a=start+j,b=a+1,c=start+n+j,d=c+1;for(const [p,q,r] of [[a,c,b],[c,d,b]] as const){const P=(i:number,k:number)=>positions[i*3+k]!,area=(P(q,0)-P(p,0))*(P(r,1)-P(p,1))-(P(q,1)-P(p,1))*(P(r,0)-P(p,0));if(Math.abs(area)<1e-8)continue;if((area>0)===(sign>0))indices.push(p,q,r);else indices.push(p,r,q);}}
 }
 return{positions,normals,uvs,indices:visualIndices(indices)};
}
