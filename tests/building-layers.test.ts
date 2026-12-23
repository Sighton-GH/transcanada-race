import {describe,expect,it} from 'vitest';
import {facadeSteps} from '../src/world/building-shapes';
import {footprintShape,type BuildingKind} from '../src/world/building-kinds';
import type {FacadeMesh} from '../src/world/facade-mesh';
import type {PlacedBuilding} from '../src/world/roadside-buildings';

type P2=[number,number];
const area=(p:P2[])=>{let a=0;for(let i=0;i<p.length;i++){const q=p[(i+1)%p.length]!;a+=p[i]![0]*q[1]-q[0]*p[i]![1];}return a/2;};
/** The part of polygon `a` inside triangle `b`. */
function overlap(a:P2[],b:P2[]):number{
 let out=a;const turn=Math.sign(area(b));
 for(let i=0;i<3&&out.length;i++){const p=b[i]!,q=b[(i+1)%3]!,side=(v:P2)=>turn*((q[0]-p[0])*(v[1]-p[1])-(q[1]-p[1])*(v[0]-p[0])),next:P2[]=[];
  out.forEach((v,k)=>{const w=out[(k+1)%out.length]!,s=side(v),t=side(w);if(s>=0)next.push(v);if(s>0&&t<0||s<0&&t>0){const f=s/(s-t);next.push([v[0]+(w[0]-v[0])*f,v[1]+(w[1]-v[1])*f]);}});out=next;}
 return Math.abs(area(out));
}
/** Pairs of faces that lie in one plane, face the same way, look different and cover each other: the screen shows now one, now the other. */
export function fightingFaces(meshes:readonly FacadeMesh[],nearM=.008):{area:number;layers:[number,number];at:number[]}[]{
 interface Tri {n:number[];d:number;p:P2[];look:string;layer:number;at:number[]}
 const planes=new Map<string,Tri[]>(),out:{area:number;layers:[number,number];at:number[]}[]=[];
 for(const m of meshes)for(let i=0;i<m.indices.length;i+=3){
  const v=[0,1,2].map(k=>{const j=m.indices[i+k]!*3;return [m.positions[j]!,m.positions[j+1]!,m.positions[j+2]!];}),o=m.indices[i]!*4,a=v[1]!.map((x,k)=>x-v[0]![k]!),b=v[2]!.map((x,k)=>x-v[0]![k]!);
  let n=[a[1]!*b[2]!-a[2]!*b[1]!,a[2]!*b[0]!-a[0]!*b[2]!,a[0]!*b[1]!-a[1]!*b[0]!];const len=Math.hypot(...n);if(len<1e-6)continue;n=n.map(x=>x/len);
  const drop=[0,1,2].reduce((s,k)=>Math.abs(n[k]!)>Math.abs(n[s]!)?k:s,0),keep=[0,1,2].filter(k=>k!==drop),tri:Tri={n,d:n[0]!*v[0]![0]!+n[1]!*v[0]![1]!+n[2]!*v[0]![2]!,p:v.map(q=>[q[keep[0]!]!,q[keep[1]!]!] as P2),look:[m.codes[o],m.codes[o+1],m.tints[o],m.tints[o+1],m.tints[o+2]].join(),layer:m.codes[o+1]!,at:v[0]!};
  const key=n.map(x=>Math.round(x*20)).join()+':';const slot=Math.round(tri.d/.05);
  for(const s of [slot-1,slot,slot+1])for(const other of planes.get(key+s)??[]){if(other.look===tri.look||Math.abs(other.d-tri.d)>nearM||other.n.reduce((t,x,k)=>t+x*n[k]!,0)<.9995)continue;const shared=overlap(tri.p,other.p)/Math.abs(n[drop]!);if(shared>.02)out.push({area:shared,layers:[other.layer,tri.layer],at:tri.at});}
  const list=planes.get(key+slot);if(list)list.push(tri);else planes.set(key+slot,[tri]);
 }
 return out;
}
const run=<T>(steps:Generator<void,T,void>):T=>{for(;;){const s=steps.next();if(s.done)return s.value;}};
const KINDS:readonly BuildingKind[]=['house','townhouse','mobile','garage','shed','apartment','tower','hotel','retail','bigbox','warehouse','office','civic','motel','church','barn','farmshed','greenhouse','canopy','tank'];
const OUTLINES:Readonly<Record<string,P2[]>>={plain:[[-1,-.6],[1,-.6],[1,.6],[-1,.6]],bent:[[-1,-.6],[1,-.6],[1,.1],[.1,.1],[.1,.7],[-1,.7]],small:[[-.4,-.3],[.4,-.3],[.4,.3],[-.4,.3]]};
function building(kind:BuildingKind,id:string,outline:string,turn:number,groundM:number):PlacedBuilding{
 const size=['house','mobile','garage','shed'].includes(kind)?7:kind==='tank'?6:16,ring=OUTLINES[outline]!.map(([x,z])=>({x:size*(x*Math.cos(turn)-z*Math.sin(turn)),z:size*(x*Math.sin(turn)+z*Math.cos(turn))})),tall={tower:40,apartment:13,hotel:13,office:14,civic:9,barn:8,church:11}[kind as string]??(size===7?6:7);
 const xs=ring.map(p=>p.x),zs=ring.map(p=>p.z);
 return {id,ring,baseY:0,floorY:groundM,topY:groundM+tall,kind,shape:footprintShape(ring),facing:{x:.6,z:.8},bbox:[Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs)]} as unknown as PlacedBuilding;
}
describe('the faces of a building',()=>{
 for(const kind of KINDS)it(`never lie on each other: ${kind}`,()=>{
  const bad:string[]=[];
  for(const outline of Object.keys(OUTLINES))for(let i=0;i<40;i++){
   const b=building(kind,`${kind}-${outline}-${i}`,outline,i*.37,[.3,.7,1.6,4][i%4]!),fights=fightingFaces(run(facadeSteps([b],{x:0,y:0,z:0})));
   if(fights.length)bad.push(`${b.id}: ${fights.length} (${fights.slice(0,2).map(f=>`${f.area.toFixed(2)} m2 layers ${f.layers} at ${f.at.map(x=>x.toFixed(2))}`).join('; ')})`);
  }
  expect(bad.length,bad.slice(0,3).join('\n')).toBe(0);
 });
});
