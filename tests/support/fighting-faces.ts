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
 interface Seen {face:Face;n:number[];flat:P2[]}
 const cells=new Map<string,Seen[]>(),out:Fight[]=[];
 for(const face of faces){
  const a=face.corners[0]!,b=face.corners[1]!,c=face.corners[2]!,u=b.map((x,k)=>x-a[k]!),v=c.map((x,k)=>x-a[k]!);
  let n=[u[1]!*v[2]!-u[2]!*v[1]!,u[2]!*v[0]!-u[0]!*v[2]!,u[0]!*v[1]!-u[1]!*v[0]!];const length=Math.hypot(...n);if(length<1e-7)continue;n=n.map(x=>x/length);
  const drop=[0,1,2].reduce((s,k)=>Math.abs(n[k]!)>Math.abs(n[s]!)?k:s,0),flat=face.corners.map(p=>p.filter((_,k)=>k!==drop) as unknown as P2),own:Seen={face,n,flat},compared=new Set<Seen>();
  const low=(k:0|1)=>Math.floor(Math.min(...flat.map(p=>p[k]))/cellM),high=(k:0|1)=>Math.floor(Math.max(...flat.map(p=>p[k]))/cellM);
  for(let x=low(0);x<=high(0);x++)for(let y=low(1);y<=high(1);y++){
   const key=`${drop}:${x}:${y}`,list=cells.get(key);if(!list){cells.set(key,[own]);continue;}
   for(const other of list){
    if(other.face.look===face.look||compared.has(other))continue;compared.add(other);
    const turn=other.n.reduce((t,k,i)=>t+k*n[i]!,0);if(!(turn>.999||turn<-.999&&(face.bothSides||other.face.bothSides)))continue;
    if(face.corners.some(p=>Math.abs(p.reduce((d,k,i)=>d+(k-other.face.corners[0]![i]!)*other.n[i]!,0))>nearM))continue;
    const areaM2=shared(flat,other.flat)/Math.abs(n[drop]!);if(areaM2>leastM2)out.push({areaM2,names:[other.face.name,face.name],at:face.corners[0]!});
   }
   list.push(own);
  }
 }
 return out;
}
