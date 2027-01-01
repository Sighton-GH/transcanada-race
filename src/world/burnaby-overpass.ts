import type { MeshBuilder } from './interchanges';
import type { LinkPlan, P3, RoadLinkSpec } from './road-links';

/** Official opening: City of Burnaby, Apr 27 2026 (72 m clear span,
 * weathering steel). Engineering description: EXP (95 m overall, 5 m
 * wide, two intersecting 62 m parabolic steel arches). Arch rise and
 * section sizes here are visual approximations, not survey dimensions. */
export const isBurnabyLakeOverpass=(spec:RoadLinkSpec)=>spec.kind==='path'&&spec.name==='Burnaby Lake Overpass';
const SPAN_M=62, RISE_M=9.5, EDGE_M=2.75, PIECES=32;
/** The two arches interlock twice: near each end they pass across each
 * other, opening into a braced pair above the middle of the deck. */
export const burnabyArchOffset=(side:number,t:number)=>side*EDGE_M*Math.cos(2*Math.PI*t);

type At={ x:number;y:number;z:number;nx:number;nz:number;s:number };
function at(link:LinkPlan,u:number):At {
 const rows=link.rows,i=Math.max(1,rows.findIndex(r=>r.u>=u));
 const a=rows[i-1]!,b=rows[i]!,t=Math.max(0,Math.min(1,(u-a.u)/(b.u-a.u)));
 const mix=(k:keyof At)=>a[k]+(b[k]-a[k])*t;
 const nx=mix('nx'),nz=mix('nz'),l=Math.hypot(nx,nz)||1;
 return {x:mix('x'),y:mix('y'),z:mix('z'),nx:nx/l,nz:nz/l,s:mix('s')};
}
const point=(p:At,offset:number,height:number):P3=>[p.x+p.nx*offset,p.y+height,p.z+p.nz*offset];
const between=(a:P3,b:P3):P3=>[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2];
function connect(mesh:MeshBuilder,a:P3[],b:P3[],capA:boolean,capB:boolean){
 const middle=between(between(a[0]!,a[2]!),between(b[0]!,b[2]!));
 for(let k=0;k<4;k++){const j=(k+1)%4;mesh.face([a[k]!,a[j]!,b[j]!,b[k]!],middle);}
 if(capA)mesh.face([a[0]!,a[1]!,a[2]!,a[3]!],middle);
 if(capB)mesh.face([b[0]!,b[1]!,b[2]!,b[3]!],middle);
}
const ring=(p:At,o:number,y:number,w:number,h:number):P3[]=>[
 point(p,o-w,y),point(p,o,y+h),point(p,o+w,y),point(p,o,y-h)
];
/** Render and collide with the same mesh. Assign each complete segment to
 * exactly one tile by its midpoint chainage; do not duplicate the arch
 * at a tile seam. Only the mapped Burnaby bridge receives this structure. */
export function burnabyArches(link:LinkPlan,[start,end]:readonly [number,number],mesh:MeshBuilder):void{
 if(!isBurnabyLakeOverpass(link.spec))return;
 const bridge=link.rows.filter(r=>r.bridge);
 if(bridge.length<2)return;
 const span=bridge.at(-1)!.u-bridge[0]!.u;if(span<SPAN_M)return;
 const from=(bridge[0]!.u+bridge.at(-1)!.u-SPAN_M)/2;
 const owns=(s:number)=>s>=start&&s<end;
 for(const side of [-1,1]){
  const nodes=Array.from({length:PIECES+1},(_,i)=>{
   const t=i/PIECES,p=at(link,from+t*SPAN_M);
   const o=burnabyArchOffset(side,t),y=.3+RISE_M*4*t*(1-t);
   return {p,o,y,section:ring(p,o,y,.22,.3)};
  });
  for(let i=1;i<nodes.length;i++){
   const a=nodes[i-1]!,b=nodes[i]!;
   if(owns((a.p.s+b.p.s)/2))connect(mesh,a.section,b.section,i===1,i===PIECES);
  }
  // The independent suspended deck hangs from a network of steel cables.
  // Use thin, closed four-sided members, not unsupported billboard lines.
  for(let i=4;i<PIECES-3;i+=2){
   const {p,o,y}=nodes[i]!;
   if(!owns(p.s))continue;
   const crossing=i===PIECES/4||i===3*PIECES/4,edge=side*EDGE_M*(i>=PIECES/4&&i<3*PIECES/4?-1:1);
   // At either intersection, cables terminate on separate sides of the shared joint.
   const base=point(p,edge,.1),top=point(p,o+(crossing?side*.06:0),y);
   const cableRing=(v:P3):P3[]=>[[v[0]-.025,v[1],v[2]],[v[0],v[1],v[2]+.025],[v[0]+.025,v[1],v[2]],[v[0],v[1],v[2]-.025]];
   connect(mesh,cableRing(base),cableRing(top),true,true);
  }
 }
 // The central pair is connected by slender cross-braces, not a single
 // pointed arch. Keep the open sky visible between its members.
 for(let i=10;i<=22;i+=2){
  const t=i/PIECES,p=at(link,from+t*SPAN_M);
  if(!owns(p.s))continue;
  const y=.3+RISE_M*4*t*(1-t),o=Math.abs(burnabyArchOffset(1,t));
  const brace=(d:number):P3[]=>{
   const q=point(p,d,y),tx=-p.nz,tz=p.nx,w=.07;
   return [[q[0]-tx*w,q[1],q[2]-tz*w],[q[0],q[1]+w,q[2]],[q[0]+tx*w,q[1],q[2]+tz*w],[q[0],q[1]-w,q[2]]];
  };
  connect(mesh,brace(-o),brace(o),false,false);
 }
}

/** The real crossing uses open metal railings and cable netting, not
 * opaque highway parapets. A light swept rail and diagonal lattice
 * preserve the silhouette and a matching solid mesh. */
export function burnabyRails(link:LinkPlan,[start,end]:readonly [number,number],mesh:MeshBuilder):void{
 if(!isBurnabyLakeOverpass(link.spec))return;
 const bridge=link.rows.filter(r=>r.bridge);if(bridge.length<2)return;
 const from=bridge[0]!.u,to=bridge.at(-1)!.u,n=Math.ceil((to-from)/1.6);
 const owns=(s:number)=>s>=start&&s<end;
 for(const side of [-1,1]){
  const nodes=Array.from({length:n+1},(_,i)=>at(link,from+(to-from)*i/n));
  for(let i=1;i<nodes.length;i++){
   const a=nodes[i-1]!,b=nodes[i]!;
   if(!owns((a.s+b.s)/2))continue;
   for(const [o,y] of [[2.58,.13],[2.8,1.2]] as const)connect(mesh,ring(a,side*o,y,.045,.04),ring(b,side*o,y,.045,.04),i===1,i===n);
   // Alternate diagonals approximate the open protective net.
   const [low,high]=i%2?[a,b]:[b,a];
   connect(mesh,ring(low,side*2.58,.13,.015,.015),ring(high,side*2.8,1.2,.015,.015),false,false);
  }
  for(const p of nodes){
   if(!owns(p.s))continue;
   const foot=point(p,side*2.58,.02),cap=point(p,side*2.8,1.2);
   const post=(v:P3):P3[]=>[[v[0]-.045,v[1],v[2]],[v[0],v[1],v[2]+.045],[v[0]+.045,v[1],v[2]],[v[0],v[1],v[2]-.045]];
   connect(mesh,post(foot),post(cap),true,true);
  }
 }
}
