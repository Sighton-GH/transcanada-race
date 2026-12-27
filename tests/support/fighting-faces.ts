/** One drawn triangle: its corners in the picture's own winding, what it looks like, and whether it is drawn from both sides. */
export interface Face {readonly corners:readonly (readonly [number,number,number])[];readonly look:string;readonly name:string;readonly bothSides?:boolean}
export interface Fight {readonly areaM2:number;readonly names:readonly [string,string];readonly at:readonly number[]}
type P2=readonly [number,number];
const area=(p:readonly P2[])=>{let a=0;for(let i=0;i<p.length;i++){const q=p[(i+1)%p.length]!;a+=p[i]![0]*q[1]-q[0]*p[i]![1];}return a/2;};
/** The area of `a` inside triangle `b`. */
function shared(a:readonly P2[],b:readonly P2[]):number{
 let out=a;const turn=Math.sign(area(b));
 for(let i=0;i<3&&out.length;i++){const p=b[i]!,q=b[(i+1)%3]!,side=(v:P2)=>turn*((q[0]-p[0])*(v[1]-p[1])-(q[1]-p[1])*(v[0]-p[0])),next:P2[]=[],from=out;
  from.forEach((v,k)=>{const w=from[(k+1)%from.length]!,s=side(v),t=side(w);if(s>=0)next.push(v);if(s>0&&t<0||s<0&&t>0){const f=s/(s-t);next.push([v[0]+(w[0]-v[0])*f,v[1]+(w[1]-v[1])*f]);}});out=next;}
 return Math.abs(area(out));
}
/**
 * Faces that lie in one plane (within `nearM`), are seen from the same side, look different and cover each other by more
 * than `leastM2`. Which of the two the screen shows changes with the slightest movement: they flicker through each other,
 * whatever the depth buffer.
 */
export function fightingFaces(faces:Iterable<Face>,{nearM,leastM2,cellM}:{nearM:number;leastM2:number;cellM:number}):Fight[]{
 interface Seen {
  face:Face; n:number[]; flat:P2[]; last:number;
  minX:number; maxX:number; minY:number; maxY:number;
 }
 const cells=new Map<string,Seen[]>(),out:Fight[]=[];
 let serial=0;
 for(const face of faces){
  const a=face.corners[0]!,b=face.corners[1]!,c=face.corners[2]!;
  const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2],vx=c[0]-a[0],vy=c[1]-a[1],vz=c[2]-a[2];
  const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx,length=Math.hypot(nx,ny,nz);
  // length is twice the area. Even as the second triangle in a comparison,
  // its projected area is at most length/2. Undoing the dominant-axis
  // projection multiplies that by at most sqrt(3), strictly less than 2.
  if(length<1e-7||length<leastM2)continue;
  const n=[nx/length,ny/length,nz/length];
  let drop=0;
  if(Math.abs(n[1]!)>Math.abs(n[drop]!))drop=1;
  if(Math.abs(n[2]!)>Math.abs(n[drop]!))drop=2;
  const i=drop===0?1:0,j=drop===2?1:2;
  const flat:P2[]=[[a[i],a[j]],[b[i],b[j]],[c[i],c[j]]];
  const minX=Math.min(a[i],b[i],c[i]),maxX=Math.max(a[i],b[i],c[i]);
  const minY=Math.min(a[j],b[j],c[j]),maxY=Math.max(a[j],b[j],c[j]);
  const own:Seen={face,n,flat,minX,maxX,minY,maxY,last:0};
  const x1=Math.floor(maxX/cellM),y0=Math.floor(minY/cellM),y1=Math.floor(maxY/cellM);
  serial++;
  for(let x=Math.floor(minX/cellM);x<=x1;x++)for(let y=y0;y<=y1;y++){
   const key=`${drop}:${x}:${y}`,list=cells.get(key);if(!list){cells.set(key,[own]);continue;}
   for(const other of list){
    // A pair can occupy many cells. Compare it once, in encounter order.
    if(other.last===serial||other.face.look===face.look)continue;
    other.last=serial;
    if(maxX<other.minX||minX>other.maxX||maxY<other.minY||minY>other.maxY)continue;
    const m=other.n,turn=m[0]!*n[0]!+m[1]!*n[1]!+m[2]!*n[2]!;
    if(!(turn>.999||turn<-.999&&(face.bothSides||other.face.bothSides)))continue;
    const origin=other.face.corners[0]!;
    if(face.corners.some(p=>Math.abs((p[0]-origin[0])*m[0]!+(p[1]-origin[1])*m[1]!+(p[2]-origin[2])*m[2]!)>nearM))continue;
    const areaM2=shared(flat,other.flat)/Math.abs(n[drop]!);
    if(areaM2>leastM2)out.push({areaM2,names:[other.face.name,face.name],at:a});
   }
   list.push(own);
  }
 }
 return out;
}
