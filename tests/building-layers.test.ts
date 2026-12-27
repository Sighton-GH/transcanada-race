import {describe,expect,it} from 'vitest';
import {facadeSteps} from '../src/world/building-shapes';
import {footprintShape,type BuildingKind} from '../src/world/building-kinds';
import type {FacadeMesh} from '../src/world/facade-mesh';
import {fightingFaces,type Face} from './support/fighting-faces';
import type {PlacedBuilding} from '../src/world/roadside-buildings';

type P2=[number,number];
function* facesOf(meshes:readonly FacadeMesh[]):Generator<Face>{
 for(const m of meshes)for(let i=0;i<m.indices.length;i+=3){
  const o=m.indices[i]!*4;yield {corners:[0,1,2].map(k=>{const j=m.indices[i+k]!*3;return [m.positions[j]!,m.positions[j+1]!,m.positions[j+2]!] as const;}),look:[m.codes[o],m.codes[o+1],m.tints[o],m.tints[o+1],m.tints[o+2]].join(),name:`layer ${m.codes[o+1]}`};}
}
const run=<T>(steps:Generator<void,T,void>):T=>{for(;;){const s=steps.next();if(s.done)return s.value;}};
const KINDS:readonly BuildingKind[]=['house','townhouse','mobile','garage','shed','apartment','tower','hotel','retail','bigbox','warehouse','office','civic','motel','church','barn','farmshed','greenhouse','canopy','tank'];
const OUTLINES:Readonly<Record<string,P2[]>>={plain:[[-1,-.6],[1,-.6],[1,.6],[-1,.6]],bent:[[-1,-.6],[1,-.6],[1,.1],[.1,.1],[.1,.7],[-1,.7]],/** A wing whose long side runs on in one line with the main body's. */flush:[[-1,-.6],[1,-.6],[1,0],[0,0],[0,.6],[-1,.6]],small:[[-.4,-.3],[.4,-.3],[.4,.3],[-.4,.3]]};
function building(kind:BuildingKind,id:string,outline:string,turn:number,groundM:number):PlacedBuilding{
 const size=['house','mobile','garage','shed'].includes(kind)?7:kind==='tank'?6:16,ring=OUTLINES[outline]!.map(([x,z])=>({x:size*(x*Math.cos(turn)-z*Math.sin(turn)),z:size*(x*Math.sin(turn)+z*Math.cos(turn))})),tall={tower:40,apartment:13,hotel:13,office:14,civic:9,barn:8,church:11}[kind as string]??(size===7?6:7);
 const xs=ring.map(p=>p.x),zs=ring.map(p=>p.z);
 return {id,ring,baseY:0,floorY:groundM,topY:groundM+tall,kind,shape:footprintShape(ring),facing:{x:.6,z:.8},bbox:[Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs)]} as unknown as PlacedBuilding;
}
describe('the faces of a building',()=>{
 for(const kind of KINDS)it(`never lie on each other: ${kind}`,()=>{
  const bad:string[]=[];
  for(const outline of Object.keys(OUTLINES))for(let i=0;i<40;i++){
   const b=building(kind,`${kind}-${outline}-${i}`,outline,i*.37,[.3,.7,1.6,4][i%4]!),fights=fightingFaces(facesOf(run(facadeSteps([b],{x:0,y:0,z:0}))),{nearM:.008,leastM2:.02,cellM:4});
   if(fights.length)bad.push(`${b.id}: ${fights.length} (${fights.slice(0,2).map(f=>`${f.areaM2.toFixed(2)} m2 ${f.names.join(' and ')} at ${f.at.map(x=>x.toFixed(2))}`).join('; ')})`);
  }
  expect(bad.length,bad.slice(0,3).join('\n')).toBe(0);
 });
});
